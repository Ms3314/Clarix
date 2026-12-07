// One date format everywhere: "26 Jun 2026".
export const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''

export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`
