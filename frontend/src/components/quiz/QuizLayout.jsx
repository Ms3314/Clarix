import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { quizListPath } from './paths'

// Back link and title shared by every screen of a single quiz. `footer` stays pinned to the bottom.
export function QuizLayout({ classroomId, title, description, actions, footer, children }) {
  return (
    <div className="flex flex-1 flex-col">
      <div className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-6 py-8">
        <Button asChild variant="ghost" size="sm" className="-ml-3">
          <Link to={quizListPath(classroomId)}><ArrowLeft /> Quizzes</Link>
        </Button>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-3xl font-semibold tracking-tight text-foreground">{title}</h1>
            {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
        {children}
      </div>
      {footer && (
        <div className="sticky bottom-0 border-t border-border bg-card">
          <div className="mx-auto flex w-full max-w-3xl items-center gap-4 px-6 py-3">{footer}</div>
        </div>
      )}
    </div>
  )
}

export function QuestionCard({ index, question, children }) {
  return (
    <Card className="p-5">
      <h2 className="mb-3 text-base font-medium leading-relaxed text-foreground">
        <span className="text-muted-foreground">{index + 1}.</span> {question}
      </h2>
      <div className="space-y-2">{children}</div>
    </Card>
  )
}
