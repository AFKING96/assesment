import { useEffect, useRef, useState } from 'react'
import { Camera, CameraOff, AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/Button'

export function CameraCheck() {
  const [enabled, setEnabled] = useState(false)
  const [statusMsg, setStatusMsg] = useState<string>('Camera is optional. Enable to verify framing and lighting.')
  const [visibilityWarning, setVisibilityWarning] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    setEnabled(false)
    setVisibilityWarning(null)
    setStatusMsg('Camera preview stopped. No footage is recorded or stored.')
  }

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop())
      }
    }
  }, [])

  // Simple frame brightness / visibility check every 2 seconds while enabled
  useEffect(() => {
    if (!enabled) return
    const canvas = document.createElement('canvas')
    canvas.width = 64
    canvas.height = 48
    const ctx = canvas.getContext('2d')

    const timer = window.setInterval(() => {
      const video = videoRef.current
      if (!video || !ctx || video.readyState < 2) return
      ctx.drawImage(video, 0, 0, 64, 48)
      const data = ctx.getImageData(0, 0, 64, 48).data
      let lumaSum = 0
      for (let i = 0; i < data.length; i += 4) {
        lumaSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
      }
      const avgLuma = lumaSum / (64 * 48)
      if (avgLuma < 28) {
        setVisibilityWarning('Camera image appears very dark or covered. Improve room lighting if you wish to use camera preview.')
      } else {
        setVisibilityWarning(null)
      }
    }, 2000)

    return () => window.clearInterval(timer)
  }, [enabled])

  const startCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatusMsg('Camera API unavailable in this browser. You can still complete the assessment.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 } })
      streamRef.current = stream
      setEnabled(true)
      setStatusMsg('Live preview active (local only — never recorded or transmitted).')
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream
        }
      })
    } catch {
      setStatusMsg('Camera permission denied or camera unavailable. This is optional and will not block your assessment.')
      setEnabled(false)
    }
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {enabled ? <Camera className="h-5 w-5 text-blue-700" /> : <CameraOff className="h-5 w-5 text-slate-500" />}
          <div>
            <p className="text-sm font-medium text-slate-900">Camera Preview (Optional)</p>
            <p className="text-xs text-slate-600">{statusMsg}</p>
          </div>
        </div>
        {!enabled ? (
          <Button type="button" variant="outline" size="sm" onClick={startCamera}>
            Enable Preview
          </Button>
        ) : (
          <Button type="button" variant="ghost" size="sm" onClick={stopCamera}>
            Turn Off
          </Button>
        )}
      </div>

      {enabled && (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="h-32 w-44 rounded-lg border border-slate-300 bg-slate-900 object-cover"
          />
          {visibilityWarning && (
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>{visibilityWarning}</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
