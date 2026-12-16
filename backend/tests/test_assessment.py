import glob
import json
import os
import tempfile
from fastapi.testclient import TestClient

from app.main import app
from app.schemas import (
    DimensionScore,
    FinalAssessmentRequest,
    ObjectiveAnswerIn,
    PronunciationEvaluationResult,
    SpeakingEvaluationResult,
)
from app.services.content_bank import (
    get_listening_answer_key,
    get_reading_answer_key,
    load_speaking_bank,
    select_speaking_questions,
)
from app.services.scoring_engine import generate_candidate_report, score_objective_section

client = TestClient(app)


def _make_speaking_result(qid: str, part: str, score: float | None, ai_status: str = "completed") -> SpeakingEvaluationResult:
    dim = DimensionScore(score=score, confidence="medium" if score is not None else "insufficient_evidence", evidence=["Sample evidence"], notes="Test note")
    return SpeakingEvaluationResult(
        request_id=f"req-{qid}",
        question_id=qid,
        part=part,  # type: ignore[arg-type]
        transcript="Sample candidate response for automated testing.",
        duration_seconds=35.0,
        fluency=dim,
        grammar=dim,
        vocabulary=dim,
        coherence=dim,
        relevance=dim,
        part_score=score,
        strengths=["Clear structure"] if score is not None else [],
        weaknesses=[],
        ai_status=ai_status,  # type: ignore[arg-type]
        ai_detail="Test",
    )


def _make_pron_result(score: float | None) -> PronunciationEvaluationResult:
    return PronunciationEvaluationResult(
        request_id="req-pron",
        passage_id="PRON-01",
        transcript="Effective communication depends on more than just choosing the right words.",
        duration_seconds=25.0,
        overall_score=score,
        confidence="medium" if score is not None else "insufficient_evidence",
        words_per_minute=132.0,
        articulation_rate_wpm=145.0,
        pause_count=3,
        total_pause_seconds=1.1,
        speech_clarity_score=8.5,
        rhythm_consistency_score=8.2,
        word_accuracy_rate=0.92,
        word_stress_score=8.0,
        phoneme_analysis_supported=False,
        phoneme_limitation_note="Phoneme-level forced alignment not active.",
    )


def test_question_bank_structure():
    bank = load_speaking_bank()
    assert len(bank) == 30
    categories = {}
    for q in bank:
        categories[q["category"]] = categories.get(q["category"], 0) + 1
    assert len(categories) == 6
    assert all(count == 5 for count in categories.values())

    open_q, chal_q = select_speaking_questions("seed-123")
    assert [q.time_limit_seconds for q in open_q] == [40, 60, 100]
    assert [q.time_limit_seconds for q in chal_q] == [90, 90]
    selected_ids = [q.id for q in open_q] + [q.id for q in chal_q]
    assert len(set(selected_ids)) == 5


def test_reading_and_listening_structure_and_scoring():
    cfg = client.get("/api/assessment/config").json()
    assert len(cfg["reading_passages"]) == 3
    total_reading_q = sum(len(p["questions"]) for p in cfg["reading_passages"])
    assert total_reading_q == 12

    read_keys = get_reading_answer_key()
    all_correct = [ObjectiveAnswerIn(question_id=r["question_id"], selected_index=r["correct_index"]) for r in read_keys]
    score_10, reviews = score_objective_section(read_keys, all_correct)
    assert score_10 == 10.0
    assert all(r.is_correct for r in reviews)

    # Missing answers handled cleanly
    half_answers = all_correct[:6]
    score_5, _ = score_objective_section(read_keys, half_answers)
    assert score_5 == 5.0


