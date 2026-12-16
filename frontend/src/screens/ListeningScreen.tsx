import { useEffect, useRef, useState } from 'react'
import { Headphones, Play, Pause, ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { formatSeconds } from '@/lib/utils'
import type { ListeningItemPublic, ObjectiveAnswerIn } from '@/types/assessment'

interface ListeningScreenProps {
  items: ListeningItemPublic[]
  onComplete: (answers: ObjectiveAnswerIn[]) => void
}

export function ListeningScreen({ items, onComplete }: ListeningScreenProps) {
  const [itemIndex, setItemIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, number>>({})
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const currentItem = items[itemIndex]

  useEffect(() => {
    setIsPlaying(false)
    setCurrentTime(0)
    setDuration(0)
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.load()
    }
  }, [itemIndex])

  const togglePlay = async () => {
    const audio = audioRef.current
    if (!audio) return
    if (isPlaying) {
      audio.pause()
      setIsPlaying(false)
    } else {
      try {
        await audio.play()
        setIsPlaying(true)
      } catch {
        setIsPlaying(false)
      }
    }
  }

  const handleSelect = (questionId: string, optionIndex: number) => {
    setAnswers((prev) => ({ ...prev, [questionId]: optionIndex }))
  }

  const allCurrentAnswered = currentItem.questions.every((q) => answers[q.id] !== undefined)

  const handleNext = () => {
    if (audioRef.current) {
      audioRef.current.pause()
    }
    if (itemIndex + 1 < items.length) {
      setItemIndex((i) => i + 1)
    } else {
      const formatted: ObjectiveAnswerIn[] = items.flatMap((it) =>
        it.questions.map((q) => ({
          question_id: q.id,
          selected_index: answers[q.id] ?? null,
        })),
      )
      onComplete(formatted)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-2.5 py-1 text-xs font-bold uppercase tracking-wider text-white">
              <Headphones className="h-3.5 w-3.5" />
              LISTENING
            </span>
            <Badge variant="neutral">Part IV — Independent Training</Badge>
          </div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            Audio Clip {itemIndex + 1} of {items.length}: {currentItem.title}
          </h1>
          <p className="text-sm font-medium text-slate-700 sm:text-base">
            Listen carefully to the audio and answer the questions based on what you hear.
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
            <span className="flex items-center gap-2">
              <Headphones className="h-4 w-4 text-blue-700" />
              {currentItem.category}
            </span>
            <span className="text-xs font-normal text-slate-500">{currentItem.speaker_profile}</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <audio
            ref={audioRef}
            src={currentItem.audio_url}
            onTimeUpdate={() => setCurrentTime(audioRef.current?.currentTime || 0)}
            onLoadedMetadata={() => setDuration(audioRef.current?.duration || 0)}
            onEnded={() => setIsPlaying(false)}
            preload="auto"
          />

          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center">
            <Button
              type="button"
              variant={isPlaying ? 'secondary' : 'default'}
              onClick={togglePlay}
              className="shrink-0"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-4 w-4" />
                  Pause Audio
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" />
                  Play Audio
                </>
              )}
            </Button>

            <div className="flex flex-1 items-center gap-3">
              <input
                type="range"
                min={0}
                max={duration || 100}
                value={currentTime}
                aria-label="Audio playback position"
                onChange={(e) => {
                  const next = Number(e.target.value)
                  if (audioRef.current) {
                    audioRef.current.currentTime = next
                  }
                  setCurrentTime(next)
                }}
                className="h-2 w-full cursor-pointer accent-blue-700"
              />
              <span className="shrink-0 text-xs font-medium text-slate-600 tabular-nums">
                {formatSeconds(currentTime)} / {formatSeconds(duration)}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-4">
        {currentItem.questions.map((q, idx) => (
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
                      className={`flex min-h-[44px] w-full cursor-pointer items-center gap-3 rounded-lg border px-4 py-2.5 text-left text-sm transition-colors ${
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

      <div className="flex justify-end">
        <Button size="lg" onClick={handleNext} disabled={!allCurrentAnswered}>
          {itemIndex + 1 < items.length ? 'Next Audio Clip' : 'Continue to Part V — Reading'}
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  )
}
