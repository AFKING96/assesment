import { useEffect, useRef, useState } from 'react'
import { Mic, CheckCircle2, AlertCircle, Loader2, ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { AudioMeter } from '@/components/AudioMeter'
import { CameraCheck } from '@/components/CameraCheck'
import { useAudioRecorder } from '@/hooks/useAudioRecorder'
import { api } from '@/services/api'
import { createRequestId } from '@/lib/utils'
import type { AudioValidationResponse } from '@/types/assessment'

const SAMPLE_SENTENCE =
  'Hello, I am testing my microphone today to verify that my voice is clear, steady, and ready for the English assessment.'

interface DeviceCheckScreenProps {
  recorder: ReturnType<typeof useAudioRecorder>
  onComplete: () => void
}

export function DeviceCheckScreen({ recorder, onComplete }: DeviceCheckScreenProps) {
  const [testSecondsLeft, setTestSecondsLeft] = useState<number>(0)
  const [isValidating, setIsValidating] = useState(false)
  const [validationResult, setValidationResult] = useState<AudioValidationResponse | null>(null)
  const [validationError, setValidationError] = useState<string | null>(null)
  const [consentAudio, setConsentAudio] = useState(false)
  const [consentPrivacy, setConsentPrivacy] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current)
    }
  }, [])

  const handleEnableMic = async () => {
    setValidationError(null)
    try {
      await recorder.startMonitor(recorder.selectedDeviceId || undefined)
    } catch {
      // error already set on recorder
    }
  }

  const handleDeviceChange = async (deviceId: string) => {
    recorder.setSelectedDeviceId(deviceId)
    setValidationResult(null)
    if (recorder.isMonitoring) {
      try {
        await recorder.startMonitor(deviceId)
      } catch {
        // handled in hook
      }
    }
  }

  const finishAndValidateTest = async () => {
    setIsValidating(true)
    setValidationError(null)
    try {
      const blob = await recorder.stopRecording()
      const res = await api.validateAudio(blob, createRequestId())
      setValidationResult(res)
      if (!res.valid) {
        setValidationError(res.message)
      }
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Microphone test validation failed.')
    } finally {
      setIsValidating(false)
    }
  }

  const handleStart12SecondTest = async () => {
    setValidationResult(null)
    setValidationError(null)
    try {
      await recorder.startRecording(recorder.selectedDeviceId || undefined)
      setTestSecondsLeft(12)
      if (timerRef.current !== null) window.clearInterval(timerRef.current)

      const startedAt = Date.now()
      timerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000)
        const remaining = Math.max(0, 12 - elapsed)
        setTestSecondsLeft(remaining)
        if (remaining <= 0) {
          if (timerRef.current !== null) {
            window.clearInterval(timerRef.current)
            timerRef.current = null
          }
          void finishAndValidateTest()
        }
      }, 200)
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Could not start microphone test.')
    }
  }

  const canProceed = Boolean(validationResult?.valid) && consentAudio && consentPrivacy

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Device Check &amp; Setup</h1>
        <p className="mt-1 text-sm text-slate-600">
          Complete the mandatory 12-second microphone test and review data handling consent before
          starting.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Mic className="h-4 w-4 text-blue-700" />
            Microphone Setup &amp; 12-Second Verification
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex-1 space-y-1.5">
              <label htmlFor="mic-select" className="block text-xs font-medium text-slate-700">
                Select Microphone
              </label>
              <select
                id="mic-select"
                value={recorder.selectedDeviceId}
                onChange={(e) => void handleDeviceChange(e.target.value)}
                disabled={recorder.devices.length === 0 || recorder.isRecording}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {recorder.devices.length === 0 ? (
                  <option value="">Grant microphone permission to list devices</option>
                ) : (
                  recorder.devices.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </option>
                  ))
                )}
              </select>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={handleEnableMic}
              disabled={recorder.isRecording}
            >
              {recorder.permissionGranted ? 'Refresh Microphone' : 'Allow Microphone'}
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
            <span className="text-xs font-medium text-slate-700">Live Input Level</span>
            <AudioMeter level={recorder.meterLevel} active={recorder.isMonitoring} />
          </div>

          {recorder.error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{recorder.error}</span>
            </div>
          )}

          <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-blue-800">
              Sample Sentence to Read Aloud
            </p>
            <p className="mt-1.5 text-sm font-medium leading-relaxed text-slate-900 sm:text-base">
              &ldquo;{SAMPLE_SENTENCE}&rdquo;
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              onClick={handleStart12SecondTest}
              disabled={recorder.isRecording || isValidating}
            >
              {recorder.isRecording ? (
                <>
                  <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-400" />
                  Recording Test ({testSecondsLeft}s remaining)...
                </>
              ) : isValidating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Validating with Backend...
                </>
              ) : (
                'Start 12-Second Microphone Test'
              )}
            </Button>
          </div>

          {validationResult && validationResult.valid && (
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              <div>
                <p className="font-semibold">Microphone Verified</p>
                <p className="text-xs text-emerald-800">
                  {validationResult.message} (Duration: {validationResult.duration_seconds}s, RMS:{' '}
                  {validationResult.rms_db} dBFS)
                </p>
              </div>
            </div>
          )}

          {validationError && (
            <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-900">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
              <div>
                <p className="font-semibold">Microphone Validation Failed</p>
                <p className="text-xs text-red-800">{validationError}</p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <CameraCheck />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recording &amp; Privacy Consent</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-slate-700">
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={consentAudio}
              onChange={(e) => setConsentAudio(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            <span>
              I consent to microphone recording for my spoken responses and optional local camera
              preview (camera footage is never recorded or stored).
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={consentPrivacy}
              onChange={(e) => setConsentPrivacy(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            <span>
              I understand that my audio recordings are transmitted to the configured processing
              backend for temporary processing and automatically deleted immediately after
              processing, and that transcripts and acoustic metrics are sent to the configured AI
              evaluation provider (without storing audio or reports persistently).
            </span>
          </label>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button size="lg" onClick={onComplete} disabled={!canProceed}>
          Continue to Assessment Instructions
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  )
}
