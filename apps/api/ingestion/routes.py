# apps/api/ingestion/routes.py
"""
Track 3: Ingestion & Audio Intelligence API Router (TARS v2.0.0)
Exposes endpoints for:
- Multi-format document ingestion & Excel table flattening (MarkitdownParser)
- Ambient drop folder watcher & real-time events (AmbientDropWatcher)
- CPU-pinned speech-to-text transcription (WhisperTranscriber - Patch P-03)
- Sub-second Voice-to-Spec 4-part extraction with XML framing (VoiceToSpecExtractor - Patch P-08, P-06)
- Institutional memory & temporal graph traversal (KuzuGraphEngine - SDD 3.1)
"""
import asyncio
import json
import logging
import os
import threading
import time
import uuid
from pathlib import Path
from typing import List, Optional, Dict, Any, Literal

from apps.api.company_header import CompanyHeader
from apps.api.hosted_access import require_installation_admin
from fastapi import APIRouter, Depends, File, UploadFile, Form, HTTPException, Query, Request, status, Body, Header
from fastapi.responses import StreamingResponse, FileResponse
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from apps.api.schemas.contracts import VoiceToSpecResponse, ActionItemDTO
from apps.api.schemas.ingestion_contracts import CallDeleteRequest, CallDeleteResponse
from apps.api.ingestion.markitdown_parser import markitdown_parser
from apps.api.ingestion.whisper_transcriber import whisper_transcriber, WhisperTask
from apps.api.ingestion.spec_extractor import spec_extractor
from apps.api.ingestion.drop_watcher import drop_watcher
from apps.api.ingestion.kuzu_sync import kuzu_sync
from apps.api.ingestion.action_hub import TaskUpdateConflict, action_hub_repo

logger = logging.getLogger("tars.ingestion.routes")
router = APIRouter()

DOCUMENT_UPLOAD_LIMIT = 64 * 1024 * 1024
AUDIO_UPLOAD_LIMIT = 128 * 1024 * 1024
AUDIO_EXTENSIONS = {".wav", ".mp3", ".m4a", ".ogg", ".opus", ".flac", ".aac", ".mp4", ".webm", ".mpeg", ".mpga"}


def _inside_uploads(path: str) -> bool:
    try:
        resolved = Path(path).resolve(strict=True)
        return resolved.is_file() and resolved.is_relative_to(Path(UPLOAD_DIR).resolve())
    except (OSError, ValueError):
        return False


def _store_upload(file: UploadFile, destination: str, limit: int) -> None:
    if file.size is not None and file.size > limit:
        raise HTTPException(status_code=413, detail="This file is too large to upload.")
    path = Path(destination)
    stream = path.open("xb")
    total = 0
    try:
        with stream:
            while block := file.file.read(1024 * 1024):
                total += len(block)
                if total > limit:
                    raise HTTPException(status_code=413, detail="This file is too large to upload.")
                stream.write(block)
        if total == 0:
            raise HTTPException(status_code=400, detail="The uploaded file is empty.")
    except Exception:
        path.unlink(missing_ok=True)
        raise


_AETHERFLOW_NAMES = {"aetherflow", "aetherflow ai", "aetherflow technologies", "aetherflow technologies, inc.", "cmp-genesis-01"}

def _is_aetherflow_company(company_name: Optional[str]) -> bool:
    """Returns True only when the active company is AetherFlow/Genesis demo tenant."""
    if not company_name:
        return False
    clean = company_name.strip().lower()
    return clean in _AETHERFLOW_NAMES or "aetherflow" in clean

_deleted_call_ids = whisper_transcriber.archive.removed()

UPLOAD_DIR = os.getenv("TARS_UPLOAD_DIR") or os.path.abspath(os.path.join(os.getcwd(), "drop"))
os.makedirs(UPLOAD_DIR, exist_ok=True)


class SSEEventManager:
    """Manages Server-Sent Events subscribers and event fan-out for the ingestion pipeline."""

    def __init__(self):
        self._subscribers: Dict[asyncio.Queue, asyncio.AbstractEventLoop] = {}
        self._lock = threading.Lock()

    def subscribe(self) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=100)
        with self._lock:
            self._subscribers[q] = asyncio.get_running_loop()
        return q

    def unsubscribe(self, q: asyncio.Queue):
        with self._lock:
            self._subscribers.pop(q, None)

    def publish(self, event_type: str, data: Dict[str, Any]):
        payload = {
            "event": event_type,
            "data": data,
            "timestamp": time.time(),
        }
        def deliver(queue):
            if not queue.full():
                queue.put_nowait(payload)

        with self._lock:
            subscribers = list(self._subscribers.items())
        for queue, loop in subscribers:
            try:
                loop.call_soon_threadsafe(deliver, queue)
            except RuntimeError:
                self.unsubscribe(queue)


sse_manager = SSEEventManager()

# Instrument drop watcher and whisper transcriber hooks to broadcast via SSE
_orig_drop_cb = drop_watcher.handler.on_event_callback


def _instrumented_drop_cb(event_data: Dict[str, Any]):
    if _orig_drop_cb:
        try:
            _orig_drop_cb(event_data)
        except Exception:
            pass
    sse_manager.publish(event_data.get("event", "DROP_EVENT"), event_data)


drop_watcher.handler.on_event_callback = _instrumented_drop_cb

_orig_whisper_hook = whisper_transcriber.on_complete_callback


def _instrumented_whisper_hook(task: WhisperTask):
    if _orig_whisper_hook:
        try:
            _orig_whisper_hook(task)
        except Exception:
            pass
    # Auto-extract 4-part Voice-to-Spec intelligence from completed transcript
    if task.transcript and not task.spec_result:
        try:
            spec = spec_extractor.extract_spec(
                transcript=task.transcript,
                call_id=task.task_id,
                client_name=task.client_name,
                audio_duration=task.duration_seconds,
                audio_path=task.file_path,
                sync_to_graph=True,
                transcript_segments=task.transcript_segments,
                create_action_items=False,
            )
            task.spec_result = spec.model_dump()
        except Exception as e:
            logger.warning(f"Auto voice-to-spec extraction failed for {task.task_id}: {e}")


