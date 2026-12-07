import { useCallback, useEffect, useRef, useState } from 'react'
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
const MAX_PAGE = 8000 // likewise

// The text of the page around the passage, for the tutor. Long pages are cut to a window that holds it.
const around = (pageText, passage) => {
  const at = pageText.replace(/\s+/g, ' ').indexOf(passage.slice(0, 60))
  const text = pageText.length > MAX_PAGE ? pageText.replace(/\s+/g, ' ') : pageText
  const start = Math.max(0, Math.min(at - MAX_PAGE / 4, text.length - MAX_PAGE))
  return text.slice(start, start + MAX_PAGE)
}
const clamp = (px) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(px)))

// One page of the scrolling document. Only pages near the screen are drawn; the rest hold their place.
function SheetPage({ number, width, ratio, near, marks, picked, onText, onAsk, onCopy }) {
  const [shape, setShape] = useState(null) // this page's own height / width, once known
  const [scanned, setScanned] = useState(false)
  return (
    <div data-page={number} className="relative mx-auto mb-4 bg-white shadow-card" style={{ width, minHeight: Math.round(width * (shape || ratio)) }}>
      {near && (
        <Page
          pageNumber={number}
          width={width}
          renderAnnotationLayer={false}
          onLoadSuccess={(page) => setShape(page.originalHeight / page.originalWidth)}
          onGetTextSuccess={({ items }) => {
            const text = items.map((i) => (i.str ?? '') + (i.hasEOL ? '\n' : '')).join('').trim()
            onText(number, text)
            setScanned(!text)
          }}
          loading={null}
        />
      )}
      {scanned && (
        <p className="absolute inset-x-0 top-0 bg-card/95 py-1 text-center text-xs text-muted-foreground">
          This page is a scan, so its text can't be selected.
        </p>
      )}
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
          <Button size="sm" onClick={onAsk}><MessageSquare />Ask about this</Button>
          <Button size="sm" variant="ghost" onClick={onCopy}><Copy />Copy</Button>
        </div>
      )}
    </div>
  )
}

