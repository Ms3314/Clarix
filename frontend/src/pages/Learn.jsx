import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { BookOpen, Check, Folder, MessageSquare, PanelRight } from 'lucide-react'
import api, { postStream } from '@/lib/api'
import { queryClient } from '@/lib/queryClient'
import {
  keys, chatSessionsQuery, chatMessagesQuery, toSession,
  useClassroomList, useResources, useFolders, useChatMessages,
} from '@/lib/queries'
import PageLoader from '@/components/PageLoader'
import LoadError from '@/components/LoadError'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import useLearnStore, { useLearnClassroom } from '@/stores/learnStore'
import Message from '@/components/learn/Message'
import Composer from '@/components/learn/Composer'
import SourceDrawer from '@/components/learn/SourceDrawer'
import ResourcePanel from '@/components/learn/ResourcePanel'
import PickerMenu from '@/components/learn/PickerMenu'
import { chaptersOf } from '@/components/learn/chapters'
import { cn } from '@/lib/utils'
import { setTutorUsage, spendAllTutorUsage } from '@/components/usage/tutorUsage'

// From this width the resources sit beside the chat; below it they slide over it.
const WIDE = '(min-width: 1024px)'
const subscribeWide = (onChange) => {
  const query = window.matchMedia(WIDE)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}
const PANEL_KEY = 'clarix_learn_panel'

