import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import type { Archaeology as ArchaeologyResponse } from '@trace-harbor/contracts'
import { api } from '@/lib/api'
import { pageWindow, queryPage } from '@/lib/pagination'
import { ConfidenceBadge } from '@/components/confidence'
import { EvilBarChart } from '@/components/evilcharts/charts/recharts-bar-chart'
import { useRepo } from '@/components/layout/state'
import { historyScope } from '@/components/layout/format'
import { CommitList, EmptyState, ErrorState, Loading, Ownership, PageHeading, Pagination } from '@/components/layout/Shared'

const chartConfig = { commits: { label: 'Commits touching the file', colors: { light: ['#8052ff'] as [string] } } }
export default function Archaeology() {
  const { repo } = useRepo()
  const [params, setParams] = useSearchParams()
  const changePage = (key: string, page: number) => setParams(previous => { const next = new URLSearchParams(previous); next.set(key, String(page)); return next }, { replace: true })
  const query = useQuery({ queryKey: ['repo', repo.id, 'archaeology', repo.analyzedCommit, repo.analyzedAt], queryFn: ({ signal }) => api<ArchaeologyResponse>(`/repo/${encodeURIComponent(repo.id)}/archaeology`, { signal }), staleTime: 60_000, retry: false })
  if (query.isPending) return <Loading label="Loading repository history" />
  if (query.isError) return <ErrorState error={query.error} retry={() => query.refetch()} />
  const history = query.data
  const coverage = history.fileHistoryCoverage
  const pairs = pageWindow(history.coChanges, queryPage(params.get('pairsPage')))
  const commits = pageWindow(history.commits, queryPage(params.get('commitsPage')))
  const authors = pageWindow(history.authors, queryPage(params.get('authorsPage')))
  const chart = history.churn.slice(0, 10).map((item, index) => ({ ...item, label: `#${index + 1}` }))
  return <div className="archaeology-page">
    <PageHeading eyebrow="EVERY SYSTEM HAS A PAST" title="Archaeology" description="Follow the files, people, and commits behind the current code." />
    <p className="notice">{historyScope(repo)}. {repo.historyLimitKind === 'clone_depth' && 'Clone depth is a clone setting, not an exact count of analyzed commits.'} File-touch totals count commits, not changed lines.</p>
    <p className="notice">{coverage ? `History queried for ${coverage.queriedFiles} of ${coverage.graphFiles} graph files; ${coverage.availableFiles} have file-touch history.` : 'File-history coverage metadata is unavailable for this older analysis.'}</p>
    {history.warnings.map((warning, index) => <p className="notice" key={index}>{warning}</p>)}
    {!history.available ? <EmptyState title="Git history was not available for this repository." /> : <>
      <div className="two-column history-columns">
        <section className="panel" aria-label="File-touch totals"><h2>Most touched files</h2><p className="small-copy">Top {chart.length} of {history.churn.length} covered files by engine-reported touches. No confidence tag was supplied for these totals.</p>
          {chart.length ? <><figure aria-label="Ranked file-touch chart. Exact file paths and counts are available in the chart data table below."><EvilBarChart data={chart} config={chartConfig} className="history-chart"><EvilBarChart.Grid /><EvilBarChart.XAxis dataKey="label" /><EvilBarChart.YAxis allowDecimals={false} /><EvilBarChart.Tooltip /><EvilBarChart.Bar dataKey="commits" /></EvilBarChart></figure>
            <details className="chart-data"><summary>Read chart data ({chart.length} {chart.length === 1 ? 'file' : 'files'})</summary><div className="table-scroll"><table><caption>Commits touching each covered file in the analyzed window</caption><thead><tr><th scope="col">Rank</th><th scope="col">File</th><th scope="col">Commits</th></tr></thead><tbody>{chart.map(item => <tr key={item.path}><td>{item.label}</td><td><Link to={`/repo/${repo.id}/explorer?path=${encodeURIComponent(item.path)}`}><code>{item.path}</code></Link></td><td>{item.commits}</td></tr>)}</tbody></table></div></details>
          </> : <EmptyState title="No file-touch totals were exported." description="This does not imply that the repository has no history." />}
        </section>
        <section className="panel"><p className="eyebrow">WHO TOOK PART</p><h2>Repository authors</h2><Ownership authors={authors.items} />{authors.total > authors.pageSize && <Pagination {...authors} change={page => changePage('authorsPage', page)} />}{!history.authors.length && <p>Open a file to see its engine-reported ownership shares and file-scoped bus factor when available.</p>}<Link className="pill-link" to={`/repo/${repo.id}/explorer`}>Explore file ownership</Link></section>
      </div>
      <section className="panel" aria-label="Co-change pairs"><div className="section-heading"><div><p className="eyebrow">CHANGES THAT TRAVEL TOGETHER</p><h2>Co-change pairs</h2></div><span className="small-copy">Shared commits in the analyzed window</span></div>
        {pairs.total ? <><ul className="cochange-list">{pairs.items.map((pair, index) => <li key={`${pair.source}-${pair.target}-${index}`}><div><Link to={`/repo/${repo.id}/explorer?path=${encodeURIComponent(pair.source)}`}><code>{pair.source}</code></Link><span aria-label="and">↔</span><Link to={`/repo/${repo.id}/explorer?path=${encodeURIComponent(pair.target)}`}><code>{pair.target}</code></Link></div><span>{pair.sharedCommits} shared commits</span><ConfidenceBadge tag={pair.confidence} /></li>)}</ul>{pairs.total > pairs.pageSize && <Pagination {...pairs} change={page => changePage('pairsPage', page)} />}</> : <EmptyState title="No co-change pairs were exported." />}
      </section>
      <section className="panel" aria-label="Recent commits"><h2>Recent commits</h2><p className="small-copy">{history.commits.length} stored recent commits · {history.commitTotal === undefined ? 'Graph commit total unavailable' : `${history.commitTotal} commits in the graph`}.{history.commitsTruncated ? ' The stored recent list is limited.' : history.commitsTruncated === undefined ? ' Recent-list completeness is unknown.' : ''}</p><CommitList commits={commits.items} />{commits.total > commits.pageSize && <Pagination {...commits} change={page => changePage('commitsPage', page)} />}</section>
    </>}
  </div>
}
