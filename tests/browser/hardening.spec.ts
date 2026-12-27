import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { failure, json, mockApi, noOverflow, session } from './support'

for (const width of [320, 1366]) test(`sign-in, About and Account remain accessible at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 })
  await mockApi(page, { session: { ...session, user: null } })
  await page.goto('/signin')
  await expect(page).toHaveTitle('Sign in · Trace Harbor')
  await expect(page.getByRole('button', { name: 'Continue locally' })).toBeVisible()
  await noOverflow(page)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await page.goto('/about')
  await expect(page).toHaveTitle('About · Trace Harbor')
  await expect(page.getByRole('heading', { name: 'Built on forensic-deepdive (Apache-2.0)' })).toBeVisible()
  await expect(page.getByText(/any privacy redactions are disclosed/)).toBeVisible()
  await noOverflow(page)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await page.route('**/api/session', route => json(route, session))
  await page.goto('/account')
  await expect(page).toHaveTitle('Account · Trace Harbor')
  await noOverflow(page)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  const trigger = page.getByRole('button', { name: 'Delete account', exact: true })
  await trigger.focus(); await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
})

test('account deletion retries explicitly and removes cached private results after success', async ({ page }) => {
  await mockApi(page)
  let attempts = 0
  await page.route('**/api/account', route => { attempts++; return json(route, attempts === 1 ? failure : { ok: true }, attempts === 1 ? 503 : 200) })
  await page.route('**/api/session', route => json(route, { ...session, user: attempts > 1 ? null : session.user }))
  await page.goto('/repo/fixture-repo/overview')
  await expect(page.getByRole('heading', { name: 'How sure is the graph?' })).toBeVisible()
  await page.getByRole('link', { name: /Account:/ }).click()
  await page.getByRole('button', { name: 'Delete account', exact: true }).click()
  await page.getByRole('button', { name: 'Delete permanently' }).click()
  await expect(page.getByRole('dialog')).toContainText(failure.error.message)
  await page.getByRole('button', { name: 'Delete permanently' }).click()
  await expect(page).toHaveURL(/\/signin$/)
  await page.goto('/repo/fixture-repo/overview')
  await expect(page).toHaveURL(/\/signin$/)
  await expect(page.getByRole('heading', { name: 'How sure is the graph?' })).toHaveCount(0)
})

test('stored overview performance sample and private view document titles', async ({ page }) => {
  await mockApi(page)
  const started = Date.now()
  await page.goto('/repo/fixture-repo/overview')
  await expect(page.getByRole('heading', { name: 'How sure is the graph?' })).toBeVisible()
  const visibleMs = Date.now() - started
  await test.info().attach('stored-overview-performance', { body: JSON.stringify({ visibleMs, targetMs: 2000, environment: 'local fixture response' }), contentType: 'application/json' })
  console.log(`Stored overview visible in ${visibleMs}ms (fixture, local browser)`)
  await expect(page).toHaveTitle('Repository overview · Trace Harbor')
})
