import { Plus, MessageSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import PageLoader from '@/components/PageLoader'
import SidebarUsage from '@/components/usage/SidebarUsage'
import { groupSessions } from './groupSessions'

export default function ConversationList({ sessions, activeId, loading, disabled, onSelect, onNew, usage, className }) {
  const groups = groupSessions(sessions)
  return (
    <div className={cn('flex h-full w-72 shrink-0 flex-col border-r border-border bg-card', className)}>
      <div className="border-b border-border p-3">
        <Button onClick={onNew} disabled={disabled} className="w-full">
          <Plus /> New conversation
        </Button>
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto p-3">
        {loading ? (
          <PageLoader compact label="Loading chats" />
        ) : groups.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">
            {disabled ? 'Pick a classroom to start.' : 'No conversations yet.'}
          </p>
        ) : (
          groups.map((g) => (
            <section key={g.label}>
              <h3 className="mb-1.5 px-2 text-2xs font-semibold uppercase tracking-widest text-muted-foreground">{g.label}</h3>
              <ul className="space-y-0.5">
                {g.items.map((s) => (
                  <li key={s.id}>
                    <button
                      onClick={() => onSelect(s.id)}
                      aria-current={activeId === s.id ? 'true' : undefined}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        activeId === s.id ? 'bg-primary/10 font-medium text-brand' : 'text-soft hover:bg-muted'
                      )}
                    >
                      <MessageSquare className="size-4 shrink-0" />
                      <span className="truncate">{s.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
      {usage && <SidebarUsage {...usage} />}
    </div>
  )
}
