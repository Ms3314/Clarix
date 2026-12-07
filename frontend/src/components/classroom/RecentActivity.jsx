import { CheckSquare, FileText, Megaphone } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { formatDate, plural } from '@/lib/format'

// The five newest things in the classroom, whatever their kind, newest first.
export default function RecentActivity({ resources, announcements, quizzes, className }) {
  const items = [
    ...resources.map((r) => ({ key: `r-${r.id}`, at: r.created_at, icon: FileText, title: r.filename, detail: 'Resource added' })),
    ...announcements.map((a) => ({ key: `a-${a.id}`, at: a.created_at, icon: Megaphone, title: a.content, detail: 'Announcement' })),
    ...quizzes.map((q) => ({ key: `q-${q.id}`, at: q.created_at, icon: CheckSquare, title: q.title, detail: `Quiz · ${plural(q.question_count || 0, 'question')}` })),
  ]
    .sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0))
    .slice(0, 5)

  return (
    <Card className={className}>
      <h2 className="px-5 pt-5 pb-3 text-xl font-semibold text-foreground">Recent activity</h2>
      {items.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-muted-foreground">No activity yet.</p>
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {items.map((item) => {
            const Icon = item.icon
            return (
              <li key={item.key} className="flex items-center gap-3 px-5 py-3">
                <Icon className="size-4 shrink-0 text-brand" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{item.title}</p>
                  <p className="text-xs text-muted-foreground">{item.detail}</p>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">{formatDate(item.at)}</span>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}
