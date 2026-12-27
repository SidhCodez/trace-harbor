import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Job } from '@trace-harbor/contracts'
import { api, ApiError } from './api'

export function isTerminalJob(state: Job['state']): boolean {
  return state === 'completed' || state === 'failed' || state === 'cancelled'
}

export function isPermanentJobError(error: unknown): boolean {
  return error instanceof ApiError && [400, 401, 403, 404, 422].includes(error.status)
}

/** Own polling, including retries: one request per interval, never an extra retry burst. */
export function useJobStatus(id: string) {
  const [hidden, setHidden] = useState(document.hidden)
  useEffect(() => {
    const update = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  return useQuery({
    queryKey: ['job', id],
    queryFn: ({ signal }) => api<Job>(`/job/${encodeURIComponent(id)}`, { signal }),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: query => {
      if (isPermanentJobError(query.state.error)) return false
      if (query.state.data && isTerminalJob(query.state.data.state)) return false
      return hidden ? 10_000 : 2_000
    },
    refetchIntervalInBackground: true,
  })
}
