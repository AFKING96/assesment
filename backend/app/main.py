import logging
import os
import subprocess
import time
import uuid
from collections import OrderedDict
from functools import lru_cache
from typing import Any, Dict, Literal

import psutil
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool

from app.config import get_settings
from app.schemas import (
    AssessmentConfigResponse,
    AudioValidationResponse,
    CandidateReportResponse,
    FinalAssessmentRequest,
    HardwareDiagnostics,
    HealthResponse,
    ModelComponentStatus,
    ModelsStatusResponse,
    PronunciationEvaluationResult,
    ReEvaluateSpeakingRequest,
    SpeakingEvaluationResult,
    TranscriptionResponse,
)
from app.services.ai_provider import get_ai_provider
from app.services.content_bank import (
    generate_attempt_seed,
    get_listening_public,
    get_reading_public,
    select_pronunciation_passage,
    select_speaking_questions,
)
from app.services.pronunciation_service import evaluate_pronunciation, extract_acoustic_metrics
from app.services.scoring_engine import PASSING_THRESHOLD, WEIGHTS, generate_candidate_report
from app.services.stt_service import analyze_wav_signal, get_whisper_status, transcribe_wav
from app.services.temp_audio import is_ffmpeg_available, temporary_wav_audio

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("assessment.api")

settings = get_settings()

