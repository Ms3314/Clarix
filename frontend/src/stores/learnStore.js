import { create } from 'zustand'
import { useClassroomList } from '@/lib/queries'

// Which classroom, chapter and chat the Learn page is on. The sidebar lists the chats, so both read this.
const useLearnStore = create((set) => ({
  classroomId: null,
  folderId: null, // the chapter; null is all of them
  sessionId: null,
  setClassroom: (classroomId) => set({ classroomId, folderId: null, sessionId: null }),
  setChapter: (folderId) => set({ folderId }),
  openSession: (sessionId) => set({ sessionId }), // null is a new, not yet saved, chat
  // A chat from the sidebar may belong to another classroom, whose chapters are different.
  openChat: (classroomId, sessionId) =>
    set((s) => ({ classroomId, sessionId, folderId: s.classroomId === classroomId ? s.folderId : null })),
  reset: () => set({ classroomId: null, folderId: null, sessionId: null }),
}))

// The chosen classroom, or the first one. Derived during render so cached chats are there on the first frame.
export function useLearnClassroom() {
  const { data: classrooms = [] } = useClassroomList()
  const id = useLearnStore((s) => s.classroomId)
  return classrooms.find((c) => String(c.id) === id) || classrooms[0] || null
}

export default useLearnStore
