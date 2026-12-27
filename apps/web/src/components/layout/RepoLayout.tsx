import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, NavLink, Outlet, useNavigate, useParams } from 'react-router'
import { ArrowLeft, GitBranch, RefreshCw, Trash2 } from 'lucide-react'
import type { AnalyzeResponse, Summary } from '@trace-harbor/contracts'
import { api } from '@/lib/api'
import { ConfirmDelete, ErrorState, Loading } from './Shared'
import { formatDate, historyScope } from './format'

export function RepoLayout() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const client = useQueryClient()
  const deleteTrigger = useRef<HTMLButtonElement>(null)
  const [deleting, setDeleting] = useState(false)
  const summary = useQuery({ queryKey: ['repo', id, 'summary'], queryFn: ({ signal }) => api<Summary>(`/repo/${encodeURIComponent(id)}/summary`, { signal }), staleTime: 30_000, retry: false })
  const reanalyze = useMutation({ mutationFn: () => api<AnalyzeResponse>(`/repo/${encodeURIComponent(id)}/reanalyze`, { method: 'POST' }), onSuccess: data => navigate(`/jobs/${data.jobId}`) })
  const remove = useMutation({ mutationFn: () => api(`/repo/${encodeURIComponent(id)}`, { method: 'DELETE' }), onSuccess: () => {
    client.removeQueries({ queryKey: ['repo', id] })
    void client.invalidateQueries({ queryKey: ['jobs'] })
    navigate('/')
  } })
  if (summary.isPending) return <div className="page"><Loading label="Opening repository" /></div>
  if (summary.isError) return <div className="page"><ErrorState error={summary.error} retry={() => summary.refetch()} /></div>
  const { repo, stats } = summary.data
  return <div className="repo-page page">
    <Link className="back-link" to="/"><ArrowLeft size={15} aria-hidden="true" /> All repositories</Link>
    <div className="repo-header"><div><p className="eyebrow">REPOSITORY / {repo.origin === 'fixture' ? 'SAVED FIXTURE' : 'PUBLIC GITHUB'}</p><h2 className="repo-name"><span>{repo.owner} / </span>{repo.name}</h2><div className="repo-meta"><span><GitBranch size={14} aria-hidden="true" />{repo.defaultBranch || 'Branch unavailable'}</span><code title={repo.analyzedCommit}>{repo.analyzedCommit.slice(0, 7) || 'SHA unavailable'}</code><span>{stats.commits} graph commits</span>{stats.languages.map(language => <span className="language-pill" key={language.name}>{language.name}</span>)}</div></div><div className="button-row">{repo.origin === 'live' && <button className="pill" onClick={() => reanalyze.mutate()} disabled={reanalyze.isPending}><RefreshCw size={15} aria-hidden="true" />{reanalyze.isPending ? 'Starting…' : 'Re-analyze'}</button>}<button ref={deleteTrigger} className="pill icon-only" aria-label="Delete repository" onClick={() => setDeleting(true)}><Trash2 size={16} /></button></div></div>
    {reanalyze.isError && <ErrorState error={reanalyze.error} retry={() => reanalyze.mutate()} />}
    {repo.origin === 'fixture' && <p className="notice fixture-notice">Saved example · Real engine output from a tiny Python fixture. <Link to="/">Analyze a public repository</Link> to run your own.</p>}
    <div className="snapshot-note"><span>Analyzed {formatDate(repo.analyzedAt)} · Engine {repo.engineVersion}</span><span>{historyScope(repo)}</span></div>
    <nav className="repo-tabs" aria-label="Repository views">{[['overview', 'Overview'], ['map', 'Architecture Map'], ['hotpaths', 'Hotpaths'], ['archaeology', 'Archaeology'], ['explorer', 'Explorer'], ['brief', 'AI Brief']].map(([path, label]) => <NavLink key={path} to={`/repo/${id}/${path}`} className={({ isActive }) => `repo-tab${isActive ? ' active' : ''}`}>{label}</NavLink>)}</nav>
    <div className="repo-content"><Outlet context={summary.data} /></div>
    <ConfirmDelete returnFocusRef={deleteTrigger} title={`Delete ${repo.name}?`} description="This removes the repository and all of its stored analyses from your account. It does not change the repository on GitHub. This cannot be undone." open={deleting} close={() => setDeleting(false)} action={() => remove.mutate()} pending={remove.isPending} error={remove.error} />
  </div>
}
