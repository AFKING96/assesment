import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import { api } from '@/services/api'
import { useAudioRecorder } from '@/hooks/useAudioRecorder'
import { Progress } from '@/components/ui/Badge'
import { WelcomeScreen } from '@/screens/WelcomeScreen'
import { DeviceCheckScreen } from '@/screens/DeviceCheckScreen'
import { InstructionsScreen } from '@/screens/InstructionsScreen'
import { SpeakingQuestionScreen } from '@/screens/SpeakingQuestionScreen'
import { PronunciationScreen } from '@/screens/PronunciationScreen'
import { ListeningScreen } from '@/screens/ListeningScreen'
import { ReadingScreen } from '@/screens/ReadingScreen'
import { EvaluatingScreen } from '@/screens/EvaluatingScreen'
import { ReportScreen } from '@/screens/ReportScreen'
import type {
  AssessmentConfig,
  AssessmentStage,
  CandidateReportResponse,
  HealthResponse,
  ModelsStatusResponse,
  ObjectiveAnswerIn,
  PronunciationEvaluationResult,
  SpeakingEvaluationResult,
} from '@/types/assessment'

const STAGE_PROGRESS: Record<AssessmentStage, number> = {
  welcome: 5,
  device_check: 15,
  instructions: 25,
  open_response: 42,
  challenge: 58,
  pronunciation: 72,
  listening: 82,
  reading: 92,
  evaluating: 97,
  report: 100,
}

const STAGE_LABELS: Record<AssessmentStage, string> = {
  welcome: 'Welcome',
  device_check: 'Device Check & Consent',
  instructions: 'Instructions',
  open_response: 'Part I — Open Response',
  challenge: 'Part II — Challenge Questions',
  pronunciation: 'Part III — Pronunciation',
  listening: 'Part IV — Listening',
  reading: 'Part V — Reading',
  evaluating: 'Evaluating Results',
  report: 'Candidate Report',
}

