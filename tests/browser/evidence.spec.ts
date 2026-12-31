import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import type { Archaeology, FileDetail, Files, HotpathDetail, Hotpaths } from '../../packages/contracts/src/generated'
import saved from '../../fixtures/web/evidence.json'
import { failure, json, mockApi, noOverflow, summary } from './support'

type Evidence = { hotpaths: Hotpaths; details: Record<string, HotpathDetail>; archaeology: Archaeology; tree: Record<string, Files>; files: Record<string, FileDetail> }
const evidence = saved as Evidence
const base = '/repo/fixture-repo'
const row = evidence.hotpaths.items[0]
async function mockEvidence(page: Page, data = evidence, overview = summary) {
  await mockApi(page, { summary: overview })
  await page.route('**/api/repo/fixture-repo/**', route => {
    const url = new URL(route.request().url())
    const suffix = url.pathname.split('/fixture-repo/')[1]
    if (suffix === 'summary') return route.fallback()
    if (suffix === 'hotpaths') return json(route, data.hotpaths)
    if (suffix.startsWith('hotpaths/')) return json(route, data.details[suffix.split('/')[1]])
    if (suffix === 'archaeology') return json(route, data.archaeology)
    if (suffix === 'files') return json(route, data.tree[url.searchParams.get('parent') || ''])
    if (suffix === 'file') return json(route, data.files[url.searchParams.get('path') || ''])
    return route.fallback()
  })
}

test('hotpaths use real symbol counts, lazy detail, Escape focus and shareable selection', async ({ page }) => {
  await mockEvidence(page)
  let details = 0
  page.on('request', request => { if (request.url().includes('/hotpaths/')) details++ })
  await page.goto(`${base}/hotpaths`)
  const trigger = page.getByRole('button', { name: 'greet', exact: true })
  await expect(trigger).toBeVisible(); expect(details).toBe(0)
  for (const text of ['1 EXTRACTED', '0 INFERRED', '0 AMBIGUOUS']) await expect(page.getByText(text, { exact: true })).toBeVisible()
  await trigger.focus(); await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'greet', exact: true })).toBeVisible()
  await expect(dialog.getByRole('region', { name: 'Callers', exact: true })).toContainText('src/main.py::main')
  await expect(dialog.getByRole('region', { name: 'Callers', exact: true }).locator('[data-confidence=EXTRACTED]')).toHaveCount(1)
  await expect(dialog).toContainText('3 stored recent commits · 3 total file touches')
  await expect(dialog).toContainText('they are not symbol-level history')
  await page.keyboard.press('Escape'); await expect(trigger).toBeFocused()
  await trigger.click(); await page.reload()
  await expect(dialog.getByRole('heading', { name: 'greet', exact: true })).toBeVisible()
  await page.keyboard.press('Escape'); await expect(page.getByLabel('Sort by')).toBeFocused()
})

test('one thousand test symbols stay paginated; sort/filter/page state survives reload', async ({ page }) => {
  await mockEvidence(page)
  // Synthetic rows are load-test data only; never used in a saved product analysis.
  const rows = Array.from({ length: 1000 }, (_, i) => ({ ...row, id: `test-${i}`, name: `test-symbol-${i}`, callers: i }))
  await page.route('**/api/repo/fixture-repo/hotpaths?*', route => {
    const p = new URL(route.request().url()).searchParams
    const index = Number(p.get('page') || 1)
    const items = p.get('language') === 'unknown' ? [] : rows.slice((index - 1) * 25, index * 25)
    return json(route, { items, total: items.length ? 1000 : 0, page: index, pageSize: 25 })
  })
  await page.goto(`${base}/hotpaths`)
  await expect(page.locator('.hotpath-table tbody tr')).toHaveCount(25)
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByText('1000 results · Page 2 of 40')).toBeVisible()
  await expect(page.getByRole('button', { name: 'test-symbol-25', exact: true })).toBeVisible()
  await page.getByLabel('Sort by').selectOption('AMBIGUOUS')
  await expect(page).toHaveURL(/sort=AMBIGUOUS/)
  await expect(page.getByText('1000 results · Page 1 of 40')).toBeVisible()
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('python')
  await page.reload(); await expect(page.getByRole('combobox', { name: 'Language', exact: true })).toHaveValue('python')
  await expect(page.getByLabel('Sort by')).toHaveValue('AMBIGUOUS')
  await page.goto(`${base}/hotpaths?language=unknown&page=NaN&sort=invalid`)
  await expect(page.getByText('No hotpaths found.')).toBeVisible()
  await expect(page.getByLabel('Sort by')).toHaveValue('callers')
  await page.getByRole('button', { name: 'Clear language filter' }).click()
  await expect(page.locator('.hotpath-table tbody tr')).toHaveCount(25)
  expect(await page.locator('.hotpath-table tbody tr').first().evaluate(e => getComputedStyle(e).transform)).toBe('none')
})

