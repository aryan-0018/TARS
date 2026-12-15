import httpx
import os
import json
import re
import asyncio
from typing import Optional, Dict, Any
from apps.api.core.concurrency import governor, Priority
from apps.api.core.model_router import OLLAMA_URL, is_local_ollama_url, model_router

DEFAULT_TIMEOUT = float(os.getenv("OLLAMA_TIMEOUT", "120.0"))

class OllamaClient:
    def __init__(self, timeout: float = DEFAULT_TIMEOUT):
        self.timeout = httpx.Timeout(timeout, connect=5.0)
        self.router = model_router
        
    async def is_available(self) -> bool:
        if not is_local_ollama_url(OLLAMA_URL):
            return False
        try:
            async with httpx.AsyncClient(timeout=3.0, trust_env=False) as client:
                response = await client.get(f"{OLLAMA_URL.rstrip('/')}/api/tags")
                return response.status_code == 200 and bool(response.json().get("models"))
        except Exception:
            return False

    async def stream_chat(self, prompt: str, system: str, max_tokens: int):
        """Yield answer text as it arrives from a supported local chat model."""
        if not is_local_ollama_url(OLLAMA_URL):
            return
        model = self.router.resolve_model("light")
        if not model.startswith(("qwen3:", "qwen3.5:")):
            result = await self.generate(prompt, max_tokens=max_tokens, system=system)
            if result.get("success"):
                yield result["response"]
            return

        await governor.acquire(Priority.INTERACTIVE)
        pending = ""
        thinking = False
        try:
            async with httpx.AsyncClient(timeout=self.timeout, trust_env=False) as client:
                async with client.stream("POST", f"{OLLAMA_URL.rstrip('/')}/api/generate", json={
                    "model": model, "prompt": prompt, "system": system,
                    "stream": True, "think": False, "keep_alive": "5m",
                    "options": {"num_predict": max_tokens, "temperature": 0.2},
                }) as response:
                    response.raise_for_status()
                    async for line in response.aiter_lines():
                        if not line:
                            continue
                        frame = json.loads(line)
                        if frame.get("error"):
                            raise ValueError("Local generation failed.")
                        pending += frame.get("response", "")
                        boundary = pending.rfind("<")
                        end = boundary if boundary > pending.rfind(">") and not frame.get("done") else len(pending)
                        ready, pending = pending[:end], pending[end:]
                        for part in re.split(r"(</?(?:think|thought)>)", ready, flags=re.IGNORECASE):
                            if re.fullmatch(r"</?(?:think|thought)>", part, flags=re.IGNORECASE):
                                thinking = not part.startswith("</")
                            elif part and not thinking:
                                yield part
                        if frame.get("done"):
                            return
                    raise ValueError("Local generation ended early.")
        finally:
            await governor.release()

    async def generate(self, prompt: str, task_complexity: str = "light", structured_format: Optional[str] = None, priority: int = Priority.INTERACTIVE, max_tokens: Optional[int] = None, system: Optional[str] = None) -> Dict[str, Any]:
        if not is_local_ollama_url(OLLAMA_URL):
            return {"success": False, "error": "OLLAMA_BASE_URL must be a loopback HTTP(S) origin."}

        # Acquire QoS lock based on priority
        await governor.acquire(priority)
        try:
            # Standalone Model Router with fallback cascade (Patch P-08)
            chosen_model = self.router.resolve_model(task_complexity)

            num_predict = max_tokens or (1536 if task_complexity in ("deep", "reasoning", "heavy", "complex") else 512)
            use_reasoning = task_complexity in ("deep", "reasoning", "heavy", "complex") and not structured_format

            payload = {
                "model": chosen_model,
                "prompt": prompt,
                "stream": False,
                "keep_alive": "5m",
                "options": {
                    "num_predict": num_predict,
                    "temperature": 0.2,
                }
            }
            if chosen_model.startswith(("qwen3:", "qwen3.5:")) and not use_reasoning:
                payload["think"] = False
            if system:
                payload["system"] = system
            if structured_format:
                # Ollama's grammar-constrained format="json" breaks reasoning models like qwen3 / r1
                # because it suppresses thinking tokens (<think>), forcing premature termination ({}).
                is_reasoning_model = any(m in chosen_model.lower() for m in ["qwen3", "r1", "deepseek"])
                if not is_reasoning_model:
                    payload["format"] = "json"
                
            # Allow longer timeout for deep reasoning tasks on local machines
            request_timeout = self.timeout
            if task_complexity in ("deep", "reasoning", "heavy", "complex"):
                read_timeout = max(self.timeout.read or 120.0, 180.0)
                request_timeout = httpx.Timeout(read_timeout, connect=5.0)

            async with httpx.AsyncClient(timeout=request_timeout, trust_env=False) as client:
                response = await client.post(f"{OLLAMA_URL.rstrip('/')}/api/generate", json=payload)
                response.raise_for_status()
                result = response.json()
                raw_text = result.get("response", "")
                if not isinstance(raw_text, str) or not raw_text.strip():
                    return {"success": False, "error": "The local model returned no answer.", "model_used": chosen_model}
                
                if structured_format == "json":
                    try:
                        # Clean out thinking blocks and markdown fences if generated by reasoning models (e.g. Qwen3)
                        cleaned_json = re.sub(r"<(thought|think)>[\s\S]*?</\1>", "", raw_text).strip()
                        match = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", cleaned_json)
                        if match:
                            cleaned_json = match.group(1).strip()
                        
                        try:
                            parsed_json = json.loads(cleaned_json)
                        except json.JSONDecodeError:
                            s = cleaned_json.find("{")
                            e = cleaned_json.rfind("}")
                            if s != -1 and e != -1 and e > s:
                                parsed_json = json.loads(cleaned_json[s:e+1])
                            else:
                                s_arr = cleaned_json.find("[")
                                e_arr = cleaned_json.rfind("]")
                                if s_arr != -1 and e_arr != -1 and e_arr > s_arr:
                                    parsed_json = json.loads(cleaned_json[s_arr:e_arr+1])
                                else:
                                    raise
                        return {"success": True, "response": parsed_json, "model_used": chosen_model}
                    except Exception:
                        return {"success": False, "error": "Invalid JSON response", "raw": raw_text, "model_used": chosen_model}
                
                # For free-form text, strip <thought> or <think> tags from clean output if present
                clean_text = re.sub(r"<(thought|think)>[\s\S]*?</\1>", "", raw_text).strip()
                if not clean_text:
                    return {"success": False, "error": "The local model returned no answer.", "model_used": chosen_model}

                return {"success": True, "response": clean_text, "model_used": chosen_model}
        except httpx.HTTPError as e:
            err_detail = str(e) if str(e) else e.__class__.__name__
            return {"success": False, "error": f"Local model unavailable: {err_detail}"}
        except Exception as e:
            return {"success": False, "error": str(e)}
        finally:
            await governor.release()

ollama_client = OllamaClient()
