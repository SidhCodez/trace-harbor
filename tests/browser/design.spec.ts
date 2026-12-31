import { expect, test, type Page } from '@playwright/test'
import { mockApi } from './support'

declare global { interface Window { particleAgentPaints: number } }
const paints = (page: Page) => page.evaluate(() => window.particleAgentPaints)

// Paths verified in Chromium before authoring: footer toggles motion, About unmounts the hero.
// Instrument draw calls to detect unwanted work even when the resulting pixels look unchanged.
async function observePaints(page: Page) {
  await page.addInitScript(() => {
    const target = window
    target.particleAgentPaints = 0
    const stroke = CanvasRenderingContext2D.prototype.stroke
    CanvasRenderingContext2D.prototype.stroke = function (path?: Path2D) {
      target.particleAgentPaints++
      return Reflect.apply(stroke, this, path ? [path] : [])
    }
  })
}
async function expectNoPaint(page: Page) {
  const before = await paints(page)
  // A negative observation window longer than six 30fps rendering intervals.
  await page.waitForTimeout(250)
  expect(await paints(page)).toBe(before)
}

test('particle agent pauses outside the view, on blur and while hidden; navigation releases it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.addInitScript(() => localStorage.removeItem('trace-reduce-motion'))
  await observePaints(page); await mockApi(page); await page.goto('/'); await page.bringToFront()
  const canvas = page.locator('.landing-v2__agent-stage canvas')
  await expect(canvas).toHaveAttribute('data-motion', 'running')
  const firstImage = await canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL())
  await expect.poll(() => canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL())).not.toBe(firstImage)
  const firstFrame = await paints(page)
  await expect.poll(() => paints(page)).toBeGreaterThan(firstFrame)
  await page.locator('.site-footer').scrollIntoViewIfNeeded()
  await expect(canvas).toHaveAttribute('data-motion', 'paused'); await expectNoPaint(page)
  await canvas.scrollIntoViewIfNeeded()
  await expect(canvas).toHaveAttribute('data-motion', 'running')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await expect(canvas).toHaveAttribute('data-motion', 'paused'); await expectNoPaint(page)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(canvas).toHaveAttribute('data-motion', 'running')
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')) })
  await expect(canvas).toHaveAttribute('data-motion', 'paused'); await expectNoPaint(page)
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: false }); document.dispatchEvent(new Event('visibilitychange')) })
  await expect(canvas).toHaveAttribute('data-motion', 'running')
  await page.getByRole('contentinfo').getByRole('link', { name: /Built on repo-clone/ }).click()
  await expect(page).toHaveURL(/\/about$/); await expect(canvas).toHaveCount(0)
  await expectNoPaint(page)
})

test('system and app reduced motion leave the particle agent static', async ({ page }) => {
  await observePaints(page); await mockApi(page); await page.goto('/')
  const canvas = page.locator('.landing-v2__agent-stage canvas')
  await expect(canvas).toHaveAttribute('data-ready', 'true')
  await expect(canvas).toHaveAttribute('data-motion', 'static')
  await page.evaluate(() => document.fonts.ready)
  await expectNoPaint(page)
  await page.emulateMedia({ reducedMotion: 'no-preference' }); await page.bringToFront()
  await expect(canvas).toHaveAttribute('data-motion', 'running')
  await page.getByRole('button', { name: 'Reduce motion: off' }).click()
  await canvas.scrollIntoViewIfNeeded()
  await expect(canvas).toHaveAttribute('data-motion', 'static'); await expectNoPaint(page)
  await page.reload()
  await expect(canvas).toHaveAttribute('data-motion', 'static')
  await expect(page.getByRole('button', { name: 'Reduce motion: on', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('a local image preserves the hero when Canvas 2D is unavailable', async ({ page }) => {
  await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null })
  await mockApi(page); await page.goto('/')
  const image = page.locator('.particle-agent__fallback')
  await expect(image).toBeVisible()
  await expect.poll(() => image.evaluate(element => (element as HTMLImageElement).complete && (element as HTMLImageElement).naturalWidth > 0)).toBe(true)
  await expect(image).toHaveAttribute('src', '/constellation.webp')
  await expect(page.locator('.landing-v2__form').getByRole('button', { name: 'Analyze repository', exact: true })).toBeEnabled()
  await page.getByRole('textbox', { name: 'Public GitHub repository URL' }).fill('invalid')
  await page.getByRole('button', { name: 'Analyze repository', exact: true }).last().click()
  await expect(page.getByRole('alert')).toContainText('Enter a public GitHub repository URL')
})
