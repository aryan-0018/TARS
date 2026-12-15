"""Account access for a hosted, single-team TARS process."""

import asyncio
import json
import os
import re
import time
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

import httpx
import jwt
from fastapi import HTTPException, Request


def workspace_paths(root: Path) -> dict[str, Path]:
    store = root / ".tars"
    return {
        "TARS_ADR_ROOT": root,
        "TARS_DB_PATH": root / "tars_local.db",
        "TARS_DATA_DIR": store,
        "TARS_VAULT_PATH": store / "vault.db",
        "TARS_ACTION_HUB_DB": store / "action_hub.sqlite3",
        "TARS_GRAPH_PATH": store / "graph.kuzu",
        "TARS_UPLOAD_DIR": root / "drop",
    }


@dataclass(frozen=True)
class HostedAccess:
    host: str
    issuer: str
    audience: str
    admins: frozenset[str] = frozenset()

    @classmethod
    def from_environment(cls):
        lan_origin = os.getenv("TARS_LAN_ORIGIN", "").strip()
        if lan_origin:
            url = urlsplit(lan_origin)
            if (url.scheme != "https" or not url.hostname or not re.fullmatch(r"[a-z0-9.-]+", url.hostname)
                    or url.username or url.password or url.path or url.query or url.fragment
                    or url.netloc != (f"{url.hostname}:{url.port}" if url.port else url.hostname)):
                raise ValueError("TARS_LAN_ORIGIN must be an HTTPS origin with a hostname and optional port.")
            return cls(url.hostname, lan_origin, "lan")
        host = os.getenv("TARS_PUBLIC_HOST", "").strip().lower()
        issuer = os.getenv("TARS_ACCESS_ISSUER", "").strip().rstrip("/")
        audience = os.getenv("TARS_ACCESS_AUDIENCE", "").strip()
        if not any((host, issuer, audience)):
            return None
        if not re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}", host):
            raise ValueError("TARS_PUBLIC_HOST must be the team’s public DNS hostname.")
        if not re.fullmatch(r"https://[a-z0-9-]+\.cloudflareaccess\.com", issuer):
            raise ValueError("TARS_ACCESS_ISSUER must be the HTTPS Cloudflare Access team origin.")
        if not audience or len(audience) > 128:
            raise ValueError("TARS_ACCESS_AUDIENCE must identify this team’s Access application.")
        admins = frozenset(email.strip().casefold() for email in os.getenv("TARS_ACCESS_ADMINS", "").split(",") if email.strip())
        return cls(host, issuer, audience, admins)

    def bind_directory(self, directory: Path):
        """Prevent a different host, issuer or audience from opening these stores."""
        directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        marker = directory / ".tars-hosted-team"
        expected = json.dumps({"host": self.host, "issuer": self.issuer, "audience": self.audience}, sort_keys=True)
        if not marker.exists():
            if any(directory.iterdir()):
                raise ValueError("Use a new, empty data directory for each hosted team.")
            try:
                with marker.open("x", encoding="utf-8") as handle:
                    handle.write(expected)
            except FileExistsError:
                pass
        if marker.read_text(encoding="utf-8") != expected:
            raise ValueError("This data directory belongs to a different hosted team.")


class AccessKeys:
    def __init__(self, config: HostedAccess):
        self.config = config
        self.keys: dict[str, jwt.PyJWK] = {}
        self.expires = 0.0
        self.retry_at = 0.0
        self.lock = asyncio.Lock()

    async def _key(self, kid: str):
        async with self.lock:
            now = time.monotonic()
            if now < self.expires and kid in self.keys:
                return self.keys[kid]
            if now < self.retry_at:
                return None
            self.retry_at = now + 20
            try:
                async with httpx.AsyncClient(timeout=4, trust_env=False) as client:
                    response = await client.get(f"{self.config.issuer}/cdn-cgi/access/certs")
                    response.raise_for_status()
                    entries = response.json()["keys"]
                self.keys = {
                    entry["kid"]: jwt.PyJWK.from_dict(entry, algorithm="RS256")
                    for entry in entries
                    if entry.get("kid") and entry.get("kty") == "RSA" and entry.get("alg") == "RS256"
                }
                self.expires = now + 300
            except (httpx.HTTPError, jwt.PyJWTError, ValueError, KeyError, TypeError):
                return None
            return self.keys.get(kid)

    async def authenticate(self, token: str):
        if not token or len(token) > 8192:
            return None
        try:
            header = jwt.get_unverified_header(token)
            kid = header.get("kid")
            if header.get("alg") != "RS256" or not isinstance(kid, str) or len(kid) > 128:
                return None
            key = await self._key(kid)
            if key is None:
                return None
            claims = jwt.decode(
                token, key.key, algorithms=["RS256"],
                issuer=self.config.issuer, audience=self.config.audience,
                options={"require": ["exp", "iss", "aud", "sub", "email"]},
            )
            if claims["aud"] not in (self.config.audience, [self.config.audience]):
                return None
            if claims.get("type") != "app" or not claims["sub"] or not isinstance(claims["email"], str) or not claims["email"]:
                return None
            return claims
        except (jwt.PyJWTError, ValueError, TypeError):
            return None


def require_installation_admin(request: Request):
    if getattr(request.state, "account", None) and not request.state.installation_admin:
        raise HTTPException(status_code=403, detail="Only a team administrator can manage the installation.")
