import { memo, useState } from 'react'
import { Check, Copy, FileText, ScrollText, TextQuote } from 'lucide-react'
import Markdown from './Markdown'
import Quote from './Quote'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'

function SourceChips({ sources, onOpen }) {
  if (!sources?.length) return null
  return (
    <div className="mt-3">
      <p className="mb-1.5 text-2xs font-semibold uppercase tracking-widest text-muted-foreground">Sources</p>
      <div className="flex flex-wrap gap-1.5">
        {sources.map((s, i) => {
          const Icon = { pyq: ScrollText, selection: TextQuote }[s.kind] || FileText
          return (
            <button
              key={`${s.resource_id}-${i}`}
              onClick={() => onOpen(s)}
              className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs text-soft cursor-pointer transition-colors hover:border-primary hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              title={s.kind === 'pyq' ? 'Past paper question' : 'Open at this page'}
            >
              <Icon className="size-3 shrink-0" />
              <span className="truncate">{s.label}</span>
              {s.kind === 'pyq' && <span className="rounded bg-primary/10 px-1 text-2xs font-medium text-brand">Past paper</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Message({ message, onOpenSource }) {
  const [copied, setCopied] = useState(false)
  const isUser = message.role === 'user'

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.content)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard unavailable */
    }
  }

  if (isUser) {
    const selection = message.sources?.find((s) => s.kind === 'selection')
    return (
      <div className="flex flex-col items-end gap-1.5">
        {selection && <Quote selection={selection} onOpen={onOpenSource} className="max-w-[80%]" />}
        <div className="max-w-[80%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-base leading-relaxed text-primary-foreground whitespace-pre-wrap">
          {message.content}
        </div>
      </div>
    )
  }

  return (
    <div className="group flex gap-3">
      <img src="/icon.png" alt="" className="mt-1 size-7 shrink-0 rounded-lg object-contain" />
      <div className="min-w-0 flex-1">
        <div className={cn('text-foreground')}>
          <Markdown>{message.content}</Markdown>
        </div>
        <SourceChips sources={message.sources} onOpen={onOpenSource} />
        <div className="mt-2 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <Button variant="ghost" size="sm" onClick={copy} className="h-7 px-2 text-muted-foreground">
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
      </div>
    </div>
  )
}

// Memoised so a streaming answer does not re-render the markdown of every earlier message.
export default memo(Message)
