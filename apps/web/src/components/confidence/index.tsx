import { Circle, Diamond, Triangle } from 'lucide-react'
import type { ConfidenceCounts, ConfidenceTag } from '@trace-harbor/contracts'
import { Badge } from '@/components/ui/badge'
import { confidenceDescriptions, confidenceSummary, formatPercent } from './confidence'

const icons = { EXTRACTED: Circle, INFERRED: Diamond, AMBIGUOUS: Triangle }

export function ConfidenceBadge({ tag, counts }: { tag: ConfidenceTag; counts?: ConfidenceCounts }) {
  const Icon = icons[tag]
  const item = counts ? confidenceSummary(counts).items.find(item => item.tag === tag) : undefined
  return (
    <Badge variant="outline" className="confidence-badge" data-confidence={tag}
      title={`${confidenceDescriptions[tag]}${item ? ` ${formatPercent(item.percent)} percent.` : ''}`}>
      <Icon aria-hidden="true" />
      <span>{item ? `${item.count} ` : ''}{tag}</span>
      <span className="confidence-pattern" aria-hidden="true" />
    </Badge>
  )
}

export function ConfidenceChips({ counts }: { counts: ConfidenceCounts }) {
  const { items } = confidenceSummary(counts)
  return <ul className="confidence-chips" aria-label="Relationship counts by confidence">
    {items.map(({ tag }) => <li key={tag}><ConfidenceBadge tag={tag} counts={counts} /></li>)}
  </ul>
}

export function ConfidenceMixBar({ counts }: { counts: ConfidenceCounts }) {
  const { total, items, text } = confidenceSummary(counts)
  return <figure className="confidence-mix">
    {total > 0 && <div role="img" aria-label={text} className="confidence-track">
      {items.filter(item => item.count > 0).map(({ tag, count, percent }) => (
        <span key={tag} data-confidence={tag} className="confidence-segment"
          style={{ width: `${percent}%` }} aria-hidden="true"
          title={`${tag}: ${count} (${formatPercent(percent)} percent)`}>
          <span className="confidence-pattern" />
        </span>
      ))}
    </div>}
    <figcaption>{text}</figcaption>
    <ConfidenceChips counts={counts} />
  </figure>
}
