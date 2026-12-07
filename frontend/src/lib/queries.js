// What the app caches, for how long, and what refreshes it. See context/frontend.md.
import { useQuery, useQueries } from '@tanstack/react-query'
import api from '@/lib/api'
import { queryClient } from '@/lib/queryClient'

const SECOND = 1000
const MINUTE = 60 * SECOND
const STRUCTURE = 5 * MINUTE // classrooms, folders, files, profile, past chats
const FEED = MINUTE // announcements, quiz list
const PEOPLE = 30 * SECOND // students, pending requests, scores

export const keys = {
  classrooms: ['classrooms'],
  teacherResources: ['teacher-resources'],
  profile: ['profile'],
  classroom: (id, ...rest) => ['classroom', String(id), ...rest],
  chatSessions: (id) => ['classroom', String(id), 'chat-sessions'],
  chatMessages: (id, sessionId) => ['classroom', String(id), 'chat-messages', String(sessionId)],
}

const classroomList = (id, name, staleTime) => ({
  queryKey: keys.classroom(id, name),
  queryFn: () => api.get(`/classrooms/${id}/${name}`).then((r) => r.data[name] || []),
  staleTime,
})

export const toSession = (s, classroomId) => ({
  id: s.id,
  title: s.title || 'New conversation',
  classroomId,
  message_count: s.message_count || 0,
  createdAt: s.created_at || null,
})

export const chatSessionsQuery = (classroomId) => ({
  queryKey: keys.chatSessions(classroomId),
  queryFn: () =>
    api.get(`/classrooms/${classroomId}/chat/sessions`)
      .then((r) => (r.data.sessions || []).map((s) => toSession(s, classroomId))),
  staleTime: STRUCTURE,
})

// Every chat the user has, in all classrooms, newest first.
export const useAllChatSessions = (classroomIds) =>
  useQueries({
    queries: classroomIds.map(chatSessionsQuery),
    combine: (results) => ({
      sessions: results.flatMap((r) => r.data || []).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
      isLoading: results.some((r) => r.isLoading),
    }),
  })

export const chatMessagesQuery = (classroomId, sessionId) => ({
  queryKey: keys.chatMessages(classroomId, sessionId),
  queryFn: () =>
    api.get(`/classrooms/${classroomId}/chat/sessions/${sessionId}`).then((r) =>
      (r.data.messages || []).map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        sources: m.sources || [],
        createdAt: m.created_at || null,
        timestamp: m.created_at ? new Date(m.created_at).toLocaleTimeString() : '',
      }))),
  staleTime: STRUCTURE,
  // A refetch while an answer is being written would drop the question from the screen.
  refetchOnWindowFocus: false,
})

export const useClassroomList = () =>
  useQuery({
    queryKey: keys.classrooms,
    queryFn: () => api.get('/classrooms/').then((r) => r.data.classrooms || []),
    staleTime: STRUCTURE,
    // The sidebar re-renders as logout wipes the cache; without this it would refetch with no token.
    enabled: !!localStorage.getItem('clarix_token'),
  })

export const useClassroom = (id) =>
  useQuery({
    queryKey: keys.classroom(id, 'detail'),
    queryFn: () => api.get(`/classrooms/${id}`).then((r) => r.data),
    staleTime: STRUCTURE,
  })

export const useStudents = (id) => useQuery(classroomList(id, 'students', PEOPLE))
export const usePending = (id, enabled) => useQuery({ ...classroomList(id, 'pending', PEOPLE), enabled })
export const useResources = (id) => useQuery({ ...classroomList(id, 'resources', STRUCTURE), enabled: !!id })
export const useFolders = (id) => useQuery({ ...classroomList(id, 'folders', STRUCTURE), enabled: !!id })
export const useAnnouncements = (id) => useQuery(classroomList(id, 'announcements', FEED))
export const useQuizzes = (id) => useQuery(classroomList(id, 'quizzes', FEED))

// One quiz is always read fresh: the page decides from it whether the student may still answer.
export const useQuizDetail = (classroomId, quizId) =>
  useQuery({
    queryKey: keys.classroom(classroomId, 'quiz', String(quizId)),
    queryFn: () => api.get(`/classrooms/${classroomId}/quizzes/${quizId}`).then((r) => r.data),
    enabled: !!quizId,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })

export const useQuizScores = (classroomId, quizId) =>
  useQuery({
    queryKey: keys.classroom(classroomId, 'quiz-scores', String(quizId)),
    queryFn: () => api.get(`/classrooms/${classroomId}/quizzes/${quizId}/attempts`).then((r) => r.data.attempts || []),
    staleTime: PEOPLE,
  })

export const useTeacherResources = (enabled) =>
  useQuery({
    queryKey: keys.teacherResources,
    queryFn: () => api.get('/teacher/resources').then((r) => r.data.resources || []),
    staleTime: STRUCTURE,
    enabled,
  })

export const useProfile = () =>
  useQuery({
    queryKey: keys.profile,
    queryFn: () => api.get('/profile/me/details').then((r) => r.data),
    staleTime: STRUCTURE,
  })

export const useChatSessions = (classroomId) =>
  useQuery({ ...chatSessionsQuery(classroomId), enabled: !!classroomId })

export const useChatMessages = (classroomId, sessionId) =>
  useQuery({ ...chatMessagesQuery(classroomId, sessionId), enabled: !!classroomId && !!sessionId })

// Call after a change so the screens that show it refetch.
export const refresh = (...queryKeys) =>
  queryKeys.forEach((queryKey) => queryClient.invalidateQueries({ queryKey }))

export const refreshClassroomList = () => refresh(keys.classrooms)
export const refreshClassroom = (id) =>
  refresh(keys.classroom(id, 'detail'), keys.classrooms, keys.teacherResources)
export const refreshFiles = (id) =>
  refresh(keys.classroom(id, 'resources'), keys.classroom(id, 'folders'), keys.teacherResources)
export const refreshPeople = (id) =>
  refresh(keys.classroom(id, 'students'), keys.classroom(id, 'pending'), keys.classrooms)
export const refreshAnnouncements = (id) => refresh(keys.classroom(id, 'announcements'))
export const refreshQuizzes = (id) =>
  refresh(keys.classroom(id, 'quizzes'), keys.classroom(id, 'quiz-scores'))
