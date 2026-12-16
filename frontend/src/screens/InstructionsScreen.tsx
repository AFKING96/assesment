import { useState } from 'react'
import { Play, SkipForward, ShieldAlert, ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'

interface InstructionsScreenProps {
  onContinue: () => void
}

export function InstructionsScreen({ onContinue }: InstructionsScreenProps) {
  const [videoEndedOrSkipped, setVideoEndedOrSkipped] = useState(false)

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Assessment Instructions</h1>
        <p className="mt-1 text-sm text-slate-600">
          Please watch the 30-second briefing or skip ahead after reviewing the rules below.
        </p>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Play className="h-4 w-4 text-blue-700" />
            30-Second Instruction Video
          </CardTitle>
          {!videoEndedOrSkipped && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setVideoEndedOrSkipped(true)}
            >
              <SkipForward className="h-4 w-4" />
              Skip Video
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {!videoEndedOrSkipped ? (
            <video
              src="/video/instructions.mp4"
              controls
              playsInline
              onEnded={() => setVideoEndedOrSkipped(true)}
              className="aspect-video w-full rounded-lg border border-slate-200 bg-slate-900"
            />
          ) : (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
              Instruction video completed or skipped. You may review the rules below and proceed.
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Assessment Sections &amp; Recording Rules</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm text-slate-700">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong>Part I — Open Response:</strong> 3 speaking questions (max 40s, 60s, and
              100s). Press <em>Start Recording</em> when ready and <em>Finish Answer</em> when done.
            </li>
            <li>
              <strong>Part II — Challenge Questions:</strong> 2 reasoning/problem-solving speaking
              questions (max 90s each).
            </li>
            <li>
              <strong>Part III — Pronunciation:</strong> 8 seconds to preview a passage, then press{' '}
              <em>Start Recording</em> to read aloud (max 60s).
            </li>
            <li>
              <strong>Part IV — Listening &amp; Part V — Reading:</strong> Independent comprehension
              training modules with multiple-choice questions.
            </li>
          </ul>

          <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-amber-950">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div className="text-xs leading-relaxed sm:text-sm">
              <strong>Strict Simulation Rules:</strong> During active assessment sections, questions
              cannot be paused, replayed, retaken, or navigated backward. Recording stops
              automatically if the maximum time expires.
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button size="lg" onClick={onContinue}>
          Start Part I — Question 1
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  )
}
