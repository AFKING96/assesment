import { Loader2, AlertCircle, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Card, CardContent } from '@/components/ui/Card'

interface EvaluatingScreenProps {
  error: string | null
  onRetry: () => void
}

export function EvaluatingScreen({ error, onRetry }: EvaluatingScreenProps) {
  return (
    <div className="mx-auto max-w-xl py-10">
      <Card>
        <CardContent className="flex flex-col items-center space-y-4 py-10 text-center">
          {!error ? (
            <>
              <Loader2 className="h-10 w-10 animate-spin text-blue-700" />
              <h1 className="text-xl font-bold text-slate-900">Finalizing Your Assessment Report</h1>
              <p className="text-sm text-slate-600">
                Validating rubric scores, scoring objective listening and reading keys, and
                computing your weighted final result...
              </p>
            </>
          ) : (
            <>
              <AlertCircle className="h-10 w-10 text-red-600" />
              <h1 className="text-xl font-bold text-slate-900">Report Generation Failed</h1>
              <p className="text-sm text-red-800">{error}</p>
              <Button onClick={onRetry}>
                <RefreshCw className="h-4 w-4" />
                Retry Report Generation
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
