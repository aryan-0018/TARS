# apps/api/main.py
"""
TARS Central API Gateway
Mounts track-specific sub-routers while preserving strict directory boundaries.
"""
from contextlib import asynccontextmanager
import os
from pathlib import Path
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware
from apps.api.hosted_access import AccessKeys, HostedAccess, workspace_paths
from apps.api.lan_accounts import LanAccounts

hosted_access = HostedAccess.from_environment()
lan_mode = bool(hosted_access and hosted_access.audience == "lan")
access_keys = AccessKeys(hosted_access) if hosted_access and not lan_mode else None
lan_accounts = None
if hosted_access:
    data_root = os.getenv("TARS_HOSTED_DATA_ROOT")
    if not data_root:
        raise RuntimeError("Start hosted TARS using run.py and a dedicated data directory.")
    hosted_access.bind_directory(Path(data_root))
    root = Path(data_root).resolve()
    if lan_mode:
        lan_accounts = LanAccounts(root / ".tars-lan-accounts.json", hosted_access.issuer)
    stores = workspace_paths(root)
    if any(Path(os.getenv(name, "")).resolve() != path for name, path in stores.items()):
        raise RuntimeError("Hosted storage must resolve inside the dedicated team directory.")
elif (Path(os.getenv("TARS_DB_PATH", "tars_local.db")).resolve().parent / ".tars-hosted-team").exists():
    raise RuntimeError("Hosted team storage requires account access configuration.")

@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        from apps.api.core.strategic_advisor import strategic_advisor
        strategic_advisor.start_background_worker(interval_seconds=120)
    except Exception as e:
        print(f"Warning: Failed to start strategic advisor background worker: {e}")
    yield

app = FastAPI(
    lifespan=lifespan,
    title="TARS Sovereign Local API",
    description="Offline-first Knowledge, Architectural Cortex & Audio Intelligence Gateway",
    version="1.0.0",
)

DEV_ORIGINS = ("http://localhost:3000", "http://127.0.0.1:3000")

# The hosted UI and its API share the team hostname.
if not hosted_access:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(DEV_ORIGINS),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
@app.middleware("http")
async def protect_workspace_writes(request: Request, call_next):
    if lan_accounts:
        if request.url.scheme != "https":
            return JSONResponse({"detail": "Use the team HTTPS address."}, status_code=400)
        if request.url.path == "/lan/sign-in" and request.method in {"GET", "POST"}:
            response = await lan_accounts.sign_in(request) if request.method == "POST" else lan_accounts.form()
            response.headers["Cache-Control"] = "no-store"
            response.headers["X-Frame-Options"] = "DENY"
            return response
        account = lan_accounts.account(request)
        if not account:
            if request.method == "GET" and "text/html" in request.headers.get("accept", ""):
                return RedirectResponse("/lan/sign-in", status_code=303)
            return JSONResponse({"detail": "Sign in with your team account."}, status_code=401)
        request.state.account = account
        request.state.installation_admin = account["admin"]
        request.state.session_active = lambda: lan_accounts.account(request) is not None
    elif access_keys:
        account = await access_keys.authenticate(request.headers.get("cf-access-jwt-assertion", ""))
        if not account:
            return JSONResponse({"detail": "Sign in with your team account."}, status_code=401)
        request.state.account = account
        request.state.installation_admin = account["email"].casefold() in access_keys.config.admins
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        origin = request.headers.get("origin")
        own_origin = f"{request.url.scheme}://{request.url.netloc}"
        origins = ((hosted_access.issuer,) if lan_accounts else (f"https://{hosted_access.host}",)) if hosted_access else (*DEV_ORIGINS, own_origin)
        if origin is not None and origin not in origins:
            return JSONResponse({"detail": "Request origin is not allowed."}, status_code=403)
        if origin is None and request.headers.get("sec-fetch-site") == "cross-site":
            return JSONResponse({"detail": "Cross-site workspace writes are not allowed."}, status_code=403)
        if os.getenv("TARS_REQUIRE_LICENSE") == "1" and not request.url.path.startswith("/lan/sign-"):
            from apps.api.licensing import verify_license
            lic = verify_license()
            if not lic.valid:
                return JSONResponse(
                    {"detail": lic.error or "Valid TARS commercial license required.", "license": lic.to_dict()},
                    status_code=402,
                )
    response = await call_next(request)
    if hosted_access:
        response.headers["Cache-Control"] = "private, no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "same-origin"
    return response


app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=[hosted_access.host] if hosted_access else (
        ["localhost", "127.0.0.1"] + (["testserver"] if os.getenv("TARS_TESTING") == "1" else [])
    ),
    www_redirect=False,
)


@app.get("/api/account")
async def signed_in_account(request: Request):
    account = getattr(request.state, "account", None)
    if account:
        result = {"mode": "hosted", "email": account["email"], "installation_admin": request.state.installation_admin}
        if lan_accounts:
            result["local_sign_in"] = True
        return result
    return {"mode": "local"}


@app.post("/lan/sign-out")
async def lan_sign_out(request: Request):
    if not lan_accounts or request.headers.get("origin") != lan_accounts.origin:
        return JSONResponse({"detail": "Use the team HTTPS address."}, status_code=403)
    return lan_accounts.sign_out(request)


@app.get("/api/health")
@app.get("/health")
def health_check():
    from apps.api.licensing import verify_license
    lic = verify_license()
    return {
        "status": "healthy",
        "service": "TARS Sovereign Local Engine",
        "version": "1.0.0",
        "mode": "offline-sovereign",
        "license_status": lic.status,
        "license_tier": lic.tier,
    }


# Required routers must load before the gateway can serve a successful health check.
from apps.api.ingestion.routes import router as ingestion_router
from apps.api.core.routes import router as core_router
from apps.api.cortex.routes import router as cortex_router, mcp_router
from apps.api.core.events.models import Event
from apps.api.core.orchestrator import orchestrator, OrchestrationResult

app.include_router(ingestion_router, prefix="/api/ingestion", tags=["Track 3: Ingestion"])
app.include_router(core_router, prefix="/api/core", tags=["Track 1: Core"])
app.include_router(core_router, prefix="/api", tags=["Genesis & Sovereign Core"])
app.include_router(cortex_router)
if not hosted_access:
    app.include_router(mcp_router)

    @app.post("/events", response_model=OrchestrationResult, tags=["Gateway Events"])
    async def process_event(event: Event):
        return await orchestrator.process_event(event)

from apps.api.core.palette import router as lookup_router
app.include_router(lookup_router)

# Serve the compiled UI on the gateway origin after all API routes.
from fastapi.staticfiles import StaticFiles
from starlette.middleware.gzip import GZipMiddleware


class WebFiles(StaticFiles):
    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        if Path(path).parts[:1] == ("assets",) and response.status_code in (200, 304):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        else:
            response.headers["Cache-Control"] = "no-cache"
        return response


web_dist = Path(__file__).resolve().parents[1] / "web" / "dist"
if (web_dist / "index.html").is_file():
    # Only compress the UI. Streaming events and API downloads bypass this mount.
    static = WebFiles(directory=web_dist, html=True)
    app.mount("/", GZipMiddleware(static, minimum_size=1024, compresslevel=5), name="web")
