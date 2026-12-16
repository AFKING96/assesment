from typing import Dict, List, Optional, Tuple

from app.schemas import (
    CandidateReportResponse,
    FinalAssessmentRequest,
    LanguageSkillSummary,
    ObjectiveAnswerIn,
    ObjectiveQuestionReview,
    PartScoreBreakdown,
    SpeakingEvaluationResult,
)
from app.services.content_bank import get_listening_answer_key, get_reading_answer_key

WEIGHTS = {
    "open_response": 0.25,
    "challenge": 0.20,
    "pronunciation": 0.20,
    "listening": 0.15,
    "reading": 0.20,
}
PASSING_THRESHOLD = 8.00


def _validate_score(value: Optional[float], label: str) -> Optional[float]:
    if value is None:
        return None
    if not (0.0 <= value <= 10.0):
        raise ValueError(f"Score for {label} ({value}) is outside valid range [0.0, 10.0].")
    return round(float(value), 2)


def score_objective_section(
    answer_key_rows: List[Dict],
    candidate_answers: List[ObjectiveAnswerIn],
) -> Tuple[float, List[ObjectiveQuestionReview]]:
    answer_map = {a.question_id: a.selected_index for a in candidate_answers}
    reviews: List[ObjectiveQuestionReview] = []
    correct_count = 0

    for row in answer_key_rows:
        qid = row["question_id"]
        selected = answer_map.get(qid, None)
        correct_idx = int(row["correct_index"])
        is_correct = selected is not None and selected == correct_idx
        if is_correct:
            correct_count += 1
        reviews.append(
            ObjectiveQuestionReview(
                question_id=qid,
                item_id=row["item_id"],
                item_title=row["item_title"],
                skill=row["skill"],
                prompt=row["prompt"],
                options=row["options"],
                selected_index=selected,
                correct_index=correct_idx,
                is_correct=is_correct,
                explanation=row["explanation"],
            )
        )

    total = len(answer_key_rows)
    if total == 0:
        raise ValueError("Objective answer key is empty.")
    score_out_of_10 = round((correct_count / total) * 10.0, 2)
    return score_out_of_10, reviews


def _average_speaking_part(
    results: List[SpeakingEvaluationResult],
    expected_count: int,
    label: str,
) -> Tuple[Optional[float], str]:
    if len(results) < expected_count:
        return None, f"Expected {expected_count} responses for {label}, received {len(results)}."
    valid_scores: List[float] = []
    for r in results:
        s = _validate_score(r.part_score, f"{label}:{r.question_id}")
        if s is not None:
            valid_scores.append(s)
    if len(valid_scores) < expected_count:
        issues = [r.ai_detail for r in results if r.part_score is None and r.ai_detail]
        detail = "; ".join(dict.fromkeys(issues)) or f"Incomplete AI evaluation for {label}."
        return None, detail
    return round(sum(valid_scores) / len(valid_scores), 2), f"Averaged across {len(valid_scores)} responses."


def _aggregate_dimension(
    results: List[SpeakingEvaluationResult],
    attr: str,
) -> Tuple[Optional[float], str, str]:
    scores: List[float] = []
    confs: List[str] = []
    notes: List[str] = []
    for r in results:
        dim = getattr(r, attr)
        if dim.score is not None:
            scores.append(_validate_score(dim.score, attr) or 0.0)
        confs.append(dim.confidence)
        if dim.notes:
            notes.append(dim.notes)
    if not scores:
        return None, "insufficient_evidence", notes[0] if notes else "Insufficient evidence or AI model unavailable."
    avg = round(sum(scores) / len(scores), 2)
    conf = "high" if all(c == "high" for c in confs) else ("low" if any(c in ("low", "insufficient_evidence") for c in confs) else "medium")
    return avg, conf, notes[0] if notes else "Evaluated across speaking responses."


