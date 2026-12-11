import { Link } from 'react-router-dom'
import { UsageBar, ResetTime } from '@/components/usage/UsageMeter'
import { useAllowance } from '@/components/usage/tutorUsage'

// Foot of the app sidebar while on Learn. Always the same height, so nothing moves when the numbers arrive.
export default function SidebarUsage() {
  const allowance = useAllowance()
  const left = (w) => (allowance ? Math.round(allowance[w].percent_left) : null)
  return (
    <Link
      to="/settings"
      className="block rounded-lg p-2 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      {[['daily', 'Today'], ['monthly', 'This month']].map(([window, title]) => (
        <div key={window} className="mb-2 last:mb-0">
          <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs">
            <span className="font-medium text-foreground">{title}</span>
            <span className="text-muted-foreground">{left(window) === null ? '–' : `${left(window)}% left`}</span>
          </div>
          <UsageBar used={left(window) === null ? 0 : 100 - left(window)} limit={100} label={`${title}: allowance used`} />
        </div>
      ))}
      <p className="mt-1.5 text-2xs text-muted-foreground">{allowance ? <ResetTime resetsAt={allowance.daily.resets_at} /> : ' '}</p>
    </Link>
  )
}