app = FastAPI(
    title="English Assessment Simulator API",
    description="Local-first, privacy-preserving English assessment processing and scoring API.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=settings.cors_origin_regex or None,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.middleware("http")
async def log_request_timing(request: Request, call_next):
    start = time.perf_counter()
    try:
        response = await call_next(request)
        elapsed_ms = round((time.perf_counter() - start) * 1000, 1)
        logger.info("%s %s -> %s (%.1fms)", request.method, request.url.path, response.status_code, elapsed_ms)
        return response
    except Exception as exc:
        elapsed_ms = round((time.perf_counter() - start) * 1000, 1)
        logger.error("%s %s failed after %.1fms: %s", request.method, request.url.path, elapsed_ms, type(exc).__name__)
        raise

# Bounded in-memory idempotency cache (never persisted to disk or database)
_idempotency_cache: "OrderedDict[str, Any]" = OrderedDict()
_MAX_CACHE_ENTRIES = 200


def _cache_get(key: str) -> Any:
    return _idempotency_cache.get(key)


def _cache_set(key: str, value: Any) -> None:
    _idempotency_cache[key] = value
    _idempotency_cache.move_to_end(key)
    while len(_idempotency_cache) > _MAX_CACHE_ENTRIES:
        _idempotency_cache.popitem(last=False)


@lru_cache(maxsize=1)
def _get_static_gpu_info() -> tuple[bool, str | None, int | None]:
    try:
        proc = subprocess.run(
            ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=2,
            text=True,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            parts = [p.strip() for p in proc.stdout.strip().splitlines()[0].split(",")]
            if len(parts) >= 2:
                return True, parts[0], int(float(parts[1]))
    except Exception:
        pass
    return False, None, None


def _get_hardware_diagnostics() -> HardwareDiagnostics:
    mem = psutil.virtual_memory()
    gpu_detected, gpu_name, gpu_vram_mb = _get_static_gpu_info()

    return HardwareDiagnostics(
        cpu_count=os.cpu_count() or 1,
        ram_total_gb=round(mem.total / (1024 ** 3), 2),
        ram_available_gb=round(mem.available / (1024 ** 3), 2),
        gpu_detected=gpu_detected,
        gpu_name=gpu_name,
        gpu_vram_mb=gpu_vram_mb,
    )


@app.get("/api/health", response_model=HealthResponse, tags=["System"])
async def health_check() -> HealthResponse:
    ffmpeg_ok = is_ffmpeg_available()
    return HealthResponse(
        status="ok" if ffmpeg_ok else "degraded",
        ffmpeg_available=ffmpeg_ok,
        persistence_enabled=False,
    )


@app.get("/api/models/status", response_model=ModelsStatusResponse, tags=["System"])
async def models_status() -> ModelsStatusResponse:
    whisper_info = await run_in_threadpool(get_whisper_status)
    ai_provider = get_ai_provider()
    llm_info = await ai_provider.check_status()
    hw = await run_in_threadpool(_get_hardware_diagnostics)

    warnings = []
    if not is_ffmpeg_available():
        warnings.append("ffmpeg is not installed or not on PATH; audio uploads cannot be transcoded.")
    if hw.gpu_vram_mb and hw.gpu_vram_mb <= 4096:
        warnings.append(
            f"Detected {hw.gpu_vram_mb} MB GPU VRAM ({hw.gpu_name}). Keep quantized int8 Whisper and <=3B/4B Ollama models to avoid VRAM exhaustion."
        )
    if not llm_info["available"]:
        warnings.append(f"LLM unavailable: {llm_info['detail']}")

    return ModelsStatusResponse(
        ai_provider=settings.ai_provider,
        whisper=ModelComponentStatus(**whisper_info),
        llm=ModelComponentStatus(**llm_info),
        pronunciation=ModelComponentStatus(
            available=True,
            loaded=True,
            name="NumPy acoustic + CMUdict + Whisper alignment",
            device="cpu",
            detail="Acoustic clarity, pace, pauses, rhythm, word alignment, and stress proxy active. Phoneme-level forced alignment is not active.",
        ),
        hardware=hw,
        warnings=warnings,
    )


@app.get("/api/assessment/config", response_model=AssessmentConfigResponse, tags=["Assessment"])
async def get_assessment_config(seed: str | None = None) -> AssessmentConfigResponse:
    attempt_seed = seed or generate_attempt_seed()
    open_q, challenge_q = select_speaking_questions(attempt_seed)
    pron_p = select_pronunciation_passage(attempt_seed)
    return AssessmentConfigResponse(
        attempt_seed=attempt_seed,
        open_response_questions=open_q,
        challenge_questions=challenge_q,
        pronunciation_passage=pron_p,
        listening_items=get_listening_public(),
        reading_passages=get_reading_public(),
        weights=WEIGHTS,
        passing_threshold=PASSING_THRESHOLD,
    )


@app.get("/api/assessment/status", tags=["Assessment"])
async def assessment_status() -> Dict[str, Any]:
    return {
        "mode": "ephemeral_in_memory",
        "persistence": False,
        "cached_request_count": len(_idempotency_cache),
    }


@app.post("/api/audio/validate", response_model=AudioValidationResponse, tags=["Audio"])
def validate_audio(
    audio: UploadFile = File(...),
    request_id: str = Form(default=""),
) -> AudioValidationResponse:
    req_id = request_id.strip() or uuid.uuid4().hex
    with temporary_wav_audio(audio) as (wav_path, _size):
        sig = analyze_wav_signal(wav_path)
    valid = sig["duration_seconds"] >= 1.0 and sig["speech_detected"]
    msg = (
        "Microphone audio captured and validated by backend."
        if valid
        else "Audio received, but speech level was too low or too short. Please speak clearly closer to your microphone."
    )
    return AudioValidationResponse(
        valid=valid,
        request_id=req_id,
        duration_seconds=sig["duration_seconds"],
        sample_rate=sig["sample_rate"],
        rms_db=sig["rms_db"],
        peak_db=sig["peak_db"],
        speech_detected=sig["speech_detected"],
        message=msg,
    )


@app.post("/api/audio/transcribe", response_model=TranscriptionResponse, tags=["Audio"])
def transcribe_audio(
    audio: UploadFile = File(...),
    request_id: str = Form(default=""),
) -> TranscriptionResponse:
    req_id = request_id.strip() or uuid.uuid4().hex
    cached = _cache_get(f"transcribe:{req_id}")
    if cached is not None:
        return cached

    with temporary_wav_audio(audio) as (wav_path, _size):
        result = transcribe_wav(wav_path, req_id)
    _cache_set(f"transcribe:{req_id}", result)
    return result


def _process_speaking_audio_sync(audio: UploadFile, request_id: str):
    with temporary_wav_audio(audio) as (wav_path, _size):
        transcription = transcribe_wav(wav_path, request_id)
        acoustic_metrics = extract_acoustic_metrics(wav_path, transcription)
    return transcription, acoustic_metrics


@app.post("/api/audio/evaluate", response_model=SpeakingEvaluationResult, tags=["Evaluation"])
async def evaluate_speaking_audio(
    audio: UploadFile = File(...),
    request_id: str = Form(...),
    question_id: str = Form(...),
    question_prompt: str = Form(...),
    part: Literal["open_response", "challenge"] = Form(...),
) -> SpeakingEvaluationResult:
    cache_key = f"eval:{request_id}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    transcription, acoustic_metrics = await run_in_threadpool(_process_speaking_audio_sync, audio, request_id)

    ai_provider = get_ai_provider()
    result = await ai_provider.evaluate_speaking(
        request_id=request_id,
        question_id=question_id,
        question_prompt=question_prompt,
        part=part,
        transcript=transcription.transcript,
        acoustic_metrics=acoustic_metrics,
    )
    result.transcription_low_confidence = transcription.low_confidence
    result.transcription_warnings = list(dict.fromkeys(transcription.audio_quality_warnings + transcription.limitations))
    result.uncertain_words = transcription.uncertain_words
    if result.ai_status == "completed":
        _cache_set(cache_key, result)
    return result


@app.post("/api/speaking/re-evaluate", response_model=SpeakingEvaluationResult, tags=["Evaluation"])
async def re_evaluate_speaking(payload: ReEvaluateSpeakingRequest) -> SpeakingEvaluationResult:
    """
    Retries AI evaluation for an already-transcribed speaking response when Ollama
    was previously unavailable, using in-memory transcript and acoustic metrics.
    """
    if not payload.transcript or len(payload.transcript.split()) < 4:
        raise HTTPException(
            status_code=422,
            detail="Cannot re-evaluate: no valid spoken transcript was captured for this question, and temporary audio was already deleted.",
        )
    ai_provider = get_ai_provider()
    result = await ai_provider.evaluate_speaking(
        request_id=payload.request_id,
        question_id=payload.question_id,
        question_prompt=payload.question_prompt,
        part=payload.part,
        transcript=payload.transcript,
        acoustic_metrics=payload.acoustic_metrics,
    )
    result.transcription_low_confidence = payload.transcription_low_confidence
    result.transcription_warnings = payload.transcription_warnings
    result.uncertain_words = payload.uncertain_words
    return result


@app.post("/api/pronunciation/evaluate", response_model=PronunciationEvaluationResult, tags=["Evaluation"])
def evaluate_pronunciation_audio(
    audio: UploadFile = File(...),
    request_id: str = Form(...),
    passage_id: str = Form(...),
    expected_text: str = Form(...),
) -> PronunciationEvaluationResult:
    cache_key = f"pron:{request_id}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    with temporary_wav_audio(audio) as (wav_path, _size):
        transcription = transcribe_wav(wav_path, request_id)
        result = evaluate_pronunciation(
            wav_path=wav_path,
            request_id=request_id,
            passage_id=passage_id,
            expected_text=expected_text,
            transcription=transcription,
        )
    _cache_set(cache_key, result)
    return result


@app.post("/api/assessment/evaluate", response_model=CandidateReportResponse, tags=["Evaluation"])
async def evaluate_full_assessment(payload: FinalAssessmentRequest) -> CandidateReportResponse:
    try:
        return generate_candidate_report(payload)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