def _publish_transcription_completed(task: WhisperTask):
    sse_manager.publish(
        "TRANSCRIPTION_COMPLETED",
        {
            "task_id": task.task_id,
            "status": "COMPLETED",
            "sentiment": task.spec_result.get("sentiment") if task.spec_result else "UNKNOWN",
        },
    )


whisper_transcriber.on_complete_callback = _instrumented_whisper_hook
whisper_transcriber.on_persisted_callback = _publish_transcription_completed


# ============================================================
# 1. AMBIENT WATCHER, EVENTS & STATUS (SDD 4.3)
# ============================================================
@router.get("/status")
def get_ingestion_status():
    """Returns the live status of the drop folder watcher, Whisper worker, Markitdown and Kùzu graph."""
    return {
        "status": "online",
        "track": "Track 3: Ingestion & Audio Intelligence",
        "watcher": drop_watcher.get_status(),
        "whisper": whisper_transcriber.get_stats(),
        "graph": kuzu_sync.get_stats(),
        "ingested_docs_count": len(markitdown_parser.ingested_hashes),
    }


@router.get("/events")
def get_recent_events():
    """Returns recent ambient file capture and transcription events for GUI notification badges."""
    return {
        "events": drop_watcher.recent_events[-20:],
        "count": len(drop_watcher.recent_events),
    }


