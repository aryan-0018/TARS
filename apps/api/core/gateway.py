from fastapi import FastAPI
from starlette.middleware.trustedhost import TrustedHostMiddleware
from apps.api.core.events.models import Event
from apps.api.core.orchestrator import orchestrator, OrchestrationResult
from apps.api.core.routes import router as core_router

app = FastAPI(
    title="TARS API Gateway",
    description="Local-first Core API Gateway for TARS",
    version="1.0.0"
)

app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=["localhost", "127.0.0.1", "testserver"],
    www_redirect=False,
)

app.include_router(core_router, prefix="/api/core", tags=["Core"])

@app.post("/events", response_model=OrchestrationResult)
async def process_event(event: Event):
    return await orchestrator.process_event(event)
