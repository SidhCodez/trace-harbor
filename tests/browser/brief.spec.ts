import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import type { Artifact, ArtifactBundle } from '../../packages/contracts/src/generated'
import { failure, json, mockApi, noOverflow, summary } from './support'

const base = '/repo/fixture-repo'
function artifact(name: string): Artifact {
  return { name, markdown: readFileSync(`fixtures/tiny/artifacts/${name}.md`, 'utf8'), generatedAt: '2026-12-27', timestampSource: 'fixture_capture_day', engineVersion: '0.10.0', analyzedCommit: summary.repo.analyzedCommit }
}
const brief = artifact('AGENT_BRIEF')
const mental = artifact('MENTAL_MODEL')
const manifest: ArtifactBundle = {
  artifactNames: ['MAP', 'HOTPATHS', 'ARCHAEOLOGY', 'MENTAL_MODEL', 'AGENT_BRIEF', 'ARCHITECTURE'],
  shimPaths: [], shimStatus: 'not_captured', skippedExistingPaths: [], missingShimPaths: [],
  engineVersion: '0.10.0', analyzedCommit: summary.repo.analyzedCommit, shimCapturedAt: null, shimSource: null,
}
async function mockBrief(page: Page) {
  await mockApi(page)
  await page.route('**/api/repo/fixture-repo/artifacts*', route => {
    if (new URL(route.request().url()).pathname.endsWith('/artifacts')) return json(route, manifest)
    return route.fallback()
  })
  await page.route('**/api/repo/fixture-repo/artifacts/*', route => json(route, route.request().url().endsWith('/MENTAL_MODEL') ? mental : brief))
}

test('real documents render readable tables, exact confidence, keyboard tabs and URL state', async ({ page }) => {
  await mockBrief(page)
  await page.goto(`${base}/brief`)
  await expect(page.locator('.artifact-document .confidence-badge')).toHaveCount(7)
  await expect(page.locator('.artifact-meta')).toContainText('Fixture captured 2026-12-27')
  await expect(page.locator('.artifact-meta')).not.toContainText('Generated')
  await expect(page.locator('.artifact-meta')).toContainText(summary.repo.analyzedCommit)
  await page.getByRole('tab', { name: 'Agent Brief', exact: true }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'Mental Model', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('columnheader', { name: 'Directory' })).toBeVisible()
  await expect(page.locator('.artifact-document [data-confidence=INFERRED]')).toHaveCount(2)
  await expect(page).toHaveURL(/artifact=MENTAL_MODEL/)
  await page.reload()
  await expect(page.getByRole('table')).toBeVisible()
  const results = await new AxeBuilder({ page }).exclude('.site-footer').analyze()
  expect(results.violations).toEqual([])
})

test('copy from Mental Model writes the original agent brief byte for byte', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await mockBrief(page)
  const exact = { ...brief, markdown: brief.markdown.replaceAll('\n', '\r\n') }
  await page.route('**/artifacts/AGENT_BRIEF', route => json(route, exact))
  await page.goto(`${base}/brief?artifact=MENTAL_MODEL`)
  await expect(page.getByRole('table')).toBeVisible()
  const button = page.getByRole('button', { name: 'Copy for Claude/Cursor' })
  await expect(button).toBeEnabled()
  await button.focus(); await page.keyboard.press('Enter')
  await expect(page.getByRole('status', { name: '' }).filter({ hasText: 'Original agent brief copied' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(exact.markdown)
})

test('clipboard denial offers focused original-text fallback', async ({ page }) => {
  await mockBrief(page)
  await page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) } }) })
  await page.goto(`${base}/brief`)
  await page.getByRole('button', { name: 'Copy for Claude/Cursor' }).click()
  const fallback = page.locator('#copy-original')
  await expect(fallback).toBeFocused()
  await expect(fallback).toHaveValue(brief.markdown)
  expect(await fallback.evaluate((node: HTMLTextAreaElement) => [node.selectionStart, node.selectionEnd])).toEqual([0, brief.markdown.length])
})

