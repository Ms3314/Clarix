// Group conversations into Today / Yesterday / Previous 7 days / Older, newest first.
export function groupSessions(sessions) {
  const startOfToday = new Date()
  startOfToday.setHours(0, 0, 0, 0)
  const day = 24 * 60 * 60 * 1000
  const buckets = [
    { label: 'Today', items: [] },
    { label: 'Yesterday', items: [] },
    { label: 'Previous 7 days', items: [] },
    { label: 'Older', items: [] },
  ]
  for (const s of sessions) {
    const t = s.createdAt ? new Date(s.createdAt).getTime() : 0
    const age = startOfToday.getTime() - t
    if (t >= startOfToday.getTime()) buckets[0].items.push(s)
    else if (age <= day) buckets[1].items.push(s)
    else if (age <= 7 * day) buckets[2].items.push(s)
    else buckets[3].items.push(s)
  }
  return buckets.filter((b) => b.items.length)
}
