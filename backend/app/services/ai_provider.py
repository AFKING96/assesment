import asyncio
import json
import logging
import re
from abc import ABC, abstractmethod
from typing import Any, Dict, List, Literal, Optional

import httpx
from pydantic import BaseModel, Field, ValidationError

from app.config import get_settings
from app.schemas import DimensionScore, SpeakingEvaluationResult

logger = logging.getLogger("assessment.ai_provider")


class _LLMRubricPayload(BaseModel):
    fluency: DimensionScore
    grammar: DimensionScore
    vocabulary: DimensionScore
    coherence: DimensionScore
    relevance: DimensionScore
    strengths: List[str] = Field(default_factory=list)
    weaknesses: List[str] = Field(default_factory=list)
    grammar_examples: List[str] = Field(default_factory=list)
    vocabulary_recommendations: List[str] = Field(default_factory=list)
    fluency_recommendations: List[str] = Field(default_factory=list)


def _build_rubric_prompt(
    question_prompt: str,
    part: str,
    transcript: str,
    acoustic_metrics: Dict[str, Any],
) -> str:
    return f"""You are a strict, evidence-based English assessment evaluator.
Evaluate the candidate's spoken response using BOTH the transcript AND the measured acoustic metrics.
Do NOT invent praise, grammar errors, or vocabulary claims unsupported by the transcript or acoustic metrics.
Never assume the candidate used words absent from the transcript, and do not treat possible speech-to-text errors as definite speaking mistakes.
Distinguish concise, relevant answers from incomplete or off-topic answers.
If the transcript is too short (under 10 words) or off-topic, score accordingly or set confidence to "insufficient_evidence" with score null.

Assessment Part: {part}
Question Prompt: {question_prompt}

Measured Acoustic Metrics:
- Duration: {acoustic_metrics.get("duration_seconds", 0)} seconds
- Speaking Pace: {acoustic_metrics.get("words_per_minute", 0)} WPM (articulation: {acoustic_metrics.get("articulation_rate_wpm", 0)} WPM)
- Pauses (>=0.25s): {acoustic_metrics.get("pause_count", 0)} (total {acoustic_metrics.get("total_pause_seconds", 0)}s)
- Hesitations/Fillers: {acoustic_metrics.get("hesitation_count", 0)}
- Speech Clarity (acoustic + ASR): {acoustic_metrics.get("speech_clarity_score", 0)} / 10
- Rhythm Consistency: {acoustic_metrics.get("rhythm_consistency_score", 0)} / 10

Candidate Transcript:
\"\"\"{transcript}\"\"\"

Scoring Rubric (0.0 to 10.0 per dimension):
- fluency: continuity, pauses, hesitation, pace, ability to complete ideas (use acoustic metrics + transcript).
- grammar: sentence structure, verb tense, subject-verb agreement, word order, accuracy, complexity.
- vocabulary: word choice, range, precision, appropriateness, repetition.
- coherence: logical organization, transitions, clarity, consistent topic.
- relevance: directly answers the question prompt with relevant supporting details.

Return ONLY valid JSON matching this exact schema:
{{
  "fluency": {{"score": 0.0, "confidence": "high|medium|low|insufficient_evidence", "evidence": ["..."], "notes": "..."}},
  "grammar": {{"score": 0.0, "confidence": "high|medium|low|insufficient_evidence", "evidence": ["..."], "notes": "..."}},
  "vocabulary": {{"score": 0.0, "confidence": "high|medium|low|insufficient_evidence", "evidence": ["..."], "notes": "..."}},
  "coherence": {{"score": 0.0, "confidence": "high|medium|low|insufficient_evidence", "evidence": ["..."], "notes": "..."}},
  "relevance": {{"score": 0.0, "confidence": "high|medium|low|insufficient_evidence", "evidence": ["..."], "notes": "..."}},
  "strengths": ["specific strength with example from transcript"],
  "weaknesses": ["specific weakness with example from transcript"],
  "grammar_examples": ["quote -> suggested correction"],
  "vocabulary_recommendations": ["word/phrase upgrade suggestion"],
  "fluency_recommendations": ["actionable pacing/pause suggestion"]
}}"""


def _extract_json_text(raw: str) -> str:
    cleaned = re.sub(r"<think>.*?</think>", "", raw, flags=re.DOTALL).strip()
    fence = re.search(r"```(?:json)?\s*(\{.*\})\s*```", cleaned, flags=re.DOTALL)
    if fence:
        return fence.group(1)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end != -1 and end > start:
        return cleaned[start : end + 1]
    return cleaned


