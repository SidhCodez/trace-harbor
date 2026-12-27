import type { ApiErrorResponse } from '@trace-harbor/contracts'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly hint: string
  constructor(status: number, code: string, message: string, hint: string) {
    super(message)
    this.status = status
    this.code = code
    this.hint = hint
    this.name = 'ApiError'
  }
}

/** Same-origin API access; development Vite proxies /api to the loopback worker host. */
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers)
  headers.set('Accept', 'application/json')
  if (options.method && options.method.toUpperCase() !== 'GET') headers.set('Content-Type', 'application/json')
  let response: Response
  try {
    response = await fetch(`/api${path}`, { ...options, headers, credentials: 'same-origin' })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the local API.', 'Check that the API is running and try again.')
  }
  if (!response.ok) {
    let detail: ApiErrorResponse['error'] = { code: 'REQUEST_FAILED', message: `Request failed (${response.status}).`, hint: 'Please try again.' }
    try {
      const payload = await response.json() as ApiErrorResponse
      if (payload.error?.message) detail = payload.error
    } catch { /* Proxies may return HTML; never render their body as an error. */ }
    throw new ApiError(response.status, detail.code, detail.message, detail.hint)
  }
  return await response.json() as T
}
