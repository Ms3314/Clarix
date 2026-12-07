import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { HelpCircle, Loader2, MoreVertical, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import api from '@/lib/api'
import { useQuizzes, refreshQuizzes } from '@/lib/queries'
import { formatDate, plural } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Checkbox, Input, Label, Select } from '@/components/ui/input'
import { EmptyState } from '@/components/ui/empty-state'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import PageLoader from '@/components/PageLoader'
import LoadError from '@/components/LoadError'
import DeleteQuizDialog from '@/components/quiz/DeleteQuizDialog'

function Generator({ classroomId }) {
  const [topic, setTopic] = useState('')
  const [difficulty, setDifficulty] = useState('medium')
  const [count, setCount] = useState(5)
  const [pastPapers, setPastPapers] = useState(false)
  const [busy, setBusy] = useState(false)

  const generate = async (e) => {
    e.preventDefault()
    if (!topic.trim()) return
    setBusy(true)
    try {
      const { data } = await api.post(`/classrooms/${classroomId}/quizzes/generate`, {
        title: `Quiz: ${topic}`,
        topic,
        difficulty,
        num_questions: count,
        include_past_papers: pastPapers,
      })
      toast.success(data.question_count < data.requested_count
        ? `Quiz created with ${data.question_count} of ${data.requested_count} questions: your notes supported only these.`
        : 'Quiz created')
      refreshQuizzes(classroomId)
      setTopic('')
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to generate quiz')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="p-5">
      <form onSubmit={generate} className="space-y-4">
        <div>
          <h2 className="text-xl font-semibold text-foreground">Generate from notes</h2>
          <p className="mt-1 text-sm text-muted-foreground">Questions are written from this classroom&apos;s notes. Past papers guide the style.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <div className="flex-[3_1_15rem]">
            <Label htmlFor="quiz-topic">Topic</Label>
            <Input id="quiz-topic" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="A topic from your notes" />
          </div>
          <div className="flex-[1_1_8rem]">
            <Label htmlFor="quiz-difficulty">Difficulty</Label>
            <Select id="quiz-difficulty" value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </Select>
          </div>
          <div className="flex-[1_1_7rem]">
            <Label htmlFor="quiz-count">Questions</Label>
            <Input id="quiz-count" type="number" min={1} max={20} value={count} onChange={(e) => setCount(Number(e.target.value))} />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Checkbox checked={pastPapers} onChange={(e) => setPastPapers(e.target.checked)}>Also take questions from past papers</Checkbox>
          <Button type="submit" disabled={busy || !topic.trim()}>
            {busy && <Loader2 className="animate-spin" />}
            {busy ? 'Generating…' : 'Generate quiz'}
          </Button>
        </div>
      </form>
    </Card>
  )
}

export default function QuizTab({ classroomId, isTeacher }) {
  const navigate = useNavigate()
  const { data: quizzes = [], isLoading, error, data, refetch } = useQuizzes(classroomId)
  const [deleting, setDeleting] = useState(null)
  const base = `/classroom/${classroomId}/quizzes`

  return (
    <div className="max-w-4xl space-y-6 animate-fade-in">
      {isTeacher && <Generator classroomId={classroomId} />}

      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold text-foreground">{data ? plural(quizzes.length, 'quiz', 'quizzes') : 'Quizzes'}</h2>
        {isTeacher && <Button variant="outline" onClick={() => navigate(`${base}/new`)}><Plus /> Create quiz</Button>}
      </div>

      {isLoading ? (
        <PageLoader compact label="Loading quizzes" />
      ) : error && !data ? (
        <LoadError error={error} onRetry={() => refetch()} />
      ) : quizzes.length === 0 ? (
        <EmptyState icon={HelpCircle} title="No quizzes yet" description={isTeacher ? 'Generate one from your notes, or write your own.' : 'Your teacher has not added a quiz yet.'} />
      ) : (
        <ul className="space-y-3">
          {quizzes.map((quiz) => {
            const scored = quiz.my_score != null
            return (
              <li key={quiz.id}>
                <Card className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <div className="min-w-0">
                    <p className="text-base font-semibold text-foreground">{quiz.title}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>
                        {plural(quiz.question_count || 0, 'question')} · {formatDate(quiz.created_at)}
                        {quiz.attempt_count != null && ` · ${quiz.attempt_count ? plural(quiz.attempt_count, 'attempt') : 'No attempts yet'}`}
                      </span>
                      {isTeacher && quiz.is_ai_generated && <Badge variant="secondary">AI generated</Badge>}
                      {scored && <Badge>Scored {Math.round(quiz.my_score)}%</Badge>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button asChild size="sm" variant={isTeacher || scored ? 'outline' : 'default'}>
                      <Link to={`${base}/${quiz.id}`}>{isTeacher ? 'Open' : scored ? 'Review' : 'Take quiz'}</Link>
                    </Button>
                    {isTeacher && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${quiz.title}`}><MoreVertical /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => navigate(`${base}/${quiz.id}/edit`)} className="gap-2 cursor-pointer">
                            <Pencil className="size-4" /> Edit
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setDeleting(quiz)} className="gap-2 cursor-pointer text-destructive">
                            <Trash2 className="size-4" /> Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                </Card>
              </li>
            )
          })}
        </ul>
      )}

      <DeleteQuizDialog classroomId={classroomId} quiz={deleting} onClose={() => setDeleting(null)} />
    </div>
  )
}
