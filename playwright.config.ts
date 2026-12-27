import { defineConfig } from '@playwright/test'

const preview = process.env.TEST_BUILD === 'production'
const baseURL = process.env.TEST_BASE_URL || `http://127.0.0.1:${preview ? 4173 : 5173}`

export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  outputDir: '.local/browser-results',
  reporter: [['list'], ['html', { outputFolder: '.local/browser-report', open: 'never' }]],
  use: {
    baseURL,
    viewport: { width: 1366, height: 768 },
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
  },
  webServer: {
    command: preview ? 'npm run preview -w @trace-harbor/web -- --host 127.0.0.1 --port 4173 --strictPort' : 'npm run dev',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
})
