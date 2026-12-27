import { confidenceTags, type ConfidenceCounts } from '@trace-harbor/contracts'

export const confidenceDescriptions = {
  EXTRACTED: 'Found directly in the code or git history.',
  INFERRED: 'Worked out by a reliable rule.',
  AMBIGUOUS: 'More than one possibility, all shown.',
} as const

/** No rounding: tiny ambiguous shares must never disappear. Invalid data is not zero. */
export function confidenceSummary(counts: ConfidenceCounts) {
  for (const tag of confidenceTags) {
    if (!Number.isSafeInteger(counts[tag]) || counts[tag] < 0) {
      throw new RangeError(`${tag} must be a non-negative safe integer`)
    }
  }
  const total = confidenceTags.reduce((sum, tag) => sum + counts[tag], 0)
  if (!Number.isSafeInteger(total)) throw new RangeError('Confidence total is too large')
  const items = confidenceTags.map(tag => ({
    tag, count: counts[tag], percent: total === 0 ? 0 : counts[tag] / total * 100,
  }))
  const text = total === 0 ? 'No relationships were found.' : items.map(
    item => `${formatPercent(item.percent)} percent ${item.tag.toLowerCase()} (${item.count})`,
  ).join(', ')
  return { total, items, text }
}

export function formatPercent(percent: number) {
  return percent > 0 && percent < 0.01 ? 'less than 0.01' : String(Number(percent.toFixed(2)))
}