test('hotpath drawer lists page independently and preserve total confidence', async ({ page }) => {
  await mockEvidence(page)
  const detail = evidence.details[row.id]
  const callers = Array.from({ length: 45 }, (_, i) => ({ ...detail.callers[0], nodeId: `caller${i}`, name: `caller${i}` }))
  await page.route('**/api/repo/fixture-repo/hotpaths/*?*', route => {
    const p = new URL(route.request().url()).searchParams
    const cp = Number(p.get('callersPage') || 1)
    return json(route, { ...detail, callers: callers.slice((cp - 1) * 20, cp * 20), callersTotal: 45, callersPage: cp })
  })
  await page.goto(`${base}/hotpaths?selected=${row.id}`)
  const dialog = page.getByRole('dialog')
  const callersRegion = dialog.getByRole('region', { name: 'Callers', exact: true })
  await expect(callersRegion.locator('.relationship-list li')).toHaveCount(20)
  await callersRegion.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(callersRegion.getByText('caller20', { exact: true })).toBeVisible()
  await expect(dialog.getByText('1 EXTRACTED', { exact: true })).toBeVisible()
  await expect(dialog.locator('.commit-list li')).toHaveCount(3)
  await expect(page).toHaveURL(/callersPage=2/)
})

test('history preserves engine scope, exact chart data, pair tags and untagged aggregates', async ({ page }) => {
  await mockEvidence(page); await page.goto(`${base}/archaeology`)
  await expect(page.getByText('History queried for 1 of 2 graph files; 1 have file-touch history.')).toBeVisible()
  await expect(page.getByText('Saved history: 3 commits', { exact: true })).toBeVisible()
  await page.getByText('Read chart data (1 file)', { exact: true }).click()
  const table = page.getByRole('table')
  await expect(table.getByRole('row').nth(1)).toContainText('src/helpers.py')
  await expect(table.getByRole('row').nth(1).getByRole('cell').last()).toHaveText('3')
  await expect(page.getByRole('region', { name: 'Co-change pairs' }).locator('[data-confidence=INFERRED]')).toHaveCount(1)
  await expect(page.getByRole('region', { name: 'Recent commits' }).locator('.commit-list li')).toHaveCount(3)
  await expect(page.getByRole('region', { name: 'Recent commits' }).locator('[data-confidence]')).toHaveCount(0)
  await expect(page.getByText('Author shares are not available for this scope.')).toBeVisible()
  await expect(page.getByText(/bus factor 3/i)).toHaveCount(0)
  await expect(page.locator('main')).not.toContainText('@example')
})

test('clone depth, partial recent lists and pair/commit pagination remain explicit', async ({ page }) => {
  const data = structuredClone(evidence)
  data.archaeology.coChanges = Array.from({ length: 45 }, (_, i) => ({ ...data.archaeology.coChanges[0], source: `synthetic-${i}.py` }))
  data.archaeology.commits = Array.from({ length: 45 }, (_, i) => ({ ...data.archaeology.commits[0], sha: `${i}`.padStart(40, '0'), message: `Test commit ${i}` }))
  data.archaeology.commitTotal = 100; data.archaeology.commitsTruncated = true
  await mockEvidence(page, data, { ...summary, repo: { ...summary.repo, historyLimitKind: 'clone_depth', historyLimit: 100, historyTruncated: true } })
  await page.goto(`${base}/archaeology`)
  await expect(page.getByText(/Clone depth is a clone setting/)).toBeVisible()
  const pairs = page.getByRole('region', { name: 'Co-change pairs' })
  const commits = page.getByRole('region', { name: 'Recent commits' })
  await expect(pairs.locator('li')).toHaveCount(20)
  await pairs.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(pairs).toContainText('synthetic-20.py')
  await expect(commits).toContainText('45 stored recent commits · 100 commits in the graph. The stored recent list is limited.')
  await commits.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(commits).toContainText('Test commit 20')
  await page.reload(); await expect(pairs).toContainText('synthetic-20.py')
  await expect(commits.locator('li')).toHaveCount(20)
})

