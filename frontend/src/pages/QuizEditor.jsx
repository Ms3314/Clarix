import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Loader2, Lock, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import api from '@/lib/api'
import { useQuizDetail, refreshQuizzes } from '@/lib/queries'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input, Label, Textarea } from '@/components/ui/input'
import PageLoader from '@/components/PageLoader'
import LoadError from '@/components/LoadError'
import { QuizLayout } from '@/components/quiz/QuizLayout'
import { letter, quizListPath } from '@/components/quiz/paths'
import { cn } from '@/lib/utils'

const emptyQuestion = () => ({ key: crypto.randomUUID(), question: '', options: ['', '', '', ''], correct_answer: 0 })

function Form({ classroomId, quiz }) {
  const navigate = useNavigate()
  const locked = quiz?.attempt_count > 0
  const [title, setTitle] = useState(quiz?.title || '')
  const [description, setDescription] = useState(quiz?.description || '')
  const [questions, setQuestions] = useState(() => quiz ? quiz.questions.map((q) => ({ ...q, key: q.id })) : [emptyQuestion()])
  const [saving, setSaving] = useState(false)

  const change = (index, patch) => setQuestions(questions.map((q, i) => (i === index ? { ...q, ...patch } : q)))

  const save = async (e) => {
    e.preventDefault()
    const body = { title, description }
    if (!locked) {
      body.questions = questions.map((q, i) => ({
        question: q.question,
        options: q.options,
        correct_answer: q.correct_answer,
        order: i,
        explanation: q.explanation,
        source_quote: q.source_quote,
        source_name: q.source_name,
        source_page: q.source_page,
      }))
    }
    setSaving(true)
    try {
      if (quiz) await api.put(`/classrooms/${classroomId}/quizzes/${quiz.id}`, body)
      else await api.post(`/classrooms/${classroomId}/quizzes`, { ...body, description: description || `${questions.length} questions` })
      toast.success(quiz ? 'Quiz updated' : 'Quiz created')
      refreshQuizzes(classroomId)
      navigate(quizListPath(classroomId))
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to save quiz')
      setSaving(false)
    }
  }

  return (
    <QuizLayout classroomId={classroomId} title={quiz ? 'Edit quiz' : 'Create quiz'}>
      <form onSubmit={save} className="space-y-6">
        <Card className="space-y-4 p-5">
          <div>
            <Label htmlFor="quiz-title">Title</Label>
            <Input id="quiz-title" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Chapter 4 review" />
          </div>
          <div>
            <Label htmlFor="quiz-description">Description</Label>
            <Input id="quiz-description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" />
          </div>
        </Card>

        {locked ? (
          <div role="note" className="flex items-start gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-sm text-soft">
            <Lock className="mt-0.5 size-4 shrink-0" />
            <p>Students have attempted this quiz, so its questions cannot be changed. Create a new quiz to ask different ones.</p>
          </div>
        ) : (
          <>
            {questions.map((q, qi) => (
              <Card key={q.key} className="space-y-3 p-5">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor={`question-${qi}`} className="mb-0">Question {qi + 1}</Label>
                  {questions.length > 1 && (
                    <Button type="button" variant="ghost" size="icon-sm" className="hover:text-destructive" aria-label={`Remove question ${qi + 1}`} onClick={() => setQuestions(questions.filter((_, i) => i !== qi))}>
                      <Trash2 />
                    </Button>
                  )}
                </div>
                <Textarea id={`question-${qi}`} required value={q.question} onChange={(e) => change(qi, { question: e.target.value })} />
                <p className="text-xs text-muted-foreground">Click a letter to mark the correct answer.</p>
                {q.options.map((option, oi) => (
                  <div key={oi} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => change(qi, { correct_answer: oi })}
                      aria-pressed={q.correct_answer === oi}
                      aria-label={`Option ${letter(oi)} is correct`}
                      className={cn(
                        'flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        q.correct_answer === oi ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
                      )}
                    >
                      {letter(oi)}
                    </button>
                    <Input required aria-label={`Option ${letter(oi)}`} placeholder={`Option ${letter(oi)}`} value={option} onChange={(e) => change(qi, { options: q.options.map((o, i) => (i === oi ? e.target.value : o)) })} />
                  </div>
                ))}
              </Card>
            ))}
            <Button type="button" variant="outline" onClick={() => setQuestions([...questions, emptyQuestion()])}><Plus /> Add question</Button>
          </>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => navigate(quizListPath(classroomId))}>Cancel</Button>
          <Button type="submit" disabled={saving || !title.trim()}>
            {saving && <Loader2 className="animate-spin" />}
            {saving ? 'Saving…' : quiz ? 'Save changes' : 'Create quiz'}
          </Button>
        </div>
      </form>
    </QuizLayout>
  )
}

export default function QuizEditor() {
  const { id, quizId } = useParams()
  const { data: quiz, isLoading, error, refetch } = useQuizDetail(id, quizId)

  if (!quizId) return <Form classroomId={id} />
  if (isLoading) return <PageLoader label="Loading quiz" />
  if (!quiz) return <LoadError error={error} notFoundText="Quiz not found, or you don't have access to it." onRetry={() => refetch()} />
  return <Form key={quiz.id} classroomId={id} quiz={quiz} />
}