@router.get("/events/stream")
async def stream_ingestion_events(request: Request, limit: Optional[int] = Query(None, description="Optional max events to receive before closing stream")):
    """
    Real-time Server-Sent Events (SSE) stream for ingestion, transcription,
    and institutional memory updates (SDD Section 4.3).
    Supports optional ?limit=N for bounded stream consumption.
    """
    queue = sse_manager.subscribe()
    account = getattr(request.state, "account", None)
    expires = int(account["exp"]) if account else None

    async def event_generator():
        sent_count = 0
        try:
            # Emit initial connection handshake
            init_msg = {
                "event": "CONNECTED",
                "data": {"message": "TARS v2.0.0 Tri-Modal Ingestion SSE Stream Active"},
                "timestamp": time.time(),
            }
            yield f"event: message\ndata: {json.dumps(init_msg)}\n\n"
            sent_count += 1
            if limit is not None and sent_count >= limit:
                return

            session_active = getattr(request.state, "session_active", None)
            while (expires is None or time.time() < expires) and (session_active is None or session_active()):
                try:
                    # Wait for next event or pulse a heartbeat
                    timeout = min(5.0, max(0.0, expires - time.time())) if expires is not None else 5.0
                    msg = await asyncio.wait_for(queue.get(), timeout=timeout)
                    if expires is not None and time.time() >= expires:
                        return
                    yield f"event: {msg.get('event', 'message')}\ndata: {json.dumps(msg)}\n\n"
                    sent_count += 1
                    if limit is not None and sent_count >= limit:
                        return
                except asyncio.TimeoutError:
                    if expires is not None and time.time() >= expires:
                        return
                    heartbeat = {
                        "event": "HEARTBEAT",
                        "data": {"status": "alive"},
                        "timestamp": time.time(),
                    }
                    yield f": heartbeat\ndata: {json.dumps(heartbeat)}\n\n"
                    sent_count += 1
                    if limit is not None and sent_count >= limit:
                        return
        except (asyncio.CancelledError, GeneratorExit):
            pass
        finally:
            sse_manager.unsubscribe(queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "Content-Type": "text/event-stream",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/qos/pause", dependencies=[Depends(require_installation_admin)])
def pause_ingestion_qos():
    """
    QoS Priority 3 yield: Pauses whisper transcription and ambient drop processing
    to protect active query / reasoning SLAs (SDD Patch P-09).
    """
    whisper_transcriber.pause()
    drop_watcher.pause()
    return {
        "status": "PAUSED",
        "qos_tier": "Priority 3 (Yielding)",
        "whisper_paused": whisper_transcriber.is_paused,
        "watcher_paused": drop_watcher.is_paused,
        "message": "Ingestion workers paused under QoS Priority 3 SLA guarantee.",
    }


@router.post("/qos/resume", dependencies=[Depends(require_installation_admin)])
def resume_ingestion_qos():
    """
    QoS Priority 3 resume: Resumes whisper worker and ambient drop monitoring.
    """
    whisper_transcriber.resume()
    drop_watcher.resume()
    return {
        "status": "ACTIVE",
        "qos_tier": "Priority 3 (Active)",
        "whisper_paused": whisper_transcriber.is_paused,
        "watcher_paused": drop_watcher.is_paused,
        "message": "Ingestion workers resumed under QoS Priority 3.",
    }


@router.get("/qos/status")
def get_qos_status():
    """Returns current QoS Priority 3 pause/resume states."""
    return {
        "qos_tier": "Priority 3 (Batch Ingestion)",
        "is_paused": whisper_transcriber.is_paused or drop_watcher.is_paused,
        "whisper_paused": whisper_transcriber.is_paused,
        "watcher_paused": drop_watcher.is_paused,
    }


@router.post("/watcher/start", dependencies=[Depends(require_installation_admin)])
def start_watcher():
    """Starts the ambient drop folder watcher."""
    drop_watcher.start()
    return {"message": "Drop folder watcher started", "status": drop_watcher.get_status()}


@router.post("/watcher/scan", dependencies=[Depends(require_installation_admin)])
def trigger_folder_scan():
    """Triggers an immediate scan over files currently sitting in the drop directory."""
    scanned_count = drop_watcher.scan_existing()
    return {
        "message": f"Drop folder scan complete. {scanned_count} files processed.",
        "status": drop_watcher.get_status(),
    }


# ============================================================
# 2. DOCUMENT INGESTION & EXCEL FLATTENING (Markitdown)
# ============================================================
class DocumentIngestResponse(BaseModel):
    status: str = "INGESTED"
    doc_id: str
    filename: str
    file_hash: str
    department: str
    format: str
    file_size_bytes: int
    page_count: int
    table_count: int
    character_count: int
    preview: str


@router.post("/upload", response_model=DocumentIngestResponse, status_code=status.HTTP_201_CREATED)
@router.post("/ingest/upload", response_model=DocumentIngestResponse, status_code=status.HTTP_200_OK)
@router.post("/documents/upload", response_model=DocumentIngestResponse, status_code=status.HTTP_201_CREATED)
async def upload_document(
    file: UploadFile = File(...),
    department: str = Form("GENERAL"),
    clearance: str = Form("ALL_TEAM"),
):
    """
    Uploads and parses a document (.pdf, .docx, .xlsx, .pptx, .csv, .json, .txt, .md).
    Flattens multi-sheet spreadsheets into semantic Markdown tables.
    Registers document into the Kùzu graph database.
    """
    safe_filename = os.path.basename(file.filename or f"upload_{uuid.uuid4().hex[:6]}.bin")
    ext = os.path.splitext(safe_filename)[1].lower()
    allowed_doc_exts = {
        ".pdf", ".txt", ".md", ".docx", ".doc", ".csv", ".json",
        ".xlsx", ".xls", ".xlsm", ".pptx", ".ppt", ".html", ".htm", ".xml", ".rtf", ".log", ".yaml", ".yml",
    }
    if ext and ext not in allowed_doc_exts:
        raise HTTPException(status_code=400, detail=f"Unsupported document extension '{ext}'.")
    file_path = os.path.join(UPLOAD_DIR, safe_filename)

    if os.path.exists(file_path):
        stem, ext = os.path.splitext(safe_filename)
        safe_filename = f"{stem}-{uuid.uuid4().hex[:8]}{ext}"
        file_path = os.path.join(UPLOAD_DIR, safe_filename)
    await run_in_threadpool(_store_upload, file, file_path, DOCUMENT_UPLOAD_LIMIT)

    try:
        doc_record = markitdown_parser.parse_file(
            file_path=file_path,
            department=department,
            clearance=clearance,
        )
        if doc_record.get("file_hash"):
            drop_watcher.handler.processed_hashes[doc_record["file_hash"]] = {
                "filename": safe_filename,
                "type": "DOCUMENT",
                "status": "INDEXED",
            }

        # Synchronize to Kùzu graph
        kuzu_sync.sync_document(
            doc_id=doc_record["doc_id"],
            title=safe_filename,
            department=department,
            clearance=clearance,
        )

        # Notify via SSE event stream
        sse_manager.publish(
            "DOCUMENT_INGESTED",
            {
                "doc_id": doc_record["doc_id"],
                "filename": safe_filename,
                "table_count": doc_record.get("table_count", 0),
                "chunk_count": doc_record.get("chunk_count", 0),
            },
        )

        # Trigger autonomous strategic radar pulse to incorporate newly ingested document context
        try:
            from apps.api.core.strategic_advisor import strategic_advisor
            strategic_advisor.trigger_autonomous_pulse(reason=f"Document Ingested: {safe_filename}")
        except Exception as pulse_err:
            pass

        preview = doc_record["content"][:400] + ("..." if len(doc_record["content"]) > 400 else "")

        return DocumentIngestResponse(
            doc_id=doc_record["doc_id"],
            filename=doc_record["filename"],
            file_hash=doc_record["file_hash"],
            department=doc_record["department"],
            format=doc_record["format"],
            file_size_bytes=doc_record["file_size_bytes"],
            page_count=doc_record["page_count"],
            table_count=doc_record["table_count"],
            character_count=doc_record["character_count"],
            preview=preview,
        )
    except Exception as e:
        try:
            if os.path.exists(file_path):
                os.unlink(file_path)
        except OSError:
            pass
        raise HTTPException(status_code=500, detail=f"Document parsing failed: {e}")


@router.get("/documents")
def list_ingested_documents(
    company_name: Optional[str] = Query(None),
    x_company_name: CompanyHeader = None,
):
    """Lists all documents processed by Markitdown, queried from persistent SQLite storage.
    Filters out demo documents for fresh non-Aetherflow company accounts.
    """
    active_company = company_name or x_company_name
    is_aetherflow = not active_company or _is_aetherflow_company(active_company)

    docs = []
    try:
        from apps.api.core.db import db
        conn = db.get_connection()
        cursor = conn.cursor()
        if is_aetherflow:
            cursor.execute("SELECT * FROM documents ORDER BY ingested_at DESC, rowid DESC")
        else:
            cursor.execute("SELECT * FROM documents WHERE is_demo = 0 AND doc_id NOT LIKE 'DOC-GEN-%' ORDER BY ingested_at DESC, rowid DESC")
        rows = cursor.fetchall()
        for r in rows:
            docs.append(dict(r))
    except Exception as e:
        logger.warning(f"Failed to query documents from database: {e}")

    # Fall back to or merge in-memory documents
    if not docs:
        if is_aetherflow:
            docs = list(markitdown_parser.ingested_hashes.values())
        else:
            docs = [d for d in markitdown_parser.ingested_hashes.values() if not d.get("is_demo") and not str(d.get("doc_id", "")).startswith("DOC-GEN-")]
    else:
        # Ensure in-memory parser cache also stays warm
        for d in docs:
            fhash = d.get("file_hash")
            if fhash and fhash not in markitdown_parser.ingested_hashes:
                markitdown_parser.ingested_hashes[fhash] = d

    return {
        "documents": docs,
        "total": len(docs),
    }


@router.get("/documents/{filename}/file")
def get_document_file(filename: str):
    """Serves raw document files for the inbuilt PDF/doc viewer."""
    import urllib.parse
    decoded_name = urllib.parse.unquote(filename)
    safe_filename = os.path.basename(decoded_name)
    file_path = os.path.join(UPLOAD_DIR, safe_filename)

    # Fuzzy match if exact file doesn't exist
    if not os.path.exists(file_path):
        candidates = [
            safe_filename,
            safe_filename.replace(" ", "_"),
            safe_filename.replace("_", " "),
        ]
        found = False
        for cand in candidates:
            cand_path = os.path.join(UPLOAD_DIR, cand)
            if os.path.exists(cand_path):
                file_path = cand_path
                safe_filename = cand
                found = True
                break

        if not found and os.path.exists(UPLOAD_DIR):
            # Case insensitive check
            lower_name = safe_filename.lower()
            for existing in os.listdir(UPLOAD_DIR):
                if existing.lower() == lower_name:
                    file_path = os.path.join(UPLOAD_DIR, existing)
                    safe_filename = existing
                    found = True
                    break

        if not found:
            raise HTTPException(status_code=404, detail="Document file not found")

    if not _inside_uploads(file_path):
        raise HTTPException(status_code=404, detail="Document file not found")
    import mimetypes
    guessed, _ = mimetypes.guess_type(safe_filename)
    if safe_filename.lower().endswith(".pdf"):
        media_type = "application/pdf"
    elif safe_filename.lower().endswith((".txt", ".md", ".csv", ".log", ".yaml", ".yml")):
        media_type = "text/plain"
    else:
        media_type = guessed or "application/octet-stream"
    return FileResponse(
        file_path,
        media_type=media_type,
        content_disposition_type="inline",
        filename=safe_filename,
    )


# ============================================================
# 3. AUDIO TRANSCRIPTION & CLIENT CALL STUDIO (SDD 7.1)
# ============================================================
class AudioUploadResponse(BaseModel):
    task_id: str
    filename: str
    status: str
    client_name: str
    message: str


@router.post("/memo", response_model=AudioUploadResponse, status_code=status.HTTP_202_ACCEPTED)
@router.post("/calls/transcribe", response_model=AudioUploadResponse, status_code=status.HTTP_202_ACCEPTED)
@router.post("/calls/upload", response_model=AudioUploadResponse, status_code=status.HTTP_202_ACCEPTED)
async def upload_audio_memo(
    file: UploadFile = File(...),
    client_name: str = Form("Enterprise Client"),
):
    """
    Receives call audio or transcript file (.wav, .mp3, .m4a, .vtt, .srt) and enqueues
    for CPU Faster-Whisper transcription (Patch P-03, 0.00 MB VRAM).
    """
    safe_filename = os.path.basename(file.filename or f"call_{uuid.uuid4().hex[:6]}.wav")
    file_path = os.path.join(UPLOAD_DIR, f"{uuid.uuid4().hex}_{safe_filename}")

    await run_in_threadpool(_store_upload, file, file_path, AUDIO_UPLOAD_LIMIT)

    task_id = whisper_transcriber.enqueue(file_path, client_name=client_name)

    # Broadcast via SSE
    sse_manager.publish(
        "AUDIO_QUEUED",
        {
            "task_id": task_id,
            "filename": safe_filename,
            "client_name": client_name,
        },
    )

    return AudioUploadResponse(
        task_id=task_id,
        filename=safe_filename,
        status="QUEUED",
        client_name=client_name,
        message=f"Audio enqueued for CPU transcription task {task_id}",
    )


@router.post("/calls/extract", response_model=VoiceToSpecResponse)
async def upload_call_audio_direct(
    audio: Optional[UploadFile] = File(None),
    file: Optional[UploadFile] = File(None),
    client_name: str = Form("Enterprise Client"),
):
    """Uploads call audio/transcript and directly returns extracted 4-part Voice-to-Spec payload."""
    upload = audio or file
    if not upload:
        raise HTTPException(status_code=400, detail="No audio file uploaded.")
    
    safe_filename = os.path.basename(upload.filename or f"call_{uuid.uuid4().hex[:6]}.wav")
    file_path = os.path.join(UPLOAD_DIR, f"{uuid.uuid4().hex}_{safe_filename}")
    await run_in_threadpool(_store_upload, upload, file_path, AUDIO_UPLOAD_LIMIT)
        
    ext = os.path.splitext(safe_filename)[1].lower()
    if ext in [".vtt", ".srt", ".txt"]:
        transcript, duration = await run_in_threadpool(whisper_transcriber._parse_transcript_file, file_path)
    else:
        transcript, duration = await run_in_threadpool(whisper_transcriber._transcribe_audio, file_path)
        
    spec = spec_extractor.extract_spec(
        transcript=transcript,
        client_name=client_name,
        audio_duration=duration,
        audio_path=file_path,
        sync_to_graph=True,
        create_action_items=False,
    )
    return spec


@router.get("/calls/{task_id}")
def get_call_task_status(task_id: str):
    """Retrieves transcription progress and auto-extracted 4-part Voice-to-Spec payload."""
    if task_id in _deleted_call_ids or task_id.replace("CALL-", "WSP-") in _deleted_call_ids:
        raise HTTPException(status_code=404, detail=f"Audio task '{task_id}' has been deleted.")
    task = whisper_transcriber.get_task(task_id) or whisper_transcriber.get_task(task_id.replace("CALL-", "WSP-", 1))
    if not task:
        raise HTTPException(status_code=404, detail=f"Audio task '{task_id}' not found.")
    result = task.to_dict()
    result["commitment_reviews"] = action_hub_repo.commitment_reviews(task.task_id)
    return result


class CommitmentReviewRequest(BaseModel):
    decision: Literal["approve", "dismiss"]
    original: str = Field(min_length=1, max_length=4000)
    description: str = Field(default="", max_length=2000)
    owner: str = Field(default="", max_length=160)
    deadline: int | None = Field(default=None, gt=0, le=253402300799999)


@router.post("/calls/{task_id}/commitments/{index}/review")
def review_call_commitment(task_id: str, index: int, review: CommitmentReviewRequest):
    canonical_id = task_id.replace("CALL-", "WSP-", 1) if task_id.startswith("CALL-") else task_id
    task = whisper_transcriber.get_task(canonical_id)
    if not task or canonical_id in _deleted_call_ids or task_id in _deleted_call_ids:
        raise HTTPException(404, "Call not found.")
    commitments = (task.spec_result or {}).get("commitments", [])
    if task.status != "COMPLETED" or not 0 <= index < len(commitments) or commitments[index] != review.original:
        raise HTTPException(409, "This suggestion changed. Reopen the call before reviewing it.")

    item = None
    if review.decision == "approve":
        description = review.description.strip()
        if not description:
            raise HTTPException(422, "Enter a task description.")
        owner = review.owner.strip()
        item = ActionItemDTO(
            id=f"ACT-{uuid.uuid4().hex}", title=f"Commitment: {task.client_name}",
            description=description, owner=owner or "Unassigned", assignee=owner or None,
            deadline=review.deadline, source_type="CLIENT_CALL", source_id=canonical_id,
            source_offset=spec_extractor._commitment_offset(review.original, task.transcript_segments),
        )
    task_id = action_hub_repo.review_commitment(canonical_id, index, item)
    if item and task_id == item.id:
        sse_manager.publish("ACTION_ITEM_MUTATION", {"action": "CREATE", "id": task_id})
    sse_manager.publish("CALL_COMMITMENT_REVIEWED", {"call_id": canonical_id})
    return {"task_id": task_id}


@router.get("/calls")
def list_call_tasks(
    company_name: Optional[str] = Query(None),
    x_company_name: CompanyHeader = None,
):
    """Lists all queued, processing, and completed audio calls.
    Demo calls (Acme Corp, Nexus Labs) are isolated to AetherFlow/Genesis demo accounts.
    """
    active_company = company_name or x_company_name
    is_aetherflow = not active_company or _is_aetherflow_company(active_company)

    tasks = whisper_transcriber.list_tasks()
    task_calls = []
    for t in tasks:
        if t.task_id in _deleted_call_ids or t.task_id.replace("WSP-", "CALL-") in _deleted_call_ids:
            continue
        if t.status == "FAILED":
            continue
        td = t.to_dict()
        spec = t.spec_result or {}
        task_calls.append({
            "call_id": t.task_id,
            "has_audio": os.path.isfile(t.file_path) and not t.file_path.lower().endswith((".txt", ".srt", ".vtt")),
            "client_name": t.client_name,
            "sentiment": spec.get("sentiment", "NEUTRAL"),
            "summary": spec.get("summary", t.transcript[:200] if t.transcript else "Audio processing..."),
            "pain_points": spec.get("pain_points", []),
            "feature_requests": spec.get("feature_requests", []),
            "commitments": spec.get("commitments", []),
            "commitment_reviews": action_hub_repo.commitment_reviews(t.task_id),
            "audio_duration_seconds": t.duration_seconds,
            "recorded_at": time.strftime("%Y-%m-%d %H:%M", time.localtime(t.created_at)),
            "transcript": td["transcript"],
        })

    default_calls = [
        {
            "call_id": "CALL-ACME-01",
            "client_name": "Acme Corp (Enterprise Expansion)",
            "sentiment": "URGENT",
            "audio_duration_seconds": 248.5,
            "recorded_at": "2026-09-24 16:30 IST",
            "summary": "Discovery call with VP of Engineering Johnathan Vance. Acme Corp is evaluating TARS for 45 developers across their distributed infrastructure. They are prepared to sign an $80k annual agreement contingent on on-premise deployment and custom SAML SSO delivered by May 1st.",
            "pain_points": [
                "Current engineering amnesia causes 12 hours/week wasted context-switching between remote teams.",
                "Strict defense contractor NDAs legally forbid sending any internal code or call recordings to cloud AI providers.",
                "Existing Confluence wiki is stale, resulting in repetitive founder interruption."
            ],
            "feature_requests": [
                "Custom SAML 2.0 / Okta enterprise identity provider federation.",
                "Self-contained VPC / air-gapped deployment container.",
                "Custom export webhook triggering internal compliance logging."
            ],
            "commitments": [
                "Deliver technical feasibility assessment for on-prem SAML SSO by Friday.",
                "Provide unredacted benchmark of Tree-sitter AST diff parser latency (<50ms).",
                "Draft enterprise SLA agreement with zero-cloud-egress mathematical guarantee."
            ],
            "transcript": [
                {"speaker": "Alex (Founder, TARS)", "timestamp": "00:15", "seconds": 15, "text": "Thanks for jumping on, John. We understand Acme has strict data sovereignty requirements given your defense and healthcare client portfolio."},
                {"speaker": "John (VP Eng, Acme)", "timestamp": "00:42", "seconds": 42, "text": "Exactly. We cannot allow a single byte of telemetry or code to leave our private VPC. If an AI tool talks to OpenAI or Anthropic, our compliance officer vetoes it instantly."},
                {"speaker": "Alex (Founder, TARS)", "timestamp": "01:18", "seconds": 78, "text": "TARS runs 100% locally on your own silicon with zero egress. Even if you physically disconnect the WAN ethernet cable, all retrieval, AST verification, and Whisper transcription continue unimpeded."},
                {"speaker": "John (VP Eng, Acme)", "timestamp": "01:55", "seconds": 115, "text": "That is exactly what we need. But here is the hard constraint: our infosec mandate requires custom SAML 2.0 SSO connected to our self-hosted Okta instance by May 1st. If you can commit to that, we will sign the $80,000 contract."},
                {"speaker": "Alex (Founder, TARS)", "timestamp": "02:30", "seconds": 150, "text": "Understood. I will run this through our strategic impact simulation to see how reallocating 2 engineers affects our delivery schedule, and get back to you by Friday."},
                {"speaker": "John (VP Eng, Acme)", "timestamp": "03:10", "seconds": 190, "text": "Fair enough. Also please ensure you include the AST diff benchmarks showing under 50ms pre-commit check times."}
            ]
        },
        {
            "call_id": "CALL-NEXUS-02",
            "client_name": "Nexus Labs (Seed FinTech)",
            "sentiment": "POSITIVE",
            "audio_duration_seconds": 182.0,
            "recorded_at": "2026-09-22 11:00 IST",
            "summary": "Follow-up onboarding call with Nexus Labs CTO Sarah Chen. Their 6-person engineering team integrated the TARS pre-commit hook. They reported zero accidental secret leaks and caught two transaction-wrapped Stripe calls before pushing.",
            "pain_points": [
                "Junior developers frequently wrapping network I/O inside SQL transactions.",
                "Founders spending 40% of their workday answering architecture questions."
            ],
            "feature_requests": [
                "Support for custom TypeScript invariant AST queries in .tars/invariants.yaml.",
                "Slack notifications for living MADRs generated on git block."
            ],
            "commitments": [
                "Ship TypeScript AST query rule examples in Workspace 6 documentation.",
                "Provide sample .tars/invariants.yaml configuration for Postgres row-level locks."
            ],
            "transcript": [
                {"speaker": "Sarah (CTO, Nexus)", "timestamp": "00:20", "seconds": 20, "text": "The pre-commit hook caught an INV-017 violation on Wednesday when a new contractor wrapped a Stripe webhook inside a database transaction. Prevented a massive thread pool exhaustion."},
                {"speaker": "Mir (Lead, TARS)", "timestamp": "00:55", "seconds": 55, "text": "That is the exact Shopify outage pattern TARS is engineered to eliminate deterministically."}
            ]
        }
    ]

    active_default_calls = [d for d in default_calls if d["call_id"] not in _deleted_call_ids] if is_aetherflow else []
    if not task_calls:
        task_calls = active_default_calls
    else:
        existing_ids = {c["call_id"] for c in task_calls}
        for d in active_default_calls:
            if d["call_id"] not in existing_ids:
                task_calls.append(d)

    return {
        "calls": task_calls,
        "total": len(task_calls),
    }


@router.get("/calls/{task_id}/audio")
def get_call_audio(task_id: str):
    """Serves the raw audio file for in-browser playback."""
    if task_id in _deleted_call_ids or task_id.replace("CALL-", "WSP-") in _deleted_call_ids:
        raise HTTPException(status_code=404, detail=f"Audio file for task '{task_id}' has been deleted.")

    task = whisper_transcriber.get_task(task_id)
    if not task and task_id.startswith("CALL-"):
        wsp_id = task_id.replace("CALL-", "WSP-", 1)
        task = whisper_transcriber.get_task(wsp_id)

    if not task:
        for t in whisper_transcriber.list_tasks():
            if t.task_id == task_id or t.task_id.replace("WSP-", "CALL-") == task_id:
                task = t
                break

    file_path = None
    if task and task.file_path and os.path.exists(task.file_path):
        file_path = task.file_path
    else:
        direct_cand = os.path.join(UPLOAD_DIR, os.path.basename(task_id))
        if os.path.exists(direct_cand) and os.path.isfile(direct_cand):
            file_path = direct_cand
        else:
            for fname in os.listdir(UPLOAD_DIR):
                if task_id in fname and os.path.isfile(os.path.join(UPLOAD_DIR, fname)):
                    file_path = os.path.join(UPLOAD_DIR, fname)
                    break

    if not file_path or not _inside_uploads(file_path) or Path(file_path).suffix.lower() not in AUDIO_EXTENSIONS:
        raise HTTPException(status_code=404, detail=f"Audio file for task '{task_id}' not found.")

    filename = os.path.basename(file_path)
    lower = filename.lower()
    if lower.endswith(".webm"):
        media_type = "audio/webm"
    elif lower.endswith(".wav"):
        media_type = "audio/wav"
    elif lower.endswith(".mp3"):
        media_type = "audio/mpeg"
    elif lower.endswith(".m4a"):
        media_type = "audio/mp4"
    elif lower.endswith(".ogg"):
        media_type = "audio/ogg"
    else:
        media_type = "application/octet-stream"

    return FileResponse(
        file_path,
        media_type=media_type,
        content_disposition_type="inline",
        filename=filename,
    )


@router.delete("/calls/{call_id}", response_model=CallDeleteResponse)
def delete_call(call_id: str, payload: Optional[CallDeleteRequest] = Body(default=None)):
    """
    Prunes a recorded call recording, removes raw audio from disk,
    detaches call and spec nodes in Kùzu graph, and prunes specified Action Hub tasks.
    """
    from datetime import datetime, timezone
    aliases = {call_id, call_id.replace("CALL-", "WSP-", 1), call_id.replace("WSP-", "CALL-", 1)}
    task = next((whisper_transcriber.get_task(key) for key in aliases if whisper_transcriber.get_task(key)), None)
    if task and task.status in {"QUEUED", "PROCESSING"}:
        raise HTTPException(409, "Wait for this call to finish processing before deleting it.")

    files_unlinked = False

    # Only unlink the exact recording associated with this job.
    if task and task.file_path and os.path.isfile(task.file_path):
        try:
            os.remove(task.file_path)
            files_unlinked = True
        except OSError as exc:
            raise HTTPException(409, "Could not remove the recording. Close the file and retry.") from exc
    whisper_transcriber.forget(aliases)
    _deleted_call_ids.update(aliases)

    # 2. Detach and delete from Kùzu Graph Engine
    graph_res = kuzu_sync.delete_client_call(call_id)
    if task and task.task_id != call_id:
        kuzu_sync.delete_client_call(task.task_id)
    graph_nodes_detached = graph_res.get("detached_count", 1)

    # 3. Prune or update associated Action Hub items
    all_items = action_hub_repo.list_items()
    call_items = [
        item for item in all_items
        if (item.source_id and (
            item.source_id == call_id
            or item.source_id.replace("WSP-", "CALL-") == call_id
            or item.source_id.replace("CALL-", "WSP-") == call_id
        ))
        or (item.id and (item.id.startswith(f"ACT-{call_id}") or item.id.startswith(f"ACT-{call_id.replace('CALL-', 'WSP-')}")))
    ]

    deleted_task_ids = []
    retained_task_ids = []

    if payload and payload.delete_task_ids is not None:
        target_delete_set = set(payload.delete_task_ids)
        for item in call_items:
            if item.id in target_delete_set:
                action_hub_repo.delete(item.id)
                deleted_task_ids.append(item.id)
            else:
                new_offset = f"{item.source_offset or '00:00'} (Audio archived)"
                action_hub_repo.update(item.id, {"source_offset": new_offset})
                retained_task_ids.append(item.id)
    else:
        # Default: retain items and mark source audio archived
        for item in call_items:
            new_offset = f"{item.source_offset or '00:00'} (Audio archived)"
            action_hub_repo.update(item.id, {"source_offset": new_offset})
            retained_task_ids.append(item.id)

    sse_manager.publish("CALL_DELETED", {"call_id": call_id})
    if deleted_task_ids or retained_task_ids:
        sse_manager.publish("ACTION_ITEM_MUTATION", {"action": "CALL_ARCHIVED"})
    return CallDeleteResponse(
        call_id=call_id,
        deleted_at=datetime.now(timezone.utc).isoformat(),
        files_unlinked=files_unlinked,
        graph_nodes_detached=graph_nodes_detached,
        deleted_task_ids=deleted_task_ids,
        retained_task_ids=retained_task_ids,
        status="DELETED"
    )


# ============================================================
# 4. SUB-SECOND VOICE-TO-SPEC EXTRACTION (Patch P-08, P-06)
# ============================================================
class ExtractSpecRequest(BaseModel):
    transcript: str
    client_name: Optional[str] = "Acme Corp"
    call_id: Optional[str] = None
    audio_duration_seconds: Optional[float] = 180.0
    sync_to_graph: Optional[bool] = True


@router.post("/extract-spec", response_model=VoiceToSpecResponse)
@router.post("/spec/extract", response_model=VoiceToSpecResponse)
def extract_spec_endpoint(payload: ExtractSpecRequest):
    """
    Directly extracts the 4-part specification from text transcript using qwen3:1.7b and XML framing.
    Synchronizes ClientCall and ActionItem entities into the Kùzu graph.
    """
    if not payload.transcript.strip():
        raise HTTPException(status_code=400, detail="Transcript text cannot be empty.")

    spec = spec_extractor.extract_spec(
        transcript=payload.transcript,
        call_id=payload.call_id,
        client_name=payload.client_name or "Acme Corp",
        audio_duration=payload.audio_duration_seconds or 180.0,
        sync_to_graph=payload.sync_to_graph if payload.sync_to_graph is not None else True,
        create_action_items=False,
    )
    return spec


# ============================================================
# 5. KÙZU GRAPH INSTITUTIONAL MEMORY & SUPERSEDES TRAVERSAL
# ============================================================
@router.get("/graph/stats")
def get_graph_stats():
    """Returns node and relationship statistics from Kùzu columnar graph database."""
    return kuzu_sync.get_stats()


class SyncDecisionRequest(BaseModel):
    decision_id: str
    title: str
    category: Optional[str] = "ARCHITECTURE"
    status: Optional[str] = "ACTIVE"
    context: Optional[str] = ""
    chosen_option: Optional[str] = ""
    supersedes_id: Optional[str] = None
    supersedes_reason: Optional[str] = None


@router.post("/graph/sync/decision")
def sync_decision_node(req: SyncDecisionRequest):
    """Inserts a decision and optionally forms a temporal [:SUPERSEDES] edge."""
    success = kuzu_sync.sync_decision(
        decision_id=req.decision_id,
        title=req.title,
        category=req.category or "ARCHITECTURE",
        status=req.status or "ACTIVE",
        context=req.context or "",
        chosen_option=req.chosen_option or "",
        supersedes_id=req.supersedes_id,
        supersedes_reason=req.supersedes_reason,
    )
    return {
        "status": "success" if success else "failed",
        "decision_id": req.decision_id,
        "supersedes_id": req.supersedes_id,
    }


@router.get("/graph/superseded/{decision_id}")
def get_superseded_chain(decision_id: str):
    """Traverses temporal [:SUPERSEDES*] chain to trace decision history."""
    chain = kuzu_sync.get_superseded_chain(decision_id)
    return {
        "decision_id": decision_id,
        "superseded_chain": chain,
        "chain_length": len(chain),
    }


class SyncInvariantRequest(BaseModel):
    invariant_id: str
    name: str
    rule: str
    rationale: Optional[str] = ""
    adr_ref: Optional[str] = ""


class SyncCodeEntityRequest(BaseModel):
    entity_id: str
    file_path: str
    symbol_name: str
    entity_type: Optional[str] = "FUNCTION"


class LinkDocDecisionRequest(BaseModel):
    doc_id: str
    decision_id: str


class LinkActionDocRequest(BaseModel):
    item_id: str
    doc_id: str


class LinkInvariantCodeRequest(BaseModel):
    invariant_id: str
    code_entity_id: str


@router.post("/graph/sync/invariant")
def sync_invariant_endpoint(req: SyncInvariantRequest):
    """Registers an architectural invariant rule in the institutional graph."""
    success = kuzu_sync.sync_invariant(
        invariant_id=req.invariant_id,
        name=req.name,
        rule=req.rule,
        rationale=req.rationale or "",
        adr_ref=req.adr_ref or "",
    )
    return {"status": "success" if success else "failed", "invariant_id": req.invariant_id}


@router.post("/graph/sync/code-entity")
def sync_code_entity_endpoint(req: SyncCodeEntityRequest):
    """Registers a code symbol or file in the institutional graph."""
    success = kuzu_sync.sync_code_entity(
        entity_id=req.entity_id,
        file_path=req.file_path,
        symbol_name=req.symbol_name,
        entity_type=req.entity_type or "FUNCTION",
    )
    return {"status": "success" if success else "failed", "entity_id": req.entity_id}


@router.post("/graph/link/document-decision")
def link_document_decision(req: LinkDocDecisionRequest):
    """Forms a [:RELATES_TO] edge from Document to Decision."""
    success = kuzu_sync.link_document_to_decision(req.doc_id, req.decision_id)
    return {
        "status": "success" if success else "failed",
        "relationship": "RELATES_TO",
        "doc_id": req.doc_id,
        "decision_id": req.decision_id,
    }


@router.post("/graph/link/action-document")
def link_action_document(req: LinkActionDocRequest):
    """Forms an [:ASSIGNED_TO] edge from ActionItem to Document."""
    success = kuzu_sync.link_action_to_document(req.item_id, req.doc_id)
    return {
        "status": "success" if success else "failed",
        "relationship": "ASSIGNED_TO",
        "item_id": req.item_id,
        "doc_id": req.doc_id,
    }


@router.post("/graph/link/invariant-code")
def link_invariant_code(req: LinkInvariantCodeRequest):
    """Forms an [:ENFORCES] edge from Invariant to CodeEntity."""
    success = kuzu_sync.link_invariant_to_code(req.invariant_id, req.code_entity_id)
    return {
        "status": "success" if success else "failed",
        "relationship": "ENFORCES",
        "invariant_id": req.invariant_id,
        "code_entity_id": req.code_entity_id,
    }


@router.get("/graph/document/{doc_id}/decisions")
def get_document_decisions_endpoint(doc_id: str):
    """Retrieves all Decision nodes linked to a Document via [:RELATES_TO]."""
    decisions = kuzu_sync.get_document_decisions(doc_id)
    return {"doc_id": doc_id, "decisions": decisions, "count": len(decisions)}


@router.get("/graph/code/{code_entity_id}/invariants")
def get_code_invariants_endpoint(code_entity_id: str):
    """Retrieves all Invariant rules enforcing a CodeEntity via [:ENFORCES]."""
    invariants = kuzu_sync.get_invariants_for_code(code_entity_id)
    return {"code_entity_id": code_entity_id, "invariants": invariants, "count": len(invariants)}


# ============================================================
# 6. UNIFIED ACTION HUB COMPATIBILITY ENDPOINTS (SDD 7.1)
# ============================================================
@router.get("/action-items", response_model=List[ActionItemDTO])
@router.get("/actions/list", response_model=List[ActionItemDTO])
@router.get("/actions", response_model=List[ActionItemDTO])
def list_action_items(
    x_company_name: CompanyHeader = None,
    status: Optional[str] = Query(None, description="Filter by status: OPEN, IN_PROGRESS, DONE"),
    owner: Optional[str] = Query(None, description="Filter by owner"),
    source_type: Optional[str] = Query(None, description="Filter by source: CALL, DECISION, CHAT"),
):
    items = action_hub_repo.list_items(status=status, owner=owner, source_type=source_type)
    if not x_company_name:
        return items
    from apps.api.core.company import company_repo
    company = company_repo.get_profile(company_name=x_company_name) or {}
    prefix = f"ACT-SETUP-{company.get('id')}-"
    return [item for item in items if not item.id.startswith("ACT-SETUP-") or item.id.startswith(prefix)]


@router.post("/action-items", response_model=ActionItemDTO, status_code=status.HTTP_201_CREATED)
@router.post("/actions", response_model=ActionItemDTO, status_code=status.HTTP_201_CREATED)
def create_action_item(item: ActionItemDTO):
    created = action_hub_repo.create(item)
    sse_manager.publish("ACTION_ITEM_MUTATION", {"action": "CREATE", "id": created.id})
    return created


@router.get("/action-items/{item_id}", response_model=ActionItemDTO)
@router.get("/actions/{item_id}", response_model=ActionItemDTO)
def get_action_item(item_id: str):
    item = action_hub_repo.get_by_id(item_id)
    if not item:
        raise HTTPException(status_code=404, detail=f"Action item {item_id} not found.")
    return item


class ExpectedTaskValues(BaseModel):
    owner: Optional[str] = None
    deadline: Optional[int] = None
    status: Optional[str] = None


class UpdateActionItemRequest(BaseModel):
    title: Optional[str] = None
    department: Optional[str] = None
    priority: Optional[str] = None
    assignee: Optional[str] = None
    description: Optional[str] = None
    owner: Optional[str] = None
    deadline: Optional[int] = None
    status: Optional[str] = None
    source_type: Optional[str] = None
    source_id: Optional[str] = None
    source_offset: Optional[str] = None
    reason: Optional[str] = Field(default=None, max_length=500)
    expected: Optional[ExpectedTaskValues] = None


class TaskReviewEntry(BaseModel):
    key: str = Field(min_length=1, max_length=512)
    group: Literal["commitment", "decision", "task"]
    text: str = Field(min_length=1, max_length=12000)


class SaveTaskReviewRequest(BaseModel):
    id: uuid.UUID
    entries: list[TaskReviewEntry] = Field(max_length=5000)


@router.post("/task-reviews")
def save_task_review(review: SaveTaskReviewRequest):
    return action_hub_repo.save_task_review(str(review.id), [entry.model_dump() for entry in review.entries])


@router.get("/task-reviews")
def list_task_reviews(before: int | None = Query(None, gt=0), limit: int = Query(20, ge=1, le=50)):
    return action_hub_repo.list_task_reviews(before, limit)


@router.get("/task-reviews/{review_id}")
def get_task_review(review_id: uuid.UUID):
    review = action_hub_repo.get_task_review(str(review_id))
    if review is None:
        raise HTTPException(status_code=404, detail="Review not found.")
    return review


@router.patch("/action-items/{item_id}", response_model=ActionItemDTO)
@router.patch("/actions/{item_id}", response_model=ActionItemDTO)
def update_action_item(item_id: str, updates: UpdateActionItemRequest, request: Request):
    account = getattr(request.state, "account", None)
    try:
        updated = action_hub_repo.update(item_id, updates.model_dump(exclude_unset=True),
                                         actor=account["email"] if account else None)
    except TaskUpdateConflict as conflict:
        raise HTTPException(status_code=409, detail=conflict.detail) from conflict
    if not updated:
        raise HTTPException(status_code=404, detail=f"Action item {item_id} not found.")
    sse_manager.publish("ACTION_ITEM_MUTATION", {"action": "UPDATE", "id": item_id})
    return updated


@router.get("/actions/{item_id}/activity")
def get_task_activity(item_id: str, before: int | None = Query(None, gt=0)):
    if action_hub_repo.get_by_id(item_id) is None:
        raise HTTPException(status_code=404, detail=f"Action item {item_id} not found.")
    return action_hub_repo.get_task_activity(item_id, before)


@router.delete("/action-items/{item_id}")
@router.delete("/actions/{item_id}")
def delete_action_item(item_id: str):
    deleted = action_hub_repo.delete(item_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Action item {item_id} not found.")
    sse_manager.publish("ACTION_ITEM_MUTATION", {"action": "DELETE", "id": item_id})
    return {"message": f"Action item {item_id} deleted successfully", "id": item_id}
