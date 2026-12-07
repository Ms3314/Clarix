import { cn } from "@/lib/utils"

const TONES = { primary: "bg-primary", warning: "bg-warning", destructive: "bg-destructive" }

export function Progress({ value, max, label, tone = "primary", className }) {
  const percent = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 100
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className={cn("h-2 overflow-hidden rounded-full bg-muted", className)}
    >
      <div className={cn("h-full rounded-full transition-all", TONES[tone])} style={{ width: `${percent}%` }} />
    </div>
  )
}
