import { pdfjs } from 'react-pdf'

// Import this before rendering any PDF with react-pdf.
pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`
