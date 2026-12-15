# apps/api/ingestion/spec_extractor.py
"""
Track 3: Sub-Second Voice-to-Spec Extractor (Patch P-08 & Patch P-06)
Targets the Frontier Compound SLM cascade (qwen3:1.7b @ 120+ t/s, fallback qwen2.5:1.5b)
to extract 4 structured outputs in <600ms:
1. Executive Summary & Sentiment (POSITIVE, NEUTRAL, NEGATIVE, ESCALATION)
2. Unfiltered Customer Pain Points
3. Requested Features
4. Explicit Verbal Commitments
Enforces XML boundary framing (<untrusted_external_data>) and synchronizes
extracted entities to the embedded Kùzu graph database.
"""
import json
import logging
import re
import time
import uuid
from typing import Dict, Any, List, Optional
import httpx

from apps.api.schemas.contracts import VoiceToSpecResponse, ActionItemDTO
from apps.api.ingestion.xml_framer import xml_framer
from apps.api.ingestion.kuzu_sync import kuzu_sync
from apps.api.core.events.models import Event, EventType
from apps.api.core.events.bus import local_bus
from apps.api.core.model_router import OLLAMA_URL, is_local_ollama_url, model_router
from apps.api.ingestion.action_hub import action_hub_repo

logger = logging.getLogger("tars.ingestion.spec_extractor")

OLLAMA_API_URL = f"{OLLAMA_URL.rstrip('/')}/api/generate"


