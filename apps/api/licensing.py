"""Offline Ed25519 asymmetric license verification for commercial TARS deployments.

Zero cloud egress: signed license tokens (`tars.license`) are verified locally against
an Ed25519 public key configured via environment or data directory.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
import os
from pathlib import Path
from typing import Any, Dict, Optional

from cryptography.hazmat.primitives import serialization
import jwt

LICENSE_ISSUER = "tars-licensing"


@dataclass(frozen=True)
class LicenseStatus:
    valid: bool
    status: str  # "community" | "active" | "expired" | "invalid" | "missing"
    enforced: bool
    company: str = ""
    tier: str = "OPEN"
    max_seats: int = 0
    expires_at: Optional[int] = None
    error: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def _read_public_key_pem(data_dir: Optional[Path] = None) -> Optional[str]:
    inline = os.getenv("TARS_LICENSE_PUBLIC_KEY", "").strip()
    if inline:
        return inline.replace("\\n", "\n")
    key_file = os.getenv("TARS_LICENSE_PUBLIC_KEY_FILE", "").strip()
    if key_file and Path(key_file).is_file():
        return Path(key_file).read_text(encoding="utf-8").strip()
    root = data_dir or Path(os.getenv("TARS_DATA_DIR", ".tars"))
    default_file = root / "tars_license_public.pem"
    if default_file.is_file():
        return default_file.read_text(encoding="utf-8").strip()
    return None


def _read_license_token(data_dir: Optional[Path] = None) -> Optional[str]:
    inline = os.getenv("TARS_LICENSE_KEY", "").strip()
    if inline:
        return inline
    lic_file = os.getenv("TARS_LICENSE_FILE", "").strip()
    if lic_file and Path(lic_file).is_file():
        return Path(lic_file).read_text(encoding="utf-8").strip()
    root = data_dir or Path(os.getenv("TARS_DATA_DIR", ".tars"))
    default_file = root / "tars.license"
    if default_file.is_file():
        return default_file.read_text(encoding="utf-8").strip()
    return None


def verify_license(
    token: Optional[str] = None,
    public_key_pem: Optional[str] = None,
    *,
    data_dir: Optional[Path] = None,
    require_license: Optional[bool] = None,
) -> LicenseStatus:
    """Verifies an offline Ed25519 JWT license token without any network access."""
    enforced = (
        require_license
        if require_license is not None
        else os.getenv("TARS_REQUIRE_LICENSE", "0") == "1"
    )
    raw_token = (token if token is not None else _read_license_token(data_dir)) or ""
    raw_token = raw_token.strip()

    if not raw_token:
        if enforced:
            return LicenseStatus(
                valid=False,
                status="missing",
                enforced=True,
                tier="UNLICENSED",
                error="No TARS license token configured.",
            )
        return LicenseStatus(valid=True, status="community", enforced=False, tier="OPEN")

    pem = (public_key_pem if public_key_pem is not None else _read_public_key_pem(data_dir)) or ""
    pem = pem.strip()
    if not pem:
        return LicenseStatus(
            valid=False,
            status="invalid",
            enforced=enforced,
            tier="UNLICENSED",
            error="License public key is missing.",
        )

    try:
        pub_key = serialization.load_pem_public_key(pem.encode("utf-8"))
        claims = jwt.decode(
            raw_token,
            pub_key,
            algorithms=["EdDSA"],
            issuer=LICENSE_ISSUER,
            options={"require": ["exp", "sub", "tier", "seats"]},
        )
    except jwt.ExpiredSignatureError:
        return LicenseStatus(
            valid=False,
            status="expired",
            enforced=enforced,
            tier="EXPIRED",
            error="TARS commercial license has expired.",
        )
    except Exception as exc:
        return LicenseStatus(
            valid=False,
            status="invalid",
            enforced=enforced,
            tier="INVALID",
            error=f"Invalid TARS license: {exc}",
        )

    return LicenseStatus(
        valid=True,
        status="active",
        enforced=enforced,
        company=str(claims.get("sub", "")),
        tier=str(claims.get("tier", "ENTERPRISE")).upper(),
        max_seats=int(claims.get("seats", 0)),
        expires_at=int(claims["exp"]),
    )
