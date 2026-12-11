import { useRef, useState } from 'react'
import { FileUp, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'

// "Upload syllabus": reads a PDF or photo of the syllabus on the server and adds the text to the box, so the teacher can
// edit it before saving. Nothing is stored by this step.
export function SyllabusUpload({ value, onChange }) {
  const inputRef = useRef(null)
  const [busy, setBusy] = useState(false)

  const handleFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const { data } = await api.post('/classrooms/syllabus/extract', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      onChange(value.trim() ? `${value.trim()}\n${data.syllabus}` : data.syllabus)
      toast.success('Syllabus added. Check it below and edit anything that looks wrong.')
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Could not read that file')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <input ref={inputRef} type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="hidden" onChange={handleFile} />
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
        {busy ? <Loader2 className="animate-spin" /> : <FileUp />}
        {busy ? 'Reading...' : 'Upload syllabus (PDF or photo)'}
      </Button>
    </>
  )
}
