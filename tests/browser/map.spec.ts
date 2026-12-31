import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import type { Graph, NodeDetail } from '../../packages/contracts/src/generated'
import savedGraph from '../../fixtures/web/graph.json'
import savedNodes from '../../fixtures/web/nodes.json'
import { failure, json, mockApi, noOverflow } from './support'

const fixture = savedGraph as Graph
const details = savedNodes as Record<string, NodeDetail>
const main = fixture.nodes.find(node => node.name === 'src/main.py::main')!
const greet = fixture.nodes.find(node => node.name === 'src/helpers.py::greet')!
const mapUrl = '/repo/fixture-repo/map'
async function mockMap(page: Page, graph = fixture) {
  await mockApi(page)
  await page.route('**/api/repo/fixture-repo/graph?*', route => json(route, graph))
  await page.route('**/api/repo/fixture-repo/node/**', route => {
    const node = details[new URL(route.request().url()).pathname.split('/').at(-1)!]
    return node ? json(route, node) : json(route, { error: { code: 'NOT_FOUND', message: 'Node not found.', hint: '' } }, 404)
  })
}
async function ready(page: Page) { await expect(page.locator('.map-node').first()).toBeVisible() }
async function expectNodeMargins(page: Page) {
  await expect.poll(() => page.locator('.map-canvas').evaluate(canvas => {
    const bounds = canvas.getBoundingClientRect()
    return Array.from(canvas.querySelectorAll('.map-node')).every(node => {
      const rect = node.getBoundingClientRect()
      return rect.left >= bounds.left + 20 && rect.right <= bounds.right - 20 && rect.top >= bounds.top + 20 && rect.bottom <= bounds.bottom - 20
    })
  })).toBe(true)
}
function ambiguousGraph(): Graph {
  // Explicit test-only alternatives. The saved engine fixture has ZERO ambiguous edges.
  return { ...fixture, totalEdges: fixture.totalEdges + 2, edges: [...fixture.edges,
    { id: 'synthetic-ambiguous-1', source: main.id, target: greet.id, kind: 'CALLS', confidence: 'AMBIGUOUS', evidence: 'Synthetic browser test branch' },
    { id: 'synthetic-ambiguous-2', source: fixture.nodes[1].id, target: main.id, kind: 'CALLS', confidence: 'AMBIGUOUS', evidence: null },
  ] }
}
function largeGraph(limit: number): Graph {
  // Synthetic balanced tree exercises the transport/render cap, not engine-analysis claims.
  const total = 620
  const all = Array.from({ length: total }, (_, index) => ({ ...fixture.nodes[0], id: `test-node-${index}`, name: `synthetic/file-${index}.ts`, path: `synthetic/file-${index}.ts` }))
  const nodes = all.slice(0, limit)
  const edges = nodes.slice(1).map((node, index) => ({ id: `test-edge-${index}`, source: nodes[Math.floor(index / 2)].id, target: node.id, kind: 'IMPORTS', confidence: 'EXTRACTED' as const, evidence: null }))
  return { nodes, edges, totalNodes: total, totalEdges: total - 1, nodeLimit: limit, edgeLimit: 2000, truncated: nodes.length < total }
}

test('real fixture node details, keyboard close/focus, shared URL and unknown node recovery', async ({ page }) => {
  await mockMap(page); await page.goto(mapUrl); await ready(page)
  await expectNodeMargins(page)
  await page.getByRole('button', { name: 'Fit View', exact: true }).click()
  await expectNodeMargins(page)
  await expect(page.getByText('Loaded 7 of 7 nodes · 7 of 7 code relationships')).toBeVisible()
  const node = page.getByRole('button', { name: `Open Symbol ${main.name}`, exact: true })
  await node.focus(); await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog'); await expect(dialog).toBeVisible()
  const outgoing = dialog.getByRole('region', { name: 'Imports and calls' })
  await expect(outgoing.getByText(greet.name, { exact: true })).toBeVisible()
  await expect(outgoing.locator('[data-confidence=EXTRACTED]')).toHaveCount(1)
  await expect(dialog.getByText('2 EXTRACTED', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`node=${main.id}`))
  await page.keyboard.press('Escape'); await expect(node).toBeFocused()
  await node.click(); await page.reload(); await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape'); await expect(page.getByRole('searchbox')).toBeFocused()
  await page.goto(`${mapUrl}?node=missing`)
  await expect(dialog.getByRole('alert')).toContainText('Node not found.')
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('searchbox')).toBeFocused()
})

