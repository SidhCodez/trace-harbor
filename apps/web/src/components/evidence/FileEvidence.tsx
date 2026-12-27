import { Link, useSearchParams } from 'react-router'
import type { FileDetail } from '@trace-harbor/contracts'
import { ConfidenceBadge } from '@/components/confidence'
import { useRepo } from '@/components/layout/state'
import { historyScope, missingHistory } from '@/components/layout/format'
import { CommitList, EmptyState, Ownership, Pagination, Relationships } from '@/components/layout/Shared'
import { pageWindow, queryPage } from '@/lib/pagination'

export function FileEvidence({ data }: { data: FileDetail }) {
  const { repo } = useRepo()
  const [params, setParams] = useSearchParams()
  const changePage = (key: string, page: number) => setParams(previous => { const next = new URLSearchParams(previous); next.set(key, String(page)); return next }, { replace: true })
  const symbols = pageWindow(data.symbols, queryPage(params.get('symbolsPage')), 40)
  const imports = pageWindow(data.imports, queryPage(params.get('importsPage')), 40)
  const dependents = pageWindow(data.dependents, queryPage(params.get('dependentsPage')), 40)
  const neighbors = pageWindow(data.history.coChanges, queryPage(params.get('neighborsPage')))
  const commits = pageWindow(data.history.commits, queryPage(params.get('commitsPage')))
  const authors = pageWindow(data.history.authors, queryPage(params.get('authorsPage')))
  return <div className="file-detail">
    <section className="panel file-title"><p className="eyebrow">FILE CONTEXT</p><h2><code>{data.path}</code></h2><span className="language-pill">{data.language || 'Language unavailable'}</span>{!data.supported && <p className="notice">No File node was exported for this path. It may be unsupported, ignored, or outside parser coverage.</p>}</section>
    <section className="panel" aria-label="Defined symbols"><div className="section-heading"><h3>Defined symbols</h3><span className="small-copy">{data.symbols.length} graph symbols, including any synthetic scopes</span></div>
      {symbols.total ? <><ul className="symbol-list">{symbols.items.map(symbol => {
        const definitions = data.definitions?.filter(edge => edge.nodeId === symbol.id) || []
        return <li key={symbol.id}><div><Link to={`/repo/${repo.id}/map?node=${encodeURIComponent(symbol.id)}`}><code>{symbol.name}</code></Link><p className="small-copy">{symbol.symbolKind || symbol.kind} · {symbol.lineStart && symbol.lineStart > 0 ? `Line ${symbol.lineStart}${symbol.lineEnd && symbol.lineEnd > symbol.lineStart ? `–${symbol.lineEnd}` : ''}` : 'Source location unavailable'}</p></div><div className="definition-tags">{definitions.length ? definitions.map((edge, index) => <ConfidenceBadge key={index} tag={edge.confidence} />) : <span className="small-copy">Definition confidence unavailable</span>}</div></li>
      })}</ul>{symbols.total > symbols.pageSize && <Pagination {...symbols} change={page => changePage('symbolsPage', page)} />}</> : <p className="muted">{data.supported ? 'No defined symbols were exported for this file.' : 'Symbols are unavailable because this path has no exported File node.'}</p>}
    </section>
    <div className="two-column file-relationships">
      <section className="panel" aria-label="Outgoing relationships"><h3>Uses</h3><p className="small-copy">Exported imports, calls and other outgoing cross-file relationships.</p><Relationships key={imports.page} items={imports.items} empty="No outgoing relationships were exported for this file." />{imports.total > imports.pageSize && <Pagination {...imports} change={page => changePage('importsPage', page)} />}</section>
      <section className="panel" aria-label="Incoming relationships"><h3>Used by</h3><p className="small-copy">Exported incoming cross-file relationships.</p><Relationships key={dependents.page} items={dependents.items} empty="No incoming relationships were exported for this file." />{dependents.total > dependents.pageSize && <Pagination {...dependents} change={page => changePage('dependentsPage', page)} />}</section>
    </div>
    <section className="panel" aria-label="File history"><h3>File history</h3><p className="small-copy">{historyScope(repo)}. {repo.historyLimitKind === 'clone_depth' && 'Clone depth does not specify an exact commit count.'}</p>
      {!data.history.available ? <EmptyState title={missingHistory(data.history.unavailableReason)} /> : <>
        <p className="small-copy">{data.history.totalCommits} commits touching this file in the analyzed window. Aggregates are engine-reported; no confidence tag was supplied.</p>
        <div className="file-history-stats"><div><span>File-scoped bus factor</span><strong>{data.history.busFactor === null ? 'Unavailable' : data.history.busFactor}</strong><p>As reported by the engine for this file.</p></div></div>
        <section aria-label="File ownership"><h4>Ownership in this history window</h4><Ownership authors={authors.items} />{authors.total > authors.pageSize && <Pagination {...authors} change={page => changePage('authorsPage', page)} />}</section>
        <section aria-label="Recent file commits"><h4>Recent file commits</h4><p className="small-copy">{commits.total} stored recent commits.{data.history.recentCommitsTruncated ? ' The stored list is limited.' : data.history.recentCommitsTruncated === undefined ? ' Recent-list completeness is unknown.' : ''}</p><CommitList commits={commits.items} />{commits.total > commits.pageSize && <Pagination {...commits} change={page => changePage('commitsPage', page)} />}</section>
      </>}
    </section>
    <section className="panel" aria-label="Co-change neighbors"><h3>Co-change neighbors</h3><p className="small-copy">These relationships come from the stored graph, independently of per-file history export.</p>{neighbors.total ? <><ul className="relationship-list">{neighbors.items.map(item => <li key={item.path}><div><Link to={`/repo/${repo.id}/explorer?path=${encodeURIComponent(item.path)}`}><code>{item.path}</code></Link><small>{item.sharedCommits} shared commits</small></div><ConfidenceBadge tag={item.confidence} /></li>)}</ul>{neighbors.total > neighbors.pageSize && <Pagination {...neighbors} change={page => changePage('neighborsPage', page)} />}</> : <p className="muted">No co-change neighbors were exported.</p>}</section>
  </div>
}
