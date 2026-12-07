import { QueryClient } from '@tanstack/react-query'

// In-memory only: nothing is written to disk, so a reload starts empty.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 30 * 60 * 1000,
      retry: false,
      networkMode: 'always',
    },
  },
})
