import {
  Printer,
  RotateCcw,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Info,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import type {
  AssessmentConfig,
  CandidateReportResponse,
  ObjectiveQuestionReview,
} from '@/types/assessment'

interface ReportScreenProps {
  report: CandidateReportResponse
  config: AssessmentConfig
  onRestart: () => void
  onRetryAiEvaluation?: () => Promise<void>
  isRetryingAi?: boolean
}

function ObjectiveReviewBlock({
  title,
  reviews,
}: {
  title: string
  reviews: ObjectiveQuestionReview[]
}) {
  return (
    <Card className="print-break-inside-avoid">
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {reviews.map((rev, idx) => (
          <div
            key={rev.question_id}
            className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-sm"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="font-semibold text-slate-900">
                {idx + 1}. {rev.prompt}
              </p>
              {rev.is_correct ? (
                <Badge variant="success">Correct</Badge>
              ) : (
                <Badge variant="danger">Incorrect</Badge>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {rev.item_title} &bull; Skill: {rev.skill}
            </p>
            <div className="mt-2.5 grid gap-1.5 text-xs sm:grid-cols-2">
              <div className="rounded bg-white p-2 border border-slate-200">
                <span className="font-medium text-slate-500">Your Answer: </span>
                <span className={rev.is_correct ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'}>
                  {rev.selected_index !== null ? rev.options[rev.selected_index] : 'No answer selected'}
                </span>
              </div>
              <div className="rounded bg-white p-2 border border-slate-200">
                <span className="font-medium text-slate-500">Correct Answer: </span>
                <span className="font-medium text-emerald-700">{rev.options[rev.correct_index]}</span>
              </div>
            </div>
            <p className="mt-2 text-xs text-slate-700">
              <strong>Explanation:</strong> {rev.explanation}
            </p>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

export function ReportScreen({
  report,
  config,
  onRestart,
  onRetryAiEvaluation,
  isRetryingAi = false,
}: ReportScreenProps) {
  const allQuestionsMap = new Map(
    [...config.open_response_questions, ...config.challenge_questions].map((q) => [q.id, q]),
  )
  const hasRetryableAi = [...report.open_response_results, ...report.challenge_results].some(
    (r) => r.ai_status !== 'completed' && r.transcript.trim().split(/\s+/).length >= 4,
  )

  const resultBadge =
    report.result === 'PASS' ? (
      <Badge variant="success" className="px-3 py-1 text-sm">
        <CheckCircle2 className="h-4 w-4" />
        PASS
      </Badge>
    ) : report.result === 'FAIL' ? (
      <Badge variant="danger" className="px-3 py-1 text-sm">
        <XCircle className="h-4 w-4" />
        FAIL
      </Badge>
    ) : (
      <Badge variant="warning" className="px-3 py-1 text-sm">
        <AlertTriangle className="h-4 w-4" />
        INCOMPLETE EVALUATION
      </Badge>
    )

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-12">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <Badge variant="neutral">Ephemeral Attempt Report (In-Memory Only)</Badge>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Candidate Performance Report</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Print / Save as PDF
          </Button>
          <Button variant="secondary" onClick={onRestart}>
            <RotateCcw className="h-4 w-4" />
            New Attempt
          </Button>
        </div>
      </div>

      {/* Overall Result */}
      <Card className="print-break-inside-avoid">
        <CardContent className="flex flex-col gap-4 pt-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-3">
              <span className="text-3xl font-bold tabular-nums text-slate-900 sm:text-4xl">
                {report.overall_score !== null ? `${report.overall_score.toFixed(2)} / 10` : 'N/A'}
              </span>
              {resultBadge}
            </div>
            <p className="text-xs text-slate-600 sm:text-sm">
              Passing threshold: <strong>{report.passing_threshold.toFixed(2)} / 10</strong> &bull;
              Status: <strong>{report.completion_status.replace('_', ' ')}</strong>
            </p>
            <p className="text-xs text-slate-500">
              Attempt ID: {report.attempt_seed} &bull; Completed:{' '}
              {new Date(report.completed_at_iso).toLocaleString()}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
            Refreshing or closing this page clears this report permanently.
          </div>
        </CardContent>
      </Card>

      {report.scoring_audit_notes.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-semibold">Evaluation &amp; Scoring Audit Notes</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs sm:text-sm">
                {report.scoring_audit_notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </div>
            {hasRetryableAi && onRetryAiEvaluation && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isRetryingAi}
                onClick={() => void onRetryAiEvaluation()}
              >
                <RotateCcw className={`h-4 w-4 ${isRetryingAi ? 'animate-spin' : ''}`} />
                {isRetryingAi ? 'Retrying AI Evaluation...' : 'Retry AI Evaluation'}
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Part Scores */}
      <Card className="print-break-inside-avoid">
        <CardHeader>
          <CardTitle className="text-base">Weighted Part Breakdown</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2 pr-3">Assessment Part</th>
                <th className="py-2 pr-3">Score (/10)</th>
                <th className="py-2 pr-3">Weight</th>
                <th className="py-2 pr-3">Weighted</th>
                <th className="py-2">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.part_scores.map((p) => (
                <tr key={p.part_key}>
                  <td className="py-2.5 pr-3 font-medium text-slate-900">{p.part_label}</td>
                  <td className="py-2.5 pr-3 tabular-nums">
                    {p.raw_score !== null ? p.raw_score.toFixed(2) : 'Incomplete'}
                  </td>
                  <td className="py-2.5 pr-3 tabular-nums">{Math.round(p.weight * 100)}%</td>
                  <td className="py-2.5 pr-3 font-semibold tabular-nums">
                    {p.weighted_contribution !== null ? p.weighted_contribution.toFixed(2) : '—'}
                  </td>
                  <td className="py-2.5 text-xs text-slate-600">{p.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Six Language Skills */}
      <Card className="print-break-inside-avoid">
        <CardHeader>
          <CardTitle className="text-base">Language Skill Dimensions</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {report.language_skills.map((sk) => (
            <div key={sk.skill} className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900">{sk.skill}</span>
                <span className="text-sm font-bold tabular-nums text-blue-800">
                  {sk.score !== null ? `${sk.score.toFixed(2)}/10` : 'N/A'}
                </span>
              </div>
              <p className="mt-1 text-[11px] uppercase tracking-wide text-slate-500">
                Confidence: {sk.confidence.replace('_', ' ')}
              </p>
              <p className="mt-1.5 text-xs text-slate-700">{sk.summary}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Pronunciation Report */}
      {report.pronunciation_result && (
        <Card className="print-break-inside-avoid">
          <CardHeader>
            <CardTitle className="text-base">Pronunciation &amp; Acoustic Analysis</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
              <span>{report.pronunciation_result.phoneme_limitation_note}</span>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-xs text-slate-500">Pace</p>
                <p className="text-base font-bold text-slate-900">
                  {report.pronunciation_result.words_per_minute} WPM
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-xs text-slate-500">Pauses (&ge;0.25s)</p>
                <p className="text-base font-bold text-slate-900">
                  {report.pronunciation_result.pause_count} ({report.pronunciation_result.total_pause_seconds}s)
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-xs text-slate-500">Speech Clarity</p>
                <p className="text-base font-bold text-slate-900">
                  {report.pronunciation_result.speech_clarity_score}/10
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-xs text-slate-500">Word Match</p>
                <p className="text-base font-bold text-slate-900">
                  {Math.round(report.pronunciation_result.word_accuracy_rate * 100)}%
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-xs text-slate-500">Rhythm Consistency</p>
                <p className="text-base font-bold text-slate-900">
                  {report.pronunciation_result.rhythm_consistency_score}/10
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-xs text-slate-500">Lexical Stress Proxy</p>
                <p className="text-base font-bold text-slate-900">
                  {report.pronunciation_result.word_stress_score !== null
                    ? `${report.pronunciation_result.word_stress_score}/10`
                    : 'N/A'}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-xs text-slate-500">Phoneme Alignment</p>
                <p className="text-sm font-semibold text-amber-700">
                  {report.pronunciation_result.phoneme_analysis_supported ? 'Supported' : 'Unsupported'}
                </p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="font-semibold text-slate-900">Words Pronounced Clearly</p>
                <p className="mt-1 text-xs text-slate-700">
                  {report.pronunciation_result.clear_words.length > 0
                    ? report.pronunciation_result.clear_words.join(', ')
                    : 'No clear high-confidence words isolated.'}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-900">Words Needing Improvement</p>
                {report.pronunciation_result.words_needing_improvement.length > 0 ? (
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-slate-700">
                    {report.pronunciation_result.words_needing_improvement.map((w, i) => (
                      <li key={i}>
                        <strong>{w.word}</strong> ({w.status.replace(/_/g, ' ')}): {w.note}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-xs text-slate-700">No major word-level issues flagged.</p>
                )}
              </div>
            </div>

            <div>
              <p className="font-semibold text-slate-900">Measured Evidence</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-slate-700">
                {report.pronunciation_result.evidence.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </div>
          </CardContent>
        </Card>
      )}

      {/* AI Feedback */}
      <Card className="print-break-inside-avoid">
        <CardHeader>
          <CardTitle className="text-base">Strengths, Weaknesses &amp; Recommendations</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <p className="font-semibold text-emerald-800">Observed Strengths</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-700 sm:text-sm">
              {report.overall_strengths.length > 0 ? (
                report.overall_strengths.map((s, i) => <li key={i}>{s}</li>)
              ) : (
                <li>No AI strengths generated (see audit notes).</li>
              )}
            </ul>
          </div>
          <div>
            <p className="font-semibold text-amber-800">Areas to Improve</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-700 sm:text-sm">
              {report.overall_weaknesses.length > 0 ? (
                report.overall_weaknesses.map((w, i) => <li key={i}>{w}</li>)
              ) : (
                <li>No AI weaknesses generated (see audit notes).</li>
              )}
            </ul>
          </div>
          {report.recommendations.length > 0 && (
            <div className="sm:col-span-2 border-t border-slate-100 pt-3">
              <p className="font-semibold text-slate-900">Actionable Recommendations</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-700 sm:text-sm">
                {report.recommendations.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Speaking Transcripts Review */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Speaking Question &amp; Transcript Review</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {[...report.open_response_results, ...report.challenge_results].map((res, idx) => {
            const q = allQuestionsMap.get(res.question_id)
            return (
              <div key={res.request_id} className="rounded-lg border border-slate-200 p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant="info">
                    {res.part === 'open_response' ? 'Open Response' : 'Challenge'} #{idx + 1}
                  </Badge>
                  <span className="text-xs font-semibold text-slate-700">
                    Score: {res.part_score !== null ? `${res.part_score.toFixed(2)}/10` : 'Unavailable'}
                  </span>
                </div>
                <p className="mt-2 font-medium text-slate-900">{q?.prompt || res.question_id}</p>
                <div className="mt-2 rounded bg-slate-50 p-3 text-xs text-slate-800 sm:text-sm">
                  <span className="font-semibold text-slate-600">Transcript: </span>
                  {res.transcript || <em>(No speech transcribed)</em>}
                </div>
                {res.transcription_low_confidence && (
                  <p className="mt-1.5 text-xs text-amber-700">
                    Transcription Uncertainty: Low heuristic confidence or audio quality warning.
                    {res.uncertain_words && res.uncertain_words.length > 0
                      ? ` Uncertain words: ${res.uncertain_words.join(', ')}.`
                      : ''}
                  </p>
                )}
                {res.transcription_warnings && res.transcription_warnings.length > 0 && (
                  <p className="mt-1 text-xs text-slate-600">
                    Audio/ASR Notes: {res.transcription_warnings.join(' ')}
                  </p>
                )}
                {res.ai_status !== 'completed' && (
                  <p className="mt-1.5 text-xs font-medium text-red-700">
                    AI Evaluation Unavailable: {res.ai_detail}
                  </p>
                )}
              </div>
            )
          })}
        </CardContent>
      </Card>

      <ObjectiveReviewBlock title="Part IV — Listening Answer Review" reviews={report.listening_reviews} />
      <ObjectiveReviewBlock title="Part V — Reading Answer Review" reviews={report.reading_reviews} />
    </div>
  )
}