// A PDF beside the chat. Selected text can be attached to the next question. Remount (key) to open another place.
export default function PdfPanel({ source, quote, onAsk, onClose }) {
  const [page, setPage] = useState(source.page || 1) // the one being read
  const [pages, setPages] = useState(0)
  const [ratio, setRatio] = useState(1.414) // height / width of the first page, for pages not drawn yet
  const [near, setNear] = useState(() => new Set())
  const [pageWidth, setPageWidth] = useState(0)
  const [picked, setPicked] = useState(null) // the live selection and where to put its buttons
  const [width, setWidth] = useState(() => clamp(Number(localStorage.getItem(WIDTH_KEY)) || 600))
  const [resizing, setResizing] = useState(false)
  const scrollRef = useRef(null)
  const reading = useRef(source.page || 1)
  const texts = useRef({}) // page number -> its text

  const goTo = useCallback((n) => {
    const element = scrollRef.current?.querySelector(`[data-page="${n}"]`)
    if (element) scrollRef.current.scrollTop = element.offsetTop - 16
  }, [])

  // Open at the cited page, and stay on the same page when the panel changes width.
  useEffect(() => {
    if (pages && pageWidth) goTo(reading.current)
  }, [pages, pageWidth, ratio, goTo])

  useEffect(() => {
    if (!pages || !pageWidth) return
    const observer = new IntersectionObserver((entries) => {
      setNear((old) => {
        const next = new Set(old)
        for (const e of entries) {
          const n = Number(e.target.dataset.page)
          if (e.isIntersecting) next.add(n)
          else next.delete(n)
        }
        return next
      })
    }, { root: scrollRef.current, rootMargin: '100% 0px' })
    scrollRef.current.querySelectorAll('[data-page]').forEach((e) => observer.observe(e))
    return () => observer.disconnect()
  }, [pages, pageWidth])

  const onScroll = () => {
    const box = scrollRef.current
    const line = box.scrollTop + box.clientHeight / 3
    let current = 1
    for (const element of box.querySelectorAll('[data-page]')) {
      if (element.offsetTop > line) break
      current = Number(element.dataset.page)
    }
    reading.current = current
    setPage(current)
  }

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setPageWidth(Math.floor(Math.min(entry.contentRect.width, MAX_WIDTH))))
    observer.observe(scrollRef.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    let timer
    const read = () => {
      const selection = window.getSelection()
      const text = selection?.toString().replace(/\s+/g, ' ').trim()
      if (!text) return setPicked(null)
      const range = selection.getRangeAt(0)
      const start = range.startContainer
      // A selection that runs onto the next page belongs to the page it starts on.
      const box = (start.nodeType === 1 ? start : start.parentElement)?.closest('[data-page]')
      if (!box || !scrollRef.current?.contains(box)) return setPicked(null)
      const frame = box.getBoundingClientRect()
      const lines = [...range.getClientRects()].filter((r) => r.width && r.top < frame.bottom && r.bottom > frame.top)
      if (!lines.length) return setPicked(null)
      // Kept as fractions of the page, so the highlight stays put when the panel is resized.
      const rects = lines.map((r) => ({
        left: (r.left - frame.left) / frame.width, top: (r.top - frame.top) / frame.height,
        width: r.width / frame.width, height: r.height / frame.height,
      }))
      const first = lines[0]
      const above = first.top - frame.top
      setPicked({
        text, rects, page: Number(box.dataset.page),
        left: Math.min(frame.width - 100, Math.max(100, first.left - frame.left + first.width / 2)),
        top: above > 48 ? above - 46 : first.bottom - frame.top + 8,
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

  const ask = () => {
    if (picked.text.length > MAX_QUOTE) toast(`Only the first ${MAX_QUOTE.toLocaleString()} characters are attached.`)
    window.getSelection().removeAllRanges()
    setPicked(null)
    onAsk({
      kind: 'selection', resource_id: source.resource_id, name: source.name, file_url: source.file_url,
      page: picked.page, quote: picked.text.slice(0, MAX_QUOTE), rects: picked.rects,
      pageText: around(texts.current[picked.page] || '', picked.text),
    })
  }

  const copy = () => navigator.clipboard.writeText(picked.text).then(() => toast('Copied')).catch(() => {})

  const resize = (px) => {
    setWidth(clamp(px))
    localStorage.setItem(WIDTH_KEY, String(clamp(px)))
  }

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
            <Button variant="ghost" size="icon-sm" onClick={() => goTo(page - 1)} disabled={page <= 1} aria-label="Previous page"><ChevronLeft /></Button>
            <span className="whitespace-nowrap text-xs text-muted-foreground">{page} / {pages}</span>
            <Button variant="ghost" size="icon-sm" onClick={() => goTo(page + 1)} disabled={page >= pages} aria-label="Next page"><ChevronRight /></Button>
          </>
        )}
        <Button asChild variant="ghost" size="icon-sm" title="Open in a new tab">
          <a href={source.file_url} target="_blank" rel="noopener noreferrer" aria-label="Open in a new tab"><ExternalLink /></a>
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close document" title="Close"><X /></Button>
      </header>

      <div ref={scrollRef} onScroll={onScroll} className="relative min-h-0 flex-1 overflow-auto bg-muted p-4">
        <Document
          file={source.file_url}
          onLoadSuccess={async (pdf) => {
            const first = await pdf.getPage(1)
            const { width: w, height: h } = first.getViewport({ scale: 1 })
            reading.current = Math.min(reading.current, pdf.numPages)
            setPage(reading.current)
            setRatio(h / w)
            setPages(pdf.numPages)
          }}
          loading={<PageLoader compact label="Opening document" />}
          error={<p className="text-center text-sm text-muted-foreground">This file couldn't be opened here. Try opening it in a new tab.</p>}
        >
          {pageWidth > 0 && Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
            <SheetPage
              key={n}
              number={n}
              width={pageWidth}
              ratio={ratio}
              near={near.has(n)}
              marks={quote?.resource_id === source.resource_id && quote.page === n ? quote.rects : null}
              picked={picked?.page === n ? picked : null}
              onText={(number, text) => { texts.current[number] = text }}
              onAsk={ask}
              onCopy={copy}
            />
          ))}
        </Document>
      </div>
    </aside>
  )
}
