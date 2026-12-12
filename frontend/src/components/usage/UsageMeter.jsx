import { Progress } from '@/components/ui/progress'

// "Resets in 3 hr 5 min, at 12:00 AM" for the moment the server gave, in the viewer's own time.
function resetText(resetsAt) {
  const next = new Date(resetsAt)
  const minutes = Math.max(1, Math.round((next - Date.now()) / 60000))
  const days = Math.floor(minutes / 1440)
  const left = days >= 1 ? `${days} day${days > 1 ? 's' : ''}` : minutes >= 60 ? `${Math.floor(minutes / 60)} hr ${minutes % 60} min` : `${minutes} min`
  const at = next.toLocaleString([], days >= 1 ? { day: 'numeric', month: 'short' } : { hour: 'numeric', minute: '2-digit' })
  return `Resets in ${left}, ${days >= 1 ? 'on' : 'at'} ${at}`
}

export function ResetTime({ resetsAt }) {
  return resetText(resetsAt)
}

export function UsageBar({ used, limit, label, className }) {
  const percent = limit > 0 ? (used / limit) * 100 : 100
  const tone = percent >= 100 ? 'destructive' : percent >= 80 ? 'warning' : 'primary'
  return <Progress value={used} max={limit} label={label} tone={tone} className={className} />
}

// A bar for one allowance window: it fills as the allowance is used and says how much is left.
export function AllowanceBar({ title, percentLeft, resetsAt }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate font-medium text-foreground">{title}</span>
        <span className="shrink-0 text-muted-foreground">{Math.round(percentLeft)}% left</span>
      </div>
      <UsageBar used={100 - percentLeft} limit={100} label={`${title}: ${Math.round(percentLeft)}% left`} />
      {resetsAt && <p className="mt-1 text-2xs text-muted-foreground"><ResetTime resetsAt={resetsAt} /></p>}
    </div>
  )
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
