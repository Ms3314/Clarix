import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'

// A passage picked in a PDF: in the message box before sending, and above the question afterwards.
export default function Quote({ selection, onOpen, onRemove, className }) {
  const text = (
    <>
      <span className="block truncate text-2xs font-semibold text-brand">{selection.name} · page {selection.page}</span>
      <span className="mt-0.5 line-clamp-2 text-xs leading-snug text-soft">{selection.quote}</span>
    </>
  )
  return (
    <div className={cn('flex items-start gap-2 rounded-lg border-l-4 border-primary bg-muted py-2 pl-2.5 pr-2 text-left', className)}>
      {onOpen ? (
        <button type="button" onClick={() => onOpen(selection)} title="Open at this page" className="min-w-0 flex-1 cursor-pointer rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {text}
        </button>
      ) : (
        <div className="min-w-0 flex-1">{text}</div>
      )}
      {onRemove && (
        <Button type="button" variant="ghost" size="icon-sm" onClick={onRemove} aria-label="Remove selection" title="Remove selection" className="size-6">
          <X />
        </Button>
      )}
    </div>
  )
}
