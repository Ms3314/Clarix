import useAuthStore from '@/stores/authStore'
import useUploadStore from '@/stores/uploadStore'
import useLearnStore from '@/stores/learnStore'
import { queryClient } from '@/lib/queryClient'

export function resetAllStores() {
  queryClient.clear()
  useLearnStore.getState().reset()
  useAuthStore.setState({ user: null, isLoading: false, isFetching: false, error: null, lastFetched: null })
  useUploadStore.setState({ queue: [], isProcessing: false, currentIndex: 0, total: 0, successCount: 0, failCount: 0 })
}