test('confidence and search filters hide exact connections without fetching or relayout', async ({ page }) => {
  await mockMap(page, ambiguousGraph())
  let requests = 0, workers = 0
  page.on('request', request => { if (request.url().includes('/graph?')) requests++ })
  page.on('worker', () => workers++)
  await page.goto(mapUrl); await ready(page)
  await expect(page.locator('.react-flow__edge')).toHaveCount(9)
  const baseline = { requests, workers, positions: await page.locator('.react-flow__node').evaluateAll(es => es.map(e => e.getAttribute('style'))) }
  // The router commits this controlled value in a transition; wait for that commit.
  const filter = page.getByRole('checkbox', { name: 'Hide ambiguous edges' })
  await filter.click()
  await expect(filter).toBeChecked()
  await expect(page.locator('.react-flow__edge')).toHaveCount(7)
  await expect(page.getByText('2 ambiguous edges hidden by this filter')).toBeVisible()
  expect(await page.locator('.react-flow__node').evaluateAll(es => es.map(e => e.getAttribute('style')))).toEqual(baseline.positions)
  await page.getByRole('searchbox').fill('GREET')
  await expect(page.getByText('Visible after filters: 1 nodes · 0 relationships')).toBeVisible()
  await expect(page.locator('.react-flow__edge')).toHaveCount(0)
  await page.getByRole('searchbox').fill('<script>alert(1)</script>')
  await expect(page.getByText('No nodes match', { exact: false })).toBeVisible()
  await expect(page.locator('.react-flow__node')).toHaveCount(0)
  await page.getByRole('button', { name: 'Clear this search' }).click()
  await expect(page.locator('.react-flow__node')).toHaveCount(7)
  expect({ requests, workers }).toEqual({ requests: baseline.requests, workers: baseline.workers })
  await page.reload(); await ready(page)
  await expect(page.getByRole('checkbox', { name: 'Hide ambiguous edges' })).toBeChecked()
  await expect(page.locator('.react-flow__edge')).toHaveCount(7)
})

test('default 300-node view supports pan, zoom, minimap and explicit bounded loading', async ({ page }, testInfo) => {
  test.setTimeout(45_000)
  await mockMap(page)
  const limits: number[] = []
  await page.route('**/api/repo/fixture-repo/graph?*', route => {
    const limit = Number(new URL(route.request().url()).searchParams.get('limit')); limits.push(limit)
    return json(route, largeGraph(limit))
  })
  await page.goto(`${mapUrl}?limit=300.5`); await ready(page)
  await expect(page.locator('.map-node')).toHaveCount(300)
  await expect(page.locator('.react-flow__minimap')).toBeVisible()
  await expect(page.getByText('Loaded 300 of 620 nodes · 299 of 619 code relationships')).toBeVisible()
  const canvas = page.getByRole('region', { name: 'Repository architecture map' })
  await canvas.scrollIntoViewIfNeeded()
  const viewport = page.locator('.react-flow__viewport')
  const initial = await viewport.getAttribute('style')
  await page.getByRole('button', { name: 'Zoom In', exact: true }).click()
  await expect(viewport).not.toHaveAttribute('style', initial!)
  await page.getByRole('button', { name: 'Fit View', exact: true }).click()
  const beforePan = await viewport.getAttribute('style')
  const frames = page.evaluate(() => new Promise<number[]>(resolve => {
    const gaps: number[] = []; let last = performance.now()
    function frame(now: number) { gaps.push(now - last); last = now; if (gaps.length >= 45) resolve(gaps); else requestAnimationFrame(frame) }
    requestAnimationFrame(frame)
  }))
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 24)
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height - 40, { steps: 10 }); await page.mouse.up()
  await expect(viewport).not.toHaveAttribute('style', beforePan!)
  const gaps = (await frames).slice(1).sort((a, b) => a - b)
  await testInfo.attach('300-node-frame-observation', { body: JSON.stringify({ medianMs: gaps[Math.floor(gaps.length / 2)], p95Ms: gaps[Math.floor(gaps.length * .95)], maxMs: Math.max(...gaps) }), contentType: 'application/json' })
  await page.getByRole('button', { name: 'Load more nodes' }).click(); await expect(page.locator('.map-node')).toHaveCount(600)
  await expect(page.getByText('Loaded 600 of 620 nodes · 599 of 619 code relationships')).toBeVisible()
  await page.goto(`${mapUrl}?limit=900`); await expect(page.locator('.map-node')).toHaveCount(620)
  await expect(page.getByRole('button', { name: 'Load more nodes' })).toHaveCount(0)
  expect(limits).toContain(300); expect(limits).toContain(600); expect(limits).toContain(900)
})

