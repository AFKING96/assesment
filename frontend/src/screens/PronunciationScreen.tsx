import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Mic,
  Square,
  Clock,
  Loader2,
  AlertCircle,
  RefreshCw,
  CheckCircle2,
  Volume2,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { AudioMeter } from '@/components/AudioMeter'
import { useAudioRecorder } from '@/hooks/useAudioRecorder'
import { api } from '@/services/api'
import { createRequestId, formatSeconds } from '@/lib/utils'
import type { PronunciationEvaluationResult, PronunciationPassage } from '@/types/assessment'

interface PronunciationScreenProps {
  passage: PronunciationPassage
  recorder: ReturnType<typeof useAudioRecorder>
  onAcknowledged: (result: PronunciationEvaluationResult) => void
}

type PronunciationPhase = 'prep' | 'ready' | 'recording' | 'submitting' | 'acknowledged' | 'error'

export function PronunciationScreen({
  passage,
  recorder,
  onAcknowledged,
}: PronunciationScreenProps) {
  const [phase, setPhase] = useState<PronunciationPhase>('prep')
  const [secondsLeft, setSecondsLeft] = useState(passage.prep_seconds)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null)
  const requestIdRef = useRef<string>(createRequestId())
  const timerRef = useRef<number | null>(null)
  const submittedRef = useRef(false)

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
        const result = await api.evaluatePronunciation({
          blob,
          requestId: requestIdRef.current,
          passageId: passage.id,
          expectedText: passage.text,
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
            : 'Pronunciation submission failed. Your recording is preserved—please retry.',
        )
      }
    },
    [onAcknowledged, passage.id, passage.text],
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
      setErrorMsg(err instanceof Error ? err.message : 'Recording stopped unexpectedly.')
    }
  }, [clearTimer, recorder, submitBlob])

  const handleStartRecording = useCallback(async () => {
    if (phase !== 'ready' && phase !== 'prep') return
    clearTimer()
    setErrorMsg(null)
    submittedRef.current = false
    setSecondsLeft(passage.record_seconds)
    try {
      await recorder.startRecording(recorder.selectedDeviceId || undefined)
      setPhase('recording')
      const startMs = Date.now()
      timerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startMs) / 1000)
        const remaining = Math.max(0, passage.record_seconds - elapsed)
        setSecondsLeft(remaining)
        if (remaining <= 0) {
          void stopAndSubmit()
        }
      }, 200)
    } catch (err) {
      setPhase('error')
      setErrorMsg(err instanceof Error ? err.message : 'Could not start pronunciation recording.')
    }
  }, [clearTimer, passage.record_seconds, phase, recorder, stopAndSubmit])

  useEffect(() => {
    requestIdRef.current = createRequestId()
    submittedRef.current = false
    setCapturedBlob(null)
    setErrorMsg(null)
    setPhase('prep')
    setSecondsLeft(passage.prep_seconds)

    const prepStart = Date.now()
    clearTimer()
    timerRef.current = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - prepStart) / 1000)
      const remaining = Math.max(0, passage.prep_seconds - elapsed)
      setSecondsLeft(remaining)
      if (remaining <= 0) {
        clearTimer()
        setSecondsLeft(passage.record_seconds)
        setPhase('ready')
      }
    }, 200)

    return () => {
      clearTimer()
    }
  }, [clearTimer, passage.id, passage.prep_seconds, passage.record_seconds])

  const handleRetry = async () => {
    if (capturedBlob) {
      await submitBlob(capturedBlob)
      return
    }
    setErrorMsg(null)
    setSecondsLeft(passage.record_seconds)
    setPhase('ready')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-violet-700 px-2.5 py-1 text-xs font-bold uppercase tracking-wider text-white">
              <Volume2 className="h-3.5 w-3.5" />
              PRONUNCIATION
            </span>
            <Badge variant="neutral">Part III — Read Aloud</Badge>
          </div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">{passage.title}</h1>
          <p className="text-sm font-medium text-slate-700 sm:text-base">
            Read the displayed passage aloud. ({passage.prep_seconds}s preparation, up to{' '}
            {passage.record_seconds}s recording)
          </p>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
          <Clock className="h-5 w-5 text-violet-700" />
          <div className="text-right">
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              {phase === 'prep'
                ? 'Preparation Time'
                : phase === 'ready'
                  ? 'Maximum Time'
                  : 'Recording Time'}
            </p>
            <p
              className={`text-xl font-bold tabular-nums ${
                phase === 'prep'
                  ? 'text-amber-600'
                  : phase === 'recording' && secondsLeft <= 10
                    ? 'text-red-600'
                    : 'text-slate-900'
              }`}
            >
              {formatSeconds(secondsLeft)}
            </p>
          </div>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Volume2 className="h-4 w-4 text-violet-700" />
            Reading Passage
          </CardTitle>
          {phase === 'prep' && <Badge variant="warning">Prepare to Read ({secondsLeft}s)</Badge>}
          {phase === 'ready' && <Badge variant="info">Microphone Ready</Badge>}
          {phase === 'recording' && (
            <span className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-semibold text-red-700">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-600" />
              Recording Active
            </span>
          )}
          {phase === 'submitting' && <Badge variant="warning">Processing Recording</Badge>}
          {phase === 'acknowledged' && <Badge variant="success">Recording Submitted</Badge>}
          {phase === 'error' && <Badge variant="danger">Submission Failed</Badge>}
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
            <p className="text-base leading-relaxed text-slate-900 sm:text-lg">{passage.text}</p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
            <span className="text-xs font-medium text-slate-600">Microphone Input Level</span>
            <AudioMeter level={recorder.meterLevel} active={phase === 'recording'} />
          </div>

          {phase === 'prep' && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-950">
              Preview the passage silently. Recording controls will be ready in{' '}
              <strong>{secondsLeft}s</strong> (or press Start Recording if you are ready now).
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            {(phase === 'ready' || phase === 'prep') && (
              <Button type="button" size="lg" onClick={() => void handleStartRecording()}>
                <Mic className="h-4 w-4" />
                Start Recording
              </Button>
            )}

            {phase === 'recording' && (
              <Button type="button" size="lg" variant="destructive" onClick={() => void stopAndSubmit()}>
                <Square className="h-4 w-4 fill-current" />
                Finish Reading
              </Button>
            )}
          </div>

          {phase === 'submitting' && (
            <div className="flex items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
              <Loader2 className="h-5 w-5 animate-spin text-blue-700" />
              <span>Analyzing acoustic clarity, pacing, pauses, and word alignment...</span>
            </div>
          )}

          {phase === 'acknowledged' && (
            <div className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-900">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              <span>Pronunciation recording submitted. Moving to Part IV — Listening...</span>
            </div>
          )}

          {phase === 'error' && errorMsg && (
            <div className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                <span>{errorMsg}</span>
              </div>
              <Button type="button" variant="destructive" size="sm" onClick={handleRetry}>
                <RefreshCw className="h-4 w-4" />
                {capturedBlob ? 'Retry Pronunciation Submission' : 'Reset Microphone & Retry'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
