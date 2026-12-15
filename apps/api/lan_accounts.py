"""Local company credentials and browser sessions."""

import argparse
import asyncio
import getpass
import hashlib
import hmac
import html
import json
import os
import secrets
import time
from collections import deque
from pathlib import Path

from filelock import FileLock
from starlette.responses import HTMLResponse, RedirectResponse


COOKIE = "__Host-tars-session"
SESSION_SECONDS = 8 * 60 * 60


def read_accounts(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}


def password_hash(password, salt):
    return hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=32768, r=8, p=1, maxmem=64 * 1024 * 1024).hex()


class LanAccounts:
    def __init__(self, path, origin):
        self.path = path
        self.origin = origin
        self.sessions = {}
        self.attempts: dict[str, deque[float]] = {}
        self.hash_slots = asyncio.Semaphore(2)

    def account(self, request):
        token = request.cookies.get(COOKIE, "")
        session = self.sessions.get(token)
        if not session:
            return None
        email, original, expires = session
        if expires <= time.time() or read_accounts(self.path).get(email) != original:
            self.sessions.pop(token, None)
            return None
        return {"email": email, "admin": original["admin"], "exp": expires}

    @staticmethod
    def form(error="", status=200):
        return HTMLResponse(f"""<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Sign in to TARS</title>
<link rel="icon" href="data:,">
<style>body{{margin:0;background:#f4f3ef;color:#20221f;font:1rem system-ui;display:grid;min-height:100vh;place-items:center}}main{{width:min(22rem,85vw)}}label,input,button{{display:block}}input,button{{box-sizing:border-box;width:100%;margin:.5rem 0 1rem;padding:.75rem;border:1px solid #696d64;border-radius:.6rem;font:inherit}}button{{background:#232721;color:white}}</style>
<main><p>TARS</p><h1>Sign in to your team</h1><p role="status">{html.escape(error)}</p>
<form method="post" action="/lan/sign-in"><label for="email">Email</label>
<input id="email" name="email" type="email" autocomplete="username" maxlength="254" required>
<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" maxlength="256" required>
<button type="submit">Sign in</button></form></main></html>""", status_code=status)

    async def sign_in(self, request):
        if request.headers.get("origin") != self.origin:
            return self.form("Open your team’s HTTPS address and try again.", 403)
        try:
            length = int(request.headers.get("content-length", "0"))
        except ValueError:
            length = 0
        content_type = (request.headers.get("content-type") or "").split(";", 1)[0].strip().lower()
        if not 0 < length <= 4096 or content_type != "application/x-www-form-urlencoded":
            return self.form("Invalid sign-in request.", 400)
        now = time.time()
        client_key = request.client.host if request.client else "unknown"
        bucket = self.attempts.setdefault(client_key, deque())
        while bucket and now - bucket[0] >= 60:
            bucket.popleft()
        if len(bucket) >= 30:
            return self.form("Too many attempts. Try again in a minute.", 429)
        bucket.append(now)
        if len(self.attempts) > 1024:
            self.attempts = {k: v for k, v in self.attempts.items() if v and now - v[-1] < 60}
        fields = await request.form(max_fields=2)
        email = str(fields.get("email", "")).strip().casefold()
        password = str(fields.get("password", ""))
        record = read_accounts(self.path).get(email)
        salt = record["salt"] if record else "00" * 16
        async with self.hash_slots:
            digest = await asyncio.to_thread(password_hash, password[:256], salt)
        if not record or len(password) > 256 or not hmac.compare_digest(digest, record["hash"]):
            return self.form("Email or password is incorrect.", 401)
        self.sessions = {key: value for key, value in self.sessions.items() if value[2] > now}
        token = secrets.token_urlsafe(32)
        self.sessions[token] = (email, record, now + SESSION_SECONDS)
        response = RedirectResponse("/", status_code=303)
        response.set_cookie(COOKIE, token, max_age=SESSION_SECONDS, secure=True, httponly=True, samesite="strict")
        return response

    def sign_out(self, request):
        self.sessions.pop(request.cookies.get(COOKIE, ""), None)
        response = RedirectResponse("/lan/sign-in", status_code=303)
        response.delete_cookie(COOKIE, secure=True, httponly=True, samesite="strict")
        return response


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", required=True, type=Path)
    parser.add_argument("email")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--admin", action="store_true")
    mode.add_argument("--remove", action="store_true")
    args = parser.parse_args()
    root = args.data.resolve()
    if not (root / ".tars-hosted-team").is_file() or json.loads((root / ".tars-hosted-team").read_text(encoding="utf-8"))["audience"] != "lan":
        parser.error("Start the private team gateway once before creating accounts.")
    email = args.email.strip().casefold()
    if not email or "@" not in email or len(email) > 254:
        parser.error("Enter the account email address.")
    record = None
    if not args.remove:
        password = getpass.getpass("Password (12–256 characters): ")
        if not 12 <= len(password) <= 256 or password != getpass.getpass("Confirm password: "):
            parser.error("Use 12–256 characters and enter the same password twice.")
        salt = secrets.token_hex(16)
        record = {"salt": salt, "hash": password_hash(password, salt), "admin": args.admin}
    path = root / ".tars-lan-accounts.json"
    with FileLock(str(path) + ".lock"):
        accounts = read_accounts(path)
        if record is None:
            accounts.pop(email, None)
        else:
            accounts[email] = record
        temporary = root / f".accounts-{secrets.token_hex(8)}"
        with os.fdopen(os.open(temporary, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w", encoding="utf-8") as handle:
            json.dump(accounts, handle)
        temporary.replace(path)


if __name__ == "__main__":
    main()
