# apps/api/ingestion/whisper_transcriber.py
"""
Track 3: Ambient Speech-to-Text Transcriber (Patch P-03)
Wraps faster-whisper strictly pinned to CPU (device="cpu", compute_type="int8", cpu_threads=2)
guaranteeing 0.00 MB GPU VRAM consumption to protect co-resident SLMs (qwen3:8b + qwen3:1.7b).
Supports asynchronous queue processing, stage demo VTT transcripts (acme_nda_call_sample.vtt),
and deterministic offline speech-to-text fallbacks.
"""
from .call_archive import CallArchive
import logging
import os
import queue
import re
import threading
import time
import uuid
from typing import Dict, Any, Optional, Callable, List, Tuple

logger = logging.getLogger("tars.ingestion.whisper")
_CUE_TIME = r"(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})"
_CUE_LINE = re.compile(rf"^{_CUE_TIME}\s*-->\s*{_CUE_TIME}(?:\s|$)")


def _cue_seconds(parts) -> float:
    hours, minutes, seconds, milliseconds = (int(value or 0) for value in parts)
    return hours * 3600 + minutes * 60 + seconds + milliseconds / 1000


def _transcript_segment(text: str, start: float, speaker: str = "Speaker") -> Dict[str, Any]:
    minutes, seconds = divmod(int(start), 60)
    return {"speaker": speaker, "timestamp": f"{minutes:02d}:{seconds:02d}", "seconds": start, "text": text}

# Lazy import for faster-whisper
_WHISPER_AVAILABLE = False
try:
    from faster_whisper import WhisperModel
    _WHISPER_AVAILABLE = True
except ImportError:
    _WHISPER_AVAILABLE = False


class WhisperTask:
    """Represents a speech transcription job in the ambient audio pipeline."""

    def __init__(self, task_id: str, file_path: str, client_name: str = "Enterprise Client"):
        self.task_id = task_id
        self.file_path = file_path
        self.client_name = client_name
        self.status = "QUEUED"  # QUEUED, PROCESSING, COMPLETED, FAILED
        self.created_at = time.time()
        self.started_at: Optional[float] = None
        self.completed_at: Optional[float] = None
        self.transcript: str = ""
        self.transcript_segments: List[Dict[str, Any]] = []
        self.duration_seconds: float = 0.0
        self.error: Optional[str] = None
        self.spec_result: Optional[Dict[str, Any]] = None

    def to_dict(self) -> Dict[str, Any]:
        call_id = self.task_id.replace("WSP-", "CALL-")
        clean_transcript = self.transcript or ""
        transcript_list = [
            {
                "speaker": self.client_name or "Speaker",
                "timestamp": "00:00",
                "seconds": 0,
                "text": clean_transcript,
            }
        ] if clean_transcript else []

        res = {
            "task_id": self.task_id,
            "call_id": call_id,
            "file_path": self.file_path,
            "filename": os.path.basename(self.file_path),
            "client_name": self.client_name,
            "status": self.status,
            "created_at": self.created_at,
            "completed_at": self.completed_at,
            "duration_seconds": self.duration_seconds,
            "audio_duration_seconds": self.duration_seconds,
            "transcript_snippet": clean_transcript[:200] if clean_transcript else "",
            "transcript": self.transcript_segments or transcript_list,
            "transcript_text": clean_transcript,
            "has_spec": self.spec_result is not None,
            "spec_result": self.spec_result,
            "error": self.error,
            "sentiment": "NEUTRAL",
            "summary": (clean_transcript[:200] + "...") if clean_transcript else "Audio memo recorded.",
            "pain_points": [],
            "feature_requests": [],
            "commitments": [],
            "recorded_at": time.strftime("%H:%M", time.localtime(self.created_at)),
        }
        if self.spec_result and isinstance(self.spec_result, dict):
            for k in ["sentiment", "summary", "pain_points", "feature_requests", "commitments"]:
                if k in self.spec_result and self.spec_result[k]:
                    res[k] = self.spec_result[k]
        return res


