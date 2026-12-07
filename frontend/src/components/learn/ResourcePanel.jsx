import { FileText, ScrollText } from 'lucide-react'
import PdfThumb from '@/components/PdfThumb'
import PageLoader from '@/components/PageLoader'

function Heading({ children }) {
  return <h3 className="mb-2 text-2xs font-semibold uppercase tracking-widest text-muted-foreground">{children}</h3>
}

function Files({ resources, onOpen }) {
  return (
    <ul className="grid grid-cols-2 gap-2">
      {resources.map((r) => (
        <li key={r.id}>
          <button
            onClick={() => onOpen({ name: r.filename, file_url: r.file_url, kind: r.resource_type === 'pyq' ? 'pyq' : 'notes' })}
            title={r.filename}
            className="flex w-full cursor-pointer flex-col items-center gap-1 rounded-xl p-2 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <PdfThumb fileUrl={r.file_url} size={120} />
            <span className="w-full truncate text-center text-xs text-soft">{r.filename}</span>
            {!r.indexed && <span className="text-2xs text-muted-foreground">Not read by the tutor yet</span>}
          </button>
        </li>
      ))}
    </ul>
  )
}

// The classroom's files by chapter, and what the latest answer was built from.
export default function ResourcePanel({ chapters, loose, chapter, loading, used, onOpen }) {
  const groups = chapter
    ? [chapter]
    : [...chapters, ...(loose.length ? [{ id: 'loose', name: chapters.length ? 'Other' : null, resources: loose }] : [])]

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        {loading ? (
          <PageLoader compact label="Loading resources" />
        ) : groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">No resources yet. Upload PDFs in the classroom so the tutor can use them.</p>
        ) : (
          groups.map((g) => (
            <section key={g.id}>
              {g.name && <Heading>{g.name}</Heading>}
              <Files resources={g.resources} onOpen={onOpen} />
            </section>
          ))
        )}
      </div>
      {used.length > 0 && (
        <div className="max-h-48 overflow-y-auto border-t border-border p-3">
          <Heading>Used in this answer</Heading>
          <ul>
            {used.map((s, i) => {
              const Icon = s.kind === 'pyq' ? ScrollText : FileText
              return (
                <li key={`${s.resource_id}-${i}`}>
                  <button
                    onClick={() => onOpen(s)}
                    title={s.label}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-1 py-1.5 text-left text-xs text-soft transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Icon className="size-3.5 shrink-0 text-brand" />
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    {s.page && <span className="shrink-0 text-muted-foreground">page {s.page}</span>}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
