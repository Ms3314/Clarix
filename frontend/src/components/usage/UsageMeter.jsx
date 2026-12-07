import { Progress } from '@/components/ui/progress'

// The caps reset at midnight UTC (backend/limits.py); show that moment in the viewer's own time.
export function ResetTime() {
  const next = new Date()
  next.setUTCHours(24, 0, 0, 0)
  const minutes = Math.max(1, Math.round((next - Date.now()) / 60000))
  const left = minutes >= 60 ? `${Math.floor(minutes / 60)} hr ${minutes % 60} min` : `${minutes} min`
  return `Resets in ${left}, at ${next.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
}

export function UsageBar({ used, limit, label, className }) {
  const percent = limit > 0 ? (used / limit) * 100 : 100
  const tone = percent >= 100 ? 'destructive' : percent >= 80 ? 'warning' : 'primary'
  return <Progress value={used} max={limit} label={label} tone={tone} className={className} />
}

export default function UsageMeter({ title, used, limit }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate font-medium text-foreground">{title}</span>
        <span className="shrink-0 text-muted-foreground">{used} of {limit} used today</span>
      </div>
      <UsageBar used={used} limit={limit} label={title} />
    </div>
  )
}