def generate_candidate_report(payload: FinalAssessmentRequest) -> CandidateReportResponse:
    audit_notes: List[str] = []

    open_score, open_detail = _average_speaking_part(payload.open_response_results, 3, "Open Response")
    challenge_score, challenge_detail = _average_speaking_part(payload.challenge_results, 2, "Challenge Questions")

    if payload.pronunciation_result and payload.pronunciation_result.overall_score is not None:
        pron_score = _validate_score(payload.pronunciation_result.overall_score, "Pronunciation")
        pron_detail = f"Confidence: {payload.pronunciation_result.confidence}."
    else:
        pron_score = None
        pron_detail = "Pronunciation evaluation incomplete or insufficient speech captured."

    listening_score, listening_reviews = score_objective_section(
        get_listening_answer_key(), payload.listening_answers
    )
    reading_score, reading_reviews = score_objective_section(
        get_reading_answer_key(), payload.reading_answers
    )

    parts_raw = [
        ("open_response", "Speaking — Open Response", open_score, WEIGHTS["open_response"], open_detail),
        ("challenge", "Speaking — Challenge Questions", challenge_score, WEIGHTS["challenge"], challenge_detail),
        ("pronunciation", "Pronunciation Assessment", pron_score, WEIGHTS["pronunciation"], pron_detail),
        ("listening", "Listening Comprehension", listening_score, WEIGHTS["listening"], f"{sum(1 for r in listening_reviews if r.is_correct)}/{len(listening_reviews)} correct"),
        ("reading", "Reading Comprehension", reading_score, WEIGHTS["reading"], f"{sum(1 for r in reading_reviews if r.is_correct)}/{len(reading_reviews)} correct"),
    ]

    part_breakdowns: List[PartScoreBreakdown] = []
    all_scored = True
    weighted_sum = 0.0

    for key, label, raw, weight, detail in parts_raw:
        if raw is None:
            all_scored = False
            audit_notes.append(f"{label} could not be scored: {detail}")
            part_breakdowns.append(
                PartScoreBreakdown(
                    part_key=key,
                    part_label=label,
                    raw_score=None,
                    weight=weight,
                    weighted_contribution=None,
                    status="missing_or_incomplete",
                    detail=detail,
                )
            )
        else:
            contrib = round(raw * weight, 4)
            weighted_sum += contrib
            part_breakdowns.append(
                PartScoreBreakdown(
                    part_key=key,
                    part_label=label,
                    raw_score=raw,
                    weight=weight,
                    weighted_contribution=round(contrib, 2),
                    status="scored",
                    detail=detail,
                )
            )

    if all_scored:
        overall_score: Optional[float] = round(weighted_sum, 2)
        result = "PASS" if overall_score >= PASSING_THRESHOLD else "FAIL"
        completion_status = "complete"
    else:
        overall_score = None
        result = "INCOMPLETE"
        completion_status = "partial_evaluation"
        audit_notes.append(
            "Overall PASS/FAIL was not computed because one or more required parts lack a valid evaluation (missing parts are never silently treated as 0)."
        )

    all_speaking = list(payload.open_response_results) + list(payload.challenge_results)
    flu_s, flu_c, flu_n = _aggregate_dimension(all_speaking, "fluency")
    grm_s, grm_c, grm_n = _aggregate_dimension(all_speaking, "grammar")
    voc_s, voc_c, voc_n = _aggregate_dimension(all_speaking, "vocabulary")
    coh_s, coh_c, coh_n = _aggregate_dimension(all_speaking, "coherence")
    rel_s, rel_c, rel_n = _aggregate_dimension(all_speaking, "relevance")

    language_skills = [
        LanguageSkillSummary(skill="Fluency", score=flu_s, confidence=flu_c, summary=flu_n),
        LanguageSkillSummary(skill="Grammar", score=grm_s, confidence=grm_c, summary=grm_n),
        LanguageSkillSummary(skill="Vocabulary", score=voc_s, confidence=voc_c, summary=voc_n),
        LanguageSkillSummary(
            skill="Pronunciation",
            score=pron_score,
            confidence=payload.pronunciation_result.confidence if payload.pronunciation_result else "insufficient_evidence",
            summary=payload.pronunciation_result.phoneme_limitation_note if payload.pronunciation_result else pron_detail,
        ),
        LanguageSkillSummary(skill="Coherence", score=coh_s, confidence=coh_c, summary=coh_n),
        LanguageSkillSummary(skill="Relevance", score=rel_s, confidence=rel_c, summary=rel_n),
    ]

    strengths: List[str] = []
    weaknesses: List[str] = []
    recommendations: List[str] = []

    for r in all_speaking:
        strengths.extend(r.strengths)
        weaknesses.extend(r.weaknesses)
        recommendations.extend(r.grammar_examples)
        recommendations.extend(r.vocabulary_recommendations)
        recommendations.extend(r.fluency_recommendations)

    if payload.pronunciation_result:
        recommendations.extend(payload.pronunciation_result.practice_suggestions)

    if listening_score >= 8.0:
        strengths.append(f"Strong Listening Comprehension ({listening_score:.2f}/10).")
    else:
        weaknesses.append(f"Listening Comprehension scored {listening_score:.2f}/10; review missed detail and intention questions below.")

    if reading_score >= 8.0:
        strengths.append(f"Strong Reading Comprehension ({reading_score:.2f}/10).")
    else:
        weaknesses.append(f"Reading Comprehension scored {reading_score:.2f}/10; focus on inference and vocabulary-in-context questions.")

    return CandidateReportResponse(
        attempt_seed=payload.attempt_seed,
        started_at_iso=payload.started_at_iso,
        completed_at_iso=payload.completed_at_iso,
        completion_status=completion_status,  # type: ignore[arg-type]
        overall_score=overall_score,
        result=result,  # type: ignore[arg-type]
        passing_threshold=PASSING_THRESHOLD,
        part_scores=part_breakdowns,
        language_skills=language_skills,
        open_response_results=payload.open_response_results,
        challenge_results=payload.challenge_results,
        pronunciation_result=payload.pronunciation_result,
        listening_reviews=listening_reviews,
        reading_reviews=reading_reviews,
        overall_strengths=list(dict.fromkeys(strengths))[:8],
        overall_weaknesses=list(dict.fromkeys(weaknesses))[:8],
        recommendations=list(dict.fromkeys(recommendations))[:10],
        scoring_audit_notes=audit_notes,
    )
