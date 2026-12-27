import { afterEach, expect, it, vi } from 'vitest'
import { api, ApiError } from './api'
afterEach(() => vi.unstubAllGlobals())
it('uses same-origin session cookies and JSON mutations', async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response('{"ok":true}', { status: 200 }))
  vi.stubGlobal('fetch', fetcher)
  expect(await api('/auth/logout', { method: 'POST' })).toEqual({ ok: true })
  const [url, options] = fetcher.mock.calls[0]
  expect(url).toBe('/api/auth/logout')
  expect(options.credentials).toBe('same-origin')
  expect(options.headers.get('Content-Type')).toBe('application/json')
})
it('preserves structured backend errors without rendering a proxy response', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: 'LIMIT', message: 'One active job allowed.', hint: 'Wait for completion.' } }), { status: 429 })))
  await expect(api('/analyze')).rejects.toMatchObject({ status: 429, code: 'LIMIT', hint: 'Wait for completion.' })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<script>unsafe</script>', { status: 502 })))
  await expect(api('/session')).rejects.toMatchObject({ message: 'Request failed (502).' })
})
it('turns an HTML proxy fallback into a clear API error', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<!doctype html><html><body>Trace Harbor</body></html>', { status: 200, headers: { 'Content-Type': 'text/html' } })))
  await expect(api('/session')).rejects.toMatchObject({ status: 502, code: 'INVALID_RESPONSE' })
})
it('distinguishes network failure from cancellation', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
  await expect(api('/session')).rejects.toBeInstanceOf(ApiError)
  const abort = new DOMException('Cancelled', 'AbortError')
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abort))
  await expect(api('/session')).rejects.toBe(abort)
})
