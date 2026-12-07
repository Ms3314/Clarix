import { AnswerOption } from '@/components/ui/answer-option'
import { QuestionCard } from './QuizLayout'
import { letter } from './paths'

// A question with the key shown. `chosen` is the student's answer; leave it out for the teacher's view.
export default function AnsweredQuestion({ index, question, chosen }) {
  const { options, correct_answer: correct, explanation, source_quote: quote, source_name: name, source_page: page } = question
  return (
    <QuestionCard index={index} question={question.question}>
      {options.map((option, i) => {
        const state = i === correct ? 'correct' : i === chosen ? 'wrong' : 'idle'
        const tag = i === correct
          ? (chosen === correct ? 'Your answer · Correct' : 'Correct answer')
          : i === chosen ? 'Your answer · Incorrect' : null
        return <AnswerOption key={i} letter={letter(i)} state={state} tag={tag}>{option}</AnswerOption>
      })}
      {(explanation || quote) && (
        <div className="!mt-4 space-y-2 rounded-lg border border-border bg-surface px-4 py-3 text-sm leading-relaxed">
          {explanation && <p className="text-soft">{explanation}</p>}
          {quote && <p className="text-muted-foreground">&ldquo;{quote}&rdquo;</p>}
          {name && <p className="text-xs text-muted-foreground">{name}{page ? `, page ${page}` : ''}</p>}
        </div>
      )}
    </QuestionCard>
  )
}
