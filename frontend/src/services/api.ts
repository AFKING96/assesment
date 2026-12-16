import type {
  AssessmentConfig,
  AudioValidationResponse,
  CandidateReportResponse,
  HealthResponse,
  ModelsStatusResponse,
  ObjectiveAnswerIn,
  PronunciationEvaluationResult,
  SpeakingEvaluationResult,
} from '@/types/assessment'

const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) || ''
const API_BASE = RAW_API_BASE.trim().replace(/\/+$/, '')

export type ApiErrorKind = 'offline' | 'timeout' | 'processing'

export class ApiError extends Error {
  kind: ApiErrorKind
  status?: number

  constructor(message: string, kind: ApiErrorKind, status?: number) {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
    this.status = status
  }
}

async function requestJson<T>(url: string, init?: RequestInit, timeoutMs = 15000): Promise<T> {
  if (import.meta.env.PROD && !API_BASE) {
    throw new ApiError(
      'Production backend URL is not configured (VITE_API_BASE_URL is missing). Set VITE_API_BASE_URL to your deployed FastAPI HTTPS URL in Vercel.',
      'offline',
    )
  }

  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)

  try {
    const resp = await fetch(`${API_BASE}${url}`, {
      ...init,
      signal: controller.signal,
    })
    if (!resp.ok) {
      let detail: string | null = null
      try {
        const body = await resp.json()
        if (body?.detail) detail = String(body.detail)
      } catch {
        // Non-JSON error (e.g., Vite proxy ECONNREFUSED 500/502/504 or static host 404)
      }
      if (!detail && resp.status === 404) {
        throw new ApiError(
          `Backend endpoint not found (HTTP 404 at ${API_BASE || window.location.origin}${url}). Verify VITE_API_BASE_URL points to your FastAPI backend.`,
          'offline',
          404,
        )
      }
      if (!detail && (resp.status >= 500 || resp.status === 0)) {
        throw new ApiError(
          'Backend server is offline or restarting. Verify your FastAPI backend is running and retry.',
          'offline',
          resp.status,
        )
      }
      throw new ApiError(
        detail || `Processing failed with HTTP ${resp.status}.`,
        'processing',
        resp.status,
      )
    }
    return (await resp.json()) as T
  } catch (err) {
    if (err instanceof ApiError) throw err
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(
        `Request timed out after ${Math.round(timeoutMs / 1000)}s while waiting for processing.`,
        'timeout',
      )
    }
    if (err instanceof TypeError) {
      throw new ApiError(
        'Cannot reach the assessment backend. Verify the FastAPI server is running on port 8000.',
        'offline',
      )
    }
    throw new ApiError(
      err instanceof Error ? err.message : 'Unexpected network error.',
      'processing',
    )
  } finally {
    window.clearTimeout(timer)
  }
}

export const api = {
  health: () => requestJson<HealthResponse>('/api/health', undefined, 4000),
  modelsStatus: () => requestJson<ModelsStatusResponse>('/api/models/status', undefined, 10000),
  getAssessmentConfig: () => requestJson<AssessmentConfig>('/api/assessment/config', undefined, 10000),

  validateAudio: (blob: Blob, requestId: string) => {
    const form = new FormData()
    form.append('audio', blob, `mic_test_${requestId}.webm`)
    form.append('request_id', requestId)
    return requestJson<AudioValidationResponse>(
      '/api/audio/validate',
      { method: 'POST', body: form },
      45000,
    )
  },

  evaluateSpeaking: (params: {
    blob: Blob
    requestId: string
    questionId: string
    questionPrompt: string
    part: 'open_response' | 'challenge'
  }) => {
    const form = new FormData()
    form.append('audio', params.blob, `${params.questionId}_${params.requestId}.webm`)
    form.append('request_id', params.requestId)
    form.append('question_id', params.questionId)
    form.append('question_prompt', params.questionPrompt)
    form.append('part', params.part)
    return requestJson<SpeakingEvaluationResult>(
      '/api/audio/evaluate',
      { method: 'POST', body: form },
      180000,
    )
  },

  evaluatePronunciation: (params: {
    blob: Blob
    requestId: string
    passageId: string
    expectedText: string
  }) => {
    const form = new FormData()
    form.append('audio', params.blob, `pron_${params.passageId}_${params.requestId}.webm`)
    form.append('request_id', params.requestId)
    form.append('passage_id', params.passageId)
    form.append('expected_text', params.expectedText)
    return requestJson<PronunciationEvaluationResult>(
      '/api/pronunciation/evaluate',
      { method: 'POST', body: form },
      180000,
    )
  },

  evaluateFullAssessment: (payload: {
    attempt_seed: string
    started_at_iso: string
    completed_at_iso: string
    open_response_results: SpeakingEvaluationResult[]
    challenge_results: SpeakingEvaluationResult[]
    pronunciation_result: PronunciationEvaluationResult | null
    listening_answers: ObjectiveAnswerIn[]
    reading_answers: ObjectiveAnswerIn[]
  }) =>
    requestJson<CandidateReportResponse>(
      '/api/assessment/evaluate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      30000,
    ),

  reEvaluateSpeaking: (payload: {
    request_id: string
    question_id: string
    question_prompt: string
    part: 'open_response' | 'challenge'
    transcript: string
    acoustic_metrics: Record<string, unknown>
    transcription_low_confidence?: boolean
    transcription_warnings?: string[]
    uncertain_words?: string[]
  }) =>
    requestJson<SpeakingEvaluationResult>(
      '/api/speaking/re-evaluate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      120000,
    ),
}
