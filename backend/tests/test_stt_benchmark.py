import os
import re
import subprocess
import tempfile
import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

from app.main import app
from app.services.stt_service import transcribe_wav

client = TestClient(app)


def _norm_words(text: str) -> list[str]:
    return re.findall(r"[a-z0-9']+", text.lower())


def compute_wer(reference: str, hypothesis: str) -> float:
    ref = _norm_words(reference)
    hyp = _norm_words(hypothesis)
    if not ref:
        return 0.0 if not hyp else 1.0
    dp = [[0] * (len(hyp) + 1) for _ in range(len(ref) + 1)]
    for i in range(len(ref) + 1):
        dp[i][0] = i
    for j in range(len(hyp) + 1):
        dp[0][j] = j
    for i in range(1, len(ref) + 1):
        for j in range(1, len(hyp) + 1):
            cost = 0 if ref[i - 1] == hyp[j - 1] else 1
            dp[i][j] = min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
    return round(dp[len(ref)][len(hyp)] / len(ref), 4)


def _sapi_tts_wav(text: str, out_path: str) -> None:
    ps_script = (
        "Add-Type -AssemblyName System.Speech; "
        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
        "$s.SelectVoice('Microsoft Zira Desktop'); "
        f"$s.SetOutputToWaveFile('{out_path}'); "
        f"$s.Speak('{text.replace(chr(39), chr(39)*2)}'); "
        "$s.Dispose()"
    )
    proc = subprocess.run(["powershell", "-NoProfile", "-Command", ps_script], check=True, timeout=30)
    assert proc.returncode == 0


def test_stt_wer_clear_low_volume_noisy_and_plurals():
    list03_wav = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "public", "audio", "listening", "LIST-03.wav")
    )
    ref_list03 = (
        "Attention passengers waiting for the 4 15 express train to Oakridge. "
        "Due to routine track maintenance on Platform 3, this afternoon's departure has been moved to Platform 7, "
        "located across the main concourse. Boarding will begin in ten minutes. "
        "Passengers with heavy luggage or mobility needs may use the central elevator near the ticket booth. "
        "Please have your digital or printed tickets ready before reaching the platform gates."
    )

    # 1. Clear English speech
    res_clear = transcribe_wav(list03_wav, "bench-clear")
    wer_clear = compute_wer(ref_list03, res_clear.transcript)
    print(f"\n[WER clear LIST-03] WER={wer_clear:.4f}, mean_conf={res_clear.mean_word_confidence}")
    assert wer_clear < 0.20

    # 2. Low-volume speech (-24 dB)
    data, sr = sf.read(list03_wav, dtype="float32")
    if data.ndim > 1:
        data = np.mean(data, axis=1)
    low_vol_path = os.path.join(tempfile.gettempdir(), "bench_low_vol.wav")
    noisy_path = os.path.join(tempfile.gettempdir(), "bench_noisy.wav")
    sapi_path = os.path.join(tempfile.gettempdir(), "bench_sapi_prompt.wav")
    try:
        sf.write(low_vol_path, data * 0.06, sr)
        res_low = transcribe_wav(low_vol_path, "bench-low")
        wer_low = compute_wer(ref_list03, res_low.transcript)
        print(f"[WER low-volume -24dB] WER={wer_low:.4f}, warnings={res_low.audio_quality_warnings}")
        assert wer_low < 0.25

        # 3. Noisy speech (~12 dB SNR)
        rng = np.random.default_rng(42)
        rms_sig = float(np.sqrt(np.mean(data ** 2)))
        noise = rng.normal(0.0, rms_sig * 0.25, size=len(data)).astype(np.float32)
        sf.write(noisy_path, np.clip(data + noise, -0.99, 0.99), sr)
        res_noisy = transcribe_wav(noisy_path, "bench-noisy")
        wer_noisy = compute_wer(ref_list03, res_noisy.transcript)
        print(f"[WER noisy ~12dB SNR] WER={wer_noisy:.4f}, mean_conf={res_noisy.mean_word_confidence}")
        assert wer_noisy < 0.30

        # 4. Exact prompt sentence with easier/harder + meaningful friendships + final instruction
        ref_prompt = (
            "Do you think it is easier or harder to build meaningful friendships today "
            "compared to ten years ago? Share your reasons."
        )
        _sapi_tts_wav(ref_prompt, sapi_path)
        res_prompt = transcribe_wav(sapi_path, "bench-prompt")
        wer_prompt = compute_wer(ref_prompt, res_prompt.transcript)
        print(f"[WER prompt sentence] WER={wer_prompt:.4f}, transcript={res_prompt.transcript!r}")
        assert "easier" in res_prompt.transcript.lower()
        assert "harder" in res_prompt.transcript.lower()
        assert "friendships" in res_prompt.transcript.lower()
    finally:
        for p in (low_vol_path, noisy_path, sapi_path):
            if os.path.exists(p):
                os.remove(p)


def test_re_evaluate_endpoint_and_missing_transcript_guard(monkeypatch):
    from app.config import get_settings

    monkeypatch.setenv("AI_PROVIDER", "local")
    monkeypatch.setenv("OLLAMA_BASE_URL", "http://127.0.0.1:19999")
    get_settings.cache_clear()
    try:
        # Empty transcript must return 422 explaining audio was deleted
        resp_empty = client.post(
            "/api/speaking/re-evaluate",
            json={
                "request_id": "re-1",
                "question_id": "PO-01",
                "question_prompt": "Test question?",
                "part": "open_response",
                "transcript": "",
                "acoustic_metrics": {},
            },
        )
        assert resp_empty.status_code == 422

        # Valid transcript with Ollama offline must return ai_status="unavailable", part_score=None
        resp_valid = client.post(
            "/api/speaking/re-evaluate",
            json={
                "request_id": "re-2",
                "question_id": "PO-01",
                "question_prompt": "Test question?",
                "part": "open_response",
                "transcript": "I prefer working with a small team because we can share ideas quickly.",
                "acoustic_metrics": {"duration_seconds": 12.0, "words_per_minute": 130.0},
            },
        )
        assert resp_valid.status_code == 200
        body = resp_valid.json()
        assert body["ai_status"] == "unavailable"
        assert body["part_score"] is None
    finally:
        get_settings.cache_clear()
