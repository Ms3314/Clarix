import { X, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'

// Opens the cited PDF in the browser's viewer, at the cited page when we know it.
export default function SourceDrawer({ source, onClose }) {
  if (!source) return null
  const src = source.page ? `${source.file_url}#page=${source.page}` : source.file_url
  return (
    <aside className="fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-border bg-card shadow-xl sm:w-[480px]">
      <header className="flex items-center gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-foreground">{source.name}</p>
          <p className="text-xs text-muted-foreground">
            {source.kind === 'pyq' ? 'Past paper' : 'Notes'}
            {source.page ? ` · page ${source.page}` : ''}
          </p>
        </div>
        <Button asChild variant="ghost" size="icon-sm" title="Open in a new tab">
          <a href={source.file_url} target="_blank" rel="noopener noreferrer"><ExternalLink /></a>
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={onClose} title="Close"><X /></Button>
      </header>
      <iframe key={src} src={src} title={source.name} className="w-full flex-1 bg-muted" />
    </aside>
  )
}