test('loading, server failure and retry never display a fake artifact', async ({ page }) => {
  await mockBrief(page)
  let release: () => void = () => {}
  const gate = new Promise<void>(resolve => { release = resolve })
  let failing = true
  await page.route('**/artifacts/AGENT_BRIEF', async route => { await gate; return json(route, failing ? failure : brief, failing ? 503 : 200) })
  await page.goto(`${base}/brief`)
  await expect(page.getByText('Loading original artifact')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy for Claude/Cursor' })).toBeDisabled()
  release()
  await expect(page.getByText(failure.error.message)).toBeVisible()
  await expect(page.locator('.artifact-document')).toHaveCount(0)
  failing = false
  await page.getByRole('button', { name: /try again/i }).click()
  await expect(page.locator('.artifact-document')).toBeVisible()
})

test('missing and empty documents are honest; Mental Model still opens and copy can retry', async ({ page }) => {
  await mockBrief(page)
  let missing = true
  await page.route('**/artifacts/AGENT_BRIEF', route => json(route, missing ? failure : brief, missing ? 404 : 200))
  await page.goto(`${base}/brief`)
  await expect(page.getByText('This artifact is not available.')).toBeVisible()
  await page.getByRole('tab', { name: 'Mental Model', exact: true }).click()
  await expect(page.getByRole('table')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy for Claude/Cursor' })).toBeDisabled()
  missing = false
  await page.getByRole('button', { name: 'Retry agent brief' }).click()
  await expect(page.getByRole('button', { name: 'Copy for Claude/Cursor' })).toBeEnabled()
  await page.route('**/artifacts/AGENT_BRIEF', route => json(route, { ...brief, markdown: '' }))
  await page.goto(`${base}/brief`)
  await expect(page.getByText('This artifact is empty.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy for Claude/Cursor' })).toBeDisabled()
})

test('partial bundle contents explain uncaptured shims and metadata retries', async ({ page }) => {
  await mockBrief(page)
  let failed = true
  await page.route('**/api/repo/fixture-repo/artifacts', route => json(route, failed ? failure : manifest, failed ? 503 : 200))
  await page.goto(`${base}/brief`)
  await expect(page.getByText('Download contents could not be checked.')).toBeVisible()
  failed = false
  await page.getByRole('button', { name: 'Retry contents' }).click()
  await page.locator('.bundle-contents summary').click()
  await expect(page.getByText(/Editor files were not captured for this saved analysis/)).toBeVisible()
  await expect(page.locator('.bundle-contents')).toContainText('6 reports · 0 generated editor files')
})

test('download rejects errors and wrong content type, then saves the successful response', async ({ page }) => {
  await mockBrief(page)
  let attempt = 0
  // Controlled download transport bytes; real engine ZIP contents are checked by API and BrowserSkill.
  const payload = Buffer.from('PK\x03\x04test-archive-transport')
  await page.route('**/api/repo/fixture-repo/artifacts.zip', route => {
    attempt++
    if (attempt === 1) return json(route, failure, 503)
    if (attempt === 2) return route.fulfill({ contentType: 'text/html', body: '<p>proxy error</p>' })
    return route.fulfill({ contentType: 'application/zip', body: payload })
  })
  await page.goto(`${base}/brief`)
  await page.getByRole('button', { name: 'Download artifacts' }).click()
  await expect(page.getByText(failure.error.message)).toBeVisible()
  await page.getByRole('button', { name: /try again/i }).click()
  await expect(page.getByText('The server did not return an artifact archive.')).toBeVisible()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: /try again/i }).click()
  const download = await pending
  expect(download.suggestedFilename()).toBe('trace-harbor-artifacts.zip')
  const path = await download.path()
  expect(readFileSync(path!)).toEqual(payload)
  await expect(page.getByText('Archive prepared. Your browser handles saving the file.')).toBeVisible()
})

test('unsafe Markdown stays inert and narrow layouts keep table/code scrolling inside the document', async ({ page }) => {
  await mockBrief(page)
  await page.route('**/artifacts/MENTAL_MODEL', route => json(route, { ...mental, markdown: mental.markdown + '\n\n<script>window.evil=true</script>\n\n![track](https://evil.invalid/a.png)\n\n[unsafe](javascript:alert%281%29)\n\n```\n' + 'long_symbol_'.repeat(100) + '\n```' }))
  const external: string[] = []
  page.on('request', request => { if (request.url().includes('evil.invalid')) external.push(request.url()) })
  await page.setViewportSize({ width: 320, height: 820 })
  await page.goto(`${base}/brief?artifact=MENTAL_MODEL`)
  await expect(page.getByRole('table')).toBeVisible()
  await noOverflow(page)
  await expect(page.locator('.artifact-document img, .artifact-document script')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'unsafe' })).toHaveCount(0)
  expect(external).toEqual([])
  expect(await page.locator('.artifact-section').first().evaluate(node => getComputedStyle(node).transform)).toBe('none')
  const results = await new AxeBuilder({ page }).exclude('.site-footer').analyze()
  expect(results.violations).toEqual([])
})
