import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Mic,
  Square,
  Clock,
  Loader2,
  AlertCircle,
  RefreshCw,
  CheckCircle2,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { AudioMeter } from '@/components/AudioMeter'
import { useAudioRecorder } from '@/hooks/useAudioRecorder'
import { api } from '@/services/api'
import { createRequestId, formatSeconds } from '@/lib/utils'
import type { SpeakingEvaluationResult, SpeakingQuestion } from '@/types/assessment'

interface SpeakingQuestionScreenProps {
  question: SpeakingQuestion
  questionIndex: number
  totalInPart: number
  partTitle: string
  recorder: ReturnType<typeof useAudioRecorder>
  onAcknowledged: (result: SpeakingEvaluationResult) => void
}

type SpeakingPhase = 'ready' | 'recording' | 'submitting' | 'acknowledged' | 'error'

export function SpeakingQuestionScreen({
  question,
  questionIndex,
  totalInPart,
  partTitle,
  recorder,
  onAcknowledged,
}: SpeakingQuestionScreenProps) {
  const [secondsLeft, setSecondsLeft] = useState(question.time_limit_seconds)
  const [phase, setPhase] = useState<SpeakingPhase>('ready')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null)
  const requestIdRef = useRef<string>(createRequestId())
  const timerRef = useRef<number | null>(null)
  const submittedRef = useRef(false)

  const instructionText =
    question.part === 'open_response'
      ? 'Read the question and answer aloud using your microphone.'
      : 'Explain your answer clearly and provide supporting details.'

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const submitBlob = useCallback(
    async (blob: Blob) => {
      setPhase('submitting')
      setErrorMsg(null)
      try {
        const result = await api.evaluateSpeaking({
          blob,
          requestId: requestIdRef.current,
          questionId: question.id,
          questionPrompt: question.prompt,
          part: question.part,
        })
        setPhase('acknowledged')
        window.setTimeout(() => {
          onAcknowledged(result)
        }, 450)
      } catch (err) {
        setPhase('error')
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Failed to upload or process your recording. Your audio is preserved—please retry.',
        )
      }
    },
    [onAcknowledged, question.id, question.part, question.prompt],
  )

  const stopAndSubmit = useCallback(async () => {
    if (submittedRef.current) return
    submittedRef.current = true
    clearTimer()
    try {
      const blob = await recorder.stopRecording()
      setCapturedBlob(blob)
      await submitBlob(blob)
    } catch (err) {
      submittedRef.current = false
      setPhase('error')
      setErrorMsg(err instanceof Error ? err.message : 'Recording stopped with an error.')
    }
  }, [clearTimer, recorder, submitBlob])

  const handleStartRecording = async () => {
    if (phase !== 'ready') return
    setErrorMsg(null)
    submittedRef.current = false
    try {
      await recorder.startRecording(recorder.selectedDeviceId || undefined)
      setPhase('recording')
      const startMs = Date.now()
      clearTimer()
      timerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startMs) / 1000)
        const remaining = Math.max(0, question.time_limit_seconds - elapsed)
        setSecondsLeft(remaining)
        if (remaining <= 0) {
          void stopAndSubmit()
        }
      }, 200)
    } catch (err) {
      setPhase('error')
      setErrorMsg(err instanceof Error ? err.message : 'Could not start microphone recording.')
    }
  }

  useEffect(() => {
    requestIdRef.current = createRequestId()
    submittedRef.current = false
    setCapturedBlob(null)
    setErrorMsg(null)
    setSecondsLeft(question.time_limit_seconds)
    setPhase('ready')
    clearTimer()
    return () => {
      clearTimer()
    }
  }, [clearTimer, question.id, question.time_limit_seconds])

  const handleRetry = async () => {
    if (capturedBlob) {
      await submitBlob(capturedBlob)
      return
    }
    setErrorMsg(null)
    setPhase('ready')
  }

  const stateBadge =
    phase === 'ready' ? (
      <Badge variant="info">Microphone Ready</Badge>
    ) : phase === 'recording' ? (
      <span className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-semibold text-red-700">
        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-600" />
        Recording Active
      </span>
    ) : phase === 'submitting' ? (
      <Badge variant="warning">Processing Recording</Badge>
    ) : phase === 'acknowledged' ? (
      <Badge variant="success">Recording Submitted</Badge>
    ) : (
      <Badge variant="danger">Submission Failed</Badge>
    )

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-2.5 py-1 text-xs font-bold uppercase tracking-wider text-white">
              <Mic className="h-3.5 w-3.5" />
              SPEAKING
            </span>
            <Badge variant="neutral">{partTitle}</Badge>
          </div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            Question {questionIndex + 1} of {totalInPart}
          </h1>
          <p className="text-sm font-medium text-slate-700 sm:text-base">{instructionText}</p>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
          <Clock className="h-5 w-5 text-blue-700" />
          <div className="text-right">
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              {phase === 'ready' ? 'Maximum Time' : 'Time Remaining'}
            </p>
            <p
              className={`text-xl font-bold tabular-nums ${
                phase === 'recording' && secondsLeft <= 10 ? 'text-red-600' : 'text-slate-900'
              }`}
            >
              {formatSeconds(secondsLeft)}
            </p>
          </div>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm font-medium text-slate-500">
            Category: {question.category_name}
          </CardTitle>
          {stateBadge}
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-5">
            <p className="text-lg font-medium leading-relaxed text-slate-900 sm:text-xl">
              {question.prompt}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
            <span className="text-xs font-medium text-slate-600">Microphone Input Level</span>
            <AudioMeter level={recorder.meterLevel} active={phase === 'recording'} />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {phase === 'ready' && (
              <Button type="button" size="lg" onClick={handleStartRecording}>
                <Mic className="h-4 w-4" />
                Start Recording
              </Button>
            )}

            {phase === 'recording' && (
              <Button type="button" size="lg" variant="destructive" onClick={() => void stopAndSubmit()}>
                <Square className="h-4 w-4 fill-current" />
                Finish Answer
              </Button>
            )}
          </div>

          {phase === 'submitting' && (
            <div className="flex items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
              <Loader2 className="h-5 w-5 animate-spin text-blue-700" />
              <span>
                Processing recording and waiting for backend acknowledgement before advancing...
              </span>
            </div>
          )}

          {phase === 'acknowledged' && (
            <div className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-900">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              <span>Recording submitted and acknowledged. Advancing to the next step...</span>
            </div>
          )}

          {phase === 'error' && errorMsg && (
            <div className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                <div>
                  <p className="font-semibold">Submission Failed</p>
                  <p className="text-xs text-red-800 sm:text-sm">{errorMsg}</p>
                </div>
              </div>
              <Button type="button" variant="destructive" size="sm" onClick={handleRetry}>
                <RefreshCw className="h-4 w-4" />
                {capturedBlob ? 'Retry Audio Submission' : 'Reset Microphone & Retry'}
              </Button>
            </div>
          )}

          <p className="text-xs text-slate-500">
            Press <strong>Start Recording</strong> when ready. You may finish early by pressing{' '}
            <strong>Finish Answer</strong>, or recording will stop automatically at 0:00.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
