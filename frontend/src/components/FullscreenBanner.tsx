import { useEffect, useState } from 'react'
import { AlertTriangle, Maximize2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'

interface FullscreenBannerProps {
  activeAssessment: boolean
}

export function FullscreenBanner({ activeAssessment }: FullscreenBannerProps) {
  const [exited, setExited] = useState(false)
  const fsSupported = Boolean(document.documentElement.requestFullscreen)

  useEffect(() => {
    if (!activeAssessment || !fsSupported) {
      setExited(false)
      return
    }
    const onChange = () => {
      if (!document.fullscreenElement) {
        setExited(true)
      } else {
        setExited(false)
      }
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [activeAssessment, fsSupported])

  if (!activeAssessment || !exited) return null

  const returnToFullscreen = async () => {
    try {
      await document.documentElement.requestFullscreen()
      setExited(false)
    } catch {
      // ignore if user/browser blocks
    }
  }

  return (
    <div className="no-print border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 sm:text-sm">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            You exited full-screen mode. Please return to full-screen to maintain assessment focus.
          </span>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={returnToFullscreen}>
          <Maximize2 className="h-3.5 w-3.5" />
          Return to Full-Screen
        </Button>
      </div>
    </div>
  )
}
