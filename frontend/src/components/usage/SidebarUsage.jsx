import { Link } from 'react-router-dom'
import { ResetTime, UsageBar } from '@/components/usage/UsageMeter'
import { useTutorUsage } from '@/components/usage/tutorUsage'

// Foot of the Learn page's conversation list. Always the same height, so nothing moves when the count arrives.
export default function SidebarUsage() {
  const usage = useTutorUsage()
  return (
    <Link
      to="/settings"
      className="block border-t border-border p-3 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-foreground">Questions left</span>
        <span className="text-muted-foreground">{usage ? `${usage.remaining} of ${usage.limit}` : '–'}</span>
      </div>
      <UsageBar
        used={usage ? usage.limit - usage.remaining : 0}
        limit={usage ? usage.limit : 1}
        label="Tutor questions used today"
      />
      <p className="mt-1.5 text-2xs text-muted-foreground"><ResetTime /></p>
    </Link>
  )
}
