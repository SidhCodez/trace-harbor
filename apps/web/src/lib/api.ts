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
async function request(path: string, options: RequestInit = {}, accept = 'application/json'): Promise<Response> {
  const headers = new Headers(options.headers)
  headers.set('Accept', accept)
  if (options.method && options.method.toUpperCase() !== 'GET') headers.set('Content-Type', 'application/json')
  let response: Response
  try {
    response = await fetch(`/api${path}`, { ...options, headers, credentials: 'same-origin' })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the Trace Harbor API.', 'Check that the API is reachable and try again.')
  }
  if (!response.ok) {
    let detail: ApiErrorResponse['error'] = { code: 'REQUEST_FAILED', message: `Request failed (${response.status}).`, hint: 'Please try again.' }
    try {
      const payload = await response.json() as ApiErrorResponse
      if (payload.error?.message) detail = payload.error
    } catch { /* Proxies may return HTML; never render their body as an error. */ }
    throw new ApiError(response.status, detail.code, detail.message, detail.hint)
  }
  return response
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await request(path, options)
  const text = await response.text()
  try {
    return JSON.parse(text) as T
  } catch {
    throw new ApiError(502, 'INVALID_RESPONSE', 'The API returned an unexpected response instead of JSON.', 'Check that /api is connected to the Trace Harbor API.')
  }
}

export async function artifactArchive(path: string, signal: AbortSignal): Promise<Blob> {
  const response = await request(path, { signal }, 'application/zip')
  if (response.headers.get('Content-Type')?.split(';')[0] !== 'application/zip') {
    throw new ApiError(502, 'INVALID_ARCHIVE', 'The server did not return an artifact archive.', 'Please try again.')
  }
  return response.blob()
}
