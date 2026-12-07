import { useEffect, useState } from 'react'
import { BookOpen } from 'lucide-react'

// A small book that bobs while three dots hop underneath. After a few seconds it admits the
// server is probably waking up (free hosting sleeps), so a slow first load does not look broken.
// The inline form (the tutor's "Thinking") always shows just its label.
export default function PageLoader({ label = 'Loading', compact = false, inline = false }) {
  const [slow, setSlow] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 4000)
    return () => clearTimeout(t)
  }, [])

  if (inline) {
    return (
      <span role="status" aria-live="polite" className="inline-flex items-center gap-2 text-muted-foreground">
        <span className="clarix-bob text-primary"><BookOpen className="w-4 h-4" strokeWidth={1.75} /></span>
        <span className="text-sm">{label}…</span>
        <span className="flex gap-1">
          {[0, 1, 2].map((i) => (
            <span key={i} className="clarix-hop w-1 h-1 rounded-full bg-primary/70" style={{ animationDelay: `${i * 0.15}s` }} />
          ))}
        </span>
      </span>
    )
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center gap-3 ${compact ? 'py-8' : 'min-h-[60vh]'}`}
    >
      <div className="clarix-bob text-primary">
        <BookOpen className={compact ? 'w-7 h-7' : 'w-10 h-10'} strokeWidth={1.75} />
      </div>
      <div className="flex gap-1.5">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="clarix-hop w-1.5 h-1.5 rounded-full bg-primary/70"
            style={{ animationDelay: `${i * 0.15}s` }}
          />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {slow ? 'Waking the server up, one moment…' : `${label}…`}
      </p>
    </div>
  )
}
