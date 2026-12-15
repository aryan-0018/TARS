"""Launch the compiled local application with an optional separate data directory."""
import argparse
from contextlib import nullcontext
from ipaddress import ip_address, ip_network
import os
from pathlib import Path
import ssl
from urllib.parse import urlsplit

import uvicorn
from filelock import FileLock, Timeout
from apps.api.hosted_access import HostedAccess, workspace_paths

ROOT = Path(__file__).resolve().parent


def configure(directory: Path) -> None:
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    store = directory / ".tars"
    store.mkdir(mode=0o700, exist_ok=True)
    os.environ.update({name: str(path) for name, path in workspace_paths(directory).items()})
    os.chdir(directory)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, help="Use a dedicated directory for this installation's data")
    parser.add_argument("--port", type=int, default=7777)
    parser.add_argument("--lan-origin", help="Private HTTPS origin, including the port if it is not 443")
    parser.add_argument("--tls-cert", type=Path)
    parser.add_argument("--tls-key", type=Path)
    parser.add_argument(
        "--container",
        action="store_true",
        help="Bind 0.0.0.0 inside a container namespace while host port publishing stays loopback-bound.",
    )
    args = parser.parse_args()
    if args.lan_origin is not None:
        if not args.lan_origin.strip():
            parser.error("Supply the team HTTPS origin with --lan-origin.")
        os.environ["TARS_LAN_ORIGIN"] = args.lan_origin
    host = os.getenv("TARS_HOST", "0.0.0.0" if args.container else "127.0.0.1")
    if not args.container and not os.getenv("TARS_LAN_ORIGIN") and host not in {"127.0.0.1", "localhost"}:
        parser.error("Local profiles share data. TARS_HOST must be 127.0.0.1 or localhost.")
    try:
        hosted = HostedAccess.from_environment()
        if hosted and not args.data:
            parser.error("A hosted team requires a dedicated --data directory.")
        directory = args.data.resolve() if args.data else ROOT
        if hosted and hosted.audience == "lan":
            if not (args.tls_cert and args.tls_key):
                parser.error("Private network mode requires --tls-cert and --tls-key.")
            if (urlsplit(hosted.issuer).port or 443) != args.port:
                parser.error("The private HTTPS origin port must match --port.")
            if host != "localhost" and not any(ip_address(host) in ip_network(network) for network in (
                "127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "::1/128", "fc00::/7",
            )):
                parser.error("Set TARS_HOST to the server’s private LAN IP address or loopback.")
        tls_cert = str(args.tls_cert.resolve(strict=True)) if args.tls_cert else None
        tls_key = str(args.tls_key.resolve(strict=True)) if args.tls_key else None
        if bool(tls_cert) != bool(tls_key):
            parser.error("Supply both --tls-cert and --tls-key.")
        if tls_cert:
            ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER).load_cert_chain(tls_cert, tls_key, password="")
        if hosted:
            hosted.bind_directory(directory)
            os.environ["TARS_HOSTED_DATA_ROOT"] = str(directory)
        elif (directory / ".tars-hosted-team").exists():
            parser.error("This hosted team directory requires its account access configuration.")
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    if args.data:
        configure(args.data.resolve())
    else:
        os.chdir(ROOT)
    lock = FileLock(str(directory / ".tars-instance.lock"), timeout=0) if hosted else nullcontext()
    try:
        with lock:
            uvicorn.run("apps.api.main:app", host=host, port=args.port, app_dir=str(ROOT), proxy_headers=False,
                        ssl_certfile=tls_cert, ssl_keyfile=tls_key)
    except Timeout:
        parser.error("This hosted team already has a gateway process using its data directory.")
