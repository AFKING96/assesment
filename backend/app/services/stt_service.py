import logging
import os
import tempfile
import threading
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import soundfile as sf

from app.config import get_settings
from app.schemas import SegmentTiming, TranscriptionResponse, WordTiming

logger = logging.getLogger("assessment.stt")

_model_lock = threading.Lock()
_whisper_model: Any = None
_loaded_device: Optional[str] = None
_load_error: Optional[str] = None


def analyze_wav_signal(wav_path: str) -> Dict[str, Any]:
    """Reads 16kHz mono PCM WAV and computes duration, RMS dB, peak dB, and speech activity."""
    data, sr = sf.read(wav_path, dtype="float32")
    if data.ndim > 1:
        data = np.mean(data, axis=1)
    duration = float(len(data) / sr) if sr > 0 else 0.0
    if len(data) == 0:
        return {
            "duration_seconds": 0.0,
            "sample_rate": int(sr),
            "rms_db": -120.0,
            "peak_db": -120.0,
            "speech_detected": False,
        }
    rms = float(np.sqrt(np.mean(np.square(data))))
    peak = float(np.max(np.abs(data)))
    rms_db = float(20.0 * np.log10(max(rms, 1e-6)))
    peak_db = float(20.0 * np.log10(max(peak, 1e-6)))
    # Speech-level threshold: RMS > -48 dBFS or Peak > -30 dBFS with >0.3s duration
    speech_detected = duration >= 0.3 and (rms_db > -48.0 or peak_db > -30.0)
    return {
        "duration_seconds": round(duration, 2),
        "sample_rate": int(sr),
        "rms_db": round(rms_db, 2),
        "peak_db": round(peak_db, 2),
        "speech_detected": speech_detected,
    }


def _resolve_device(requested: str) -> Tuple[str, str]:
    settings = get_settings()
    compute_type = settings.whisper_compute_type
    if requested != "auto":
        return requested, compute_type
    try:
        import ctypes
        import ctranslate2

        if ctranslate2.get_cuda_device_count() > 0:
            # Verify CUDA 12 cuBLAS DLL is actually loadable before selecting cuda
            ctypes.WinDLL("cublas64_12.dll") if hasattr(ctypes, "WinDLL") else None
            return "cuda", compute_type
    except Exception:
        pass
    return "cpu", "int8"


def _force_cpu_fallback() -> Any:
    global _whisper_model, _loaded_device, _load_error
    with _model_lock:
        from faster_whisper import WhisperModel

        settings = get_settings()
        logger.warning("Switching Faster-Whisper model %s to CPU int8 fallback.", settings.whisper_model)
        _whisper_model = WhisperModel(settings.whisper_model, device="cpu", compute_type="int8")
        _loaded_device = "cpu"
        _load_error = None
        return _whisper_model


def get_whisper_status() -> Dict[str, Any]:
    settings = get_settings()
    try:
        import faster_whisper  # noqa: F401

        available = True
    except ImportError as exc:
        return {
            "available": False,
            "loaded": False,
            "name": settings.whisper_model,
            "device": None,
            "detail": f"faster-whisper not installed: {exc}",
        }

    device = _loaded_device
    if device is None:
        device, _ = _resolve_device(settings.whisper_device)
    detail = "Loaded and ready" if _whisper_model is not None else "Available (lazy-loaded on first transcription)"
    if _load_error:
        detail = f"Load issue: {_load_error}"
    return {
        "available": available,
        "loaded": _whisper_model is not None,
        "name": settings.whisper_model,
        "device": device,
        "detail": detail,
    }


def _get_or_load_model() -> Any:
    global _whisper_model, _loaded_device, _load_error
    if _whisper_model is not None:
        return _whisper_model

    with _model_lock:
        if _whisper_model is not None:
            return _whisper_model

        from faster_whisper import WhisperModel

        settings = get_settings()
        device, compute_type = _resolve_device(settings.whisper_device)
        download_root = os.path.join(tempfile.gettempdir(), "whisper_cache") if os.environ.get("VERCEL") else None
        try:
            logger.info("Loading Faster-Whisper model %s on %s (%s)", settings.whisper_model, device, compute_type)
            _whisper_model = WhisperModel(
                settings.whisper_model,
                device=device,
                compute_type=compute_type,
                download_root=download_root,
            )
            _loaded_device = device
            _load_error = None
            return _whisper_model
        except Exception as exc:
            if device == "cuda":
                logger.warning("CUDA Whisper load failed (%s); falling back to CPU int8.", exc)
                _whisper_model = WhisperModel(
                    settings.whisper_model,
                    device="cpu",
                    compute_type="int8",
                )
                _loaded_device = "cpu"
                _load_error = None
                return _whisper_model
            _load_error = str(exc)
            raise