test('explorer lazily expands by keyboard and restores path with actual definition confidence', async ({ page }) => {
  await mockEvidence(page)
  let children = 0
  page.on('request', request => { if (request.url().includes('/files?parent=src')) children++ })
  await page.goto(`${base}/explorer`)
  const src = page.getByRole('treeitem', { name: 'src', exact: true })
  await expect(src).toBeVisible(); expect(children).toBe(0)
  await src.focus(); await page.keyboard.press('ArrowRight')
  const helpers = page.getByRole('treeitem', { name: 'helpers.py', exact: true })
  await expect(helpers).toBeVisible()
  await page.keyboard.press('ArrowRight'); await expect(helpers).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/path=src%2Fhelpers.py/)
  const symbols = page.getByRole('region', { name: 'Defined symbols' })
  await expect(symbols.locator('.symbol-list li')).toHaveCount(3)
  await expect(symbols.locator('[data-confidence=EXTRACTED]')).toHaveCount(3)
  await expect(page.getByRole('region', { name: 'File ownership' })).toContainText('100% · 3 commits')
  await expect(page.getByRole('region', { name: 'File history', exact: true })).toContainText('File-scoped bus factor1')
  await page.reload(); await expect(symbols.locator('[data-confidence=EXTRACTED]')).toHaveCount(3)
  await expect(helpers).toHaveAttribute('aria-selected', 'true')
  const main = page.getByRole('treeitem', { name: 'main.py', exact: true })
  await main.focus(); await page.keyboard.press('Enter')
  await expect(page.getByText('Not analyzed for history.', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Co-change neighbors' })).toContainText('3 shared commits')
  await expect(page.getByRole('region', { name: 'Co-change neighbors' }).locator('[data-confidence=INFERRED]')).toHaveCount(1)
  await page.keyboard.press('End')
  await expect(page.getByRole('treeitem', { name: 'notes.xyz', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByText('No File node was exported for this path. It may be unsupported, ignored, or outside parser coverage.')).toBeVisible()
  await expect(page.getByText('Unsupported language', { exact: true })).toHaveCount(0)
})

test('explorer preserves uncertainty, unknown legacy tags and distinguishes empty history', async ({ page }) => {
  const data = structuredClone(evidence)
  const file = data.files['src/helpers.py']
  file.definitions = file.definitions!.slice(0, 1).map(e => ({ ...e, confidence: 'AMBIGUOUS' }))
  file.history.available = false; file.history.unavailableReason = 'no_history_in_window'
  await mockEvidence(page, data); await page.goto(`${base}/explorer?path=src%2Fhelpers.py`)
  const symbols = page.getByRole('region', { name: 'Defined symbols' })
  await expect(symbols.locator('[data-confidence=AMBIGUOUS]')).toHaveCount(1)
  await expect(symbols.getByText('Definition confidence unavailable')).toHaveCount(2)
  await expect(page.getByText('No file touches were found in the analyzed history window.')).toBeVisible()
  await expect(page.getByText('Not analyzed for history.', { exact: true })).toHaveCount(0)
})

test('large file lists render bounded pages with URL state', async ({ page }) => {
  const data = structuredClone(evidence)
  const file = data.files['src/helpers.py']
  file.symbols = Array.from({ length: 1000 }, (_, i) => ({ ...file.symbols[0], id: `test-symbol-${i}`, name: `test-symbol-${i}` }))
  file.definitions = []
  await mockEvidence(page, data); await page.goto(`${base}/explorer?path=src%2Fhelpers.py`)
  const symbols = page.getByRole('region', { name: 'Defined symbols' })
  await expect(symbols.locator('.symbol-list li')).toHaveCount(40)
  await symbols.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(symbols.getByRole('link', { name: 'test-symbol-40', exact: true })).toBeVisible()
  await page.reload(); await expect(symbols.getByText('1000 results · Page 2 of 25')).toBeVisible()
})

for (const screen of ['hotpaths', 'archaeology', 'explorer'] as const) {
  test(`${screen} shows loading, recoverable request errors and honest empty data`, async ({ page }) => {
    await mockEvidence(page)
    let recover = false
    const endpoint = screen === 'explorer' ? 'file?*' : `${screen}*`
    let release!: () => void
    const pending = new Promise<void>(resolve => { release = resolve })
    await page.route(`**/api/repo/fixture-repo/${endpoint}`, async route => {
      if (recover) return route.fallback()
      await pending; return json(route, failure, 503)
    })
    await page.goto(`${base}/${screen}${screen === 'explorer' ? '?path=src%2Fhelpers.py' : ''}`)
    await expect(page.getByRole('status').last()).toBeVisible()
    release(); await expect(page.getByRole('alert')).toContainText('The API is temporarily unavailable.')
    recover = true; await page.getByRole('button', { name: 'Try again', exact: true }).click()
    await expect(page.getByRole('alert')).toHaveCount(0)
    if (screen === 'explorer') await expect(page.getByRole('region', { name: 'Defined symbols' })).toBeVisible()
    else await expect(page.getByRole('heading', { name: screen === 'hotpaths' ? 'Hotpaths' : 'Archaeology', exact: true })).toBeVisible()
    const empty = structuredClone(evidence)
    empty.hotpaths.items = []; empty.hotpaths.total = 0
    empty.archaeology.available = false
    empty.tree[''].items = []
    await mockEvidence(page, empty); await page.goto(`${base}/${screen}`)
    await expect(page.getByText(screen === 'hotpaths' ? 'No hotpaths found.' : screen === 'archaeology' ? 'Git history was not available for this repository.' : 'No files are available.', { exact: true })).toBeVisible()
  })
}

test('drawer loading/error supports retry and returns keyboard focus', async ({ page }) => {
  await mockEvidence(page)
  let fail = true
  await page.route('**/api/repo/fixture-repo/hotpaths/*?*', route => fail ? json(route, failure, 503) : route.fallback())
  await page.goto(`${base}/hotpaths`); await page.getByRole('button', { name: 'greet', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('alert')).toBeVisible()
  fail = false; await dialog.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect(dialog.getByRole('heading', { name: 'greet', exact: true })).toBeVisible()
  await page.keyboard.press('Escape'); await expect(page.getByRole('button', { name: 'greet', exact: true })).toBeFocused()
})

for (const width of [1366, 320]) test(`M5 accessibility, workspace surfaces and overflow at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 }); await mockEvidence(page)
  for (const screen of ['hotpaths', 'archaeology', 'explorer?path=src%2Fhelpers.py']) {
    await page.goto(`${base}/${screen}`)
    const ready = screen === 'hotpaths' ? '.hotpath-table' : screen === 'archaeology' ? '.cochange-list' : '.symbol-list'
    await expect(page.locator(ready)).toBeVisible()
    if (screen === 'archaeology') await page.getByText('Read chart data (1 file)', { exact: true }).click()
    await noOverflow(page)
    expect(await page.locator('body').evaluate(e => getComputedStyle(e).backgroundColor)).toBe('rgb(255, 255, 255)')
    expect((await new AxeBuilder({ page }).exclude('.site-footer').analyze()).violations).toEqual([])
    if (screen === 'hotpaths') {
      await page.getByRole('button', { name: 'greet', exact: true }).click()
      await expect(page.getByRole('dialog').getByText('No callee relationships were exported.')).toBeVisible()
      expect((await new AxeBuilder({ page }).exclude('.site-footer').analyze()).violations).toEqual([])
    }
  }
})