def test_weighted_scoring_and_exact_threshold():
    listen_keys = get_listening_answer_key()
    read_keys = get_reading_answer_key()
    # 8.00 across every part => exact 8.00 PASS
    listen_8 = [
        ObjectiveAnswerIn(question_id=r["question_id"], selected_index=r["correct_index"] if i < 8 else 99)
        for i, r in enumerate(listen_keys)
    ]
    read_8 = [
        ObjectiveAnswerIn(question_id=r["question_id"], selected_index=r["correct_index"] if i < 10 else 99)
        for i, r in enumerate(read_keys)
    ]
    # 10/12 reading = 8.33, 8/10 listening = 8.00 -> adjust speaking to hit exact 8.00:
    # Let's use 10.0 listening (10/10), 10.0 reading (12/12), and 6.0 open, 7.5 challenge, 7.5 pron:
    # 6.0*0.25 (1.50) + 7.5*0.20 (1.50) + 7.5*0.20 (1.50) + 10*0.15 (1.50) + 10*0.20 (2.00) = 8.00!
    listen_10 = [ObjectiveAnswerIn(question_id=r["question_id"], selected_index=r["correct_index"]) for r in listen_keys]
    read_10 = [ObjectiveAnswerIn(question_id=r["question_id"], selected_index=r["correct_index"]) for r in read_keys]

    req_pass = FinalAssessmentRequest(
        attempt_seed="test-pass",
        started_at_iso="2026-12-16T12:00:00Z",
        completed_at_iso="2026-12-16T12:20:00Z",
        open_response_results=[
            _make_speaking_result("Q1", "open_response", 6.0),
            _make_speaking_result("Q2", "open_response", 6.0),
            _make_speaking_result("Q3", "open_response", 6.0),
        ],
        challenge_results=[
            _make_speaking_result("C1", "challenge", 7.5),
            _make_speaking_result("C2", "challenge", 7.5),
        ],
        pronunciation_result=_make_pron_result(7.5),
        listening_answers=listen_10,
        reading_answers=read_10,
    )
    rep_pass = generate_candidate_report(req_pass)
    assert rep_pass.overall_score == 8.00
    assert rep_pass.result == "PASS"

    # Below 8.00 => FAIL (drop pron to 7.4 -> 7.98)
    req_fail = req_pass.model_copy(update={"pronunciation_result": _make_pron_result(7.4)})
    rep_fail = generate_candidate_report(req_fail)
    assert rep_fail.overall_score == 7.98
    assert rep_fail.result == "FAIL"

    # Missing AI evaluation must NOT be treated as 0
    req_inc = req_pass.model_copy(
        update={
            "open_response_results": [
                _make_speaking_result("Q1", "open_response", None, "unavailable"),
                _make_speaking_result("Q2", "open_response", 8.0),
                _make_speaking_result("Q3", "open_response", 8.0),
            ]
        }
    )
    rep_inc = generate_candidate_report(req_inc)
    assert rep_inc.overall_score is None
    assert rep_inc.result == "INCOMPLETE"
    assert rep_inc.completion_status == "partial_evaluation"


def test_real_audio_validation_transcription_pronunciation_and_temp_cleanup():
    sample_wav = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "public", "audio", "listening", "LIST-01.wav")
    )
    assert os.path.exists(sample_wav)

    temp_pattern = os.path.join(tempfile.gettempdir(), "engsim_*")
    before_files = set(glob.glob(temp_pattern))

    with open(sample_wav, "rb") as f:
        resp_val = client.post(
            "/api/audio/validate",
            files={"audio": ("test.wav", f, "audio/wav")},
            data={"request_id": "qa-val-1"},
        )
    assert resp_val.status_code == 200
    val_json = resp_val.json()
    assert val_json["valid"] is True
    assert val_json["speech_detected"] is True
    assert val_json["duration_seconds"] > 5.0

    # Test Faster-Whisper transcription on real spoken WAV
    with open(sample_wav, "rb") as f:
        resp_stt = client.post(
            "/api/audio/transcribe",
            files={"audio": ("test.wav", f, "audio/wav")},
            data={"request_id": "qa-stt-1"},
        )
    assert resp_stt.status_code == 200
    stt_json = resp_stt.json()
    assert "horizon" in stt_json["transcript"].lower() or "order" in stt_json["transcript"].lower()
    assert len(stt_json["words"]) > 10

    # Test Pronunciation evaluation endpoint on real spoken WAV
    with open(sample_wav, "rb") as f:
        resp_pron = client.post(
            "/api/pronunciation/evaluate",
            files={"audio": ("test.wav", f, "audio/wav")},
            data={
                "request_id": "qa-pron-1",
                "passage_id": "LIST-01",
                "expected_text": "Thank you for calling Horizon Home Goods support.",
            },
        )
    assert resp_pron.status_code == 200
    pron_json = resp_pron.json()
    assert pron_json["overall_score"] is not None
    assert pron_json["phoneme_analysis_supported"] is False
    assert pron_json["words_per_minute"] > 60

    # Test failed upload (invalid audio) still cleans up temp files
    resp_bad = client.post(
        "/api/audio/validate",
        files={"audio": ("bad.webm", b"not-valid-audio-bytes", "audio/webm")},
        data={"request_id": "qa-bad-1"},
    )
    assert resp_bad.status_code == 422

    # Test empty file (400) and unsupported MIME type (415)
    resp_empty = client.post(
        "/api/audio/validate",
        files={"audio": ("empty.webm", b"", "audio/webm")},
        data={"request_id": "qa-empty-1"},
    )
    assert resp_empty.status_code == 400

    resp_mime = client.post(
        "/api/audio/validate",
        files={"audio": ("bad.txt", b"hello", "text/plain")},
        data={"request_id": "qa-mime-1"},
    )
    assert resp_mime.status_code == 415

    after_files = set(glob.glob(temp_pattern))
    assert after_files == before_files