def _normalize_for_stt(audio_np: np.ndarray, peak_db: float) -> Tuple[np.ndarray, List[str]]:
    """
    Applies gentle peak normalization without clipping when speech is quiet (peak < -6 dBFS),
    capped at +12 dB gain so background noise is not over-amplified.
    """
    warnings: List[str] = []
    if peak_db > -0.5:
        warnings.append("Audio clipping detected (peak > -0.5 dBFS); microphone input gain may be too high.")
        return audio_np, warnings
    if peak_db < -6.0:
        peak = float(np.max(np.abs(audio_np)))
        if peak > 1e-5:
            target_peak = 10.0 ** (-3.0 / 20.0)  # -3 dBFS
            gain = min(target_peak / peak, 4.0)  # cap at +12 dB
            audio_np = np.clip(audio_np * gain, -0.99, 0.99).astype(np.float32)
    return audio_np, warnings


def transcribe_wav(wav_path: str, request_id: str) -> TranscriptionResponse:
    signal = analyze_wav_signal(wav_path)
    limitations: List[str] = []
    quality_warnings: List[str] = []

    if signal["duration_seconds"] < 0.4 or not signal["speech_detected"]:
        limitations.append("Little or no audible speech detected in the recording.")
        quality_warnings.append("No audible speech detected above threshold.")
        return TranscriptionResponse(
            request_id=request_id,
            transcript="",
            duration_seconds=signal["duration_seconds"],
            language="en",
            language_probability=0.0,
            mean_word_confidence=0.0,
            words=[],
            segments=[],
            uncertain_words=[],
            audio_quality_warnings=quality_warnings,
            low_confidence=True,
            limitations=limitations,
        )

    if signal["rms_db"] < -38.0:
        msg = "Recording volume is very low; transcription accuracy may be reduced."
        limitations.append(msg)
        quality_warnings.append(msg)

    model = _get_or_load_model()
    audio_np, _ = sf.read(wav_path, dtype="float32")
    if audio_np.ndim > 1:
        audio_np = np.mean(audio_np, axis=1)
    audio_np, norm_warnings = _normalize_for_stt(audio_np, signal["peak_db"])
    quality_warnings.extend(norm_warnings)

    def _run_transcribe(m: Any):
        segs_iter, inf = m.transcribe(
            audio_np,
            language="en",
            beam_size=5,
            condition_on_previous_text=False,
            no_speech_threshold=0.6,
            compression_ratio_threshold=2.4,
            word_timestamps=True,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 750, "speech_pad_ms": 250},
        )
        return list(segs_iter), inf

    try:
        segments_list, info = _run_transcribe(model)
    except RuntimeError as exc:
        if _loaded_device == "cuda" and ("cublas" in str(exc).lower() or "cuda" in str(exc).lower()):
            model = _force_cpu_fallback()
            segments_list, info = _run_transcribe(model)
        else:
            raise

    words: List[WordTiming] = []
    segments_out: List[SegmentTiming] = []
    uncertain_words: List[str] = []
    text_parts: List[str] = []
    for seg in segments_list:
        seg_text = (seg.text or "").strip()
        if seg_text:
            text_parts.append(seg_text)
        segments_out.append(
            SegmentTiming(
                start=round(float(seg.start), 3),
                end=round(float(seg.end), 3),
                text=seg_text,
                avg_logprob=round(float(getattr(seg, "avg_logprob", 0.0) or 0.0), 3),
                no_speech_prob=round(float(getattr(seg, "no_speech_prob", 0.0) or 0.0), 3),
            )
        )
        if getattr(seg, "words", None):
            for w in seg.words:
                prob = round(float(w.probability), 3)
                w_text = w.word.strip()
                words.append(
                    WordTiming(
                        word=w_text,
                        start=round(float(w.start), 3),
                        end=round(float(w.end), 3),
                        probability=prob,
                    )
                )
                if prob < 0.65 and w_text:
                    uncertain_words.append(w_text)

    transcript = " ".join(p for p in text_parts if p).strip()
    probs = [w.probability for w in words] if words else []
    mean_conf = round(float(np.mean(probs)), 3) if probs else 0.0
    lang_prob = round(float(getattr(info, "language_probability", 0.0) or 0.0), 3)

    low_conf = mean_conf < 0.65 or len(words) < 3
    if mean_conf < 0.65 and words:
        limitations.append(
            f"Mean heuristic word confidence is low ({mean_conf:.2f}); audio clarity or background noise may have affected recognition (note: Whisper probabilities are heuristic, not calibrated correctness guarantees)."
        )
    if not transcript:
        limitations.append("Speech recognizer returned an empty transcript.")

    return TranscriptionResponse(
        request_id=request_id,
        transcript=transcript,
        duration_seconds=signal["duration_seconds"],
        language=getattr(info, "language", "en") or "en",
        language_probability=lang_prob,
        mean_word_confidence=mean_conf,
        words=words,
        segments=segments_out,
        uncertain_words=list(dict.fromkeys(uncertain_words))[:15],
        audio_quality_warnings=quality_warnings,
        low_confidence=low_conf,
        limitations=limitations,
    )