class VoiceToSpecExtractor:
    """
    Sub-second Voice-to-Spec Extractor utilizing qwen3:1.7b and XML prompt framing.
    """

    def __init__(
        self,
        ollama_url: str = OLLAMA_API_URL,
        primary_model: str = "qwen3:1.7b",
        fallback_model: str = "qwen2.5:1.5b",
    ):
        self.ollama_url = ollama_url
        self.primary_model = primary_model
        self.fallback_model = fallback_model

    def extract_spec(
        self,
        transcript: str,
        call_id: Optional[str] = None,
        client_name: str = "Enterprise Client",
        audio_duration: float = 180.0,
        audio_path: str = "",
        sync_to_graph: bool = True,
        transcript_segments: Optional[List[Dict[str, Any]]] = None,
        create_action_items: bool = True,
    ) -> VoiceToSpecResponse:
        """
        Extracts structured 4-part spec from transcript and synchronizes to Kùzu graph.
        """
        start_time = time.perf_counter()
        call_id = call_id or f"CALL-{uuid.uuid4().hex[:8].upper()}"

        # 1. Attempt extraction via Local SLM (Ollama)
        spec_dict = self._extract_with_slm(transcript, client_name)

        if not spec_dict:
            spec_dict = self._extract_with_heuristics(transcript, client_name)
        elif not spec_dict["commitments"]:
            spec_dict["commitments"] = self._extract_with_heuristics(transcript, client_name)["commitments"]

        elapsed_ms = (time.perf_counter() - start_time) * 1000
        logger.info(f"Voice-to-Spec extraction for {call_id} completed in {elapsed_ms:.1f}ms")

        def _to_str_list(val: Any) -> List[str]:
            if not val:
                return []
            if isinstance(val, str):
                return [val]
            if isinstance(val, list):
                res = []
                for item in val:
                    if isinstance(item, str):
                        res.append(item)
                    elif isinstance(item, dict):
                        text = item.get("text") or item.get("description") or item.get("commitment") or item.get("detail") or " - ".join(str(v) for v in item.values())
                        res.append(str(text))
                    else:
                        res.append(str(item))
                return res
            return [str(val)]

        # 3. Assemble contract-frozen response
        response = VoiceToSpecResponse(
            call_id=call_id,
            client_name=client_name,
            sentiment=str(spec_dict.get("sentiment", "NEUTRAL")).upper(),
            summary=str(spec_dict.get("summary", "Call summary pending.")),
            pain_points=_to_str_list(spec_dict.get("pain_points")),
            feature_requests=_to_str_list(spec_dict.get("feature_requests")),
            commitments=_to_str_list(spec_dict.get("commitments")),
            audio_duration_seconds=audio_duration,
        )

        # 4. Sync entities into Kùzu Graph Engine (.tars/graph.kuzu)
        if sync_to_graph:
            try:
                kuzu_sync.sync_client_call(
                    call_id=call_id,
                    client_name=client_name,
                    sentiment=response.sentiment,
                    audio_path=audio_path or f"vault/audio/{call_id}.wav",
                    transcript_summary=response.summary,
                    date=int(time.time()),
                )

                # Link commitments as ActionItems in the graph and Action Hub SQLite
                for idx, commitment in enumerate(response.commitments if create_action_items else []):
                    action_id = f"ACT-{call_id}-{idx + 1}"
                    offset = self._commitment_offset(commitment, transcript_segments or [])
                    kuzu_sync.sync_action_item(
                        item_id=action_id,
                        description=commitment,
                        owner="Sales / Product Lead",
                        status="OPEN",
                        source_type="CLIENT_CALL",
                        source_id=call_id,
                        timestamp_offset=offset,
                    )

                    action_item = ActionItemDTO(
                        id=action_id,
                        title=f"Commitment: {response.client_name}",
                        description=commitment,
                        owner="Sales / Product Lead",
                        department="Product",
                        priority="HIGH",
                        status="OPEN",
                        source_type="CLIENT_CALL",
                        source_id=call_id,
                        source_offset=offset,
                    )
                    action_hub_repo.create(action_item)

                    # Broadcast SSE notification via properly structured Event model
                    local_bus.publish(
                        Event(
                            event_id=f"EVT-{uuid.uuid4().hex[:8].upper()}",
                            event_type=EventType.ACTION_ITEM_CREATED,
                            source="spec_extractor",
                            timestamp=int(time.time()),
                            payload={"call_id": call_id, "commitment": commitment, "item_id": action_item.id}
                        )
                    )
            except Exception as graph_err:
                logger.warning(f"Error syncing call {call_id} to Kùzu graph / action hub: {graph_err}")

        return response

    @staticmethod
    def _transcript_words(text: str) -> str:
        return " ".join(re.findall(r"[^\W_]+", text.casefold()))

    @classmethod
    def _commitment_offset(cls, commitment: str, segments: List[Dict[str, Any]]) -> str:
        phrase = cls._transcript_words(commitment)
        if len(phrase.split()) < 3:
            return ""
        matches = [
            segment["timestamp"] for segment in segments
            if segment.get("timestamp") and f" {phrase} " in f" {cls._transcript_words(segment.get('text', ''))} "
        ]
        return matches[0] if len(matches) == 1 else ""

    def _extract_with_slm(self, transcript: str, client_name: str) -> Optional[Dict[str, Any]]:
        """
        Dispatches extraction to qwen3:1.7b using XML prompt framing (Patch P-06 & P-08).
        """
        base, separator, tail = self.ollama_url.rstrip("/").rpartition("/api/generate")
        if not separator or tail or not is_local_ollama_url(base):
            return None
        system_instruction = (
            f"You are the TARS Voice-to-Spec Ingestion Specialist. Analyze customer transcripts for {client_name}.\n"
            "Return STRICTLY valid JSON with these exact keys:\n"
            "- sentiment: 'POSITIVE', 'NEUTRAL', 'NEGATIVE', or 'ESCALATION'\n"
            "- summary: A concise 2-sentence executive summary of the meeting\n"
            "- pain_points: Array of customer friction points and complaints\n"
            "- feature_requests: Array of explicit feature requests or technical demands\n"
            "- commitments: Array of explicit promises or deadlines given by our team to the client"
            "\nUse short exact quotes from the transcript in each array. Use an empty array when there is no evidence."
        )

        # Apply Patch P-06 XML Boundary Framing
        prompt = xml_framer.build_safe_prompt(
            system_instruction=system_instruction,
            untrusted_payload=transcript,
            task_directive="Extract the 4 structured outputs in JSON format now:",
            source="client_call_audio_transcript",
        )

        # Quick probe to see if local Ollama port is open
        try:
            with httpx.Client(timeout=1.5, trust_env=False) as client:
                probe = client.get(f"{base}/api/tags")
                if probe.status_code not in (200, 404):
                    return None
                installed = {item["name"] for item in probe.json().get("models", []) if item.get("name")}
        except Exception:
            return None

        candidates = [self.primary_model, model_router.resolve_model("light"), self.fallback_model, "qwen2.5:8b", "llama3.2:1b"]
        models_to_try = [name for name in dict.fromkeys(candidates) if name in installed]

        for model_name in models_to_try:
            try:
                payload = {
                    "model": model_name,
                    "prompt": prompt,
                    "stream": False,
                    "options": {"temperature": 0.1, "num_predict": 512},
                }
                if model_name.startswith(("qwen3:", "qwen3.5:")):
                    payload["think"] = False
                else:
                    payload["format"] = "json"
                with httpx.Client(timeout=httpx.Timeout(65.0, connect=1.5), trust_env=False) as client:
                    res = client.post(self.ollama_url, json=payload)
                    res.raise_for_status()
                    raw_json = res.json().get("response", "").strip()
                    fence = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", raw_json, re.DOTALL)
                    result = json.loads(fence[1] if fence else raw_json)
                    if isinstance(result, dict) and isinstance(result.get("summary"), str) and result["summary"].strip():
                        if all(isinstance(result.get(key), list) for key in ("pain_points", "feature_requests", "commitments")):
                            source_words = f" {self._transcript_words(transcript)} "
                            result["commitments"] = [
                                quote for quote in result["commitments"]
                                if isinstance(quote, str) and len(quote.split()) >= 3
                                and f" {self._transcript_words(quote)} " in source_words
                            ]
                            return result
            except Exception as e:
                logger.debug(f"Ollama inference with model '{model_name}' skipped: {e}")

        return None

    def _extract_with_heuristics(self, transcript: str, client_name: str) -> Dict[str, Any]:
        """
        Deterministic, offline heuristic extractor.
        Guarantees sub-50ms execution in complete air-gap mode (E_net = 0.00 KB).
        """
        lines = [line.strip() for line in re.split(r"[.\n]+", transcript) if line.strip()]

        pain_points: List[str] = []
        feature_requests: List[str] = []
        commitments: List[str] = []

        pain_keywords = ["issue", "problem", "broken", "slow", "friction", "pain", "hard", "bug", "crash", "blocker", "drop-off"]
        feature_keywords = r"\b(?:need|want|requires?|requested?|can you|could you|please add)\b"
        commitment_keywords = r"\b(?:we will|i will|we'll|i'll|promise[ds]?|committed|will be ready|will deliver|will ship|guarantee[ds]?)\b"

        for line in lines:
            line_lower = line.lower()
            if any(k in line_lower for k in pain_keywords):
                pain_points.append(line)
            if re.search(feature_keywords, line_lower):
                feature_requests.append(line)
            if re.search(commitment_keywords, line_lower):
                commitments.append(line)

        # Determine sentiment
        sentiment = "NEUTRAL"
        if len(pain_points) > 2 or any(k in transcript.lower() for k in ["unacceptable", "furious", "cancel", "escalate"]):
            sentiment = "ESCALATION" if "escalate" in transcript.lower() else "NEGATIVE"
        summary = " ".join(transcript.split())
        if len(summary) > 400:
            summary = summary[:400].rsplit(" ", 1)[0] + "…"

        return {
            "sentiment": sentiment,
            "summary": summary or "No transcript available.",
            "pain_points": pain_points[:5],
            "feature_requests": feature_requests[:5],
            "commitments": commitments[:5],
        }


# Global singleton instance
spec_extractor = VoiceToSpecExtractor()
