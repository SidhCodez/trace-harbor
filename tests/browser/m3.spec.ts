import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { baseJob, completedJob, emptyJobs, failure, json, mockApi, noOverflow, runningJob, session, summary } from './support'

test('URL admission, pending submission, Enter navigation, and editable errors', async ({ page }) => {
  await mockApi(page)
  let submissions = 0
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/analyze', async route => { submissions++; await pending; await json(route, failure, 429) })
  await page.goto('/')
  const input = page.getByRole('textbox', { name: 'Public GitHub repository URL' })
  for (const invalid of ['https://github.com/a/b/', 'https://github.com/a/..', 'https://evil.com/a/b', `https://github.com/a/${'b'.repeat(101)}`]) {
    await input.fill(invalid); await input.press('Enter')
    await expect(page.getByRole('alert')).toHaveText('Enter a public GitHub repository URL like https://github.com/owner/repo')
  }
  expect(submissions).toBe(0)
  await input.fill(baseJob.url); await input.press('Enter')
  await expect(page.getByRole('button', { name: 'Starting analysis…' })).toBeDisabled()
  await expect(input).toBeDisabled()
  release()
  await expect(page.getByRole('alert')).toContainText(failure.error.message)
  await input.fill('not a URL')
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0)
  await input.press('Enter'); expect(submissions).toBe(1)
  await page.route('**/api/analyze', async route => { expect(route.request().postDataJSON()).toEqual({ url: baseJob.url }); await json(route, { jobId: baseJob.id, repoId: baseJob.repoId }, 202) })
  await input.fill(`  ${baseJob.url}  `); await input.press('Enter')
  await expect(page).toHaveURL(/\/jobs\/test-job$/)
  await expect(page.getByText('Waiting for a free worker', { exact: true })).toBeVisible()
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '0')
  await expect(page.locator('main')).toBeFocused()
})

test('sign-in preserves a valid pasted URL; empty recents stay absent', async ({ page }) => {
  await mockApi(page, { session: { ...session, user: null } })
  await page.route('**/api/auth/local', route => json(route, session))
  await page.goto('/')
  await page.getByRole('textbox').fill(baseJob.url); await page.getByRole('textbox').press('Enter')
  await expect(page).toHaveURL(/\/signin$/)
  await page.getByRole('button', { name: 'Continue locally' }).click()
  await expect(page.getByRole('textbox', { name: 'Public GitHub repository URL' })).toHaveValue(baseJob.url)
  await expect(page.getByRole('heading', { name: 'Recent analyses' })).toHaveCount(0)
})

test('polls at two seconds, slows when hidden, recovers, and stops on completion', async ({ page }) => {
  test.setTimeout(45_000)
  await mockApi(page)
  let calls = 0
  const requestTimes: number[] = []
  let response = runningJob()
  let fail = false
  await page.route('**/api/job/test-job', route => { calls++; requestTimes.push(Date.now()); return json(route, fail ? failure : response, fail ? 503 : 200) })
  await page.goto('/jobs/test-job')
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '1')
  await expect(page.getByText('2m 5s elapsed')).toBeVisible()
  await expect(page.getByText('Large repositories can take several minutes.')).toBeVisible()
  const initialCalls = calls // StrictMode may cancel the first request while mounting.
  await expect.poll(() => calls).toBe(initialCalls + 1)
  expect(requestTimes.at(-1)! - requestTimes.at(-2)!).toBeGreaterThanOrEqual(1800)
  // Simulate visibility; the negative window proves there is no 2s background polling.
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')) })
  const visibleCalls = calls
  await page.waitForTimeout(8500); expect(calls).toBe(visibleCalls)
  await expect.poll(() => calls).toBe(visibleCalls + 1)
  expect(requestTimes.at(-1)! - requestTimes.at(-2)!).toBeGreaterThanOrEqual(9800)
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: false }); document.dispatchEvent(new Event('visibilitychange')) })
  fail = true
  await page.context().setOffline(true)
  await expect(page.getByText(/Reconnecting… Your last received progress/)).toBeVisible()
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '1')
  const offlineCalls = calls
  await page.context().setOffline(false)
  await expect.poll(() => calls).toBeGreaterThan(offlineCalls)
  fail = false; response = completedJob()
  await expect(page.getByRole('link', { name: 'View results' })).toBeVisible()
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '3')
  const terminalCalls = calls
  await expect(page).toHaveURL(/\/repo\/fixture-repo\/overview$/)
  await page.waitForTimeout(10000); expect(calls).toBe(terminalCalls)
  await expect(page.getByRole('heading', { name: 'How sure is the graph?' })).toBeVisible()
})

