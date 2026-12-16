export type AssessmentStage =
  | 'welcome'
  | 'device_check'
  | 'instructions'
  | 'open_response'
  | 'challenge'
  | 'pronunciation'
  | 'listening'
  | 'reading'
  | 'evaluating'
  | 'report'

export interface HealthResponse {
  status: 'ok' | 'degraded'
  service: string
  version: string
  ffmpeg_available: boolean
  persistence_enabled: boolean
}

export interface ModelComponentStatus {
  available: boolean
  loaded: boolean
  name: string
  device?: string | null
  detail: string
}

export interface HardwareDiagnostics {
  cpu_count: number
  ram_total_gb: number
  ram_available_gb: number
  gpu_detected: boolean
  gpu_name?: string | null
  gpu_vram_mb?: number | null
}

export interface ModelsStatusResponse {
  ai_provider: string
  whisper: ModelComponentStatus
  llm: ModelComponentStatus
  pronunciation: ModelComponentStatus
  hardware: HardwareDiagnostics
  warnings: string[]
}

export interface SpeakingQuestion {
  id: string
  category: string
  category_name: string
  prompt: string
  part: 'open_response' | 'challenge'
  time_limit_seconds: number
}

export interface PronunciationPassage {
  id: string
  title: string
  text: string
  prep_seconds: number
  record_seconds: number
}

export interface ObjectiveQuestionPublic {
  id: string
  skill: string
  prompt: string
  options: string[]
}

export interface ListeningItemPublic {
  id: string
  title: string
  category: string
  speaker_profile: string
  audio_url: string
  questions: ObjectiveQuestionPublic[]
}

export interface ReadingPassagePublic {
  id: string
  level: string
  title: string
  text: string
  questions: ObjectiveQuestionPublic[]
}

export interface AssessmentConfig {
  attempt_seed: string
  open_response_questions: SpeakingQuestion[]
  challenge_questions: SpeakingQuestion[]
  pronunciation_passage: PronunciationPassage
  listening_items: ListeningItemPublic[]
  reading_passages: ReadingPassagePublic[]
  weights: Record<string, number>
  passing_threshold: number
}

export interface AudioValidationResponse {
  valid: boolean
  request_id: string
  duration_seconds: number
  sample_rate: number
  rms_db: number
  peak_db: number
  speech_detected: boolean
  message: string
}

export interface DimensionScore {
  score: number | null
  confidence: 'high' | 'medium' | 'low' | 'insufficient_evidence'
  evidence: string[]
  notes: string
}

export interface SpeakingEvaluationResult {
  request_id: string
  question_id: string
  part: 'open_response' | 'challenge'
  transcript: string
  duration_seconds: number
  fluency: DimensionScore
  grammar: DimensionScore
  vocabulary: DimensionScore
  coherence: DimensionScore
  relevance: DimensionScore
  part_score: number | null
  strengths: string[]
  weaknesses: string[]
  grammar_examples: string[]
  vocabulary_recommendations: string[]
  fluency_recommendations: string[]
  ai_status: 'completed' | 'unavailable' | 'error'
  ai_detail: string
  transcription_low_confidence?: boolean
  transcription_warnings?: string[]
  uncertain_words?: string[]
  acoustic_metrics: Record<string, unknown>
}

export interface PronunciationWordFinding {
  word: string
  status: 'clear' | 'needs_review' | 'missed_or_substituted'
  confidence: number
  note: string
}

export interface PronunciationEvaluationResult {
  request_id: string
  passage_id: string
  transcript: string
  duration_seconds: number
  overall_score: number | null
  confidence: 'high' | 'medium' | 'low' | 'insufficient_evidence'
  words_per_minute: number
  articulation_rate_wpm: number
  pause_count: number
  total_pause_seconds: number
  speech_clarity_score: number
  rhythm_consistency_score: number
  word_accuracy_rate: number
  word_stress_score: number | null
  phoneme_analysis_supported: boolean
  phoneme_limitation_note: string
  clear_words: string[]
  words_needing_improvement: PronunciationWordFinding[]
  sound_patterns: string[]
  practice_suggestions: string[]
  evidence: string[]
}

export interface ObjectiveAnswerIn {
  question_id: string
  selected_index: number | null
}

export interface ObjectiveQuestionReview {
  question_id: string
  item_id: string
  item_title: string
  skill: string
  prompt: string
  options: string[]
  selected_index: number | null
  correct_index: number
  is_correct: boolean
  explanation: string
}

export interface PartScoreBreakdown {
  part_key: string
  part_label: string
  raw_score: number | null
  weight: number
  weighted_contribution: number | null
  status: 'scored' | 'missing_or_incomplete'
  detail: string
}

export interface LanguageSkillSummary {
  skill: string
  score: number | null
  confidence: string
  summary: string
}

export interface CandidateReportResponse {
  attempt_seed: string
  started_at_iso: string
  completed_at_iso: string
  completion_status: 'complete' | 'partial_evaluation'
  overall_score: number | null
  result: 'PASS' | 'FAIL' | 'INCOMPLETE'
  passing_threshold: number
  part_scores: PartScoreBreakdown[]
  language_skills: LanguageSkillSummary[]
  open_response_results: SpeakingEvaluationResult[]
  challenge_results: SpeakingEvaluationResult[]
  pronunciation_result: PronunciationEvaluationResult | null
  listening_reviews: ObjectiveQuestionReview[]
  reading_reviews: ObjectiveQuestionReview[]
  overall_strengths: string[]
  overall_weaknesses: string[]
  recommendations: string[]
  scoring_audit_notes: string[]
}
