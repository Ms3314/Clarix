import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Loader2, Lock, MoreVertical, Trash2, Trophy } from 'lucide-react'
import { toast } from 'sonner'
import api from '@/lib/api'
import { useQuizDetail, useQuizScores, refreshQuizzes } from '@/lib/queries'
import { formatDate, plural } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Tabs } from '@/components/ui/tabs'
import { Table, Td } from '@/components/ui/table'
import { Progress } from '@/components/ui/progress'
import { AnswerOption } from '@/components/ui/answer-option'
import { EmptyState } from '@/components/ui/empty-state'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import PageLoader from '@/components/PageLoader'
import LoadError from '@/components/LoadError'
import { QuizLayout, QuestionCard } from '@/components/quiz/QuizLayout'
import { letter, quizListPath } from '@/components/quiz/paths'
import AnsweredQuestion from '@/components/quiz/AnsweredQuestion'
import DeleteQuizDialog from '@/components/quiz/DeleteQuizDialog'

function TakeQuiz({ classroomId, quiz, onSubmitted }) {
  const [answers, setAnswers] = useState({})
  const [busy, setBusy] = useState(false)
  const total = quiz.questions.length
  const answered = Object.keys(answers).length

  const submit = async () => {
    setBusy(true)
    try {
      await api.post(`/classrooms/${classroomId}/quizzes/${quiz.id}/attempt`, {
        answers: quiz.questions.map((_, i) => answers[i]),
      })
      refreshQuizzes(classroomId)
      await onSubmitted()
      window.scrollTo(0, 0)
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to submit quiz')
      setBusy(false)
    }
  }

  const footer = (
    <>
      <div className="min-w-0 flex-1">
        <p className="mb-1.5 text-sm font-medium text-foreground">{answered} of {total} answered</p>
        <Progress value={answered} max={total} label="Questions answered" />
      </div>
      <Button onClick={submit} disabled={busy || answered < total}>
        {busy && <Loader2 className="animate-spin" />}
        {busy ? 'Submitting…' : 'Submit answers'}
      </Button>
    </>
  )

  return (
    <QuizLayout classroomId={classroomId} title={quiz.title} description={`${plural(total, 'question')} · You can submit once`} footer={footer}>
      {quiz.questions.map((q, qi) => (
        <QuestionCard key={q.id} index={qi} question={q.question}>
          {q.options.map((option, oi) => (
            <AnswerOption key={oi} letter={letter(oi)} state={answers[qi] === oi ? 'selected' : 'idle'} onClick={() => setAnswers({ ...answers, [qi]: oi })}>
              {option}
            </AnswerOption>
          ))}
        </QuestionCard>
      ))}
    </QuizLayout>
  )
}

function Review({ classroomId, quiz }) {
  const attempt = quiz.my_attempt
  // Stored answers are by position, so they only mean something if the question count is unchanged.
  const matches = attempt.answers.length === quiz.questions.length
  return (
    <QuizLayout classroomId={classroomId} title={quiz.title} description="Your attempt">
      <Card className="flex flex-wrap items-baseline gap-4 p-5">
        <p className="text-3xl font-semibold text-foreground">{Math.round(attempt.score)}%</p>
        <p className="text-sm text-muted-foreground">
          {attempt.correct_answers} of {attempt.total_questions} correct · Submitted {formatDate(attempt.attempted_at)}
        </p>
      </Card>
      {!matches && <p className="text-sm text-muted-foreground">This quiz changed after your attempt, so your own answers are not shown.</p>}
      {quiz.questions.map((q, i) => <AnsweredQuestion key={q.id} index={i} question={q} chosen={matches ? attempt.answers[i] : undefined} />)}
    </QuizLayout>
  )
}

function Scores({ classroomId, quizId }) {
  const { data, isLoading, error, refetch } = useQuizScores(classroomId, quizId)
  if (isLoading) return <PageLoader compact label="Loading scores" />
  if (error && !data) return <LoadError error={error} onRetry={() => refetch()} />
  if (!data.length) return <EmptyState icon={Trophy} title="No attempts yet" description="Scores appear here as students submit." />
  return (
    <Table columns={['Rank', 'Student', 'Score', 'Correct', 'Submitted']}>
      {data.map((a, i) => (
        <tr key={a.id}>
          <Td className="text-muted-foreground">{i + 1}</Td>
          <Td className="font-medium text-foreground">{a.student_name}</Td>
          <Td>{Math.round(a.score)}%</Td>
          <Td className="text-muted-foreground">{Math.round((a.score / 100) * a.total_questions)}/{a.total_questions}</Td>
          <Td className="whitespace-nowrap text-muted-foreground">{formatDate(a.attempted_at)}</Td>
        </tr>
      ))}
    </Table>
  )
}

function TeacherQuiz({ classroomId, quiz }) {
  const navigate = useNavigate()
  const [tab, setTab] = useState('Questions')
  const [deleting, setDeleting] = useState(false)
  const locked = quiz.attempt_count > 0

  const description = [
    plural(quiz.questions.length, 'question'),
    plural(quiz.attempt_count, 'attempt'),
    quiz.is_ai_generated && 'AI generated',
  ].filter(Boolean).join(' · ')

  const actions = (
    <>
      <Button asChild variant="outline">
        <Link to={`/classroom/${classroomId}/quizzes/${quiz.id}/edit`}>{locked ? 'Edit details' : 'Edit quiz'}</Link>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="More quiz actions"><MoreVertical /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => setDeleting(true)} className="gap-2 cursor-pointer text-destructive">
            <Trash2 className="size-4" /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )

  return (
    <QuizLayout classroomId={classroomId} title={quiz.title} description={description} actions={actions}>
      {locked && (
        <div role="note" className="flex items-start gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-sm text-soft">
          <Lock className="mt-0.5 size-4 shrink-0" />
          <p>Students have attempted this quiz, so its questions are locked. You can still edit the title and description.</p>
        </div>
      )}
      <Tabs value={tab} onChange={setTab} tabs={['Questions', 'Scores']} />
      {tab === 'Questions'
        ? quiz.questions.map((q, i) => <AnsweredQuestion key={q.id} index={i} question={q} />)
        : <Scores classroomId={classroomId} quizId={quiz.id} />}
      <DeleteQuizDialog classroomId={classroomId} quiz={deleting ? quiz : null} onClose={() => setDeleting(false)} onDeleted={() => navigate(quizListPath(classroomId))} />
    </QuizLayout>
  )
}

export default function QuizPage() {
  const { id, quizId } = useParams()
  const { data: quiz, isLoading, error, refetch } = useQuizDetail(id, quizId)

  if (isLoading) return <PageLoader label="Loading quiz" />
  if (!quiz) return <LoadError error={error} notFoundText="Quiz not found, or you don't have access to it." onRetry={() => refetch()} />

  // The API says who is asking: teachers get `attempt_count`, students get `my_attempt`.
  if (quiz.attempt_count != null) return <TeacherQuiz classroomId={id} quiz={quiz} />
  if (quiz.my_attempt) return <Review classroomId={id} quiz={quiz} />
  return <TakeQuiz key={quiz.id} classroomId={id} quiz={quiz} onSubmitted={refetch} />
}
