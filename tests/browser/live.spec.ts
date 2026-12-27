import { test, expect } from '@playwright/test'
import type { Summary } from '../../packages/contracts/src/generated'

// Explicit opt-in, real local API + GitHub + installed engine. Never run in offline CI.
test('@live public URL → observed stages → reload → stored overview → re-analysis', async ({ page }, testInfo) => {
  test.setTimeout(180_000)
  let signedIn = false
  const polls: number[] = []
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/job/')) polls.push(Date.now()) })
  try {
    await page.goto('/signin')
    await page.getByRole('button', { name: 'Continue locally' }).click(); signedIn = true
    const input = page.getByRole('textbox', { name: 'Public GitHub repository URL' })
    await input.fill('https://github.com/octocat/Hello-World'); await input.press('Enter')
    await page.waitForURL('**/jobs/**')
    await expect(page.getByRole('progressbar')).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('live-status.png'), fullPage: true })
    await page.reload()
    await expect(page.getByRole('progressbar')).toBeVisible()
    await page.waitForURL('**/overview', { timeout: 90_000 })
    const repoId = new URL(page.url()).pathname.split('/')[2]
    const response = await page.request.get(`/api/repo/${repoId}/summary`)
    expect(response.ok()).toBe(true)
    const data: Summary = await response.json()
    expect(data.repo.origin).toBe('live'); expect(data.repo.historyLimitKind).toBe('clone_depth')
    await expect(page.getByRole('region', { name: 'Source files', exact: true }).locator('.stat-value [aria-hidden=true]')).toHaveText(String(data.stats.supportedSourceFiles))
    const confidence = page.getByRole('region', { name: 'How sure is the graph?' })
    for (const tag of ['EXTRACTED', 'INFERRED', 'AMBIGUOUS'] as const) await expect(confidence.getByText(`${data.confidence[tag]} ${tag}`, { exact: true })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('live-overview.png'), fullPage: true })
    await page.getByRole('button', { name: 'Re-analyze', exact: true }).click()
    await page.waitForURL('**/jobs/**'); await page.waitForURL('**/overview', { timeout: 90_000 })
    const gaps = polls.slice(1).map((time, i) => time - polls[i])
    await testInfo.attach('live-evidence', { body: JSON.stringify({ stats: data.stats, confidence: data.confidence, historyLimitKind: data.repo.historyLimitKind, pollGapsMilliseconds: gaps }, null, 2), contentType: 'application/json' })
  } finally {
    if (signedIn) {
      const deleted = await page.request.delete('/api/account', { headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json' }, data: {} })
      expect(deleted.status()).toBe(200)
    }
  }
})