const Learn = () => {
  const { data: classroomData, error: classroomsError, isLoading: classroomsLoading, refetch: refetchClassrooms } = useClassroomList()
  const classrooms = classroomData || []

  const selectedClassroom = useLearnClassroom()
  const activeSessionId = useLearnStore((s) => s.sessionId)
  const setActiveSessionId = useLearnStore((s) => s.openSession)
  const setClassroom = useLearnStore((s) => s.setClassroom)
  const resetLearn = useLearnStore((s) => s.reset)
  const classroomId = selectedClassroom?.id
  const { data: resources = [], isLoading: resourcesLoading } = useResources(classroomId)
  const { data: folders = [] } = useFolders(classroomId)
  const { chapters, loose } = chaptersOf(folders, resources)
  const folderId = useLearnStore((s) => s.folderId)
  const setChapter = useLearnStore((s) => s.setChapter)
  const chapter = chapters.find((c) => c.id === folderId) || null
  const { data: messages = [], isLoading: messagesLoading } = useChatMessages(classroomId, activeSessionId)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches)
  const [panelOpen, setPanelOpen] = useState(() => localStorage.getItem(PANEL_KEY) !== 'closed')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [source, setSource] = useState(null)
  const endRef = useRef(null)
  const scrollRef = useRef(null)
  const lastMessage = messages[messages.length - 1]
  // Until the first words arrive, the question is the last thing in the chat.
  const thinking = busy && lastMessage?.role === 'user'

  // Every visit to Learn starts on a new chat.
  useEffect(() => {
    resetLearn()
    return resetLearn
  }, [resetLearn])

  useEffect(() => {
    setSource(null)
  }, [classroomId, activeSessionId])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, busy])

  // Follow the answer as it grows, unless the reader has scrolled up.
  useEffect(() => {
    const el = scrollRef.current
    if (busy && el && el.scrollHeight - el.scrollTop - el.clientHeight < 120) el.scrollTop = el.scrollHeight
  }, [busy, lastMessage?.content])

  const updateSessionTitle = (cid, sessionId, title) => {
    queryClient.setQueryData(keys.chatSessions(cid), (old) =>
      old?.map((s) => (s.id === sessionId ? { ...s, title } : s)))
  }

  const createSession = async (cid) => {
    try {
      const res = await api.post(`/classrooms/${cid}/chat/sessions`, {})
      const session = { ...toSession(res.data.session, cid), createdAt: new Date().toISOString(), message_count: 1 }
      queryClient.setQueryData(keys.chatMessages(cid, session.id), [])
      await queryClient.ensureQueryData(chatSessionsQuery(cid)).catch(() => {})
      queryClient.setQueryData(keys.chatSessions(cid), (old) =>
        old && [session, ...old.filter((s) => s.id !== session.id)])
      setActiveSessionId(session.id)
      return session
    } catch {
      return null
    }
  }

  const togglePanel = () => {
    if (!wide) return setSheetOpen(true)
    localStorage.setItem(PANEL_KEY, panelOpen ? 'closed' : 'open')
    setPanelOpen(!panelOpen)
  }

  const openSource = (s) => {
    setSheetOpen(false)
    setSource(s)
  }

  const send = async () => {
    const query = input.trim()
    if (!query || busy || !selectedClassroom) return
    setInput('')
    setBusy(true)

    const cid = selectedClassroom.id
    let sessionId = activeSessionId
    if (!sessionId) {
      const created = await createSession(cid)
      if (!created) { setBusy(false); return }
      sessionId = created.id
    }

    const messagesKey = keys.chatMessages(cid, sessionId)
    // History must be in the cache before the new question is added to it.
    await queryClient.ensureQueryData(chatMessagesQuery(cid, sessionId))
      .catch(() => queryClient.setQueryData(messagesKey, []))
    await queryClient.cancelQueries({ queryKey: messagesKey })
    // Does nothing once the cache has been wiped (logout while an answer is on its way).
    const addMessage = (message) => queryClient.setQueryData(messagesKey, (old) => old && [...old, message])

    const isFirst = !queryClient.getQueryData(messagesKey)?.length
    addMessage({ id: `u-${Date.now()}`, role: 'user', content: query })
    if (isFirst) updateSessionTitle(cid, sessionId, query.length > 40 ? query.slice(0, 40) + '…' : query)

    // The answer is one message that grows in the cache, so it keeps filling in if another chat is opened.
    const answer = { id: `a-${Date.now()}`, role: 'assistant', content: '', sources: [] }
    const showAnswer = (changes) => {
      Object.assign(answer, changes)
      queryClient.setQueryData(messagesKey, (old) =>
        old && [...old.filter((m) => m.id !== answer.id), { ...answer }])
    }
    let finished = false

    try {
      await postStream(`/classrooms/${cid}/chat/sessions/${sessionId}/messages/stream`, { query, folder_id: chapter?.id ?? null }, (events) => {
        const text = events.filter((e) => e.type === 'token').map((e) => e.text).join('')
        if (text) showAnswer({ content: answer.content + text })
        const done = events.find((e) => e.type === 'done')
        if (!done) return
        finished = true
        showAnswer({ content: done.message.content, sources: done.message.sources })
        setTutorUsage(done.usage)
        updateSessionTitle(cid, sessionId, done.session.title)
      })
      if (!finished) throw new Error('The answer stopped early')
    } catch (err) {
      const limited = err.response?.status === 429
      if (limited) spendAllTutorUsage()
      const failure = (limited && err.response.data?.detail) || 'Sorry, something went wrong answering that. Please try again.'
      showAnswer({ content: answer.content ? `${answer.content}\n\n*${failure}*` : failure })
    } finally {
      // Refetch the saved history the next time this chat is opened, not under the user's eyes.
      queryClient.invalidateQueries({ queryKey: messagesKey, refetchType: 'none' })
      queryClient.invalidateQueries({ queryKey: keys.chatSessions(cid), refetchType: 'none' })
      setBusy(false)
    }
  }

  if (classroomsLoading) return <PageLoader label="Loading your classrooms" />
  if (classroomsError && !classroomData) return <LoadError error={classroomsError} onRetry={() => refetchClassrooms()} />
  if (classrooms.length === 0) {
    return (
      <EmptyState
        className="min-h-[60vh]"
        icon={MessageSquare}
        title="Nothing to learn from yet"
        description="Join or create a classroom, and your tutor will answer from its notes and past papers."
      />
    )
  }

  const used = [...messages].reverse().find((m) => m.role === 'assistant')?.sources || []
  const panel = (
    <ResourcePanel chapters={chapters} loose={loose} chapter={chapter} loading={resourcesLoading} used={used} onOpen={openSource} />
  )

  return (
    <div className="flex h-[calc(100dvh-var(--topbar))] overflow-hidden">
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-border bg-background py-2.5 pl-[calc(1rem+var(--edge))] pr-4">
          <h1 className="sr-only">Learn</h1>
          <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
            {selectedClassroom?.name} › <span className="font-medium text-foreground">{chapter?.name || 'All chapters'}</span>
          </p>
          <Button variant="outline" size="icon" onClick={togglePanel} aria-label="Resources" aria-pressed={wide ? panelOpen : sheetOpen} title="Resources">
            <PanelRight />
          </Button>
        </header>

        <div ref={scrollRef} className="flex-1 overflow-y-auto">
          {messagesLoading ? (
            <div className="flex min-h-full items-center justify-center"><PageLoader compact label="Loading chat" /></div>
          ) : messages.length === 0 ? (
            <div className="mx-auto flex min-h-full max-w-lg flex-col items-center justify-center px-6 py-10">
              <h2 className="mb-4 text-center text-3xl font-semibold text-foreground">What are you studying?</h2>
              <ul className="w-full rounded-xl border border-border bg-card p-1.5 shadow-card">
                {classrooms.map((c) => {
                  const selected = c.id === classroomId
                  return (
                    <li key={c.id}>
                      <button
                        onClick={() => !selected && setClassroom(String(c.id))}
                        aria-pressed={selected}
                        className={cn(
                          'flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          selected ? 'bg-primary/10 text-foreground' : 'text-soft hover:bg-muted'
                        )}
                      >
                        <BookOpen className="size-4 shrink-0 text-brand" />
                        <span className="min-w-0 flex-1 truncate">{c.name}</span>
                        {selected && <Check className="size-4 shrink-0" />}
                      </button>
                    </li>
                  )
                })}
              </ul>
              <p className="mt-3 text-center text-xs text-muted-foreground">Answers come from its notes and past papers, with sources.</p>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
              {messages.map((m) => <Message key={m.id} message={m} onOpenSource={setSource} />)}
              {thinking && <div className="pl-10"><PageLoader inline label="Thinking" /></div>}
              <div ref={endRef} />
            </div>
          )}
        </div>

        <Composer
          value={input}
          onChange={setInput}
          onSubmit={send}
          disabled={!selectedClassroom}
          busy={busy}
          placeholder={chapter && `Ask about ${chapter.name}…`}
        >
          <PickerMenu label="Classroom" icon={BookOpen} options={classrooms} value={classroomId} onChange={(id) => id !== classroomId && setClassroom(String(id))} />
          <PickerMenu label="Chapter" icon={Folder} options={[{ id: null, name: 'All chapters' }, ...chapters]} value={chapter?.id ?? null} onChange={setChapter} />
        </Composer>
      </section>

      {wide && panelOpen && (
        <aside aria-label="Resources" className="flex w-72 shrink-0 flex-col border-l border-border bg-card">
          <h2 className="border-b border-border px-4 py-3.5 text-sm font-semibold text-foreground">Resources</h2>
          {panel}
        </aside>
      )}
      <Sheet open={!wide && sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent aria-describedby={undefined} className="flex flex-col gap-0 bg-card p-0">
          <SheetHeader className="border-b border-border px-4 py-3.5 text-left">
            <SheetTitle className="text-sm font-semibold">Resources</SheetTitle>
          </SheetHeader>
          {panel}
        </SheetContent>
      </Sheet>

      <SourceDrawer source={source} onClose={() => setSource(null)} />
    </div>
  )
}

export default Learn
