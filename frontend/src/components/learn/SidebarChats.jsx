import PageLoader from '@/components/PageLoader'
import { useSidebar } from '@/components/ui/sidebar'
import { useAllChatSessions, useClassroomList } from '@/lib/queries'
import useLearnStore from '@/stores/learnStore'
import { cn } from '@/lib/utils'
import { groupSessions } from './groupSessions'

// All the user's chats, nested under "Learn" in the app sidebar. Picking a classroom does not change the list.
export default function SidebarChats() {
  const { data: classrooms = [] } = useClassroomList()
  const activeId = useLearnStore((s) => s.sessionId)
  const openChat = useLearnStore((s) => s.openChat)
  const { setOpenMobile } = useSidebar()
  const { sessions, isLoading } = useAllChatSessions(classrooms.map((c) => c.id))
  const nameOf = (id) => classrooms.find((c) => c.id === id)?.name
  // Older empty chats (saved before the first question) stay out of the list.
  const groups = groupSessions(sessions.filter((s) => s.message_count > 0 || s.id === activeId))

  const open = (session) => {
    openChat(String(session.classroomId), session.id)
    setOpenMobile(false)
  }

  return (
    <div className="ml-5 mr-2 min-h-32 flex-1 overflow-y-auto border-l border-border pl-2">
      {isLoading ? (
        <PageLoader compact label="Loading chats" />
      ) : groups.length === 0 ? (
        <p className="px-2 py-3 text-xs text-muted-foreground">
          {classrooms.length ? 'No conversations yet.' : 'Join a classroom to start.'}
        </p>
      ) : (
        groups.map((g) => (
          <section key={g.label} className="pt-2">
            <h3 className="mb-1 px-2 text-2xs font-semibold uppercase tracking-widest text-muted-foreground">{g.label}</h3>
            <ul className="space-y-0.5">
              {g.items.map((s) => (
                <li key={s.id}>
                  <button
                    onClick={() => open(s)}
                    aria-current={activeId === s.id ? 'true' : undefined}
                    title={`${s.title} · ${nameOf(s.classroomId)}`}
                    className={cn(
                      'block w-full cursor-pointer truncate rounded-lg px-2 py-1.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                      activeId === s.id ? 'bg-primary/10 font-medium text-brand' : 'text-soft hover:bg-sidebar-accent'
                    )}
                  >
                    {s.title}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  )
}
