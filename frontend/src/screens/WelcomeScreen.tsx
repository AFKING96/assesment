import { AlertTriangle, CheckCircle2, ShieldCheck, ArrowRight, Cpu } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import type { HealthResponse, ModelsStatusResponse } from '@/types/assessment'

interface WelcomeScreenProps {
  health: HealthResponse | null
  modelsStatus: ModelsStatusResponse | null
  modelsLoading: boolean
  modelsError: string | null
  backendError: string | null
  onRetryStatus: () => void
  onStart: () => void
}

export function WelcomeScreen({
  health,
  modelsStatus,
  modelsLoading,
  modelsError,
  backendError,
  onRetryStatus,
  onStart,
}: WelcomeScreenProps) {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-3">
        <Badge variant="info">Independent English Assessment Simulator</Badge>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Veritas English Assessment &amp; Training Platform
        </h1>
        <p className="text-sm leading-relaxed text-slate-600 sm:text-base">
          Practice realistic spoken English, pronunciation, listening, and reading tasks with real
          microphone processing, acoustic analysis, and rubric-based AI evaluation. This is an
          independent simulator and is not affiliated with Teleperformance, TP, or Hallo AI.
        </p>
      </div>

      {backendError && (
        <div className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div>
              <p className="font-semibold">Backend Connection Unavailable</p>
              <p className="text-red-800">{backendError}</p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={onRetryStatus}>
            Retry Connection
          </Button>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Assessment Structure &amp; Weights</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm text-slate-700">
            <div className="flex justify-between">
              <span>Part I — Open Response (3 questions)</span>
              <span className="font-semibold text-slate-900">25%</span>
            </div>
            <div className="flex justify-between">
              <span>Part II — Challenge Questions (2 questions)</span>
              <span className="font-semibold text-slate-900">20%</span>
            </div>
            <div className="flex justify-between">
              <span>Part III — Pronunciation Read-Aloud</span>
              <span className="font-semibold text-slate-900">20%</span>
            </div>
            <div className="flex justify-between">
              <span>Part IV — Listening Comprehension *</span>
              <span className="font-semibold text-slate-900">15%</span>
            </div>
            <div className="flex justify-between">
              <span>Part V — Reading Comprehension *</span>
              <span className="font-semibold text-slate-900">20%</span>
            </div>
            <p className="border-t border-slate-100 pt-2.5 text-xs text-slate-500">
              * Listening and Reading are additional independent training modules. Passing threshold:
              <strong className="text-slate-800"> 8.00 / 10</strong> overall weighted score.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-blue-700" />
              Privacy &amp; Local Processing
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm text-slate-700">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>No user accounts, databases, or persistent attempt history.</span>
            </div>
            <div className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>
                Audio recordings are sent to the configured backend for temporary processing and
                automatically deleted immediately afterward.
              </span>
            </div>
            <div className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>Your final report exists only in current browser memory.</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {modelsLoading && !modelsStatus && (
        <Card>
          <CardContent className="py-4 text-xs text-slate-600 sm:text-sm">
            Checking local AI models and hardware diagnostics...
          </CardContent>
        </Card>
      )}

      {modelsError && !modelsStatus && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950 sm:text-sm">
          <div>
            <p className="font-semibold">Model Diagnostics Notice</p>
            <p className="text-amber-900">{modelsError}</p>
          </div>
          <Button variant="outline" size="sm" onClick={onRetryStatus}>
            Retry
          </Button>
        </div>
      )}

      {modelsStatus && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Cpu className="h-4 w-4 text-slate-700" />
              System &amp; Local AI Diagnostics
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs sm:text-sm">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="font-medium text-slate-900">Speech-to-Text (Whisper)</p>
                <p className="mt-0.5 text-slate-600">
                  {modelsStatus.whisper.available ? 'Ready' : 'Unavailable'} — {modelsStatus.whisper.name} (
                  {modelsStatus.whisper.device || 'auto'})
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="font-medium text-slate-900">Speaking Evaluator ({modelsStatus.ai_provider})</p>
                <p className="mt-0.5 text-slate-600">
                  {modelsStatus.llm.available ? 'Ready' : 'Unavailable'} — {modelsStatus.llm.name}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="font-medium text-slate-900">Hardware</p>
                <p className="mt-0.5 text-slate-600">
                  {modelsStatus.hardware.cpu_count} CPU threads, {modelsStatus.hardware.ram_total_gb} GB RAM
                  {modelsStatus.hardware.gpu_detected ? `, ${modelsStatus.hardware.gpu_name}` : ''}
                </p>
              </div>
            </div>

            {modelsStatus.warnings.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <p className="font-semibold">System Notices:</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {modelsStatus.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <div className="flex justify-end">
        <Button size="lg" onClick={onStart} disabled={!health}>
          Begin Device Check &amp; Setup
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  )
}
