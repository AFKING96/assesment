import difflib
import logging
import re
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pronouncing
import soundfile as sf

from app.schemas import (
    PronunciationEvaluationResult,
    PronunciationWordFinding,
    TranscriptionResponse,
)

logger = logging.getLogger("assessment.pronunciation")

HESITATION_FILLERS = {"uh", "um", "er", "ah", "erm", "hmm"}


def _normalize_tokens(text: str) -> List[str]:
    return re.findall(r"[a-zA-Z']+", text.lower())


def _frame_rms_numpy(y: np.ndarray, frame_length: int = 1024, hop_length: int = 256) -> np.ndarray:
    """Computes centered frame-wise RMS energy in pure NumPy (matches librosa.feature.rms)."""
    pad = frame_length // 2
    padded = np.pad(y, (pad, pad), mode="constant")
    if len(padded) < frame_length:
        return np.array([float(np.sqrt(np.mean(np.square(y))))], dtype=np.float32)
    frames = np.lib.stride_tricks.sliding_window_view(padded, frame_length)[::hop_length]
    return np.sqrt(np.mean(np.square(frames), axis=1))


def _yin_f0_numpy(
    y: np.ndarray,
    sr: int,
    fmin: float = 70.0,
    fmax: float = 380.0,
    frame_length: int = 2048,
    hop_length: int = 512,
    trough_threshold: float = 0.1,
) -> np.ndarray:
    """Pure-NumPy YIN fundamental frequency (F0) estimator using FFT autocorrelation."""
    if len(y) < frame_length or sr <= 0:
        return np.array([], dtype=np.float32)
    tau_min = max(1, int(sr / fmax))
    tau_max = min(frame_length // 2, int(sr / fmin))
    if tau_max <= tau_min:
        return np.array([], dtype=np.float32)

    frames = np.lib.stride_tricks.sliding_window_view(y, frame_length)[::hop_length]
    w = frame_length // 2
    f0_vals: List[float] = []

    for frame in frames:
        # Skip near-silent frames
        if float(np.max(np.abs(frame))) < 0.01:
            continue
        # Difference function d(tau) via FFT
        n_fft = 1 << (frame_length - 1).bit_length() * 2
        n_fft = 1 << (2 * frame_length - 1).bit_length()
        x_w = frame[:w]
        energy_x = float(np.sum(np.square(x_w)))
        cum_sq = np.concatenate(([0.0], np.cumsum(np.square(frame))))
        energy_y = cum_sq[w : w + tau_max + 1] - cum_sq[: tau_max + 1]

        fft_f = np.fft.rfft(frame, n=n_fft)
        fft_xw = np.fft.rfft(x_w, n=n_fft)
        acf = np.fft.irfft(fft_f * np.conj(fft_xw), n=n_fft)[: tau_max + 1]

        d = energy_x + energy_y - 2.0 * acf
        d[0] = 0.0
        # Cumulative mean normalized difference (CMND)
        cmnd = np.ones_like(d)
        running_sum = np.cumsum(d[1:])
        taus = np.arange(1, tau_max + 1, dtype=np.float64)
        cmnd[1:] = np.divide(
            d[1:] * taus,
            running_sum,
            out=np.ones_like(d[1:], dtype=np.float64),
            where=running_sum > 1e-12,
        )

        sub = cmnd[tau_min : tau_max + 1]
        below = np.where(sub < trough_threshold)[0]
        if len(below) > 0:
            idx = int(below[0])
            while idx + 1 < len(sub) and sub[idx + 1] < sub[idx]:
                idx += 1
            tau = tau_min + idx
        else:
            tau = tau_min + int(np.argmin(sub))
        if cmnd[tau] < 0.35:
            f0_vals.append(float(sr / tau))
    return np.array(f0_vals, dtype=np.float32)


def extract_acoustic_metrics(wav_path: str, transcription: TranscriptionResponse) -> Dict[str, Any]:
    """Extracts genuine acoustic speech metrics from the 16kHz mono WAV and word timestamps."""
    y, sr = sf.read(wav_path, dtype="float32")
    if y.ndim > 1:
        y = np.mean(y, axis=1)

    duration = float(len(y) / sr) if sr > 0 else 0.0
    if len(y) == 0 or duration < 0.3:
        return {
            "duration_seconds": round(duration, 2),
            "words_per_minute": 0.0,
            "articulation_rate_wpm": 0.0,
            "pause_count": 0,
            "total_pause_seconds": 0.0,
            "hesitation_count": 0,
            "snr_db": 0.0,
            "pitch_std_hz": 0.0,
            "rhythm_consistency_score": 0.0,
            "speech_clarity_score": 0.0,
        }

    # Estimate SNR from frame RMS distribution (15th percentile noise floor vs 90th percentile speech)
    hop = 256
    frame_rms = _frame_rms_numpy(y, frame_length=1024, hop_length=hop)
    rms_db_frames = 20.0 * np.log10(np.maximum(frame_rms, 1e-6))
    noise_floor_db = float(np.percentile(rms_db_frames, 15))
    speech_level_db = float(np.percentile(rms_db_frames, 90))
    snr_db = max(0.0, speech_level_db - noise_floor_db)

    # Pitch (F0) variation using pure-NumPy YIN on voiced frames
    try:
        f0 = _yin_f0_numpy(y, sr=sr, fmin=70.0, fmax=380.0, hop_length=512)
        voiced_f0 = f0[(f0 > 75.0) & (f0 < 370.0)]
        pitch_std_hz = float(np.std(voiced_f0)) if len(voiced_f0) > 5 else 0.0
    except Exception:
        pitch_std_hz = 0.0

    words = transcription.words
    word_count = len(words)
    wpm = (word_count / duration) * 60.0 if duration > 0 else 0.0

    pauses: List[float] = []
    for i in range(1, len(words)):
        gap = words[i].start - words[i - 1].end
        if gap >= 0.25:
            pauses.append(gap)

    total_pause_seconds = float(sum(pauses))
    active_speech_seconds = max(0.25, duration - total_pause_seconds)
    articulation_wpm = (word_count / active_speech_seconds) * 60.0 if word_count > 0 else 0.0

    # Hesitations: filler words + immediate word repetitions
    norm_words = [_normalize_tokens(w.word)[0] for w in words if _normalize_tokens(w.word)]
    hesitation_count = sum(1 for w in norm_words if w in HESITATION_FILLERS)
    for i in range(1, len(norm_words)):
        if norm_words[i] == norm_words[i - 1] and norm_words[i] not in {"had", "that"}:
            hesitation_count += 1

    # Rhythm consistency: regularity of inter-word intervals (lower jitter = steadier pacing)
    if len(words) >= 4:
        durations = [max(0.05, w.end - w.start) for w in words]
        cv = float(np.std(durations) / max(np.mean(durations), 1e-4))
        # Healthy natural English word-duration CV is around 0.45–0.85
        rhythm_score = max(1.0, min(10.0, 10.0 - max(0.0, cv - 0.65) * 6.0))
        if pitch_std_hz < 12.0 and duration > 5.0:
            rhythm_score = max(1.0, rhythm_score - 1.2)  # very flat monotone delivery
    else:
        rhythm_score = 0.0

    # Speech clarity: combines SNR (up to 30 dB) and ASR word confidence
    snr_norm = min(1.0, snr_db / 28.0)
    conf_norm = transcription.mean_word_confidence
    clarity_score = max(0.0, min(10.0, (0.4 * snr_norm + 0.6 * conf_norm) * 10.0))

    return {
        "duration_seconds": round(duration, 2),
        "words_per_minute": round(wpm, 1),
        "articulation_rate_wpm": round(articulation_wpm, 1),
        "pause_count": len(pauses),
        "total_pause_seconds": round(total_pause_seconds, 2),
        "hesitation_count": hesitation_count,
        "snr_db": round(snr_db, 1),
        "pitch_std_hz": round(pitch_std_hz, 1),
        "rhythm_consistency_score": round(rhythm_score, 2),
        "speech_clarity_score": round(clarity_score, 2),
    }


def _estimate_word_stress_score(y: np.ndarray, sr: int, words: List[Any]) -> Optional[float]:
    """
    Acoustic lexical-stress alignment proxy for multisyllabic words found in CMUdict.
    Compares the expected primary-stress syllable index against the peak RMS energy
    position within the word's audio window.
    """
    if len(words) < 3 or sr <= 0:
        return None
    matches = 0
    checked = 0
    for w in words:
        tokens = _normalize_tokens(w.word)
        if not tokens:
            continue
        phones_list = pronouncing.phones_for_word(tokens[0])
        if not phones_list:
            continue
        stresses = pronouncing.stresses(phones_list[0])
        if len(stresses) < 2 or "1" not in stresses:
            continue
        expected_idx = stresses.index("1")
        start_sample = max(0, int(w.start * sr))
        end_sample = min(len(y), int(w.end * sr))
        if end_sample - start_sample < int(0.12 * sr):
            continue
        segment = y[start_sample:end_sample]
        chunks = np.array_split(np.abs(segment), len(stresses))
        energies = [float(np.mean(c)) for c in chunks]
        observed_idx = int(np.argmax(energies))
        checked += 1
        if observed_idx == expected_idx:
            matches += 1
    if checked < 3:
        return None
    return round((matches / checked) * 10.0, 2)


def evaluate_pronunciation(
    wav_path: str,
    request_id: str,
    passage_id: str,
    expected_text: str,
    transcription: TranscriptionResponse,
) -> PronunciationEvaluationResult:
    metrics = extract_acoustic_metrics(wav_path, transcription)
    y, sr = sf.read(wav_path, dtype="float32")
    if y.ndim > 1:
        y = np.mean(y, axis=1)

    expected_tokens = _normalize_tokens(expected_text)
    spoken_tokens = _normalize_tokens(transcription.transcript)

    if not transcription.transcript or len(spoken_tokens) < 5:
        return PronunciationEvaluationResult(
            request_id=request_id,
            passage_id=passage_id,
            transcript=transcription.transcript,
            duration_seconds=metrics["duration_seconds"],
            overall_score=None,
            confidence="insufficient_evidence",
            words_per_minute=metrics["words_per_minute"],
            articulation_rate_wpm=metrics["articulation_rate_wpm"],
            pause_count=metrics["pause_count"],
            total_pause_seconds=metrics["total_pause_seconds"],
            speech_clarity_score=metrics["speech_clarity_score"],
            rhythm_consistency_score=metrics["rhythm_consistency_score"],
            word_accuracy_rate=0.0,
            word_stress_score=None,
            phoneme_analysis_supported=False,
            phoneme_limitation_note=(
                "Phoneme-level forced alignment is not available in this local pipeline "
                "(Whisper is an ASR model, not a phoneme evaluator). Insufficient speech was captured to score pronunciation."
            ),
            clear_words=[],
            words_needing_improvement=[],
            sound_patterns=[],
            practice_suggestions=[
                "Record in a quiet room and read the full passage aloud at a steady, audible volume."
            ],
            evidence=["Fewer than 5 recognizable words were transcribed from the recording."],
        )

    # Word-level alignment against expected passage
    matcher = difflib.SequenceMatcher(None, expected_tokens, spoken_tokens)
    matched_count = sum(block.size for block in matcher.get_matching_blocks())
    word_accuracy_rate = matched_count / max(1, len(expected_tokens))

    # Map spoken words with probabilities
    word_prob_map: Dict[str, List[float]] = {}
    for w in transcription.words:
        toks = _normalize_tokens(w.word)
        if toks:
            word_prob_map.setdefault(toks[0], []).append(w.probability)

    clear_words: List[str] = []
    needs_improvement: List[PronunciationWordFinding] = []
    seen_flagged = set()

    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            for tok in expected_tokens[i1:i2]:
                probs = word_prob_map.get(tok, [0.85])
                avg_p = float(np.mean(probs))
                if avg_p >= 0.85 and len(tok) >= 4 and tok not in clear_words:
                    clear_words.append(tok)
                elif avg_p < 0.65 and tok not in seen_flagged:
                    seen_flagged.add(tok)
                    needs_improvement.append(
                        PronunciationWordFinding(
                            word=tok,
                            status="needs_review",
                            confidence=round(avg_p, 2),
                            note=f"Recognized, but with lower acoustic/ASR confidence ({avg_p:.2f}).",
                        )
                    )
        elif tag in ("replace", "delete"):
            for tok in expected_tokens[i1:i2]:
                if tok not in seen_flagged:
                    seen_flagged.add(tok)
                    needs_improvement.append(
                        PronunciationWordFinding(
                            word=tok,
                            status="missed_or_substituted",
                            confidence=0.70,
                            note="Expected word was omitted or recognized as a different word.",
                        )
                    )

    stress_score = _estimate_word_stress_score(y, sr, transcription.words)

    # Pace score: ideal read-aloud pace ~115–165 WPM
    wpm = metrics["words_per_minute"]
    if 110 <= wpm <= 170:
        pace_score = 9.2
    elif 90 <= wpm < 110 or 170 < wpm <= 190:
        pace_score = 7.6
    elif wpm > 0:
        pace_score = max(3.5, 7.0 - abs(wpm - 140) * 0.04)
    else:
        pace_score = 0.0

    # Combine validated components into 0–10 pronunciation score
    accuracy_score = min(10.0, word_accuracy_rate * 10.0)
    clarity = metrics["speech_clarity_score"]
    rhythm = metrics["rhythm_consistency_score"]
    if stress_score is not None:
        raw_score = 0.35 * accuracy_score + 0.25 * clarity + 0.15 * rhythm + 0.15 * pace_score + 0.10 * stress_score
    else:
        raw_score = 0.40 * accuracy_score + 0.28 * clarity + 0.17 * rhythm + 0.15 * pace_score

    overall_score = round(max(0.0, min(10.0, raw_score)), 2)

    confidence: str = "medium"
    if transcription.low_confidence or metrics["snr_db"] < 8.0:
        confidence = "low"
    elif word_accuracy_rate >= 0.75 and metrics["snr_db"] >= 12.0:
        # Still medium rather than high for phoneme claims, but medium-high for word/pace/clarity
        confidence = "medium"

    sound_patterns: List[str] = []
    if any(len(f.word) >= 7 for f in needs_improvement):
        sound_patterns.append("Multisyllabic words had higher omission or low-confidence rates (check syllable stress and consonant clusters).")
    if metrics["pause_count"] > 8:
        sound_patterns.append(f"Frequent pauses ({metrics['pause_count']} pauses >= 0.25s) interrupted sentence flow.")
    if metrics["pitch_std_hz"] < 15.0:
        sound_patterns.append("Narrow pitch range observed; adding natural intonation on key content words can improve clarity.")

    suggestions: List[str] = []
    if wpm < 110:
        suggestions.append(f"Your reading pace was {wpm:.0f} WPM; aim for a slightly steadier 120–150 WPM.")
    elif wpm > 175:
        suggestions.append(f"Your reading pace was fast ({wpm:.0f} WPM); slow down slightly at punctuation to articulate word endings.")
    if needs_improvement:
        sample_words = ", ".join(f.word for f in needs_improvement[:5])
        suggestions.append(f"Practice reading these flagged words slowly and clearly: {sample_words}.")
    if not suggestions:
        suggestions.append("Maintain your current steady pace and clear articulation on longer phrases.")

    evidence = [
        f"Word match rate against passage: {word_accuracy_rate * 100:.1f}% ({matched_count}/{len(expected_tokens)} words).",
        f"Speaking pace: {wpm:.1f} WPM (articulation rate {metrics['articulation_rate_wpm']:.1f} WPM).",
        f"Pauses >= 0.25s: {metrics['pause_count']} (total {metrics['total_pause_seconds']:.2f}s).",
        f"Estimated signal-to-noise ratio: {metrics['snr_db']:.1f} dB; mean ASR word confidence: {transcription.mean_word_confidence:.2f}.",
    ]
    if stress_score is not None:
        evidence.append(f"Acoustic syllable-stress alignment proxy: {stress_score:.1f}/10 on multisyllabic words.")

    return PronunciationEvaluationResult(
        request_id=request_id,
        passage_id=passage_id,
        transcript=transcription.transcript,
        duration_seconds=metrics["duration_seconds"],
        overall_score=overall_score,
        confidence=confidence,  # type: ignore[arg-type]
        words_per_minute=metrics["words_per_minute"],
        articulation_rate_wpm=metrics["articulation_rate_wpm"],
        pause_count=metrics["pause_count"],
        total_pause_seconds=metrics["total_pause_seconds"],
        speech_clarity_score=metrics["speech_clarity_score"],
        rhythm_consistency_score=metrics["rhythm_consistency_score"],
        word_accuracy_rate=round(word_accuracy_rate, 3),
        word_stress_score=stress_score,
        phoneme_analysis_supported=False,
        phoneme_limitation_note=(
            "Phoneme-level forced alignment is not active in this local configuration. "
            "Scores reflect acoustic clarity, pace, pauses, rhythm, word-level ASR alignment, and lexical stress proxy—not phoneme-level precision."
        ),
        clear_words=clear_words[:12],
        words_needing_improvement=needs_improvement[:12],
        sound_patterns=sound_patterns,
        practice_suggestions=suggestions,
        evidence=evidence,
    )