test('initial network failure reconnects and permanent missing jobs stop polling', async ({ page }) => {
  await mockApi(page)
  let calls = 0
  let unavailable = true
  await page.route('**/api/job/test-job', route => { calls++; return json(route, unavailable ? failure : runningJob(), unavailable ? 503 : 200) })
  await page.goto('/jobs/test-job')
  await expect(page.getByText('Reconnecting… We’ll keep checking for your analysis.')).toBeVisible()
  unavailable = false
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '1')
  await page.route('**/api/job/test-job', route => { calls++; return json(route, { error: { code: 'NOT_FOUND', message: 'This job was not found.', hint: 'Return to your repositories.' } }, 404) })
  await expect(page.getByRole('alert')).toContainText('This job was not found.')
  await expect(page.getByRole('progressbar')).toHaveCount(0)
  const before = calls; await page.waitForTimeout(12000); expect(calls).toBe(before)
})

test('failed and cancelled jobs stay terminal; retry creates another job', async ({ page }) => {
  await mockApi(page)
  let calls = 0
  await page.route('**/api/job/test-job', route => { calls++; return json(route, { ...runningJob(), state: 'failed', error: { code: 'CLONE_FAILED', message: 'Could not clone the public repository.', hint: 'Check the URL and try again.' }, steps: baseJob.steps.map((step, i) => ({ ...step, state: i === 0 ? 'failed' : 'pending' })) }) })
  await page.goto('/jobs/test-job')
  await expect(page.getByRole('heading', { name: 'Analysis interrupted.' })).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('Could not clone')
  const failedCalls = calls
  await page.waitForTimeout(10000); expect(calls).toBe(failedCalls)
  await page.route('**/api/repo/fixture-repo/reanalyze', route => json(route, { repoId: 'fixture-repo', jobId: 'retried-job' }, 202))
  await page.route('**/api/job/retried-job', route => json(route, { ...baseJob, id: 'retried-job', state: 'cancelled' }))
  await page.getByRole('button', { name: 'Retry analysis' }).click()
  await expect(page).toHaveURL(/\/jobs\/retried-job$/)
  await expect(page.getByRole('heading', { name: 'Analysis cancelled.' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry analysis' })).toHaveCount(0)
})

test('Overview shows fixture values, provenance, coverage, and confidence in the first viewport', async ({ page }) => {
  await mockApi(page)
  await page.goto('/repo/fixture-repo/overview')
  const confidence = page.getByRole('region', { name: 'How sure is the graph?' })
  await expect(confidence.getByText('16 EXTRACTED', { exact: true })).toBeVisible()
  await expect(confidence.getByText('1 INFERRED', { exact: true })).toBeVisible()
  await expect(confidence.getByText('0 AMBIGUOUS', { exact: true })).toBeVisible()
  const box = (await confidence.boundingBox())!
  expect(box.y).toBeGreaterThan(0); expect(box.y + box.height).toBeLessThanOrEqual(768)
  for (const [label, value] of [['Source files', '2'], ['Definitions', '3'], ['Graph commits', '3'], ['Languages', '1']]) {
    await expect(page.getByRole('region', { name: label, exact: true }).locator('.stat-value [aria-hidden=true]')).toHaveText(value)
  }
  await expect(page.getByText('1 inventory files outside the source graph')).toBeVisible()
  await expect(page.getByText('Saved history: 3 commits')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Re-analyze', exact: true })).toHaveCount(0)
  await page.getByText('Analysis coverage · 6 limitations to review', { exact: true }).click()
  for (const warning of summary.warnings) await expect(page.getByText(warning, { exact: true })).toBeVisible()
  await page.getByText('What the confidence tiers mean', { exact: true }).click()
  await expect(page.getByLabel('Confidence guide')).toBeVisible()
  await page.getByRole('button', { name: 'Delete repository', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Delete repository', exact: true })).toBeFocused()
  await page.getByRole('link', { name: 'All hotpaths' }).click()
  await expect(page).toHaveURL(/\/hotpaths$/)
})

test('empty stored results stay honest and a live repository can be re-analyzed', async ({ page }) => {
  const empty = { ...summary, repo: { ...summary.repo, origin: 'live' as const, historyLimitKind: 'clone_depth' as const, historyLimit: 100, historyTruncated: true }, confidence: { EXTRACTED: 0, INFERRED: 0, AMBIGUOUS: 0 }, topHotpaths: [] }
  await mockApi(page, { summary: empty })
  await page.goto('/repo/fixture-repo/overview')
  await expect(page.getByText('No hotpaths found.')).toBeVisible()
  await expect(page.locator('.confidence-mix figcaption')).toContainText('No relationships')
  await expect(page.getByText('Clone depth: 100 · Shallow history')).toBeVisible()
  await page.getByRole('button', { name: 'Re-analyze', exact: true }).click()
  await expect(page).toHaveURL(/\/jobs\/test-job$/)
})

test('summary loading and failure are explicit and recover on retry', async ({ page }) => {
  await mockApi(page)
  let release!: () => void
  const wait = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/repo/fixture-repo/summary', async route => { await wait; await json(route, failure, 503) })
  await page.goto('/repo/fixture-repo/overview')
  await expect(page.getByRole('status')).toContainText('Opening repository')
  release()
  await expect(page.getByRole('alert')).toContainText(failure.error.message)
  await page.route('**/api/repo/fixture-repo/summary', route => json(route, summary))
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'How sure is the graph?' })).toBeVisible()
})

test('recent jobs and GitHub selection point to the correct analysis', async ({ page }) => {
  await mockApi(page, { session: { ...session, localMode: false, githubConfigured: true } })
  await page.route('**/api/jobs/recent?*', route => json(route, { ...emptyJobs, items: [runningJob(), { ...completedJob(), id: 'finished-job' }], total: 2 }))
  await page.route('**/api/github/repos?*', route => json(route, { items: [{ id: 1, name: 'Hello-World', fullName: 'octocat/Hello-World', url: baseJob.url, description: '<script>unsafe</script>' }], total: 1, page: 1, pageSize: 6 }))
  await page.goto('/')
  await expect(page.locator('.recent-card').first()).toHaveAttribute('href', '/jobs/test-job')
  await expect(page.locator('.recent-card').last()).toHaveAttribute('href', '/repo/fixture-repo/overview')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Analyze a repository' }).getByText('octocat/Hello-World', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Analyze', exact: true }).last().click()
  await expect(page).toHaveURL(/\/jobs\/test-job$/)
})

test('keyboard skip link and motion preferences work and persist', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await mockApi(page); await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter'); await expect(page.locator('main')).toBeFocused()
  await page.getByRole('button', { name: 'Reduce motion: off' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-reduce-motion', 'true')
  await page.reload(); await expect(page.getByRole('button', { name: 'Reduce motion: on', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Reduce motion: on', exact: true }).click()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.getByRole('button', { name: 'Reduce motion: on (system)' })).toHaveAttribute('aria-pressed', 'true')
  await page.route('**/api/job/test-job', route => json(route, runningJob()))
  await page.goto('/jobs/test-job')
  await expect(page.getByRole('progressbar')).toBeVisible()
  await expect(page.locator('.loading-icon')).toHaveCount(1)
  expect(await page.locator('.loading-icon').evaluateAll(elements => elements.every(element => getComputedStyle(element).animationName === 'none'))).toBe(true)
})

for (const width of [320, 375, 768, 1366, 1440]) {
  test(`Dark layout and accessibility at ${width}px`, async ({ page, baseURL }, testInfo) => {
    await mockApi(page); await page.setViewportSize({ width, height: width === 1440 ? 1000 : 768 })
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message))
    const external: string[] = []; page.on('request', request => { if (new URL(request.url()).origin !== new URL(baseURL!).origin) external.push(request.url()) })
    for (const [name, url] of [['landing', '/'], ['status', '/jobs/test-job'], ['overview', '/repo/fixture-repo/overview']]) {
      await page.goto(url); await expect(page.locator('h1')).toBeVisible(); await page.evaluate(() => document.fonts.ready)
      await noOverflow(page)
      await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
      await expect(page.locator('h1')).toHaveCSS('font-weight', '400')
      if (name === 'landing') {
        await expect(page.locator('.landing-v2__lede')).toHaveCSS('font-weight', '400')
        await expect(page.locator('.landing-v2__button:visible')).toHaveCount(3)
        await expect(page.locator('.landing-v2__agent-stage canvas')).toHaveAttribute('data-motion', 'static')
      }
      if ((width === 320 || width === 1366) && name !== 'landing') {
        const result = await new AxeBuilder({ page }).exclude('.site-footer').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
        expect(result.violations).toEqual([])
      }
      await page.screenshot({ path: testInfo.outputPath(`${name}-${width}.png`), fullPage: true })
      expect(await page.locator('main .panel, .landing-v2__feature-list article, .pill').evaluateAll(elements => elements.every(el => getComputedStyle(el).boxShadow === 'none' && getComputedStyle(el).backgroundImage === 'none'))).toBe(true)
    }
    expect(errors).toEqual([]); expect(external).toEqual([])
  })
}

test('JavaScript-disabled visits get an honest explanation', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto(baseURL!)
  await expect(page.getByText(/Trace Harbor needs JavaScript/)).toBeVisible()
  await context.close()
})