def _compute_part_score(payload: _LLMRubricPayload) -> Optional[float]:
    dims = [
        payload.fluency.score,
        payload.grammar.score,
        payload.vocabulary.score,
        payload.coherence.score,
        payload.relevance.score,
    ]
    valid = [d for d in dims if d is not None]
    if len(valid) < 3:
        return None
    return round(sum(valid) / len(valid), 2)


def _insufficient_result(
    request_id: str,
    question_id: str,
    part: Literal["open_response", "challenge"],
    transcript: str,
    acoustic_metrics: Dict[str, Any],
    ai_status: Literal["completed", "unavailable", "error"],
    detail: str,
) -> SpeakingEvaluationResult:
    empty_dim = DimensionScore(
        score=None,
        confidence="insufficient_evidence",
        evidence=[],
        notes=detail,
    )
    return SpeakingEvaluationResult(
        request_id=request_id,
        question_id=question_id,
        part=part,
        transcript=transcript,
        duration_seconds=float(acoustic_metrics.get("duration_seconds", 0.0)),
        fluency=empty_dim,
        grammar=empty_dim,
        vocabulary=empty_dim,
        coherence=empty_dim,
        relevance=empty_dim,
        part_score=None,
        strengths=[],
        weaknesses=[],
        grammar_examples=[],
        vocabulary_recommendations=[],
        fluency_recommendations=[],
        ai_status=ai_status,
        ai_detail=detail,
        acoustic_metrics=acoustic_metrics,
    )


class AIProvider(ABC):
    @abstractmethod
    async def check_status(self) -> Dict[str, Any]:
        pass

    @abstractmethod
    async def evaluate_speaking(
        self,
        request_id: str,
        question_id: str,
        question_prompt: str,
        part: Literal["open_response", "challenge"],
        transcript: str,
        acoustic_metrics: Dict[str, Any],
    ) -> SpeakingEvaluationResult:
        pass


class LocalOllamaProvider(AIProvider):
    async def check_status(self) -> Dict[str, Any]:
        settings = get_settings()
        base_url = settings.ollama_base_url.rstrip("/").replace("://localhost", "://127.0.0.1")
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(1.5, connect=1.0)) as client:
                resp = await client.get(f"{base_url}/api/tags")
                if resp.status_code != 200:
                    return {
                        "available": False,
                        "loaded": False,
                        "name": settings.ollama_model,
                        "device": "local-ollama",
                        "detail": f"Ollama returned HTTP {resp.status_code}",
                    }
                data = resp.json()
                models = [m.get("name", "") for m in data.get("models", [])]
                base_name = settings.ollama_model.split(":")[0]
                matched = any(m == settings.ollama_model or m.startswith(base_name) for m in models)
                if not matched:
                    return {
                        "available": False,
                        "loaded": False,
                        "name": settings.ollama_model,
                        "device": "local-ollama",
                        "detail": f"Ollama is running, but model '{settings.ollama_model}' is not pulled. Run: ollama pull {settings.ollama_model}",
                    }
                return {
                    "available": True,
                    "loaded": True,
                    "name": settings.ollama_model,
                    "device": "local-ollama",
                    "detail": "Ollama server reachable and model is available.",
                }
        except Exception as exc:
            return {
                "available": False,
                "loaded": False,
                "name": settings.ollama_model,
                "device": "local-ollama",
                "detail": f"Ollama server unreachable at {settings.ollama_base_url}: {type(exc).__name__}",
            }

    async def evaluate_speaking(
        self,
        request_id: str,
        question_id: str,
        question_prompt: str,
        part: Literal["open_response", "challenge"],
        transcript: str,
        acoustic_metrics: Dict[str, Any],
    ) -> SpeakingEvaluationResult:
        if not transcript or len(transcript.split()) < 4:
            return _insufficient_result(
                request_id,
                question_id,
                part,
                transcript,
                acoustic_metrics,
                "completed",
                "Insufficient spoken words captured to evaluate speaking dimensions.",
            )

        settings = get_settings()
        prompt = _build_rubric_prompt(question_prompt, part, transcript, acoustic_metrics)
        url = f"{settings.ollama_base_url.rstrip('/')}/api/generate"

        try:
            async with httpx.AsyncClient(timeout=float(settings.ollama_timeout_seconds)) as client:
                resp = await client.post(
                    url,
                    json={
                        "model": settings.ollama_model,
                        "prompt": prompt,
                        "stream": False,
                        "format": "json",
                        "options": {"temperature": 0.1},
                    },
                )
            if resp.status_code != 200:
                return _insufficient_result(
                    request_id,
                    question_id,
                    part,
                    transcript,
                    acoustic_metrics,
                    "unavailable",
                    f"Ollama returned HTTP {resp.status_code}. Ensure model '{settings.ollama_model}' is pulled.",
                )
            raw_json = resp.json().get("response", "{}")
            parsed = _LLMRubricPayload.model_validate(json.loads(raw_json))
        except httpx.ConnectError:
            return _insufficient_result(
                request_id,
                question_id,
                part,
                transcript,
                acoustic_metrics,
                "unavailable",
                f"Local Ollama server is not running at {settings.ollama_base_url}.",
            )
        except httpx.TimeoutException:
            return _insufficient_result(
                request_id,
                question_id,
                part,
                transcript,
                acoustic_metrics,
                "error",
                "Local LLM evaluation timed out.",
            )
        except (json.JSONDecodeError, ValidationError) as exc:
            logger.warning("Invalid LLM JSON output: %s", exc)
            return _insufficient_result(
                request_id,
                question_id,
                part,
                transcript,
                acoustic_metrics,
                "error",
                "AI model returned an invalid structured evaluation format.",
            )
        except Exception as exc:
            return _insufficient_result(
                request_id,
                question_id,
                part,
                transcript,
                acoustic_metrics,
                "error",
                f"Unexpected AI evaluation error: {type(exc).__name__}",
            )

        return SpeakingEvaluationResult(
            request_id=request_id,
            question_id=question_id,
            part=part,
            transcript=transcript,
            duration_seconds=float(acoustic_metrics.get("duration_seconds", 0.0)),
            fluency=parsed.fluency,
            grammar=parsed.grammar,
            vocabulary=parsed.vocabulary,
            coherence=parsed.coherence,
            relevance=parsed.relevance,
            part_score=_compute_part_score(parsed),
            strengths=parsed.strengths,
            weaknesses=parsed.weaknesses,
            grammar_examples=parsed.grammar_examples,
            vocabulary_recommendations=parsed.vocabulary_recommendations,
            fluency_recommendations=parsed.fluency_recommendations,
            ai_status="completed",
            ai_detail="Evaluated by local Ollama model.",
            acoustic_metrics=acoustic_metrics,
        )


