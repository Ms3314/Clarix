import { RefreshCw } from 'lucide-react'

// Shown when a page's data could not be loaded, so a failed request is never mistaken for "nothing here".
export default function LoadError({ error, onRetry, notFoundText = 'We could not find that.' }) {
  const status = error?.response?.status
  const notFound = status === 404 || status === 403
  const offline = error && !error.response
  const message = notFound
    ? notFoundText
    : offline
      ? "Can't reach the server. It may still be waking up, or you may be offline."
      : 'Something went wrong while loading this page.'

  return (
    <div role="alert" className="flex flex-col items-center justify-center gap-3 min-h-[60vh] text-center px-6">
      <p className="text-sm text-muted-foreground max-w-sm">{message}</p>
      {!notFound && onRetry && (
        <button
          onClick={onRetry}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs uppercase tracking-widest font-bold border border-border cursor-pointer hover:bg-surface transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Try again
        </button>
      )}
    </div>
  )
}
