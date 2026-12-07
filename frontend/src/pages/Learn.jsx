import { useEffect, useRef, useState } from 'react'
import { History, Folder, MessageSquare, Sparkles, X } from 'lucide-react'
import useClassroomStore from '@/stores/classroomStore'
import useLearnStore from '@/stores/learnStore'
import api from '@/lib/api'
import PageLoader from '@/components/PageLoader'
import LoadError from '@/components/LoadError'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/input'
import { EmptyState } from '@/components/ui/empty-state'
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
  const { classrooms, error: classroomsError, isLoading: classroomsLoading, fetchClassrooms } = useClassroomStore()
  const {
    sessions, activeSessionId, messagesBySession, isLoading: sessionsLoading,
    fetchSessions, fetchMessages, setActiveSession, createSession, addMessage, updateSessionTitle,
  } = useLearnStore()

  const [selectedClassroom, setSelectedClassroom] = useState(null)
  const [resources, setResources] = useState([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [showResources, setShowResources] = useState(false)
  const [source, setSource] = useState(null)
  const [usage, setUsage] = useState(null)
  const endRef = useRef(null)

  const messages = activeSessionId ? messagesBySession[activeSessionId] || [] : []

  useEffect(() => { fetchClassrooms() }, [])

  useEffect(() => {
    if (classrooms.length > 0 && !selectedClassroom) setSelectedClassroom(classrooms[0])
  }, [classrooms])

  useEffect(() => {
    if (!selectedClassroom) return
    fetchSessions(selectedClassroom.id)
    setActiveSession(null)
    setSource(null)
    api.get(`/classrooms/${selectedClassroom.id}/resources`)
      .then((r) => setResources(r.data.resources || []))
      .catch(() => setResources([]))
    api.get(`/classrooms/${selectedClassroom.id}/chat/usage`)
      .then((r) => setUsage(r.data))
      .catch(() => setUsage(null))
  }, [selectedClassroom])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, busy])

  const selectConversation = (id) => {
    setActiveSession(id)
    setHistoryOpen(false)
    if (!(messagesBySession[id] || []).length && selectedClassroom) fetchMessages(id, selectedClassroom.id)
  }

  const newConversation = async () => {
    if (!selectedClassroom) return
    await createSession(selectedClassroom.id)
    setHistoryOpen(false)
  }

  const send = async (text = input) => {
    const query = text.trim()
    if (!query || busy || !selectedClassroom) return
    setInput('')
    setBusy(true)

    let sessionId = activeSessionId
    if (!sessionId) {
      const created = await createSession(selectedClassroom.id)
      if (!created) { setBusy(false); return }
      sessionId = created.id
    }

    const isFirst = !(useLearnStore.getState().messagesBySession[sessionId] || []).length
    addMessage(sessionId, { id: `u-${Date.now()}`, role: 'user', content: query })
    if (isFirst) updateSessionTitle(sessionId, query.length > 40 ? query.slice(0, 40) + '…' : query)

    try {
      const res = await api.post(`/classrooms/${selectedClassroom.id}/chat/sessions/${sessionId}/messages`, { query })
      addMessage(sessionId, {
        id: res.data.message?.id || `a-${Date.now()}`,
        role: 'assistant',
        content: res.data.response,
        sources: res.data.sources || res.data.message?.sources || [],
      })
      if (res.data.usage) setUsage(res.data.usage)
      if (res.data.session?.title) updateSessionTitle(sessionId, res.data.session.title)
    } catch (err) {
      const limited = err.response?.status === 429
      if (limited) setUsage((u) => u && { ...u, remaining: 0 })
      const content = (limited && err.response.data?.detail) || 'Sorry, something went wrong answering that. Please try again.'
      addMessage(sessionId, { id: `e-${Date.now()}`, role: 'assistant', content, sources: [] })
    } finally {
      setBusy(false)
    }
  }

  if (classroomsLoading && classrooms.length === 0) return <PageLoader label="Loading your classrooms" />
  if (classroomsError && classrooms.length === 0) return <LoadError error={classroomsError} onRetry={() => fetchClassrooms(true)} />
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
      sessions={sessions}
      activeId={activeSessionId}
      loading={sessionsLoading}
      disabled={!selectedClassroom}
      onSelect={selectConversation}
      onNew={newConversation}
    />
  )

  return (
    <div className="flex h-[calc(100dvh-2.5rem)] overflow-hidden md:h-dvh">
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
          <h1 className="mr-2 hidden text-xl font-semibold text-foreground sm:block">Learn</h1>
          <Select
            aria-label="Classroom"
            wrapperClassName="max-w-[16rem]"
            value={selectedClassroom?.id || ''}
            onChange={(e) => setSelectedClassroom(classrooms.find((c) => String(c.id) === e.target.value))}
          >
            {classrooms.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Button variant="outline" onClick={() => setShowResources((v) => !v)} className="ml-auto" aria-expanded={showResources}>
            <Folder /> <span className="hidden sm:inline">Resources</span> ({resources.length})
          </Button>
        </header>

        {showResources && (
          <div className="border-b border-border bg-surface px-4 py-3">
            {resources.length === 0 ? (
              <p className="text-sm text-muted-foreground">No resources yet. Upload PDFs in the classroom so the tutor can use them.</p>
            ) : (
              <ul className="flex max-h-28 flex-wrap gap-2 overflow-y-auto">
                {resources.map((r) => (
                  <li key={r.id}>
                    <button
                      onClick={() => setSource({ name: r.filename, file_url: r.file_url, kind: r.resource_type === 'pyq' ? 'pyq' : 'notes' })}
                      className="rounded-full border border-border bg-card px-3 py-1 text-xs text-soft cursor-pointer hover:border-primary hover:text-brand"
                    >
                      {r.filename}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto">
          {messages.length === 0 ? (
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
                    className="rounded-xl border border-border bg-card px-4 py-3 text-left text-sm text-soft cursor-pointer transition-colors hover:border-primary hover:text-foreground disabled:opacity-50"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
              {messages.map((m) => <Message key={m.id} message={m} onOpenSource={setSource} />)}
              {busy && <div className="pl-10"><PageLoader inline label="Thinking" /></div>}
              <div ref={endRef} />
            </div>
          )}
        </div>

        <Composer value={input} onChange={setInput} onSubmit={() => send()} disabled={!selectedClassroom} busy={busy} usage={usage} />
      </section>

      <SourceDrawer source={source} onClose={() => setSource(null)} />
    </div>
  )
}

export default Learn
