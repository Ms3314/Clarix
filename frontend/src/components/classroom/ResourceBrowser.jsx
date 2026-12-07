import { useState, useMemo, useCallback, useRef } from 'react'
import { Document, Thumbnail, pdfjs } from 'react-pdf'
import { Trash2, Plus, X, Upload, Folder, FolderOpen } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { plural } from '@/lib/format'

pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`

function PdfThumb({ fileUrl, size = 80 }) {
  const w = Math.round(size * 0.72)
  const h = size
  return (
    <div
      className="overflow-hidden rounded-lg border border-border bg-card"
      style={{ width: w, height: h }}
    >
      <Document file={fileUrl} loading={null} error={null}>
        <Thumbnail pageNumber={1} width={w} />
      </Document>
    </div>
  )
}

export default function ResourceBrowser({
  folders,
  resources,
  isTeacher,
  selectedFolderId,
  onSelectFolder,
  onOpenFile,
  onDeleteResource,
  onDeleteFolder,
  onCreateFolder,
  onMoveResource,
  onUploadFiles,
  uploadActive,
}) {
  const fileInput = useRef(null)
  const [showInput, setShowInput] = useState(false)
  const [inputName, setInputName] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const [dragOverId, setDragOverId] = useState(null)
  const [dragSourceId, setDragSourceId] = useState(null)

  const childFolders = useMemo(
    () => folders.filter((f) => f.parent_id === selectedFolderId),
    [folders, selectedFolderId]
  )

  const childResources = useMemo(
    () => resources.filter((r) => r.folder_id === selectedFolderId),
    [resources, selectedFolderId]
  )

  const navPath = useMemo(() => {
    const path = []
    let current = selectedFolderId ? folders.find((f) => f.id === selectedFolderId) : null
    while (current) {
      path.unshift(current)
      current = folders.find((f) => f.id === current.parent_id)
    }
    return path
  }, [folders, selectedFolderId])

  function handleClick(item) {
    setSelectedId((s) => (s === item.id ? null : item.id))
  }

  function handleDoubleClick(item) {
    if (item._type === 'folder') {
      onSelectFolder(item.id)
      setSelectedId(null)
    } else {
      onOpenFile(item)
    }
  }

  function handleCreate() {
    if (!inputName.trim()) return
    onCreateFolder(inputName.trim(), selectedFolderId)
    setInputName('')
    setShowInput(false)
  }

  const handleDragStart = useCallback((e, resId) => {
    setDragSourceId(resId)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', String(resId))
  }, [])

  const handleDragOver = useCallback((e) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
  }, [])

  const handleDragEnter = useCallback((folderId) => {
    setDragOverId(folderId)
  }, [])

  const handleDragLeave = useCallback(() => {
    setDragOverId(null)
  }, [])

  const handleDropOnFolder = useCallback((e, folderId) => {
    e.preventDefault()
    e.stopPropagation()
    setDragOverId(null)
    const resId = e.dataTransfer.getData('text/plain') || dragSourceId
    if (resId) onMoveResource(resId, folderId)
    setDragSourceId(null)
  }, [dragSourceId, onMoveResource])

  const handleDropOnRoot = useCallback((e) => {
    e.preventDefault()
    setDragOverId(null)
    const resId = e.dataTransfer.getData('text/plain') || dragSourceId
    if (resId) onMoveResource(resId, null)
    setDragSourceId(null)
  }, [dragSourceId, onMoveResource])

  const items = [
    ...childFolders.map((f) => ({ ...f, _type: 'folder', _name: f.name })),
    ...childResources.map((r) => ({ ...r, _type: 'file', _name: r.filename })),
  ]

  return (
    <div className="flex-1 min-w-0">
      {/* Breadcrumb */}
      <div className="mb-3 flex items-center gap-1 text-xs text-muted-foreground">
        <Button variant="ghost" size="sm" onClick={() => { onSelectFolder(null); setSelectedId(null) }}>
          All resources
        </Button>
        {navPath.map((f, i) => (
          <span key={f.id} className="flex items-center gap-1">
            <span className="text-subtle">›</span>
            {i < navPath.length - 1 ? (
              <Button variant="ghost" size="sm" onClick={() => { onSelectFolder(f.id); setSelectedId(null) }}>
                {f.name}
              </Button>
            ) : (
              <span className="px-3 font-medium text-foreground">{f.name}</span>
            )}
          </span>
        ))}
        <span className="ml-auto">{plural(items.length, 'item')}</span>
      </div>

      {/* Actions bar */}
      {isTeacher && (
        <div className="mb-3 flex items-center gap-2">
          {showInput ? (
            <div className="flex items-center gap-2">
              <Input
                value={inputName}
                onChange={(e) => setInputName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleCreate(); if (e.key === 'Escape') { setShowInput(false); setInputName('') } }}
                className="h-8 w-48 text-xs"
                placeholder="Folder name"
                aria-label="Folder name"
                autoFocus
              />
              <Button size="icon-sm" aria-label="Create folder" onClick={handleCreate}><Plus /></Button>
              <Button size="icon-sm" variant="outline" aria-label="Cancel" onClick={() => { setShowInput(false); setInputName('') }}><X /></Button>
            </div>
          ) : (
            <>
              <Button variant="outline" size="sm" onClick={() => setShowInput(true)}>
                <Plus />
                New folder
              </Button>
              <Button size="sm" disabled={uploadActive} onClick={() => fileInput.current?.click()}>
                <Upload />
                {uploadActive ? 'Uploading…' : 'Add resources'}
              </Button>
              <input ref={fileInput} type="file" accept=".pdf" multiple className="hidden" onChange={onUploadFiles} />
            </>
          )}
          {!selectedFolderId && dragSourceId && (
            <span className="ml-2 text-xs text-muted-foreground">Drop on a folder to move</span>
          )}
        </div>
      )}

      {/* Drop zone for root level */}
      {!selectedFolderId && isTeacher && dragSourceId && (
        <div
          className="border-2 border-dashed border-primary/40 rounded-lg p-2 mb-2 text-center text-xs text-brand font-medium"
          onDragOver={handleDragOver}
          onDrop={handleDropOnRoot}
        >
          Drop here to move to root
        </div>
      )}

      {/* Grid */}
      {items.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title={selectedFolderId ? 'This folder is empty' : 'No resources yet'}
          description={isTeacher ? 'Upload PDFs using the button above.' : undefined}
          className="rounded-xl border border-dashed border-border"
        />
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7">
          {items.map((item) => {
            const isDragOver = dragOverId === item.id && item._type === 'folder'
            const selected = selectedId === item.id
            return (
              <div
                key={`${item._type}-${item.id}`}
                tabIndex={0}
                onClick={() => handleClick(item)}
                onDoubleClick={() => handleDoubleClick(item)}
                onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) handleDoubleClick(item) }}
                draggable={isTeacher && item._type === 'file'}
                onDragStart={item._type === 'file' ? (e) => handleDragStart(e, item.id) : undefined}
                onDragOver={item._type === 'folder' ? handleDragOver : undefined}
                onDragEnter={item._type === 'folder' ? () => handleDragEnter(item.id) : undefined}
                onDragLeave={item._type === 'folder' ? handleDragLeave : undefined}
                onDrop={item._type === 'folder' ? (e) => handleDropOnFolder(e, item.id) : undefined}
                className={`group relative flex cursor-pointer select-none flex-col items-center gap-1.5 rounded-xl border p-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  isDragOver ? 'border-primary bg-primary/10' : selected ? 'border-primary bg-primary/10' : 'border-transparent hover:bg-muted'
                }`}
              >
                <div className="flex h-[140px] items-center justify-center">
                  {item._type === 'folder' ? (
                    <Folder className="size-24 fill-primary/20 text-brand" strokeWidth={1} />
                  ) : (
                    <PdfThumb fileUrl={item.file_url} size={140} />
                  )}
                </div>

                <span className="line-clamp-2 max-w-[130px] text-center text-xs leading-tight text-soft">{item._name}</span>

                {item._type === 'file' && (
                  <div className="flex flex-wrap items-center justify-center gap-1">
                    {item.resource_type && (
                      <Badge variant="secondary">
                        {item.resource_type === 'pyq' ? 'Past paper' : item.resource_type === 'notes' ? 'Notes' : 'Other'}
                      </Badge>
                    )}
                    {item.indexed && <Badge variant="success">AI ready</Badge>}
                  </div>
                )}

                {isTeacher && (
                  <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label={`Delete ${item._name}`}
                    className="absolute right-1 top-1 opacity-0 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
                    onClick={(e) => { e.stopPropagation(); setSelectedId(null); item._type === 'folder' ? onDeleteFolder(item.id) : onDeleteResource(item.id) }}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
