import { useCallback, useEffect, useRef, useState } from 'react'
import { BookOpen, Check, List, MessageSquare } from 'lucide-react'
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
import useLearnStore, { useLearnClassroom } from '@/stores/learnStore'
import Message from '@/components/learn/Message'
import Composer from '@/components/learn/Composer'
import PdfPanel from '@/components/learn/PdfPanel'
import { useSidebar } from '@/components/ui/sidebar'
import ResourcePanel from '@/components/learn/ResourcePanel'
import PickerMenu from '@/components/learn/PickerMenu'
import { groupByFolder } from '@/components/learn/folders'
import { cn } from '@/lib/utils'
import { setTutorUsage, spendAllTutorUsage } from '@/components/usage/tutorUsage'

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
  const { grouped, loose } = groupByFolder(folders, resources)
  const { data: messages = [], isLoading: messagesLoading } = useChatMessages(classroomId, activeSessionId)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const panelRef = useRef(null)
  const panelButtonRef = useRef(null)
  const [source, setSource] = useState(null) // the document open beside the chat
  const [quote, setQuote] = useState(null) // the passage the next question is about
  const { open: sidebarOpen, setOpen: setSidebarOpen } = useSidebar()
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

  // A document belongs to its classroom; changing chats inside it leaves the document open.
  const [documentRoom, setDocumentRoom] = useState(classroomId)
  if (documentRoom !== classroomId) {
    setDocumentRoom(classroomId)
    setSource(null)
    setQuote(null)
  }

  // The app sidebar makes way for a document and comes back after it.
  const documentOpen = !!source
  const sidebar = useRef(null)
  useEffect(() => {
    sidebar.current = { open: sidebarOpen, setOpen: setSidebarOpen }
  })
  useEffect(() => {
    if (!documentOpen || !sidebar.current.open) return
    sidebar.current.setOpen(false)
    return () => sidebar.current.setOpen(true)
  }, [documentOpen])

  // Stable, so memoised messages do not re-render while an answer streams.
  const openDocument = useCallback((next) => {
    // A new stamp each time, so opening the same page again goes back to it.
    setSource({ ...next, openedAt: Date.now() })
    setPanelOpen(false)
  }, [])

  const ask = (selection) => {
    setQuote(selection)
    // On a phone the document covers the chat, so go back to it.
    if (window.matchMedia('(max-width: 767px)').matches) setSource(null)
  }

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

  // The resources lie on top of the chat, so a click elsewhere or Escape puts them away.
  useEffect(() => {
    if (!panelOpen) return
    const outside = (e) => {
      if (!panelRef.current?.contains(e.target) && !panelButtonRef.current?.contains(e.target)) setPanelOpen(false)
    }
    const escape = (e) => e.key === 'Escape' && setPanelOpen(false)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [panelOpen])

  const send = async () => {
    const query = input.trim()
    if (!query || busy || !selectedClassroom) return
    const selection = quote
    setInput('')
    setQuote(null)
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
    addMessage({ id: `u-${Date.now()}`, role: 'user', content: query, sources: selection ? [selection] : [] })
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
      await postStream(`/classrooms/${cid}/chat/sessions/${sessionId}/messages/stream`, {
        query,
        selection: selection && {
          resource_id: selection.resource_id, page: selection.page, text: selection.quote, page_text: selection.pageText,
        },
      }, (events) => {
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

  return (
    <div className="flex h-[calc(100dvh-var(--topbar))] overflow-hidden">
      <div className="relative flex min-w-0 flex-1 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border pl-[calc(1rem+var(--edge))] pr-3">
        <h1 className="sr-only">Learn</h1>
        <p className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{selectedClassroom?.name}</p>
        <Button ref={panelButtonRef} variant="ghost" size="icon" onClick={() => setPanelOpen((o) => !o)} aria-label="Resources" aria-expanded={panelOpen} title="Resources" className={cn(panelOpen && 'bg-muted')}>
          <List />
        </Button>
      </header>

      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        {messagesLoading ? (
          <div className="flex min-h-full items-center justify-center"><PageLoader compact label="Loading chat" /></div>
        ) : messages.length === 0 ? (
          <div className="mx-auto flex min-h-full max-w-sm flex-col items-center justify-center px-6 py-8">
            <h2 className="mb-3 text-center text-xl font-semibold tracking-tight text-foreground">What are you studying?</h2>
            <ul className="w-full rounded-xl border border-border bg-card p-1 shadow-card">
              {classrooms.map((c) => {
                const selected = c.id === classroomId
                return (
                  <li key={c.id}>
                    <button
                      onClick={() => !selected && setClassroom(String(c.id))}
                      aria-pressed={selected}
                      className={cn(
                        'flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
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
            <p className="mt-3 text-center text-xs text-muted-foreground">Answers use its notes and past papers.</p>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
            {messages.map((m) => <Message key={m.id} message={m} onOpenSource={openDocument} />)}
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
        quote={quote}
        onRemoveQuote={() => setQuote(null)}
      >
        <PickerMenu label="Classroom" icon={BookOpen} options={classrooms} value={classroomId} onChange={(id) => id !== classroomId && setClassroom(String(id))} />
      </Composer>

      {panelOpen && (
        <aside ref={panelRef} aria-label="Resources" className="absolute right-3 top-16 z-10 flex max-h-[calc(100%-4.75rem)] w-80 max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl">
          <h2 className="px-4 pb-1 pt-4 text-sm font-semibold text-foreground">Resources</h2>
          <ResourcePanel folders={grouped} loose={loose} loading={resourcesLoading} used={used} onOpen={openDocument} />
        </aside>
      )}

      </div>

      {source && (
        <PdfPanel key={source.openedAt} source={source} quote={quote} onAsk={ask} onClose={() => setSource(null)} />
      )}
    </div>
  )
}

export default Learn
