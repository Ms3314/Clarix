import { Link } from 'react-router-dom'
import { ResetTime, UsageBar } from '@/components/usage/UsageMeter'

// Foot of the Learn page's conversation list. `limit` and `remaining` are the tutor questions for today.
export default function SidebarUsage({ limit, remaining }) {
  return (
    <Link
      to="/settings"
      className="block border-t border-border p-3 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-foreground">Questions left</span>
        <span className="text-muted-foreground">{remaining} of {limit}</span>
      </div>
      <UsageBar used={limit - remaining} limit={limit} label="Tutor questions used today" />
      <p className="mt-1.5 text-2xs text-muted-foreground"><ResetTime /></p>
    </Link>
  )
}
