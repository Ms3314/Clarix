// The person's allowance (percent left today and this month) for the Learn sidebar and the Usage card. The last
// answer is kept in localStorage (a few numbers, per user), so the bar is there on the first frame, even after a
// reload, and /usage corrects it in the background.
import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import { queryClient } from '@/lib/queryClient'

const KEY = ['usage'] // shared with the Usage card in Settings

function storageKey() {
  try {
    const payload = localStorage.getItem('clarix_token').split('.')[1]
    return `clarix_allowance:${JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))).id}`
  } catch {
    return null
  }
}

// Keep a stored value only until the moment it said it resets.
function load() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey()))
    const fresh = (w) => w && new Date(w.resets_at) > new Date()
    return fresh(stored.daily) && fresh(stored.monthly) ? stored : null
  } catch {
    return null
  }
}

function store({ daily, monthly }) {
  const key = storageKey()
  if (!key) return
  try {
    localStorage.setItem(key, JSON.stringify({ daily, monthly }))
  } catch {
    // Storage full or blocked: the bar still works from the in-memory cache.
  }
}

// Call with the allowance a tutor answer came back with.
export function setTutorUsage(usage) {
  store(usage)
  queryClient.cancelQueries({ queryKey: KEY })
  queryClient.setQueryData(KEY, (old) => old && { ...old, daily: usage.daily, monthly: usage.monthly })
}

// A 429: the allowance ran out, so ask the server which one.
export function spendAllTutorUsage() {
  queryClient.invalidateQueries({ queryKey: KEY })
}

export function useAllowance() {
  const { data } = useQuery({
    queryKey: KEY,
    queryFn: () => api.get('/usage').then((r) => r.data),
    staleTime: 0,
  })
  useEffect(() => {
    if (data) store(data)
  }, [data])
  return data ?? load()
}
