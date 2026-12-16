from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    service: str = "English Assessment Simulator API"
    version: str = "1.0.0"
    ffmpeg_available: bool
    persistence_enabled: bool = False


class HardwareDiagnostics(BaseModel):
    cpu_count: int
    ram_total_gb: float
    ram_available_gb: float
    gpu_detected: bool
    gpu_name: Optional[str] = None
    gpu_vram_mb: Optional[int] = None


class ModelComponentStatus(BaseModel):
    available: bool
    loaded: bool = False
    name: str
    device: Optional[str] = None
    detail: str


class ModelsStatusResponse(BaseModel):
    ai_provider: str
    whisper: ModelComponentStatus
    llm: ModelComponentStatus
    pronunciation: ModelComponentStatus
    hardware: HardwareDiagnostics
    warnings: List[str] = Field(default_factory=list)


class SpeakingQuestionOut(BaseModel):
    id: str
    category: str
    category_name: str
    prompt: str
    part: Literal["open_response", "challenge"]
    time_limit_seconds: int


class PronunciationPassageOut(BaseModel):
    id: str
    title: str
    text: str
    prep_seconds: int = 8
    record_seconds: int = 60


class ObjectiveQuestionPublic(BaseModel):
    id: str
    skill: str
    prompt: str
    options: List[str]


class ListeningItemPublic(BaseModel):
    id: str
    title: str
    category: str
    speaker_profile: str
    audio_url: str
    questions: List[ObjectiveQuestionPublic]


class ReadingPassagePublic(BaseModel):
    id: str
    level: str
    title: str
    text: str
    questions: List[ObjectiveQuestionPublic]


class AssessmentConfigResponse(BaseModel):
    attempt_seed: str
    open_response_questions: List[SpeakingQuestionOut]
    challenge_questions: List[SpeakingQuestionOut]
    pronunciation_passage: PronunciationPassageOut
    listening_items: List[ListeningItemPublic]
    reading_passages: List[ReadingPassagePublic]
    weights: Dict[str, float]
    passing_threshold: float = 8.00


class AudioValidationResponse(BaseModel):
    valid: bool
    request_id: str
    duration_seconds: float
    sample_rate: int
    rms_db: float
    peak_db: float
    speech_detected: bool
    message: str


class WordTiming(BaseModel):
    word: str
    start: float
    end: float
    probability: float


class SegmentTiming(BaseModel):
    start: float
    end: float
    text: str
    avg_logprob: float
    no_speech_prob: float


class TranscriptionResponse(BaseModel):
    request_id: str
    transcript: str
    duration_seconds: float
    language: str
    language_probability: float
    mean_word_confidence: float
    words: List[WordTiming] = Field(default_factory=list)
    segments: List[SegmentTiming] = Field(default_factory=list)
    uncertain_words: List[str] = Field(default_factory=list)
    audio_quality_warnings: List[str] = Field(default_factory=list)
    low_confidence: bool = False
    limitations: List[str] = Field(default_factory=list)


class DimensionScore(BaseModel):
    score: Optional[float] = Field(default=None, ge=0.0, le=10.0)
    confidence: Literal["high", "medium", "low", "insufficient_evidence"]
    evidence: List[str] = Field(default_factory=list)
    notes: str


class SpeakingEvaluationResult(BaseModel):
    request_id: str
    question_id: str
    part: Literal["open_response", "challenge"]
    transcript: str
    duration_seconds: float
    fluency: DimensionScore
    grammar: DimensionScore
    vocabulary: DimensionScore
    coherence: DimensionScore
    relevance: DimensionScore
    part_score: Optional[float] = Field(default=None, ge=0.0, le=10.0)
    strengths: List[str] = Field(default_factory=list)
    weaknesses: List[str] = Field(default_factory=list)
    grammar_examples: List[str] = Field(default_factory=list)
    vocabulary_recommendations: List[str] = Field(default_factory=list)
    fluency_recommendations: List[str] = Field(default_factory=list)
    ai_status: Literal["completed", "unavailable", "error"]
    ai_detail: str = ""
    transcription_low_confidence: bool = False
    transcription_warnings: List[str] = Field(default_factory=list)
    uncertain_words: List[str] = Field(default_factory=list)
    acoustic_metrics: Dict[str, Any] = Field(default_factory=dict)


