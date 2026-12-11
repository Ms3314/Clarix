import { create } from 'zustand'
import api from '@/lib/api'
import { supabase } from '@/lib/supabase'
import { toast } from 'sonner'
import { refreshFiles } from '@/lib/queries'

let nextId = 1
// Uploads running at once. Each one is indexed on the server (reading, chunking, embedding), so this stays small.
const MAX_PARALLEL = 3

const useUploadStore = create((set, get) => ({
  queue: [],
  isProcessing: false,
  currentIndex: 0,
  total: 0,
  successCount: 0,
  failCount: 0,

  addFiles: (files, fileTypes, classroomId, folderId) => {
    const items = files.map((f, i) => ({
      id: nextId++,
      file: f,
      type: fileTypes[i] || 'notes',
      name: f.name,
      classroomId,
      folderId: folderId || null,
      status: 'pending',
      error: null,
    }))

    set((state) => ({
      queue: [...state.queue, ...items],
      total: state.total + items.length,
    }))

    get().processNext()
  },

  // Starts pending files until MAX_PARALLEL are in flight. Called when files are added and whenever one finishes, so the
  // teacher can add more files at any time and they start as soon as a slot is free.
  processNext: () => {
    const { queue } = get()
    const running = queue.filter((q) => q.status === 'uploading').length
    const toStart = queue.filter((q) => q.status === 'pending').slice(0, Math.max(0, MAX_PARALLEL - running))

    if (toStart.length === 0) {
      if (running === 0) get().finish()
      return
    }

    const ids = new Set(toStart.map((q) => q.id))
    set((state) => ({
      queue: state.queue.map((q) => (ids.has(q.id) ? { ...q, status: 'uploading' } : q)),
      isProcessing: true,
    }))
    toStart.forEach((item) => get().uploadOne(item))
  },

  finish: () => {
    const { successCount, failCount, total } = get()
    set({ isProcessing: false })
    if (total === 0) return
    if (failCount === 0) {
      toast.success(`All ${total} file(s) uploaded`)
    } else {
      toast.success(`${successCount} uploaded, ${failCount} failed`)
    }
    setTimeout(() => {
      const current = get()
      if (current.queue.length > 0 && current.queue.every((q) => q.status === 'done' || q.status === 'error')) {
        set({ queue: [], isProcessing: false, currentIndex: 0, total: 0, successCount: 0, failCount: 0 })
      }
    }, 6000)
  },

  uploadOne: async (item) => {
    try {
      // Send the PDF straight to Supabase Storage (the API only handles small bodies on Vercel),
      // then ask the API to save and index it.
      const { data: target } = await api.post(`/classrooms/${item.classroomId}/resources/upload-url`, {
        filename: item.file.name,
      })
      const { error: uploadError } = await supabase.storage
        .from(target.bucket)
        .uploadToSignedUrl(target.path, target.token, item.file, { contentType: 'application/pdf' })
      if (uploadError) throw uploadError

      await api.post(`/classrooms/${item.classroomId}/resources/register`, {
        path: target.path,
        filename: item.file.name,
        folder_id: item.folderId || null,
        resource_type: item.type,
      })

      set((state) => ({
        queue: state.queue.map((q) => (q.id === item.id ? { ...q, status: 'done' } : q)),
        successCount: state.successCount + 1,
      }))

      refreshFiles(item.classroomId)
    } catch (err) {
      const limitMessage = err.response?.status === 429 ? err.response.data?.detail : null
      if (limitMessage) toast.error(limitMessage, { id: 'upload-limit' })
      set((state) => ({
        queue: state.queue.map((q) =>
          q.id === item.id ? { ...q, status: 'error', error: limitMessage || 'Upload failed' } : q
        ),
        failCount: state.failCount + 1,
      }))
    }

    get().processNext()
  },

  retryAll: () => {
    const failed = get().queue.filter((q) => q.status === 'error')
    if (failed.length === 0) return
    set((state) => ({
      queue: state.queue.map((q) =>
        q.status === 'error' ? { ...q, status: 'pending', error: null } : q
      ),
      successCount: state.successCount - failed.filter((q) => q.status === 'error').length,
      failCount: state.failCount - failed.length,
    }))
    get().processNext()
  },

  clearAll: () => {
    set({ queue: [], isProcessing: false, currentIndex: 0, total: 0, successCount: 0, failCount: 0 })
  },
}))

export default useUploadStore