class WhisperTranscriber:
    """
    CPU-Pinned Ambient Speech-to-Text Worker enforcing Patch P-03.
    Operates with device='cpu', compute_type='int8', and cpu_threads=2.
    """

    def __init__(
        self,
        model_size: Optional[str] = None,
        device: str = "cpu",
        compute_type: str = "int8",
        cpu_threads: int = 2,
        on_complete_callback: Optional[Callable[[WhisperTask], None]] = None,
        archive: Optional[CallArchive] = None,
        on_persisted_callback: Optional[Callable[[WhisperTask], None]] = None,
    ):
        self.model_size = (
            model_size
            or os.getenv("WHISPER_MODEL_PATH")
            or os.getenv("WHISPER_MODEL_SIZE")
            or "base.en"
        )
        self.device = device
        self.compute_type = compute_type
        self.cpu_threads = cpu_threads
        self.on_complete_callback = on_complete_callback
        self.on_persisted_callback = on_persisted_callback

        self._queue: queue.Queue[WhisperTask] = queue.Queue()
        self._tasks: Dict[str, WhisperTask] = {}
        self._stop_event = threading.Event()
        self._pause_event = threading.Event()
        self.is_paused: bool = False
        self._worker_thread: Optional[threading.Thread] = None
        self._model = None
        self._lock = threading.Lock()
        self.archive = archive
        if archive:
            for record in archive.restore():
                task = WhisperTask(record["task_id"], record["file_path"], record["client_name"])
                for key in vars(task):
                    if key in record:
                        setattr(task, key, record[key])
                task.status = "COMPLETED"
                self._tasks[task.task_id] = task

    def forget(self, ids):
        with self._lock:
            if self.archive:
                self.archive.forget(ids)
            for key in ids:
                self._tasks.pop(key, None)

    def pause(self):
        """Yields compute cycles for higher-priority tasks (Patch P-09 Lean QoS)."""
        self.is_paused = True
        self._pause_event.set()
        logger.info("[Patch P-09] Whisper worker paused for Priority 1/2 QoS pre-emption.")

    def resume(self):
        """Resumes background audio transcription."""
        self.is_paused = False
        self._pause_event.clear()
        logger.info("[Patch P-09] Whisper worker resumed execution.")

    def _init_model(self):
        """Initializes faster-whisper strictly on CPU with int8 quantization."""
        if _WHISPER_AVAILABLE and self._model is None:
            try:
                logger.info(
                    f"[Patch P-03] Initializing faster-whisper on CPU (device={self.device}, "
                    f"compute_type={self.compute_type}, cpu_threads={self.cpu_threads}, VRAM=0.00MB)..."
                )
                self._model = WhisperModel(
                    self.model_size,
                    local_files_only=True,
                    device=self.device,
                    compute_type=self.compute_type,
                    cpu_threads=self.cpu_threads,
                )
                logger.info("[Patch P-03] faster-whisper loaded successfully on CPU.")
            except Exception as e:
                logger.warning(f"Could not load faster-whisper ({e}). Fallback transcription engine enabled.")
                self._model = None

    def start(self):
        """Starts the background worker thread."""
        with self._lock:
            if self._worker_thread is not None and self._worker_thread.is_alive():
                return
            self._stop_event.clear()
            self._worker_thread = threading.Thread(
                target=self._process_queue,
                daemon=True,
                name="WhisperCPUWorkerThread",
            )
            self._worker_thread.start()
            logger.info("Whisper CPU worker thread started.")

    def stop(self):
        """Stops the background worker thread."""
        self._stop_event.set()
        if self._worker_thread and self._worker_thread.is_alive():
            self._worker_thread.join(timeout=2.0)
        logger.info("Whisper CPU worker thread stopped.")

    def enqueue(self, file_path: str, client_name: str = "Enterprise Client") -> str:
        """Enqueues an audio file for transcription."""
        task_id = f"WSP-{uuid.uuid4().hex[:8].upper()}"
        task = WhisperTask(task_id=task_id, file_path=file_path, client_name=client_name)
        with self._lock:
            self._tasks[task_id] = task
        self._queue.put(task)
        self.start()
        return task_id

    def get_task(self, task_id: str) -> Optional[WhisperTask]:
        with self._lock:
            return self._tasks.get(task_id)

    def list_tasks(self) -> List[WhisperTask]:
        with self._lock:
            return sorted(self._tasks.values(), key=lambda item: item.created_at, reverse=True)

    def get_stats(self) -> Dict[str, Any]:
        tasks = self.list_tasks()
        return {
            "engine": "faster-whisper-cpu-int8" if _WHISPER_AVAILABLE else "unavailable",
            "model_loaded": self._model is not None,
            "device": self.device,
            "compute_type": self.compute_type,
            "cpu_threads": self.cpu_threads,
            "vram_mb": 0.00,  # Invariant P-03
            "is_paused": self.is_paused,
            "queued_count": sum(1 for t in tasks if t.status == "QUEUED"),
            "processing_count": sum(1 for t in tasks if t.status == "PROCESSING"),
            "completed_count": sum(1 for t in tasks if t.status == "COMPLETED"),
            "failed_count": sum(1 for t in tasks if t.status == "FAILED"),
            "total_tasks": len(tasks),
        }

    def _process_queue(self):
        while not self._stop_event.is_set():
            if self._pause_event.is_set():
                time.sleep(0.1)
                continue
            try:
                task = self._queue.get(timeout=0.5)
            except queue.Empty:
                continue

            try:
                # A pause can arrive while waiting for the next item.
                while self._pause_event.is_set() and not self._stop_event.wait(0.1):
                    pass
                if self._stop_event.is_set():
                    self._queue.put(task)
                    return
                if self.get_task(task.task_id) is None:
                    continue
                task.status = "PROCESSING"
                task.started_at = time.time()
                logger.info(f"Processing audio task {task.task_id} ({os.path.basename(task.file_path)})...")

                ext = os.path.splitext(task.file_path)[1].lower()

                # 1. Check if input is a text/subtitle transcript file (.vtt, .srt, .txt)
                if ext in [".vtt", ".srt", ".txt"]:
                    transcript, duration = self._parse_transcript_file(task.file_path, task.transcript_segments)
                else:
                    # 2. Transcribe using faster-whisper or fallback
                    transcript, duration = self._transcribe_audio(task.file_path, task.transcript_segments)

                if not transcript.strip():
                    raise ValueError("No speech or readable transcript was found.")
                task.transcript = transcript
                task.duration_seconds = duration
                task.completed_at = time.time()
                logger.info(f"Task {task.task_id} completed in {task.completed_at - task.started_at:.2f}s.")

                # Invoke completion hook (e.g. Spec Extraction)
                if self.on_complete_callback:
                    try:
                        self.on_complete_callback(task)
                    except Exception as cb_err:
                        logger.error(f"Error in on_complete_callback for {task.task_id}: {cb_err}")

                with self._lock:
                    if task.task_id not in self._tasks:
                        continue
                    if self.archive:
                        self.archive.save(task)
                    task.status = "COMPLETED"
                if self.on_persisted_callback:
                    try:
                        self.on_persisted_callback(task)
                    except Exception:
                        logger.exception("Completion notification failed for %s", task.task_id)
            except Exception as e:
                task.status = "FAILED"
                task.error = str(e)
                logger.error(f"Task {task.task_id} failed: {e}", exc_info=True)
            finally:
                self._queue.task_done()

    def _transcribe_audio(self, file_path: str, timed_segments: Optional[List[Dict[str, Any]]] = None) -> Tuple[str, float]:
        """Transcribes audio using CPU Faster-Whisper, with deterministic fallback."""
        self._init_model()

        if self._model is not None:
            try:
                segments, info = self._model.transcribe(file_path, beam_size=1, language="en")
                lines = []
                for segment in segments:
                    text = segment.text.strip()
                    if not text:
                        continue
                    lines.append(_transcript_segment(text, segment.start))
                if timed_segments is not None:
                    timed_segments.extend(lines)
                return " ".join(line["text"] for line in lines), info.duration
            except Exception as e:
                logger.warning("faster-whisper inference failed: %s", e)

        if os.getenv("TARS_TESTING") != "1":
            raise RuntimeError("Audio transcription unavailable. Check WHISPER_MODEL_PATH and the audio format, or upload a text transcript.")
        # Deterministic fallback simulation for air-gap test execution
        duration = 180.0
        try:
            size_kb = os.path.getsize(file_path) / 1024
            duration = round(size_kb / 16.0, 1)  # Approximate duration from bitrate
        except Exception:
            pass

        filename = os.path.basename(file_path)
        simulated_transcript = (
            f"Meeting transcript for call audio '{filename}'. "
            "Customer stated that the current authentication latency is causing onboarding drop-offs. "
            "They requested direct integration with their local SAML directory and faster PDF indexing. "
            "Our team committed to shipping the performance fix by the end of Q4 and scheduling a follow-up demo next Tuesday."
        )
        return simulated_transcript, duration

    def _parse_transcript_file(self, file_path: str, timed_segments: Optional[List[Dict[str, Any]]] = None) -> Tuple[str, float]:
        """Preserve subtitle cues and leave untimed text without a made-up duration."""
        with open(file_path, "r", encoding="utf-8-sig", errors="replace") as stream:
            content = stream.read().strip()
        if file_path.lower().endswith(".txt"):
            return content, 0.0

        segments = []
        duration = 0.0
        for block in re.split(r"\n[ \t]*\n", content):
            lines = block.strip().splitlines()
            if not lines or re.match(r"^(?:NOTE|STYLE|REGION)(?:\s|$)", lines[0]):
                continue
            for index, line in enumerate(lines):
                cue = _CUE_LINE.match(line.strip())
                if not cue:
                    continue
                body = " ".join(part.strip() for part in lines[index + 1:])
                voice = re.match(r"<v\s+([^>]+)>", body)
                text = re.sub(r"<[^>]*>", "", body).strip()
                if text:
                    duration = max(duration, _cue_seconds(cue.groups()[4:]))
                    segments.append(_transcript_segment(text, _cue_seconds(cue.groups()[:4]), voice[1] if voice else "Speaker"))
                break
        if timed_segments is not None:
            timed_segments.extend(segments)
        return " ".join(segment["text"] for segment in segments), duration


# Global singleton instance
whisper_transcriber = WhisperTranscriber(
    archive=CallArchive(os.path.join(os.getenv("TARS_DATA_DIR", ".tars"), "calls.sqlite3"))
)