class ReEvaluateSpeakingRequest(BaseModel):
    request_id: str
    question_id: str
    question_prompt: str
    part: Literal["open_response", "challenge"]
    transcript: str
    acoustic_metrics: Dict[str, Any] = Field(default_factory=dict)
    transcription_low_confidence: bool = False
    transcription_warnings: List[str] = Field(default_factory=list)
    uncertain_words: List[str] = Field(default_factory=list)


class PronunciationWordFinding(BaseModel):
    word: str
    status: Literal["clear", "needs_review", "missed_or_substituted"]
    confidence: float
    note: str


class PronunciationEvaluationResult(BaseModel):
    request_id: str
    passage_id: str
    transcript: str
    duration_seconds: float
    overall_score: Optional[float] = Field(default=None, ge=0.0, le=10.0)
    confidence: Literal["high", "medium", "low", "insufficient_evidence"]
    words_per_minute: float
    articulation_rate_wpm: float
    pause_count: int
    total_pause_seconds: float
    speech_clarity_score: float
    rhythm_consistency_score: float
    word_accuracy_rate: float
    word_stress_score: Optional[float] = None
    phoneme_analysis_supported: bool = False
    phoneme_limitation_note: str
    clear_words: List[str] = Field(default_factory=list)
    words_needing_improvement: List[PronunciationWordFinding] = Field(default_factory=list)
    sound_patterns: List[str] = Field(default_factory=list)
    practice_suggestions: List[str] = Field(default_factory=list)
    evidence: List[str] = Field(default_factory=list)


class ObjectiveAnswerIn(BaseModel):
    question_id: str
    selected_index: Optional[int] = None


class FinalAssessmentRequest(BaseModel):
    attempt_seed: str
    started_at_iso: str
    completed_at_iso: str
    open_response_results: List[SpeakingEvaluationResult]
    challenge_results: List[SpeakingEvaluationResult]
    pronunciation_result: Optional[PronunciationEvaluationResult] = None
    listening_answers: List[ObjectiveAnswerIn]
    reading_answers: List[ObjectiveAnswerIn]


class ObjectiveQuestionReview(BaseModel):
    question_id: str
    item_id: str
    item_title: str
    skill: str
    prompt: str
    options: List[str]
    selected_index: Optional[int]
    correct_index: int
    is_correct: bool
    explanation: str


class PartScoreBreakdown(BaseModel):
    part_key: str
    part_label: str
    raw_score: Optional[float]
    weight: float
    weighted_contribution: Optional[float]
    status: Literal["scored", "missing_or_incomplete"]
    detail: str = ""


class LanguageSkillSummary(BaseModel):
    skill: str
    score: Optional[float]
    confidence: str
    summary: str


class CandidateReportResponse(BaseModel):
    attempt_seed: str
    started_at_iso: str
    completed_at_iso: str
    completion_status: Literal["complete", "partial_evaluation"]
    overall_score: Optional[float]
    result: Literal["PASS", "FAIL", "INCOMPLETE"]
    passing_threshold: float = 8.00
    part_scores: List[PartScoreBreakdown]
    language_skills: List[LanguageSkillSummary]
    open_response_results: List[SpeakingEvaluationResult]
    challenge_results: List[SpeakingEvaluationResult]
    pronunciation_result: Optional[PronunciationEvaluationResult]
    listening_reviews: List[ObjectiveQuestionReview]
    reading_reviews: List[ObjectiveQuestionReview]
    overall_strengths: List[str]
    overall_weaknesses: List[str]
    recommendations: List[str]
    scoring_audit_notes: List[str] = Field(default_factory=list)
