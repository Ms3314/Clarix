import { useState, useEffect, useRef } from 'react'
import { PDFViewer } from '@embedpdf/react-pdf-viewer'
import { X, FileText, Loader2 } from 'lucide-react'
import api from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

export default function PdfViewerPanel({ resource, user, classroomId, onClose }) {
  const viewerRef = useRef(null)
  const [viewerReady, setViewerReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState(null)
  const lastSnapshotRef = useRef(null)
  const intervalRef = useRef(null)
  const annotCapabilityRef = useRef(null)
  const [annotLoaded, setAnnotLoaded] = useState(false)

  useEffect(() => {
    if (!viewerReady) return
    let cancelled = false

    ;(async () => {
      const registryPromise = viewerRef.current?.registry
      if (!registryPromise) return
      const registry = await registryPromise
      if (cancelled) return
      const annotPlugin = registry.getPlugin('annotation')
      if (!annotPlugin) return
      annotCapabilityRef.current = annotPlugin.provides()

      try {
        const res = await api.get(`/classrooms/${classroomId}/resources/${resource.id}/annotations`)
        if (cancelled) return
        const items = res.data.annotations
        if (items && items.length > 0) {
          annotCapabilityRef.current.importAnnotations(items)
        }
      } catch {
        if (!import.meta.env.PROD) console.warn('[PdfViewer] no saved annotations')
      }

      if (cancelled) return

      let snapshotItems
      try {
        const exportTask = annotCapabilityRef.current.exportAnnotations()
        snapshotItems = await exportTask.toPromise()
      } catch {
        snapshotItems = []
      }
      lastSnapshotRef.current = JSON.stringify(snapshotItems)
      setAnnotLoaded(true)
    })()

    return () => { cancelled = true }
  }, [viewerReady, resource.id, classroomId])

  useEffect(() => {
    if (!viewerReady || !annotLoaded) return

    intervalRef.current = setInterval(async () => {
      const cap = annotCapabilityRef.current
      if (!cap) return

      try {
        const exportTask = cap.exportAnnotations()
        const currentItems = await exportTask.toPromise()
        const currentStr = JSON.stringify(currentItems)
        if (currentStr === lastSnapshotRef.current) return

        lastSnapshotRef.current = currentStr
        setSaving(true)

        await api.put(`/classrooms/${classroomId}/resources/${resource.id}/annotations`, {
          annotations: currentItems,
        })

        setLastSavedAt(Date.now())
      } catch {
        if (!import.meta.env.PROD) console.warn('[PdfViewer] auto-save failed')
      } finally {
        setSaving(false)
      }
    }, 3000)

    return () => clearInterval(intervalRef.current)
  }, [viewerReady, annotLoaded, resource.id, classroomId])

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/60" onClick={onClose} />
      <div className="fixed right-0 top-0 z-50 flex h-full w-full flex-col bg-card shadow-xl sm:w-[80vw]">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-5 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <FileText className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate text-sm font-semibold text-foreground">{resource.filename}</span>
            {saving ? (
              <Badge variant="secondary" className="shrink-0">
                <Loader2 className="size-3 animate-spin" />
                Saving
              </Badge>
            ) : lastSavedAt ? (
              <Badge variant="success" className="shrink-0">Saved</Badge>
            ) : null}
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
            <X />
          </Button>
        </div>
        <div className="flex-1 min-h-0">
          <PDFViewer
            ref={viewerRef}
            config={{
              src: resource.file_url,
              annotations: {
                enabled: true,
                annotationAuthor: user?.username || user?.email || 'User',
              },
              export: {
                defaultFileName: resource.filename,
              },
              theme: { preference: 'light' },
              tabBar: 'never',
            }}
            style={{ height: '100%', width: '100%' }}
            onReady={() => setViewerReady(true)}
          />
        </div>
      </div>
    </>
  )
}
