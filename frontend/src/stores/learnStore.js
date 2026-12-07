import { create } from 'zustand'
import { useClassroomList } from '@/lib/queries'

// Which classroom and chat the Learn page is on. The sidebar lists the chats, so both read this.
const useLearnStore = create((set) => ({
  classroomId: null,
  sessionId: null,
  setClassroom: (classroomId) => set({ classroomId, sessionId: null }),
  openSession: (sessionId) => set({ sessionId }), // null is a new, not yet saved, chat
  openChat: (classroomId, sessionId) => set({ classroomId, sessionId }), // a chat may belong to another classroom
  reset: () => set({ classroomId: null, sessionId: null }),
}))

// The chosen classroom, or the first one. Derived during render so cached chats are there on the first frame.
export function useLearnClassroom() {
  const { data: classrooms = [] } = useClassroomList()
  const id = useLearnStore((s) => s.classroomId)
  return classrooms.find((c) => String(c.id) === id) || classrooms[0] || null
}

export default useLearnStore
