import { useEffect, useRef, useState } from 'react'
import { Document, Page } from 'react-pdf'
import { ChevronLeft, ChevronRight, Copy, ExternalLink, MessageSquare, X } from 'lucide-react'
import { toast } from 'sonner'
import 'react-pdf/dist/Page/TextLayer.css'
import '@/lib/pdfWorker'
import { Button } from '@/components/ui/button'
import PageLoader from '@/components/PageLoader'

const WIDTH_KEY = 'clarix_pdf_width'
const MIN_WIDTH = 360
const MAX_WIDTH = 900
const MAX_QUOTE = 2000 // the backend refuses more
const clamp = (px) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(px)))

// A PDF beside the chat. Selected text can be attached to the next question. Remount (key) to open another place.
export default function PdfPanel({ source, quote, onAsk, onClose }) {
  const [page, setPage] = useState(source.page || 1)
  const [pages, setPages] = useState(0)
  const [pageWidth, setPageWidth] = useState(0)
  const [scanned, setScanned] = useState(false)
  const [picked, setPicked] = useState(null) // the live selection and where to put its buttons
  const [width, setWidth] = useState(() => clamp(Number(localStorage.getItem(WIDTH_KEY)) || 600))
  const [resizing, setResizing] = useState(false)
  const scrollRef = useRef(null)
  const pageRef = useRef(null)

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setPageWidth(Math.floor(Math.min(entry.contentRect.width, MAX_WIDTH))))
    observer.observe(scrollRef.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    let timer
    const read = () => {
      const selection = window.getSelection()
      const box = pageRef.current
      const text = selection?.toString().replace(/\s+/g, ' ').trim()
      if (!text || !box || !box.contains(selection.anchorNode) || !box.contains(selection.focusNode)) return setPicked(null)
      const range = selection.getRangeAt(0)
      const frame = box.getBoundingClientRect()
      const bounds = range.getBoundingClientRect()
      // Kept as fractions of the page, so the highlight stays put when the panel is resized.
      const rects = [...range.getClientRects()].map((r) => ({
        left: (r.left - frame.left) / frame.width, top: (r.top - frame.top) / frame.height,
        width: r.width / frame.width, height: r.height / frame.height,
      }))
      const above = bounds.top - frame.top
      setPicked({
        text, rects,
        left: Math.min(frame.width - 100, Math.max(100, bounds.left - frame.left + bounds.width / 2)),
        top: above > 48 ? above - 46 : bounds.bottom - frame.top + 8,
      })
    }
    // Wait for the drag to settle before showing the buttons.
    const onChange = () => {
      clearTimeout(timer)
      timer = setTimeout(read, 200)
    }
    document.addEventListener('selectionchange', onChange)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('selectionchange', onChange)
    }
  }, [])

  const turn = (to) => {
    setPage(to)
    setPicked(null)
    setScanned(false)
    scrollRef.current?.scrollTo({ top: 0 })
  }

  const ask = () => {
    if (picked.text.length > MAX_QUOTE) toast(`Only the first ${MAX_QUOTE.toLocaleString()} characters are attached.`)
    window.getSelection().removeAllRanges()
    setPicked(null)
    onAsk({
      kind: 'selection', resource_id: source.resource_id, name: source.name, file_url: source.file_url,
      page, quote: picked.text.slice(0, MAX_QUOTE), rects: picked.rects,
    })
  }

  const copy = () => navigator.clipboard.writeText(picked.text).then(() => toast('Copied')).catch(() => {})

  const resize = (px) => {
    setWidth(clamp(px))
    localStorage.setItem(WIDTH_KEY, String(clamp(px)))
  }

  const marks = quote && quote.resource_id === source.resource_id && quote.page === page ? quote.rects : []

  return (
    <aside
      aria-label={source.name}
      style={{ '--pdf-width': `${width}px` }}
      className="fixed inset-0 z-40 flex flex-col bg-card md:relative md:z-auto md:w-[min(var(--pdf-width),calc(100%-20rem))] md:shrink-0 md:border-l md:border-border"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize document"
        aria-valuenow={width}
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
          e.preventDefault()
          resize(width + (e.key === 'ArrowLeft' ? 32 : -32))
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          setResizing(true)
        }}
        // The panel ends at the window's right edge, so the distance to it is the width.
        onPointerMove={(e) => resizing && resize(window.innerWidth - e.clientX)}
        onLostPointerCapture={() => setResizing(false)}
        className="absolute inset-y-0 -left-1 z-10 hidden w-2 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 hover:after:bg-primary/40 focus-visible:after:bg-ring md:block"
      />
      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-border pl-4 pr-2">
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground" title={source.name}>{source.name}</h2>
        {pages > 0 && (
          <>
            <Button variant="ghost" size="icon-sm" onClick={() => turn(page - 1)} disabled={page <= 1} aria-label="Previous page"><ChevronLeft /></Button>
            <span className="whitespace-nowrap text-xs text-muted-foreground">{page} / {pages}</span>
            <Button variant="ghost" size="icon-sm" onClick={() => turn(page + 1)} disabled={page >= pages} aria-label="Next page"><ChevronRight /></Button>
          </>
        )}
        <Button asChild variant="ghost" size="icon-sm" title="Open in a new tab">
          <a href={source.file_url} target="_blank" rel="noopener noreferrer" aria-label="Open in a new tab"><ExternalLink /></a>
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close document" title="Close"><X /></Button>
      </header>

      <div className="min-h-0 flex-1 overflow-auto bg-muted p-4" ref={scrollRef}>
        {scanned && <p className="mb-3 text-center text-xs text-muted-foreground">This page is a scan, so its text can't be selected.</p>}
        <Document
          file={source.file_url}
          onLoadSuccess={({ numPages }) => {
            setPages(numPages)
            setPage((p) => Math.min(p, numPages))
          }}
          loading={<PageLoader compact label="Opening document" />}
          error={<p className="text-center text-sm text-muted-foreground">This file couldn't be opened here. Try opening it in a new tab.</p>}
        >
          {pageWidth > 0 && (
            <div ref={pageRef} className="relative mx-auto w-fit shadow-card">
              <Page
                pageNumber={page}
                width={pageWidth}
                renderAnnotationLayer={false}
                onGetTextSuccess={({ items }) => setScanned(!items.some((i) => i.str?.trim()))}
                loading={<PageLoader compact label="Loading page" />}
              />
              {marks?.map((r, i) => (
                <span
                  key={i}
                  aria-hidden="true"
                  className="pointer-events-none absolute bg-primary/25"
                  style={{ left: `${r.left * 100}%`, top: `${r.top * 100}%`, width: `${r.width * 100}%`, height: `${r.height * 100}%` }}
                />
              ))}
              {picked && (
                <div
                  // Pressing a button must not clear the selection it is about.
                  onPointerDown={(e) => e.preventDefault()}
                  style={{ left: picked.left, top: picked.top }}
                  className="absolute z-10 flex -translate-x-1/2 gap-1 whitespace-nowrap rounded-xl border border-border bg-card p-1 shadow-float"
                >
                  <Button size="sm" onClick={ask}><MessageSquare />Ask about this</Button>
                  <Button size="sm" variant="ghost" onClick={copy}><Copy />Copy</Button>
                </div>
              )}
            </div>
          )}
        </Document>
      </div>
    </aside>
  )
}
