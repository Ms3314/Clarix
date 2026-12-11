import { useRef, useState } from 'react'
import { FileText, UploadCloud, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select } from '@/components/ui/input'
import { plural } from '@/lib/format'

const TYPES = [
  { value: 'notes', label: 'Notes' },
  { value: 'pyq', label: 'Past paper' },
  { value: 'other', label: 'Other' },
]

function formatSize(bytes) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

// A staging area for uploads: add files as many times as you like (choose or drag in), set each one's type, remove any,
// and nothing is sent until "Upload" is pressed. `staged` is [{ id, file, type }]; the parent owns it, so closing the
// dialog by accident keeps the list.
export default function UploadDialog({ open, onOpenChange, staged, destination, onAddFiles, onRemove, onSetType, onSetAllTypes, onClear, onUpload }) {
  const inputRef = useRef(null)
  const [dragging, setDragging] = useState(false)

  const handlePick = (e) => {
    onAddFiles(Array.from(e.target.files || []))
    e.target.value = ''
  }

  const handleDrop = (e) => {
    e.preventDefault()
    setDragging(false)
    onAddFiles(Array.from(e.dataTransfer.files || []))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Add resources</DialogTitle>
          <DialogDescription>
            Choose files as many times as you like, set a type for each, then upload them all together into {destination}.
          </DialogDescription>
        </DialogHeader>

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`flex w-full flex-col items-center gap-1 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            dragging ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted'
          }`}
        >
          <UploadCloud className="size-7 text-muted-foreground" />
          <span className="text-sm font-medium text-foreground">{staged.length ? 'Add more PDFs' : 'Choose PDFs or drop them here'}</span>
          <span className="text-xs text-muted-foreground">PDF only, up to 10 MB each</span>
        </button>
        <input ref={inputRef} type="file" accept=".pdf,application/pdf" multiple className="hidden" onChange={handlePick} />

        {staged.length > 0 && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{plural(staged.length, 'file')} ready</span>
              <div className="flex items-center gap-2">
                <label htmlFor="set-all-types">Set all to</label>
                <Select
                  id="set-all-types"
                  className="h-8 text-xs"
                  value=""
                  onChange={(e) => e.target.value && onSetAllTypes(e.target.value)}
                >
                  <option value="">Choose…</option>
                  {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </Select>
                <Button variant="ghost" size="sm" onClick={onClear}>Clear all</Button>
              </div>
            </div>
            <ul className="max-h-72 space-y-2 overflow-y-auto">
              {staged.map(({ id, file, type }) => (
                <li key={id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2">
                  <FileText className="size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-foreground">{file.name}</p>
                    <p className="text-xs text-muted-foreground">{formatSize(file.size)}</p>
                  </div>
                  <Select aria-label={`Type of ${file.name}`} className="h-8 text-xs" value={type} onChange={(e) => onSetType(id, e.target.value)}>
                    {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </Select>
                  <Button variant="ghost" size="icon-sm" aria-label={`Remove ${file.name}`} className="hover:text-destructive" onClick={() => onRemove(id)}>
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
          <Button disabled={staged.length === 0} onClick={onUpload}>
            {staged.length ? `Upload ${plural(staged.length, 'file')}` : 'Upload'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
