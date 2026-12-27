import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EvilAreaChart } from './recharts-area-chart'
import { EvilBarChart } from './recharts-bar-chart'
import type { ChartConfig } from '../ui/recharts-chart'

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 640, height: 400, top: 0, left: 0, right: 640, bottom: 400, x: 0, y: 0, toJSON() {} })
  // Recharts keeps initialDimension in DOM environments without layout observation.
  vi.stubGlobal('ResizeObserver', undefined)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const config: ChartConfig = { count: { label: 'File touches', colors: { light: ['#55db9c'] } } }

it('compiles and renders both adapted registry charts without gradients or animation', () => {
  const data = [{ day: 'Jan 1', count: 2 }, { day: 'Jan 2', count: 3 }]
  const { container } = render(<>
    <EvilAreaChart data={data} config={config}><EvilAreaChart.Area dataKey="count" /><EvilAreaChart.XAxis dataKey="day" /><EvilAreaChart.Tooltip /><EvilAreaChart.Legend /></EvilAreaChart>
    <EvilBarChart data={data} config={config}><EvilBarChart.Bar dataKey="count" /><EvilBarChart.XAxis dataKey="day" /><EvilBarChart.Tooltip /><EvilBarChart.Legend /></EvilBarChart>
  </>)
  expect(container.querySelectorAll('svg.recharts-surface')).toHaveLength(2)
  expect(container.querySelector('.recharts-area')).not.toBeNull()
  expect(container.querySelector('.recharts-bar')).not.toBeNull()
  expect(container.querySelector('linearGradient, radialGradient, animate')).toBeNull()
  expect(screen.getAllByText('File touches')).toHaveLength(2)
})

it('never draws fabricated data while loading or empty', () => {
  const { container } = render(<>
    <EvilAreaChart data={[]} config={config} isLoading><EvilAreaChart.Area dataKey="count" /></EvilAreaChart>
    <EvilBarChart data={[]} config={config}><EvilBarChart.Bar dataKey="count" /></EvilBarChart>
  </>)
  expect(screen.getByRole('status')).toHaveTextContent('Loading chart')
  expect(screen.getByText('No chart data available.')).toBeVisible()
  expect(container.querySelector('svg')).toBeNull()
})
