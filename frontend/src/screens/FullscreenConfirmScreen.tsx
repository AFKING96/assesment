import { useState } from 'react'
import { Maximize2, AlertTriangle, ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'

interface FullscreenConfirmScreenProps {
  onBeginAssessment: () => void
}

export function FullscreenConfirmScreen({ onBeginAssessment }: FullscreenConfirmScreenProps) {
  const [fsActive, setFsActive] = useState(Boolean(document.fullscreenElement))
  const [fsError, setFsError] = useState<string | null>(null)
  const fsSupported = Boolean(document.documentElement.requestFullscreen)

  const handleEnterFullscreen = async () => {
    setFsError(null)
    if (!fsSupported) {
      setFsError(
        'Your browser does not support the Fullscreen API (common on some mobile browsers such as iOS Safari). You may still continue.',
      )
      return
    }
    try {
      await document.documentElement.requestFullscreen()
      setFsActive(true)
    } catch {
      setFsError(
        'Fullscreen request was blocked by the browser. Please click the button again or allow fullscreen mode.',
      )
    }
  }

  const canStart = fsActive || !fsSupported || Boolean(fsError)

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Full-Screen Confirmation</h1>
        <p className="mt-1 text-sm text-slate-600">
          Enter browser full-screen mode to minimize distractions before Question 1 begins.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Maximize2 className="h-4 w-4 text-blue-700" />
            Focused Assessment Environment
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm text-slate-700">
          <p>
            Please enter full-screen mode before starting. Note that browsers allow you to exit
            full-screen at any time; if you exit during the simulation, a reminder banner will ask
            you to return to full-screen.
          </p>

          {!fsActive && (
            <Button type="button" variant="outline" onClick={handleEnterFullscreen}>
              <Maximize2 className="h-4 w-4" />
              Enter Full-Screen Mode
            </Button>
          )}

          {fsActive && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-900">
              Full-screen mode is active. You are ready to begin Part I.
            </div>
          )}

          {fsError && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 sm:text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>{fsError}</span>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button size="lg" onClick={onBeginAssessment} disabled={!canStart}>
          Start Part I — Question 1
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  )
}