class ExternalAIProvider(AIProvider):
    """Optional external OpenAI-compatible provider, inactive unless AI_PROVIDER=external."""

    async def check_status(self) -> Dict[str, Any]:
        settings = get_settings()
        configured = bool(settings.external_ai_base_url and settings.external_ai_api_key and settings.external_ai_model)
        if not configured:
            return {
                "available": False,
                "loaded": False,
                "name": settings.external_ai_model or "unconfigured",
                "device": "external-api",
                "detail": "External AI provider credentials not configured.",
            }
        models_url = f"{settings.external_ai_base_url.rstrip('/')}/models"
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(2.5, connect=1.5)) as client:
                resp = await client.get(
                    models_url,
                    headers={"Authorization": f"Bearer {settings.external_ai_api_key}"},
                )
            if resp.status_code in (401, 403):
                return {
                    "available": False,
                    "loaded": False,
                    "name": settings.external_ai_model,
                    "device": "external-api",
                    "detail": f"External AI authentication failed (HTTP {resp.status_code}). Check backend API key.",
                }
            if resp.status_code >= 400:
                return {
                    "available": False,
                    "loaded": False,
                    "name": settings.external_ai_model,
                    "device": "external-api",
                    "detail": f"External AI endpoint returned HTTP {resp.status_code}.",
                }
            return {
                "available": True,
                "loaded": True,
                "name": settings.external_ai_model,
                "device": "external-api",
                "detail": "External AI provider reachable and authenticated.",
            }
        except Exception as exc:
            return {
                "available": False,
                "loaded": False,
                "name": settings.external_ai_model,
                "device": "external-api",
                "detail": f"External AI provider unreachable: {type(exc).__name__}",
            }

    async def evaluate_speaking(
        self,
        request_id: str,
        question_id: str,
        question_prompt: str,
        part: Literal["open_response", "challenge"],
        transcript: str,
        acoustic_metrics: Dict[str, Any],
    ) -> SpeakingEvaluationResult:
        if not transcript or len(transcript.split()) < 4:
            return _insufficient_result(
                request_id,
                question_id,
                part,
                transcript,
                acoustic_metrics,
                "completed",
                "Insufficient spoken words captured to evaluate speaking dimensions.",
            )

        settings = get_settings()
        if not (settings.external_ai_base_url and settings.external_ai_api_key and settings.external_ai_model):
            return _insufficient_result(
                request_id,
                question_id,
                part,
                transcript,
                acoustic_metrics,
                "unavailable",
                "External AI provider is selected but not configured on the backend.",
            )
        prompt = _build_rubric_prompt(question_prompt, part, transcript, acoustic_metrics)
        url = f"{settings.external_ai_base_url.rstrip('/')}/chat/completions"
        max_attempts = 3
        backoff_seconds = [1.0, 2.0]

        for attempt in range(max_attempts):
            try:
                async with httpx.AsyncClient(timeout=float(settings.external_ai_timeout_seconds)) as client:
                    resp = await client.post(
                        url,
                        headers={"Authorization": f"Bearer {settings.external_ai_api_key}"},
                        json={
                            "model": settings.external_ai_model,
                            "messages": [{"role": "user", "content": prompt}],
                            "temperature": 0.1,
                            "response_format": {"type": "json_object"},
                        },
                    )
                if resp.status_code in (401, 403):
                    return _insufficient_result(
                        request_id,
                        question_id,
                        part,
                        transcript,
                        acoustic_metrics,
                        "unavailable",
                        f"External AI authentication failed (HTTP {resp.status_code}).",
                    )
                if resp.status_code == 429 or resp.status_code >= 500:
                    if attempt < max_attempts - 1:
                        await asyncio.sleep(backoff_seconds[attempt])
                        continue
                    kind: Literal["unavailable", "error"] = "unavailable" if resp.status_code == 429 else "error"
                    msg = (
                        "External AI rate limit exceeded (HTTP 429); please retry shortly."
                        if resp.status_code == 429
                        else f"External AI provider returned HTTP {resp.status_code}."
                    )
                    return _insufficient_result(
                        request_id, question_id, part, transcript, acoustic_metrics, kind, msg
                    )
                if resp.status_code >= 400:
                    return _insufficient_result(
                        request_id,
                        question_id,
                        part,
                        transcript,
                        acoustic_metrics,
                        "error",
                        f"External AI rejected request (HTTP {resp.status_code}). Check configured model ID.",
                    )

                content = resp.json()["choices"][0]["message"]["content"]
                parsed = _LLMRubricPayload.model_validate(json.loads(_extract_json_text(content)))
                return SpeakingEvaluationResult(
                    request_id=request_id,
                    question_id=question_id,
                    part=part,
                    transcript=transcript,
                    duration_seconds=float(acoustic_metrics.get("duration_seconds", 0.0)),
                    fluency=parsed.fluency,
                    grammar=parsed.grammar,
                    vocabulary=parsed.vocabulary,
                    coherence=parsed.coherence,
                    relevance=parsed.relevance,
                    part_score=_compute_part_score(parsed),
                    strengths=parsed.strengths,
                    weaknesses=parsed.weaknesses,
                    grammar_examples=parsed.grammar_examples,
                    vocabulary_recommendations=parsed.vocabulary_recommendations,
                    fluency_recommendations=parsed.fluency_recommendations,
                    ai_status="completed",
                    ai_detail="Evaluated by configured external AI provider.",
                    acoustic_metrics=acoustic_metrics,
                )
            except (httpx.ConnectError, httpx.TimeoutException) as exc:
                if attempt < max_attempts - 1:
                    await asyncio.sleep(backoff_seconds[attempt])
                    continue
                is_timeout = isinstance(exc, httpx.TimeoutException)
                return _insufficient_result(
                    request_id,
                    question_id,
                    part,
                    transcript,
                    acoustic_metrics,
                    "error" if is_timeout else "unavailable",
                    "External AI evaluation timed out." if is_timeout else "External AI provider is unreachable.",
                )
            except (json.JSONDecodeError, ValidationError, KeyError, IndexError) as exc:
                logger.warning("Invalid External AI JSON output: %s", type(exc).__name__)
                return _insufficient_result(
                    request_id,
                    question_id,
                    part,
                    transcript,
                    acoustic_metrics,
                    "error",
                    "External AI model returned an invalid structured evaluation format.",
                )
            except Exception as exc:
                return _insufficient_result(
                    request_id,
                    question_id,
                    part,
                    transcript,
                    acoustic_metrics,
                    "error",
                    f"External AI provider error: {type(exc).__name__}",
                )

        return _insufficient_result(
            request_id,
            question_id,
            part,
            transcript,
            acoustic_metrics,
            "error",
            "External AI evaluation failed after retries.",
        )


def get_ai_provider() -> AIProvider:
    settings = get_settings()
    if settings.ai_provider.lower() == "external":
        return ExternalAIProvider()
    return LocalOllamaProvider()
