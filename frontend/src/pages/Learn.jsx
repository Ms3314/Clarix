import { useEffect, useRef, useState } from 'react'
import { History, Folder, MessageSquare, Sparkles, FileText, ScrollText, X } from 'lucide-react'
import api, { postStream } from '@/lib/api'
import { queryClient } from '@/lib/queryClient'
import {
  keys, chatSessionsQuery, chatMessagesQuery, toSession,
  useClassroomList, useResources, useChatSessions, useChatMessages,
} from '@/lib/queries'
import PageLoader from '@/components/PageLoader'
import LoadError from '@/components/LoadError'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/input'
import { EmptyState } from '@/components/ui/empty-state'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import ConversationList from '@/components/learn/ConversationList'
import Message from '@/components/learn/Message'
import Composer from '@/components/learn/Composer'
import SourceDrawer from '@/components/learn/SourceDrawer'

const SUGGESTIONS = [
  'Summarise the key topics in my notes',
  'Explain the most important concept like I am new to it',
  'What do past papers usually ask about this subject?',
]

const Learn = () => {
  const { data: classroomData, error: classroomsError, isLoading: classroomsLoading, refetch: refetchClassrooms } = useClassroomList()
  const classrooms = classroomData || []

  const [selectedId, setSelectedId] = useState(null)
  // Derived during render so cached chats and files are there on the first frame.
  const selectedClassroom = classrooms.find((c) => String(c.id) === selectedId) || classrooms[0] || null
  const [activeSessionId, setActiveSessionId] = useState(null)
  const classroomId = selectedClassroom?.id
  const { data: resources = [] } = useResources(classroomId)
  const { data: sessions = [], isLoading: sessionsLoading } = useChatSessions(classroomId)
  const { data: messages = [], isLoading: messagesLoading } = useChatMessages(classroomId, activeSessionId)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [showResources, setShowResources] = useState(false)
  const [source, setSource] = useState(null)
  const [usage, setUsage] = useState(null)
  const endRef = useRef(null)
  const scrollRef = useRef(null)
  const lastMessage = messages[messages.length - 1]
  // Until the first words arrive, the question is the last thing in the chat.
  const thinking = busy && lastMessage?.role === 'user'

  useEffect(() => {
    if (!classroomId) return
    setActiveSessionId(null)
    setSource(null)
    api.get(`/classrooms/${classroomId}/chat/usage`)
      .then((r) => setUsage(r.data))
      .catch(() => setUsage(null))
  }, [classroomId])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, busy])

  // Follow the answer as it grows, unless the reader has scrolled up.
  useEffect(() => {
    const el = scrollRef.current
    if (busy && el && el.scrollHeight - el.scrollTop - el.clientHeight < 120) el.scrollTop = el.scrollHeight
  }, [busy, lastMessage?.content])

  const selectConversation = (id) => {
    setActiveSessionId(id)
    setHistoryOpen(false)
  }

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

  const newConversation = () => {
    setActiveSessionId(null)
    setSource(null)
    setHistoryOpen(false)
  }

  const send = async (text = input) => {
    const query = text.trim()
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
      await postStream(`/classrooms/${cid}/chat/sessions/${sessionId}/messages/stream`, { query }, (events) => {
        const text = events.filter((e) => e.type === 'token').map((e) => e.text).join('')
        if (text) showAnswer({ content: answer.content + text })
        const done = events.find((e) => e.type === 'done')
        if (!done) return
        finished = true
        showAnswer({ content: done.message.content, sources: done.message.sources })
        setUsage(done.usage)
        updateSessionTitle(cid, sessionId, done.session.title)
      })
      if (!finished) throw new Error('The answer stopped early')
    } catch (err) {
      const limited = err.response?.status === 429
      if (limited) setUsage((u) => u && { ...u, remaining: 0 })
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

  const history = (
    <ConversationList
      // Older empty chats (saved before the first question) stay out of the list.
      sessions={sessions.filter((s) => s.message_count > 0 || s.id === activeSessionId)}
      activeId={activeSessionId}
      loading={sessionsLoading}
      disabled={!selectedClassroom}
      onSelect={selectConversation}
      onNew={newConversation}
      usage={usage}
    />
  )

  return (
    <div className="flex h-[calc(100dvh-var(--topbar))] overflow-hidden">
      <div className="hidden lg:block">{history}</div>

      {historyOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setHistoryOpen(false)} />
          <div className="absolute inset-y-0 left-0 shadow-xl">
            <div className="relative h-full">
              {history}
              <Button variant="ghost" size="icon-sm" className="absolute right-2 top-3" onClick={() => setHistoryOpen(false)} aria-label="Close"><X /></Button>
            </div>
          </div>
        </div>
      )}

      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center gap-2 border-b border-border bg-background px-4 py-3">
          <Button variant="outline" size="icon" className="lg:hidden" onClick={() => setHistoryOpen(true)} aria-label="Conversations"><History /></Button>
          <h1 className="sr-only">Learn</h1>
          <Select
            aria-label="Classroom"
            wrapperClassName="max-w-[16rem]"
            value={selectedClassroom?.id || ''}
            onChange={(e) => setSelectedId(e.target.value)}
          >
            {classrooms.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Button variant="outline" onClick={() => setShowResources(true)} className="ml-auto">
            <Folder /> <span className="hidden sm:inline">Resources</span> ({resources.length})
          </Button>
        </header>

        <div ref={scrollRef} className="flex-1 overflow-y-auto">
          {messagesLoading ? (
            <div className="flex min-h-full items-center justify-center"><PageLoader compact label="Loading chat" /></div>
          ) : messages.length === 0 ? (
            <div className="mx-auto flex min-h-full max-w-2xl flex-col items-center justify-center px-6 py-10 text-center">
              <div className="mb-4 flex size-14 items-center justify-center rounded-full bg-primary/10 text-brand"><Sparkles className="size-7" strokeWidth={1.75} /></div>
              <h2 className="text-3xl font-semibold text-foreground">What are you studying?</h2>
              <p className="mt-2 max-w-md text-sm text-muted-foreground">
                Ask anything about {selectedClassroom?.name || 'your classroom'}. Answers come from its notes and past papers, with sources.
              </p>
              <div className="mt-6 grid w-full gap-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    onClick={() => send(s)}
                    disabled={busy}
                    className="rounded-xl border border-border bg-card px-4 py-3 text-left text-sm text-soft cursor-pointer transition-colors hover:border-primary hover:text-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
              {messages.map((m) => <Message key={m.id} message={m} onOpenSource={setSource} />)}
              {thinking && <div className="pl-10"><PageLoader inline label="Thinking" /></div>}
              <div ref={endRef} />
            </div>
          )}
        </div>

        <Composer value={input} onChange={setInput} onSubmit={() => send()} disabled={!selectedClassroom} busy={busy} />
      </section>

      <Sheet open={showResources} onOpenChange={setShowResources}>
        <SheetContent className="flex flex-col gap-4 bg-card">
          <SheetHeader>
            <SheetTitle>Resources</SheetTitle>
            <SheetDescription>What the tutor can answer from in {selectedClassroom?.name}.</SheetDescription>
          </SheetHeader>
          {resources.length === 0 ? (
            <p className="text-sm text-muted-foreground">No resources yet. Upload PDFs in the classroom so the tutor can use them.</p>
          ) : (
            <ul className="-mx-2 min-h-0 flex-1 space-y-1 overflow-y-auto">
              {resources.map((r) => {
                const pastPaper = r.resource_type === 'pyq'
                const Icon = pastPaper ? ScrollText : FileText
                return (
                  <li key={r.id}>
                    <button
                      onClick={() => { setSource({ name: r.filename, file_url: r.file_url, kind: pastPaper ? 'pyq' : 'notes' }); setShowResources(false) }}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-left text-sm text-soft transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Icon className="size-4 shrink-0 text-brand" />
                      <span className="min-w-0 flex-1 truncate">{r.filename}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{pastPaper ? 'Past paper' : r.resource_type === 'other' ? 'Other' : 'Notes'}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </SheetContent>
      </Sheet>

      <SourceDrawer source={source} onClose={() => setSource(null)} />
    </div>
  )
}

export default Learn