test('node lists paginate independently and retain confidence scope and URL state', async ({ page }) => {
  await mockMap(page)
  await page.route('**/api/repo/fixture-repo/node/**', route => {
    const query = new URL(route.request().url()).searchParams
    const outgoing = Number(query.get('importsPage') || 1), incoming = Number(query.get('dependentsPage') || 1)
    const rows = Array.from({ length: 45 }, (_, index) => ({ nodeId: `test-${index}`, name: `synthetic-callee-${index}`, path: null, kind: 'CALLS', confidence: 'AMBIGUOUS' }))
    return json(route, { ...details[main.id], imports: rows.slice((outgoing - 1) * 40, outgoing * 40), dependents: rows.slice((incoming - 1) * 40, incoming * 40), importsTotal: 45, dependentsTotal: 45, importsPage: outgoing, dependentsPage: incoming, pageSize: 40, confidence: { EXTRACTED: 0, INFERRED: 0, AMBIGUOUS: 90 } })
  })
  await page.goto(`${mapUrl}?node=${main.id}`)
  const dialog = page.getByRole('dialog'), outgoing = dialog.getByRole('region', { name: 'Imports and calls' }), incoming = dialog.getByRole('region', { name: 'Dependents and callers' })
  await expect(outgoing.locator('.relationship-list > li')).toHaveCount(40)
  await outgoing.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(outgoing.locator('.relationship-list > li')).toHaveCount(5)
  await expect(incoming.locator('.relationship-list > li')).toHaveCount(40)
  await expect(dialog.getByText('90 AMBIGUOUS', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/importsPage=2/)
  await page.reload(); await expect(outgoing.getByText('synthetic-callee-40', { exact: true })).toBeVisible()
  await incoming.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(incoming.locator('.relationship-list > li')).toHaveCount(5)
  await outgoing.getByRole('button', { name: 'Previous', exact: true }).click()
  await expect(outgoing.locator('.relationship-list > li')).toHaveCount(40)
})

test('graph loading, retry, empty, disconnected and edge-only truncation are honest', async ({ page }) => {
  await mockMap(page)
  let release: () => void = () => {}
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/repo/fixture-repo/graph?*', async route => { await pending; await json(route, failure, 503) })
  await page.goto(mapUrl); await expect(page.getByText('Loading graph…', { exact: true })).toBeVisible()
  release(); await expect(page.getByRole('alert')).toContainText('temporarily unavailable')
  await page.route('**/api/repo/fixture-repo/graph?*', route => json(route, { ...fixture, nodes: [], edges: [], totalNodes: 0, totalEdges: 0 }))
  await page.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect(page.getByText('No code nodes were exported for this analysis.')).toBeVisible()
  await page.route('**/api/repo/fixture-repo/graph?*', route => json(route, { ...fixture, edges: [], totalEdges: 0 }))
  await page.reload(); await ready(page)
  await expect(page.getByText('Nodes were exported, but no code relationships were found in this view.')).toBeVisible()
  await page.route('**/api/repo/fixture-repo/graph?*', route => json(route, { ...fixture, totalEdges: 2001, truncated: true }))
  await page.reload(); await ready(page)
  await expect(page.getByText(/All nodes are loaded; additional relationships exceed/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Load more nodes' })).toHaveCount(0)
})

test('a failed layout can retry and navigation terminates a pending layout worker', async ({ page }) => {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker
    let first = !sessionStorage.getItem('failed-map-worker')
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        if (first) { first = false; sessionStorage.setItem('failed-map-worker', 'true'); queueMicrotask(() => this.dispatchEvent(new Event('error'))) }
      }
    }
  })
  await mockMap(page); await page.goto(mapUrl)
  await expect(page.getByRole('alert')).toContainText('Graph layout is unavailable')
  await page.getByRole('button', { name: 'Try again', exact: true }).click(); await ready(page)
  // Exercise a stalled worker through the same adapter, with a deterministic termination signal.
  await page.addInitScript(() => {
    const NativeWorker = window.Worker
    Object.assign(window, { terminatedMapWorkers: 0 })
    window.Worker = class extends NativeWorker {
      postMessage() { /* Deliberately stall this test's layout request. */ }
      terminate() { Object.assign(window, { terminatedMapWorkers: Reflect.get(window, 'terminatedMapWorkers') + 1 }); super.terminate() }
    }
  })
  await page.reload(); await expect(page.getByText('Arranging the architecture map…')).toBeVisible()
  const before = await page.evaluate(() => Reflect.get(window, 'terminatedMapWorkers') as number)
  await page.getByRole('contentinfo').getByRole('link', { name: /Built on repo-clone/ }).click()
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'terminatedMapWorkers') as number)).toBeGreaterThan(before)
})

