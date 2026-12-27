import { Link } from 'react-router'
import { ArrowUpRight, FileCode2, GitCommitHorizontal, Languages, Network } from 'lucide-react'
import { ConfidenceChips, ConfidenceMixBar } from '@/components/confidence'
import { useRepo } from '@/components/layout/state'
import { AnimatedNumber, ConfidenceLegend, EmptyState, PageHeading } from '@/components/layout/Shared'

export function Overview() {
  const { repo, stats, confidence, topHotpaths, warnings } = useRepo()
  const cards = [
    { title: 'Source files', value: stats.supportedSourceFiles, caption: `${stats.unsupportedFiles} inventory files outside the source graph`, Icon: FileCode2 },
    { title: 'Definitions', value: stats.sourceDefinitions, caption: `${stats.graphSymbolNodes} graph symbols including synthetic scopes`, Icon: Network },
    { title: 'Graph commits', value: stats.commits, caption: 'Commits represented in this snapshot', Icon: GitCommitHorizontal },
    { title: 'Languages', value: stats.languages.length, caption: stats.languages.map(item => item.name).join(' · ') || 'No languages represented in the source graph', Icon: Languages },
  ]
  return <div className="overview-dashboard">
    <PageHeading eyebrow="THE BIG PICTURE" title="A place to get oriented." />
    {warnings.length > 0 && <details className="coverage-notes"><summary>Analysis coverage · {warnings.length} limitations to review</summary><ul>{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}
    <section className="panel confidence-hero" aria-labelledby="confidence-title">
      <div className="section-heading"><h2 id="confidence-title">How sure is the graph?</h2><span className="small-copy">All stored relationships</span></div>
      <ConfidenceMixBar counts={confidence} />
      <details className="confidence-guide"><summary>What the confidence tiers mean</summary><ConfidenceLegend /></details>
    </section>
    <div className="stats-grid">{cards.map(({ title, value, caption, Icon }) => <section className="stat-card" key={title} aria-label={title}>
      <div className="split"><h2>{title}</h2><Icon size={21} aria-hidden="true" /></div>
      <p className="stat-value"><AnimatedNumber value={value} /></p><p className="stat-caption">{caption}</p>
    </section>)}</div>
    <section className="panel"><div className="section-heading"><div><p className="eyebrow">FOLLOW THE BUSY CONNECTIONS</p><h2>Top hotpaths</h2></div><Link className="pill-link small" to={`/repo/${repo.id}/hotpaths`}>All hotpaths <ArrowUpRight size={15} aria-hidden="true" /></Link></div>
      {topHotpaths.length ? <ul className="overview-hotpaths">{topHotpaths.map((row, index) => <li key={row.id}><span className="rank">{String(index + 1).padStart(2, '0')}</span><div className="hotpath-name"><Link to={`/repo/${repo.id}/hotpaths?selected=${encodeURIComponent(row.id)}`}><code>{row.name}</code></Link><small>{row.path}</small></div><span className="caller-count">{row.callers} distinct {row.callers === 1 ? 'caller' : 'callers'}</span><ConfidenceChips counts={row.confidence} /></li>)}</ul> : <EmptyState title="No hotpaths found." description="No incoming calls were found in the supported source files." />}
    </section>
    <div className="overview-links"><Link to={`/repo/${repo.id}/map`} className="feature-sky"><span>SEE THE CONNECTIONS</span><h2>Open the map <ArrowUpRight aria-hidden="true" /></h2></Link><Link to={`/repo/${repo.id}/brief`} className="feature-lavender"><span>TAKE THE CONTEXT WITH YOU</span><h2>Read the AI brief <ArrowUpRight aria-hidden="true" /></h2></Link></div>
  </div>
}
