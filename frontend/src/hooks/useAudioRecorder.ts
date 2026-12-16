import { useCallback, useEffect, useRef, useState } from 'react'

export interface AudioDeviceOption {
  deviceId: string
  label: string
}

function pickSupportedMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ]
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime
    }
  }
  return undefined
}

export function mapMediaError(err: unknown): string {
  if (err instanceof DOMException) {
    switch (err.name) {
      case 'NotAllowedError':
      case 'PermissionDeniedError':
        return 'Microphone permission was denied. Please allow microphone access in your browser settings and try again.'
      case 'NotFoundError':
      case 'DevicesNotFoundError':
        return 'No microphone was found on this device. Connect a microphone and refresh.'
      case 'NotReadableError':
      case 'TrackStartError':
        return 'Your microphone is currently in use by another application or could not be accessed.'
      case 'OverconstrainedError':
        return 'The selected microphone is no longer available. Please choose another device.'
      default:
        return `Microphone error (${err.name}): ${err.message}`
    }
  }
  if (err instanceof Error) return err.message
  return 'An unknown microphone error occurred.'
}

export function useAudioRecorder() {
  const [devices, setDevices] = useState<AudioDeviceOption[]>([])
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('')
  const [permissionGranted, setPermissionGranted] = useState(false)
  const [isMonitoring, setIsMonitoring] = useState(false)
  const [isRecording, setIsRecording] = useState(false)
  const [meterLevel, setMeterLevel] = useState(0) // 0..10 real-time levels
  const [error, setError] = useState<string | null>(null)

  const streamRef = useRef<MediaStream | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const rafRef = useRef<number | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<BlobPart[]>([])

  const stopMeterLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    setMeterLevel(0)
  }, [])

  const cleanupStream = useCallback(() => {
    stopMeterLoop()
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {})
      audioCtxRef.current = null
    }
    analyserRef.current = null
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    setIsMonitoring(false)
  }, [stopMeterLoop])

  useEffect(() => {
    return () => {
      cleanupStream()
    }
  }, [cleanupStream])

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return
    const all = await navigator.mediaDevices.enumerateDevices()
    const mics = all
      .filter((d) => d.kind === 'audioinput')
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label || `Microphone ${idx + 1}`,
      }))
    setDevices(mics)
    if (mics.length > 0 && !selectedDeviceId) {
      setSelectedDeviceId(mics[0].deviceId)
    }
  }, [selectedDeviceId])

  const startMonitor = useCallback(
    async (deviceId?: string) => {
      setError(null)
      if (!navigator.mediaDevices?.getUserMedia) {
        const msg = 'Your browser does not support microphone capture (MediaDevices API unavailable).'
        setError(msg)
        throw new Error(msg)
      }
      if (typeof MediaRecorder === 'undefined') {
        const msg = 'Your browser does not support audio recording (MediaRecorder API unavailable).'
        setError(msg)
        throw new Error(msg)
      }

      cleanupStream()

      try {
        const targetId = deviceId ?? selectedDeviceId
        const constraints: MediaStreamConstraints = {
          audio: targetId
            ? {
                deviceId: { exact: targetId },
                echoCancellation: true,
                noiseSuppression: true,
              }
            : {
                echoCancellation: true,
                noiseSuppression: true,
              },
        }
        const stream = await navigator.mediaDevices.getUserMedia(constraints)
        streamRef.current = stream
        setPermissionGranted(true)
        await refreshDevices()

        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
        const ctx = new AudioCtx()
        if (ctx.state === 'suspended') {
          await ctx.resume()
        }
        const source = ctx.createMediaStreamSource(stream)
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 1024
        source.connect(analyser)

        audioCtxRef.current = ctx
        analyserRef.current = analyser
        setIsMonitoring(true)

        const buf = new Float32Array(analyser.fftSize)
        const updateMeter = () => {
          if (!analyserRef.current) return
          analyserRef.current.getFloatTimeDomainData(buf)
          let sumSq = 0
          for (let i = 0; i < buf.length; i++) {
            sumSq += buf[i] * buf[i]
          }
          const rms = Math.sqrt(sumSq / buf.length)
          // Map real RMS (typically 0.002 silence to ~0.25 loud speech) to 0..10
          const db = 20 * Math.log10(Math.max(rms, 1e-5))
          const normalized = Math.max(0, Math.min(1, (db + 55) / 43))
          setMeterLevel(Math.round(normalized * 10))
          rafRef.current = requestAnimationFrame(updateMeter)
        }
        rafRef.current = requestAnimationFrame(updateMeter)
        return stream
      } catch (err) {
        const msg = mapMediaError(err)
        setError(msg)
        throw new Error(msg)
      }
    },
    [cleanupStream, refreshDevices, selectedDeviceId],
  )

  const startRecording = useCallback(
    async (deviceId?: string) => {
      setError(null)
      let stream = streamRef.current
      if (!stream || stream.getTracks().some((t) => t.readyState !== 'live')) {
        stream = await startMonitor(deviceId)
      }
      chunksRef.current = []
      const mimeType = pickSupportedMimeType()
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
      recorderRef.current = recorder

      recorder.ondataavailable = (e: BlobEvent) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data)
        }
      }
      recorder.onerror = () => {
        setError('Recording was interrupted unexpectedly.')
      }

      recorder.start(250)
      setIsRecording(true)
    },
    [startMonitor],
  )

  const stopRecording = useCallback((): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      const recorder = recorderRef.current
      if (!recorder || recorder.state === 'inactive') {
        setIsRecording(false)
        reject(new Error('No active recording to stop.'))
        return
      }
      recorder.onstop = () => {
        setIsRecording(false)
        const mime = recorder.mimeType || 'audio/webm'
        const blob = new Blob(chunksRef.current, { type: mime })
        chunksRef.current = []
        if (blob.size === 0) {
          reject(new Error('Captured audio recording is empty.'))
        } else {
          resolve(blob)
        }
      }
      try {
        recorder.stop()
      } catch (err) {
        setIsRecording(false)
        reject(err)
      }
    })
  }, [])

  return {
    devices,
    selectedDeviceId,
    setSelectedDeviceId,
    permissionGranted,
    isMonitoring,
    isRecording,
    meterLevel,
    error,
    setError,
    startMonitor,
    startRecording,
    stopRecording,
    cleanupStream,
  }
}
