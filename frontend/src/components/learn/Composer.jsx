import { useEffect, useRef } from 'react'
import { Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import Quote from './Quote'

export default function Composer({ value, onChange, onSubmit, disabled, busy, quote, onRemoveQuote, children }) {
  const ref = useRef(null)

  // After "Ask about this", the next thing is typing the question.
  useEffect(() => {
    if (quote) ref.current?.focus()
  }, [quote])

  const resize = (el) => {
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 200) + 'px'
  }

  const submit = (e) => {
    e.preventDefault()
    onSubmit()
    if (ref.current) ref.current.style.height = 'auto'
  }

  return (
    <div className="bg-background px-4 pb-3 pt-1">
      <form
        onSubmit={submit}
        className="mx-auto max-w-3xl rounded-2xl border border-input bg-card p-2 shadow-card transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20"
      >
        {quote && <Quote selection={quote} onRemove={onRemoveQuote} className="mb-1" />}
        <textarea
          ref={ref}
          rows={1}
          value={value}
          disabled={disabled}
          placeholder={quote ? 'Ask about this passage…' : 'Ask about your notes…'}
          aria-label="Message"
          className="block max-h-[200px] w-full resize-none bg-transparent px-2 py-1.5 text-base leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          onChange={(e) => {
            onChange(e.target.value)
            resize(e.target)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) submit(e)
          }}
        />
        <div className="mt-1 flex items-center gap-2">
          <div className="flex min-w-0 flex-1 gap-1">{children}</div>
          <Button type="submit" size="icon" className="size-9 shrink-0" disabled={disabled || busy || !value.trim()} aria-label="Send">
            <Send />
          </Button>
        </div>
      </form>
      <p className="mx-auto mt-2 max-w-3xl text-center text-2xs text-muted-foreground">
        Answers come from your classroom's notes and past papers. AI can make mistakes, so check the sources.
      </p>
    </div>
  )
}
