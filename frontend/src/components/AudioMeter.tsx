import { cn } from '@/lib/utils'

interface AudioMeterProps {
  level: number // 0..10 real-time level
  active: boolean
}

export function AudioMeter({ level, active }: AudioMeterProps) {
  return (
    <div className="flex items-center gap-1.5" aria-label={`Microphone input level ${level} of 10`}>
      {Array.from({ length: 10 }, (_, idx) => {
        const barNumber = idx + 1
        const lit = active && level >= barNumber
        const color =
          barNumber >= 9
            ? 'bg-amber-500'
            : barNumber >= 6
              ? 'bg-emerald-500'
              : 'bg-blue-600'
        return (
          <div
            key={barNumber}
            className={cn(
              'h-5 w-2.5 rounded-sm transition-colors duration-75',
              lit ? color : 'bg-slate-200',
            )}
          />
        )
      })}
      <span className="ml-2 text-xs font-medium text-slate-600 tabular-nums">
        {active ? `${level}/10` : 'Off'}
      </span>
    </div>
  )
}
