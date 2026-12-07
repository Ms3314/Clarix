import { useRef } from 'react'
import { Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/input'

export default function Composer({ value, onChange, onSubmit, disabled, busy, placeholder, children }) {
  const ref = useRef(null)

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
    <div className="border-t border-border bg-background px-4 pb-4 pt-3">
      <form onSubmit={submit} className="mx-auto flex max-w-3xl items-end gap-2">
        <Textarea
          ref={ref}
          rows={1}
          value={value}
          disabled={disabled}
          placeholder={placeholder || 'Ask about your notes…'}
          aria-label="Message"
          className="max-h-[200px] min-h-11 resize-none py-2.5 text-base"
          onChange={(e) => {
            onChange(e.target.value)
            resize(e.target)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) submit(e)
          }}
        />
        <Button type="submit" size="icon" className="size-11 shrink-0" disabled={disabled || busy || !value.trim()} aria-label="Send">
          <Send />
        </Button>
      </form>
      <div className="mx-auto mt-1 flex max-w-3xl gap-1">{children}</div>
      <p className="mx-auto mt-1 max-w-3xl text-center text-2xs text-muted-foreground">
        Answers come from your classroom's notes and past papers. AI can make mistakes, so check the sources.
      </p>
    </div>
  )
}
