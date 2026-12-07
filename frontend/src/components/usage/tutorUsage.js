// Today's tutor questions for the Learn sidebar. The last count is kept in localStorage (two numbers, per user),
// so the bar is there on the first frame, even after a reload, and /usage corrects it in the background.
import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import { queryClient } from '@/lib/queryClient'

const KEY = ['usage'] // shared with the Usage card in Settings
const today = () => new Date().toISOString().slice(0, 10) // the caps reset at midnight UTC

function storageKey() {
  try {
    const payload = localStorage.getItem('clarix_token').split('.')[1]
    return `clarix_usage:${JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))).id}`
  } catch {
    return null
  }
}

function load() {
  try {
    const { day, limit, remaining } = JSON.parse(localStorage.getItem(storageKey()))
    return { limit, remaining: day === today() ? remaining : limit }
  } catch {
    return null
  }
}

function store({ limit, remaining }) {
  const key = storageKey()
  if (!key) return
  try {
    localStorage.setItem(key, JSON.stringify({ day: today(), limit, remaining }))
  } catch {
    // Storage full or blocked: the bar still works from the in-memory cache.
  }
}

// Call with the count a tutor answer (or a 429) came back with.
export function setTutorUsage({ limit, remaining }) {
  store({ limit, remaining })
  queryClient.cancelQueries({ queryKey: KEY })
  queryClient.setQueryData(KEY, (old) => old && { ...old, tutor: { limit, remaining, used: limit - remaining } })
}

// A 429: nothing left today.
export function spendAllTutorUsage() {
  const limit = (queryClient.getQueryData(KEY)?.tutor ?? load())?.limit
  if (limit != null) setTutorUsage({ limit, remaining: 0 })
}

export function useTutorUsage() {
  const { data } = useQuery({
    queryKey: KEY,
    queryFn: () => api.get('/usage').then((r) => r.data),
    staleTime: 0,
  })
  useEffect(() => {
    if (data) store(data.tutor)
  }, [data])
  return data?.tutor ?? load()
}
