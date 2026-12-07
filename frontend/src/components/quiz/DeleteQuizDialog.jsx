import { useState } from 'react'
import { toast } from 'sonner'
import api from '@/lib/api'
import { refreshQuizzes } from '@/lib/queries'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'

// Open while `quiz` is set.
export default function DeleteQuizDialog({ classroomId, quiz, onClose, onDeleted }) {
  const [busy, setBusy] = useState(false)

  const remove = async () => {
    setBusy(true)
    try {
      await api.delete(`/classrooms/${classroomId}/quizzes/${quiz.id}`)
      toast.success('Quiz deleted')
      refreshQuizzes(classroomId)
      onClose()
      onDeleted?.()
    } catch {
      toast.error('Failed to delete quiz')
    } finally {
      setBusy(false)
    }
  }

  return (
    <ConfirmDialog
      open={!!quiz}
      onOpenChange={(open) => !open && onClose()}
      title="Delete this quiz?"
      description={quiz ? `"${quiz.title}" and every student's attempt will be removed. This cannot be undone.` : ''}
      confirmLabel="Delete quiz"
      busy={busy}
      onConfirm={remove}
    />
  )
}
