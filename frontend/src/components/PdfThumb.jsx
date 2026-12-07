import { useEffect, useRef, useState } from 'react'
import { Document, Thumbnail, pdfjs } from 'react-pdf'

pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`

// First page of a PDF, `size` pixels tall. The file is only fetched once the thumbnail scrolls into view.
export default function PdfThumb({ fileUrl, size = 80 }) {
  const ref = useRef(null)
  const [visible, setVisible] = useState(false)
  const width = Math.round(size * 0.72)

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      setVisible(true)
      observer.disconnect()
    }, { rootMargin: '100px' })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={ref} className="overflow-hidden rounded-lg border border-border bg-card" style={{ width, height: size }}>
      {visible && (
        <Document file={fileUrl} loading={null} error={null}>
          <Thumbnail pageNumber={1} width={width} />
        </Document>
      )}
    </div>
  )
}