export function App() {
  const recorder = useAudioRecorder()

  const [stage, setStage] = useState<AssessmentStage>('welcome')
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [modelsStatus, setModelsStatus] = useState<ModelsStatusResponse | null>(null)
  const [modelsLoading, setModelsLoading] = useState(false)
  const [modelsError, setModelsError] = useState<string | null>(null)
  const [backendError, setBackendError] = useState<string | null>(null)
  const [isCheckingBackend, setIsCheckingBackend] = useState(false)

  const [config, setConfig] = useState<AssessmentConfig | null>(null)
  const [startedAtIso, setStartedAtIso] = useState<string>('')

  const [openIdx, setOpenIdx] = useState(0)
  const [openResults, setOpenResults] = useState<SpeakingEvaluationResult[]>([])

  const [challengeIdx, setChallengeIdx] = useState(0)
  const [challengeResults, setChallengeResults] = useState<SpeakingEvaluationResult[]>([])

  const [pronResult, setPronResult] = useState<PronunciationEvaluationResult | null>(null)
  const [listeningAnswers, setListeningAnswers] = useState<ObjectiveAnswerIn[]>([])
  const [readingAnswers, setReadingAnswers] = useState<ObjectiveAnswerIn[]>([])

  const [report, setReport] = useState<CandidateReportResponse | null>(null)
  const [evalError, setEvalError] = useState<string | null>(null)
  const [isRetryingAi, setIsRetryingAi] = useState(false)

  const loadBackendStatus = useCallback(async () => {
    setBackendError(null)
    setModelsError(null)
    setIsCheckingBackend(true)
    try {
      const h = await api.health()
      setHealth(h)
      setIsCheckingBackend(false)
    } catch (err) {
      setHealth(null)
      setModelsStatus(null)
      setIsCheckingBackend(false)
      setBackendError(err instanceof Error ? err.message : 'Unable to connect to backend.')
      return
    }

    setModelsLoading(true)
    try {
      const m = await api.modelsStatus()
      setModelsStatus(m)
    } catch (err) {
      setModelsStatus(null)
      setModelsError(err instanceof Error ? err.message : 'Model diagnostics timed out.')
    } finally {
      setModelsLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadBackendStatus()
  }, [loadBackendStatus])

  const handleStartSetup = async () => {
    try {
      const cfg = await api.getAssessmentConfig()
      setConfig(cfg)
      setStage('device_check')
    } catch (err) {
      setBackendError(err instanceof Error ? err.message : 'Failed to load assessment configuration.')
    }
  }

  const finalizeAssessment = useCallback(
    async (
      finalListening: ObjectiveAnswerIn[],
      finalReading: ObjectiveAnswerIn[],
      finalOpen: SpeakingEvaluationResult[],
      finalChallenge: SpeakingEvaluationResult[],
      finalPron: PronunciationEvaluationResult | null,
    ) => {
      if (!config) return
      setStage('evaluating')
      setEvalError(null)
      try {
        const rep = await api.evaluateFullAssessment({
          attempt_seed: config.attempt_seed,
          started_at_iso: startedAtIso || new Date().toISOString(),
          completed_at_iso: new Date().toISOString(),
          open_response_results: finalOpen,
          challenge_results: finalChallenge,
          pronunciation_result: finalPron,
          listening_answers: finalListening,
          reading_answers: finalReading,
        })
        setReport(rep)
        setStage('report')
      } catch (err) {
        setEvalError(err instanceof Error ? err.message : 'Failed to generate candidate report.')
      }
    },
    [config, startedAtIso],
  )

  const handleRetryAiEvaluation = useCallback(async () => {
    if (!config) return
    setIsRetryingAi(true)
    try {
      const qMap = new Map(
        [...config.open_response_questions, ...config.challenge_questions].map((q) => [q.id, q.prompt]),
      )
      const retryList = async (items: SpeakingEvaluationResult[]) =>
        Promise.all(
          items.map(async (item) => {
            if (item.ai_status === 'completed' || item.transcript.trim().split(/\s+/).length < 4) {
              return item
            }
            return api.reEvaluateSpeaking({
              request_id: item.request_id,
              question_id: item.question_id,
              question_prompt: qMap.get(item.question_id) || item.question_id,
              part: item.part,
              transcript: item.transcript,
              acoustic_metrics: item.acoustic_metrics,
              transcription_low_confidence: item.transcription_low_confidence,
              transcription_warnings: item.transcription_warnings,
              uncertain_words: item.uncertain_words,
            })
          }),
        )

      const [nextOpen, nextChallenge] = await Promise.all([
        retryList(openResults),
        retryList(challengeResults),
      ])
      setOpenResults(nextOpen)
      setChallengeResults(nextChallenge)

      const updatedReport = await api.evaluateFullAssessment({
        attempt_seed: config.attempt_seed,
        started_at_iso: startedAtIso || new Date().toISOString(),
        completed_at_iso: new Date().toISOString(),
        open_response_results: nextOpen,
        challenge_results: nextChallenge,
        pronunciation_result: pronResult,
        listening_answers: listeningAnswers,
        reading_answers: readingAnswers,
      })
      setReport(updatedReport)
    } finally {
      setIsRetryingAi(false)
    }
  }, [
    challengeResults,
    config,
    listeningAnswers,
    openResults,
    pronResult,
    readingAnswers,
    startedAtIso,
  ])

  const handleRestart = () => {
    recorder.cleanupStream()
    setConfig(null)
    setOpenIdx(0)
    setOpenResults([])
    setChallengeIdx(0)
    setChallengeResults([])
    setPronResult(null)
    setListeningAnswers([])
    setReadingAnswers([])
    setReport(null)
    setEvalError(null)
    setStage('welcome')
    void loadBackendStatus()
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-slate-50 text-slate-900">
        <header className="no-print sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-700 text-sm font-bold text-white">
                V
              </div>
              <div>
                <p className="text-sm font-bold leading-none text-slate-900">Veritas English</p>
                <p className="text-[11px] text-slate-500">Independent Assessment Simulator</p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <span
                className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium sm:inline-flex ${
                  isCheckingBackend
                    ? 'border-slate-200 bg-slate-100 text-slate-600'
                    : health
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-red-200 bg-red-50 text-red-800'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isCheckingBackend
                      ? 'bg-slate-400 animate-pulse'
                      : health
                        ? 'bg-emerald-600'
                        : 'bg-red-600'
                  }`}
                />
                {isCheckingBackend ? 'Checking...' : health ? 'Backend Online' : 'Backend Offline'}
              </span>
              <span className="hidden text-xs font-medium text-slate-600 md:inline">
                {STAGE_LABELS[stage]}
              </span>
              <div className="w-24 sm:w-32">
                <Progress value={STAGE_PROGRESS[stage]} />
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${stage}-${openIdx}-${challengeIdx}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
            >
              {stage === 'welcome' && (
                <WelcomeScreen
                  health={health}
                  modelsStatus={modelsStatus}
                  modelsLoading={modelsLoading}
                  modelsError={modelsError}
                  backendError={backendError}
                  onRetryStatus={loadBackendStatus}
                  onStart={handleStartSetup}
                />
              )}

              {stage === 'device_check' && (
                <DeviceCheckScreen
                  recorder={recorder}
                  onComplete={() => setStage('instructions')}
                />
              )}

              {stage === 'instructions' && (
                <InstructionsScreen
                  onContinue={() => {
                    setStartedAtIso(new Date().toISOString())
                    setOpenIdx(0)
                    setStage('open_response')
                  }}
                />
              )}

              {stage === 'open_response' && config && (
                <SpeakingQuestionScreen
                  question={config.open_response_questions[openIdx]}
                  questionIndex={openIdx}
                  totalInPart={config.open_response_questions.length}
                  partTitle="Part I — Open Response"
                  recorder={recorder}
                  onAcknowledged={(res) => {
                    const next = [...openResults, res]
                    setOpenResults(next)
                    if (openIdx + 1 < config.open_response_questions.length) {
                      setOpenIdx((i) => i + 1)
                    } else {
                      setChallengeIdx(0)
                      setStage('challenge')
                    }
                  }}
                />
              )}

              {stage === 'challenge' && config && (
                <SpeakingQuestionScreen
                  question={config.challenge_questions[challengeIdx]}
                  questionIndex={challengeIdx}
                  totalInPart={config.challenge_questions.length}
                  partTitle="Part II — Challenge Questions"
                  recorder={recorder}
                  onAcknowledged={(res) => {
                    const next = [...challengeResults, res]
                    setChallengeResults(next)
                    if (challengeIdx + 1 < config.challenge_questions.length) {
                      setChallengeIdx((i) => i + 1)
                    } else {
                      setStage('pronunciation')
                    }
                  }}
                />
              )}

              {stage === 'pronunciation' && config && (
                <PronunciationScreen
                  passage={config.pronunciation_passage}
                  recorder={recorder}
                  onAcknowledged={(res) => {
                    setPronResult(res)
                    recorder.cleanupStream()
                    setStage('listening')
                  }}
                />
              )}

              {stage === 'listening' && config && (
                <ListeningScreen
                  items={config.listening_items}
                  onComplete={(ans) => {
                    setListeningAnswers(ans)
                    setStage('reading')
                  }}
                />
              )}

              {stage === 'reading' && config && (
                <ReadingScreen
                  passages={config.reading_passages}
                  onComplete={(ans) => {
                    setReadingAnswers(ans)
                    void finalizeAssessment(
                      listeningAnswers,
                      ans,
                      openResults,
                      challengeResults,
                      pronResult,
                    )
                  }}
                />
              )}

              {stage === 'evaluating' && (
                <EvaluatingScreen
                  error={evalError}
                  onRetry={() =>
                    void finalizeAssessment(
                      listeningAnswers,
                      readingAnswers,
                      openResults,
                      challengeResults,
                      pronResult,
                    )
                  }
                />
              )}

              {stage === 'report' && report && config && (
                <ReportScreen
                  report={report}
                  config={config}
                  onRestart={handleRestart}
                  onRetryAiEvaluation={handleRetryAiEvaluation}
                  isRetryingAi={isRetryingAi}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </MotionConfig>
  )
}

export default App