test('edge motion respects preferences and switches off above 300 loaded edges', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' }); await mockMap(page)
  await page.goto(mapUrl); await ready(page)
  const path = page.locator('.edge-flow path.react-flow__edge-path').first()
  await expect(path).toHaveCSS('animation-name', 'dashflow')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('.edge-flow')).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.getByRole('button', { name: 'Reduce motion: off' }).click()
  await expect(page.locator('.edge-flow')).toHaveCount(0)
  await page.getByRole('button', { name: 'Reduce motion: on', exact: true }).click()
  const crowded = { ...fixture, edges: Array.from({ length: 301 }, (_, index) => ({ ...fixture.edges[0], id: `synthetic-${index}` })), totalEdges: 301 }
  await page.route('**/api/repo/fixture-repo/graph?*', route => json(route, crowded))
  await page.reload(); await ready(page); await expect(page.locator('.react-flow__edge')).toHaveCount(301)
  await expect(page.locator('.edge-flow')).toHaveCount(0)
})

for (const width of [320, 1366]) {
  test(`map and detail accessibility at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 768 }); await mockMap(page); await page.goto(mapUrl); await ready(page)
    await expectNodeMargins(page)
    await noOverflow(page)
    if (width === 320) await expect(page.getByText(/The map is best on a larger screen/)).toBeVisible()
    for (const state of ['map', 'drawer']) {
      if (state === 'drawer') await page.getByRole('button', { name: `Open Symbol ${main.name}`, exact: true }).click()
      const scan = await new AxeBuilder({ page }).exclude('.site-footer').exclude('.react-flow__attribution').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
      expect(scan.violations).toEqual([])
      await page.screenshot({ path: testInfo.outputPath(`${state}-${width}.png`), fullPage: true })
      if (state === 'drawer') {
        const close = page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true })
        await expect(close).toBeInViewport()
        await close.click()
        await expect(page.getByRole('button', { name: `Open Symbol ${main.name}`, exact: true })).toBeFocused()
      }
    }
  })
}
