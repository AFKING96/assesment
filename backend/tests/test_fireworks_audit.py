import asyncio
import time
import pytest

from app.config import get_settings
from app.services.ai_provider import ExternalAIProvider


def test_fireworks_failure_modes(monkeypatch):
    provider = ExternalAIProvider()
    metrics = {"duration_seconds": 15.0, "words_per_minute": 120.0, "pause_count": 2}
    sample_transcript = "I enjoy working in a collaborative team because different perspectives improve the final result."

    # 1. Invalid API key -> immediate 401/403 unavailable without retrying
    monkeypatch.setenv("AI_PROVIDER", "external")
    monkeypatch.setenv("EXTERNAL_AI_BASE_URL", "https://api.fireworks.ai/inference/v1")
    monkeypatch.setenv("EXTERNAL_AI_API_KEY", "fw_invalid_test_key_000")
    monkeypatch.setenv("EXTERNAL_AI_MODEL", "accounts/fireworks/models/deepseek-v4p1-flash-1214")
    get_settings.cache_clear()

    st_bad = asyncio.run(provider.check_status())
    assert st_bad["available"] is False
    assert "authentication failed" in st_bad["detail"].lower()

    res_bad = asyncio.run(
        provider.evaluate_speaking("fail-auth", "PO-02", "Team vs solo?", "open_response", sample_transcript, metrics)
    )
    assert res_bad.ai_status == "unavailable"
    assert res_bad.part_score is None
    assert "authentication failed" in res_bad.ai_detail.lower()

    # 2. Unreachable endpoint -> safe unavailable
    monkeypatch.setenv("EXTERNAL_AI_BASE_URL", "http://127.0.0.1:19998/v1")
    get_settings.cache_clear()
    res_down = asyncio.run(
        provider.evaluate_speaking("fail-down", "PO-02", "Team vs solo?", "open_response", sample_transcript, metrics)
    )
    assert res_down.ai_status == "unavailable"
    assert res_down.part_score is None

    # 3. Very short transcript -> local insufficient_evidence without calling Fireworks
    res_short = asyncio.run(
        provider.evaluate_speaking("short-1", "PO-02", "Team vs solo?", "open_response", "Yes.", metrics)
    )
    assert res_short.ai_status == "completed"
    assert res_short.part_score is None
    assert res_short.fluency.confidence == "insufficient_evidence"

    get_settings.cache_clear()


def test_fireworks_live_quality_suite():
    settings = get_settings()
    if settings.ai_provider != "external" or not settings.external_ai_api_key:
        pytest.skip("External Fireworks provider not configured in .env")

    provider = ExternalAIProvider()
    status = asyncio.run(provider.check_status())
    assert status["available"] is True, f"Fireworks status failed: {status}"

    prompt = "Do you prefer working independently on a project or collaborating closely with a team? Explain how your personality fits that preference."
    cases = [
        (
            "strong",
            "I genuinely prefer collaborating with a focused team, especially on complex projects. Because I am naturally communicative and enjoy brainstorming, bouncing ideas off colleagues helps me spot blind spots early. For example, last semester I worked with three classmates on a research presentation, and dividing tasks according to each person's strengths made our final delivery much stronger than working alone.",
            {"duration_seconds": 28.0, "words_per_minute": 135.0, "articulation_rate_wpm": 146.0, "pause_count": 3, "total_pause_seconds": 1.1, "hesitation_count": 0, "speech_clarity_score": 8.8, "rhythm_consistency_score": 8.5},
        ),
        (
            "average",
            "I like working in a team most of the time. When we have a big project, it is good to share the work so nobody gets too stressed. Sometimes I also like working alone when I need to focus quietly, so it depends on the task.",
            {"duration_seconds": 20.0, "words_per_minute": 118.0, "articulation_rate_wpm": 130.0, "pause_count": 4, "total_pause_seconds": 1.8, "hesitation_count": 1, "speech_clarity_score": 7.8, "rhythm_consistency_score": 7.5},
        ),
        (
            "weak_grammar",
            "Um, I think team is good, because people can helps each other. When I working alone, I am feel very boring and sometime I not finish my work on time. So I liking team more.",
            {"duration_seconds": 19.0, "words_per_minute": 95.0, "articulation_rate_wpm": 112.0, "pause_count": 6, "total_pause_seconds": 3.0, "hesitation_count": 2, "speech_clarity_score": 6.8, "rhythm_consistency_score": 6.2},
        ),
        (
            "off_topic",
            "Yesterday I went to the supermarket to buy apples, bread, and coffee. The weather was sunny and the bus arrived ten minutes late, so I walked home instead.",
            {"duration_seconds": 15.0, "words_per_minute": 125.0, "articulation_rate_wpm": 135.0, "pause_count": 2, "total_pause_seconds": 0.8, "hesitation_count": 0, "speech_clarity_score": 8.5, "rhythm_consistency_score": 8.2},
        ),
    ]

    scores = {}
    for label, transcript, metrics in cases:
        t0 = time.perf_counter()
        res = asyncio.run(
            provider.evaluate_speaking(f"qual-{label}", "PO-02", prompt, "open_response", transcript, metrics)
        )
        ms = (time.perf_counter() - t0) * 1000
        assert res.ai_status == "completed", f"{label} failed: {res.ai_detail}"
        assert res.part_score is not None
        scores[label] = res.part_score
        print(
            f"\n[Fireworks {label}] {ms:.0f}ms | part={res.part_score} | "
            f"F={res.fluency.score} G={res.grammar.score} V={res.vocabulary.score} "
            f"C={res.coherence.score} R={res.relevance.score}"
        )

    assert scores["strong"] > scores["average"] > scores["weak_grammar"]
    assert scores["off_topic"] < scores["strong"]
