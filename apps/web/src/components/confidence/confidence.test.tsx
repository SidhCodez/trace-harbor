import { readFileSync } from 'node:fs'
import { render, screen, cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ConfidenceCounts, HealthResponse } from '@trace-harbor/contracts'
import { ConfidenceBadge, ConfidenceChips, ConfidenceMixBar } from './index'
import { confidenceSummary } from './confidence'

afterEach(cleanup)
const counts = { EXTRACTED: 78, INFERRED: 20, AMBIGUOUS: 2 }

describe('confidence presentation', () => {
  it('uses one percentage calculation without changing counts', () => {
    expect(confidenceSummary(counts).items.map(i => i.percent)).toEqual([78, 20, 2])
    expect(counts).toEqual({ EXTRACTED: 78, INFERRED: 20, AMBIGUOUS: 2 })
  })
  it.each(['EXTRACTED', 'INFERRED', 'AMBIGUOUS'] as const)('labels and patterns %s', tag => {
    const { container } = render(<ConfidenceBadge tag={tag} />)
    expect(screen.getByText(tag)).toBeVisible()
    expect(container.querySelector(`[data-confidence="${tag}"] svg`)).toHaveAttribute('aria-hidden', 'true')
    expect(container.querySelector('.confidence-pattern')).not.toBeNull()
  })
  it('shows all zero counts with an honest empty message', () => {
    render(<ConfidenceMixBar counts={{ EXTRACTED: 0, INFERRED: 0, AMBIGUOUS: 0 }} />)
    expect(screen.getByText('No relationships were found.')).toBeVisible()
    for (const tag of ['EXTRACTED', 'INFERRED', 'AMBIGUOUS']) expect(screen.getByText(`0 ${tag}`)).toBeVisible()
    expect(screen.queryByRole('img')).toBeNull()
  })
  it('exposes the bar distribution as text and retains tiny ambiguity', () => {
    render(<ConfidenceMixBar counts={{ EXTRACTED: 100000, INFERRED: 0, AMBIGUOUS: 1 }} />)
    expect(screen.getByRole('img')).toHaveAccessibleName(/less than 0.01 percent ambiguous \(1\)/)
    expect(screen.getByText('1 AMBIGUOUS')).toBeVisible()
  })
  it.each([-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])('rejects invalid count %s', value => {
    expect(() => confidenceSummary({ ...counts, EXTRACTED: value })).toThrow(RangeError)
  })
  it('rejects overflow of the total', () => {
    expect(() => confidenceSummary({ ...counts, EXTRACTED: Number.MAX_SAFE_INTEGER })).toThrow(RangeError)
  })
  it('renders saved engine edge counts offline', () => {
    const fixture = JSON.parse(readFileSync('../../fixtures/tiny/structured/edges.json', 'utf8'))
    const realCounts: Record<keyof ConfidenceCounts, number> = { EXTRACTED: 0, INFERRED: 0, AMBIGUOUS: 0 }
    for (const row of fixture.rows) realCounts[row[2].confidence as keyof ConfidenceCounts]++
    expect(realCounts).toEqual({ EXTRACTED: 16, INFERRED: 1, AMBIGUOUS: 0 })
    render(<ConfidenceChips counts={realCounts} />)
    expect(screen.getByText('16 EXTRACTED')).toBeVisible()
    expect(screen.getByText('1 INFERRED')).toBeVisible()
    expect(screen.getByText('0 AMBIGUOUS')).toBeVisible()
  })
  it('keeps the health type aligned with the shared schema', () => {
    const schema = JSON.parse(readFileSync('../../packages/contracts/health.schema.json', 'utf8'))
    const response: HealthResponse = { status: 'ok' }
    expect(Object.keys(response)).toEqual(schema.required)
    expect(response.status).toBe(schema.properties.status.const)
  })
})
