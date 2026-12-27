export interface LayoutInput { nodes: { id: string }[]; edges: { source: string; target: string }[] }
export type Positions = Record<string, { x: number; y: number }>

/** The query cache owns reuse; this adapter owns exactly one worker and its cleanup. */
export function layoutGraph(input: LayoutInput, signal: AbortSignal): Promise<Positions> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return }
    const worker = new Worker(new URL('../../routes/graphLayout.worker.ts', import.meta.url), { type: 'module' })
    let settled = false
    const timer = window.setTimeout(() => finish(new Error('Graph layout timed out. Try again or load a smaller view.')), 20_000)
    function finish(error?: Error, positions?: Positions) {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      worker.onmessage = null; worker.onerror = null
      worker.terminate()
      if (error) reject(error)
      else resolve(positions!)
    }
    function abort() { finish(new DOMException('Map layout cancelled.', 'AbortError')) }
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = (event: MessageEvent<{ positions?: Positions; error?: string }>) => {
      if (event.data.positions) finish(undefined, event.data.positions)
      else finish(new Error(event.data.error || 'Graph layout is unavailable.'))
    }
    worker.onerror = () => finish(new Error('Graph layout is unavailable. Please try again.'))
    try { worker.postMessage(input) } catch { finish(new Error('Graph layout could not be started.')) }
  })
}
