import { QueryClient } from '@tanstack/react-query'

// In-memory only: nothing is written to disk, so a reload starts empty. Until then (or logout) data is
// never dropped, so a screen seen once renders from cache and refetches stale data behind it.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: Infinity,
      retry: false,
      networkMode: 'always',
    },
  },
})
