import { useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import type { Hotpaths as HotpathsResponse, HotpathDetail } from '@trace-harbor/contracts'
import { api } from '@/lib/api'
import { queryPage } from '@/lib/pagination'
import { ConfidenceChips } from '@/components/confidence'
import { useRepo, useMotion } from '@/components/layout/state'
import { historyScope, missingHistory } from '@/components/layout/format'
import { CommitList, Drawer, EmptyState, ErrorState, Loading, PageHeading, Pagination, Relationships } from '@/components/layout/Shared'

const sorts = ['callers', 'EXTRACTED', 'INFERRED', 'AMBIGUOUS']
export default function Hotpaths() {
  const { repo, stats } = useRepo()
  const [params, setParams] = useSearchParams()
  const page = queryPage(params.get('page'))
  const sort = sorts.includes(params.get('sort') || '') ? params.get('sort')! : 'callers'
  const language = params.get('language') || ''
  const selected = params.get('selected') || ''
  const callersPage = queryPage(params.get('callersPage'))
  const calleesPage = queryPage(params.get('calleesPage'))
  const commitsPage = queryPage(params.get('commitsPage'))
  const scope = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const sortControl = useRef<HTMLSelectElement>(null)
  const { reduced } = useMotion()
  const version = `${repo.analyzedCommit}:${repo.analyzedAt}`
  const update = (changes: Record<string, string>) => setParams(previous => {
    const next = new URLSearchParams(previous)
    for (const [key, value] of Object.entries(changes)) { if (value) next.set(key, value); else next.delete(key) }
    return next
  }, { replace: true })
  const select = (id: string) => update({ selected: id, callersPage: '', calleesPage: '', commitsPage: '' })
  const query = useQuery({ queryKey: ['repo', repo.id, 'hotpaths', version, page, sort, language], queryFn: ({ signal }) => api<HotpathsResponse>(`/repo/${encodeURIComponent(repo.id)}/hotpaths?page=${page}&pageSize=25&sort=${sort}&language=${encodeURIComponent(language)}`, { signal }), staleTime: 60_000, retry: false })
  const detail = useQuery({ queryKey: ['repo', repo.id, 'hotpath', version, selected, callersPage, calleesPage, commitsPage], queryFn: ({ signal }) => api<HotpathDetail>(`/repo/${encodeURIComponent(repo.id)}/hotpaths/${encodeURIComponent(selected)}?callersPage=${callersPage}&calleesPage=${calleesPage}&commitsPage=${commitsPage}&pageSize=20`, { signal }), enabled: Boolean(selected), staleTime: 60_000, retry: false })
  useGSAP(() => {
    if (!reduced && query.data) gsap.from('.hotpath-table tbody tr', { y: 8, duration: 0.25, stagger: 0.015, ease: 'power2.out' })
  }, { scope, dependencies: [query.data, reduced], revertOnUpdate: true })
  return <div ref={scope} className="hotpaths-page">
    <PageHeading eyebrow="WHERE THE CALLS CONVERGE" title="Hotpaths" description="Symbols ranked by distinct callers. Confidence counts describe their incoming CALLS relationships." />
    <div className="table-toolbar">
      <label><span>Sort by</span><select ref={sortControl} value={sort} onChange={event => update({ sort: event.target.value, page: '' })}><option value="callers">Distinct callers</option><option value="EXTRACTED">Extracted count</option><option value="INFERRED">Inferred count</option><option value="AMBIGUOUS">Ambiguous count</option></select></label>
      <label><span>Language</span><select value={language} onChange={event => update({ language: event.target.value, page: '' })}><option value="">All languages</option>{language && !stats.languages.some(item => item.name === language) && <option value={language}>{language}</option>}{stats.languages.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}</select></label>
      {language && <button className="text-action" onClick={() => update({ language: '', page: '' })}>Clear language filter</button>}
    </div>
    {query.isPending ? <Loading label="Loading hotpaths" /> : query.isError ? <ErrorState error={query.error} retry={() => query.refetch()} /> : !query.data.items.length ? <EmptyState title="No hotpaths found." description={language ? 'Try another language or clear the filter.' : 'No incoming calls were exported for this analysis.'} /> : <section className="table-panel" aria-label="Hotpath symbols">
      <div className="table-scroll"><table className="hotpath-table"><caption className="sr-only">Symbols ranked by the selected metric; incoming-call confidence counts are relationships, not distinct callers.</caption><thead><tr><th scope="col">Symbol / file</th><th scope="col">Distinct callers</th><th scope="col">Incoming calls by confidence</th><th scope="col">Language</th></tr></thead><tbody>{query.data.items.map(row => <tr key={row.id}>
        <th scope="row"><button className="table-link" aria-haspopup="dialog" onClick={event => { trigger.current = event.currentTarget; select(row.id) }}><code>{row.name}</code></button><small>{row.path}</small></th><td><span className="callers-number">{row.callers}</span></td><td><ConfidenceChips counts={row.confidence} /></td><td><span className="language-pill">{row.language || 'Unknown'}</span></td>
      </tr>)}</tbody></table></div><Pagination {...query.data} change={value => update({ page: String(value) })} />
    </section>}
    <Drawer title={detail.data?.symbol.name || 'Hotpath details'} description={detail.data?.symbol.path || 'Stored callers, callees, and file history for this symbol.'} open={Boolean(selected)} close={() => select('')} returnFocus={() => {
      const element = trigger.current
      if (element?.isConnected && element.getClientRects().length) element.focus({ preventScroll: true })
      else sortControl.current?.focus({ preventScroll: true })
    }}>
      {detail.isPending ? <Loading label="Loading symbol" /> : detail.isError ? <ErrorState error={detail.error} retry={() => detail.refetch()} /> : <>
        <p className="small-copy">Incoming CALLS relationships, across every page.</p><ConfidenceChips counts={detail.data.symbol.confidence} />
        <section className="node-relations" aria-label="Callers"><h3>Callers</h3><Relationships items={detail.data.callers} empty="No caller relationships were exported." />{detail.data.callersTotal > detail.data.pageSize && <Pagination page={detail.data.callersPage} total={detail.data.callersTotal} pageSize={detail.data.pageSize} change={value => update({ callersPage: String(value) })} />}</section>
        <section className="node-relations" aria-label="Callees"><h3>Callees</h3><Relationships items={detail.data.callees} empty="No callee relationships were exported." />{detail.data.calleesTotal > detail.data.pageSize && <Pagination page={detail.data.calleesPage} total={detail.data.calleesTotal} pageSize={detail.data.pageSize} change={value => update({ calleesPage: String(value) })} />}</section>
        <section className="node-relations" aria-label="File commits"><h3>Recent file commits</h3><p className="small-copy">{historyScope(repo)}. These commits touch the containing file; they are not symbol-level history.</p>
          {!detail.data.historyAvailable ? <EmptyState title={missingHistory(detail.data.historyUnavailableReason)} /> : <><p className="small-copy">{detail.data.commitsTotal} stored recent commits · {detail.data.historyTotalCommits} total file touches in the analyzed window.{detail.data.recentCommitsTruncated === true ? ' The stored recent list is limited.' : detail.data.recentCommitsTruncated === null ? ' Recent-list completeness is unknown.' : ''}</p><CommitList commits={detail.data.commits} />{detail.data.commitsTotal > detail.data.pageSize && <Pagination page={detail.data.commitsPage} total={detail.data.commitsTotal} pageSize={detail.data.pageSize} change={value => update({ commitsPage: String(value) })} />}</>}
        </section>
        <Link className="pill-link" to={`/repo/${repo.id}/explorer?path=${encodeURIComponent(detail.data.symbol.path)}`}>Explore this file</Link>
      </>}
    </Drawer>
  </div>
}
