import { useState } from 'react'
import { BookOpen, ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import type { ObjectiveAnswerIn, ReadingPassagePublic } from '@/types/assessment'

interface ReadingScreenProps {
  passages: ReadingPassagePublic[]
  onComplete: (answers: ObjectiveAnswerIn[]) => void
}

export function ReadingScreen({ passages, onComplete }: ReadingScreenProps) {
  const [passageIndex, setPassageIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, number>>({})

  const currentPassage = passages[passageIndex]
  const allCurrentAnswered = currentPassage.questions.every((q) => answers[q.id] !== undefined)

  const handleSelect = (questionId: string, optionIndex: number) => {
    setAnswers((prev) => ({ ...prev, [questionId]: optionIndex }))
  }

  const handleNext = () => {
    if (passageIndex + 1 < passages.length) {
      setPassageIndex((i) => i + 1)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } else {
      const formatted: ObjectiveAnswerIn[] = passages.flatMap((p) =>
        p.questions.map((q) => ({
          question_id: q.id,
          selected_index: answers[q.id] ?? null,
        })),
      )
      onComplete(formatted)
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-bold uppercase tracking-wider text-white">
            <BookOpen className="h-3.5 w-3.5" />
            READING
          </span>
          <Badge variant="neutral">Part V — Independent Training</Badge>
        </div>
        <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
          Passage {passageIndex + 1} of {passages.length}: {currentPassage.title}
        </h1>
        <p className="text-sm font-medium text-slate-700 sm:text-base">
          Read the passage carefully, then answer the comprehension questions.
        </p>
        <p className="text-xs text-slate-500">
          Training Level: {currentPassage.level} (approximation only, not official CEFR certification)
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-6 lg:self-start">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BookOpen className="h-4 w-4 text-blue-700" />
              Reading Passage
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {currentPassage.text.split('\n\n').map((para, idx) => (
              <p key={idx} className="max-w-prose text-sm leading-relaxed text-slate-800 sm:text-base">
                {para}
              </p>
            ))}
          </CardContent>
        </Card>

        <div className="space-y-4 lg:col-span-6">
          {currentPassage.questions.map((q, idx) => (
            <Card key={q.id}>
              <CardContent className="space-y-3 pt-5">
                <p className="text-sm font-semibold text-slate-900 sm:text-base">
                  {idx + 1}. {q.prompt}
                </p>
                <div className="space-y-2">
                  {q.options.map((opt, optIdx) => {
                    const selected = answers[q.id] === optIdx
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        onClick={() => handleSelect(q.id, optIdx)}
                        className={`flex min-h-[44px] w-full cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2.5 text-left text-sm transition-colors ${
                          selected
                            ? 'border-blue-700 bg-blue-50 font-medium text-blue-950'
                            : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs ${
                            selected
                              ? 'border-blue-700 bg-blue-700 text-white'
                              : 'border-slate-300 text-slate-500'
                          }`}
                        >
                          {String.fromCharCode(65 + optIdx)}
                        </span>
                        <span>{opt}</span>
                      </button>
                    )
                  })}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      <div className="flex justify-end">
        <Button size="lg" onClick={handleNext} disabled={!allCurrentAnswered}>
          {passageIndex + 1 < passages.length ? 'Next Passage' : 'Finish & Generate Report'}
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  )
}
