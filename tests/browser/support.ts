import { expect, type Page, type Route } from '@playwright/test'
import type { AccountSummary, Job, Session, Summary } from '../../packages/contracts/src/generated'
import savedSummary from '../../fixtures/web/summary.json'

export const summary: Summary = savedSummary as Summary
export const accountSummary: AccountSummary = { repositories: [], repositoryTotal: 0, analyzedRepositories: 0, commits: 0, files: 0, symbols: 0, activity: Array.from({ length: 84 }, (_, index) => ({ date: `2026-12-${String((index % 28) + 1).padStart(2, '0')}`, count: 0 })) }
export const session: Session = { user: { id: 'browser-test', login: 'Local browser test', avatarUrl: null }, localMode: true, githubConfigured: false }
export const emptyJobs = { items: [], total: 0, page: 1, pageSize: 6 }
export const failure = { error: { code: 'TEMPORARY', message: 'The API is temporarily unavailable.', hint: 'Try again shortly.' } }
export const baseJob: Job = {
  id: 'test-job', repoId: 'fixture-repo', repoName: 'octocat/Hello-World', url: 'https://github.com/octocat/Hello-World',
  state: 'queued', startedAt: null, finishedAt: null, elapsedSeconds: 0, error: null,
  steps: [
    { key: 'clone', label: 'Clone public repository', state: 'pending' },
    { key: 'extract', label: 'Run repo-clone extraction', state: 'pending' },
    { key: 'export', label: 'Export and store results', state: 'pending' },
  ],
}
export function runningJob(): Job {
  return { ...baseJob, state: 'running', elapsedSeconds: 125, startedAt: '2026-12-27T12:00:00Z', steps: baseJob.steps.map((step, i) => ({ ...step, state: i === 0 ? 'done' : i === 1 ? 'active' : 'pending' })) }
}
export function completedJob(): Job {
  return { ...runningJob(), state: 'completed', elapsedSeconds: 130, finishedAt: '2026-12-27T12:02:10Z', steps: baseJob.steps.map(step => ({ ...step, state: 'done' })) }
}
export async function json(route: Route, body: unknown, status = 200) { await route.fulfill({ status, json: body }) }

/** Only the API is stubbed. Components, router, query cache, fonts and animations are real. */
export async function mockApi(page: Page, options: { session?: Session; summary?: Summary } = {}) {
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/session') return json(route, options.session ?? session)
    if (path === '/api/jobs/recent') return json(route, emptyJobs)
    if (path === '/api/account/summary') return json(route, accountSummary)
    if (path === '/api/demo') return json(route, { repoId: 'fixture-repo' })
    if (path.endsWith('/summary')) return json(route, options.summary ?? summary)
    if (path.startsWith('/api/job/')) return json(route, baseJob)
    if (path === '/api/analyze' || path.endsWith('/reanalyze')) return json(route, { repoId: 'fixture-repo', jobId: 'test-job' }, 202)
    // No unhandled test request may fall through to the developer's local API.
    return json(route, { error: { code: 'TEST_UNHANDLED', message: `Unhandled test endpoint: ${path}`, hint: '' } }, 500)
  })
}
export async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  // overflow:hidden must not mask a clipped headline.
  if (await page.locator('.hero-title, .landing-v2__title').count()) {
    expect(await page.locator('.hero-title, .landing-v2__title').first().evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  }
}
