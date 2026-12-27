import { useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from 'react-router'
import { ArrowRight, ArrowUpRight, LoaderCircle, Search } from 'lucide-react'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { isPublicRepositoryUrl, type AnalyzeResponse, type DemoResponse, type GithubRepos, type RecentJobs } from '@trace-harbor/contracts'
import { api } from '@/lib/api'
import { useMotion, useSession } from '@/components/layout/state'
import { ErrorState, Loading, Pagination, StatusBadge } from '@/components/layout/Shared'
import { Constellation } from '@/components/hero/Constellation'
import { ConfidenceBadge } from '@/components/confidence'
import { formatDate } from '@/components/layout/format'

const urlMessage = 'Enter a public GitHub repository URL like https://github.com/owner/repo'
export function Landing() {
  const session = useSession()
  const navigate = useNavigate()
  const location = useLocation()
  const { reduced } = useMotion()
  const scope = useRef<HTMLDivElement>(null)
  const [url, setUrl] = useState(() => (location.state as { repositoryUrl?: string } | null)?.repositoryUrl || '')
  const [validation, setValidation] = useState('')
  const [repoPage, setRepoPage] = useState(1)
  const [jobsPage, setJobsPage] = useState(1)
  const recent = useQuery({ queryKey: ['jobs', jobsPage], queryFn: ({ signal }) => api<RecentJobs>(`/jobs/recent?page=${jobsPage}&pageSize=6`, { signal }), enabled: Boolean(session.user), staleTime: 10_000 })
  const github = useQuery({ queryKey: ['github', repoPage], queryFn: ({ signal }) => api<GithubRepos>(`/github/repos?page=${repoPage}&pageSize=6`, { signal }), enabled: Boolean(session.user && session.githubConfigured), retry: false })
  const analyze = useMutation({ mutationFn: (value: string) => api<AnalyzeResponse>('/analyze', { method: 'POST', body: JSON.stringify({ url: value }) }), onSuccess: data => navigate(`/jobs/${data.jobId}`) })
  const demo = useMutation({ mutationFn: () => api<DemoResponse>('/demo', { method: 'POST' }), onSuccess: data => navigate(`/repo/${data.repoId}/overview`) })
  useGSAP(() => {
    if (reduced) return
    gsap.from('.hero-kicker, .hero-title, .hero-description', { y: 12, duration: 0.45, stagger: 0.06, ease: 'power2.out' })
  }, { scope, dependencies: [reduced], revertOnUpdate: true })
  function submit(event: FormEvent) {
    event.preventDefault()
    startAnalysis(url)
  }
  function startAnalysis(value: string) {
    if (analyze.isPending) return
    const clean = value.trim()
    if (!isPublicRepositoryUrl(clean)) { setValidation(urlMessage); return }
    setValidation('')
    if (!session.user) { navigate('/signin', { state: { from: '/', repositoryUrl: clean } }); return }
    analyze.mutate(clean)
  }
  return <div ref={scope} className="landing">
    <section className="hero-band page"><div className="hero-copy">
      <p className="hero-kicker eyebrow">THE CONTEXT IS IN THE CODE.</p>
      <h1 className="hero-title">Understand any codebase in minutes.</h1>
      <p className="hero-description">From unfamiliar repository to a clearer picture. Explore the architecture, history, and evidence behind every connection.</p>
      <form className="analyze-form" onSubmit={submit} noValidate><label className="url-label" htmlFor="repository-url">Public GitHub repository URL</label><div className="url-input-wrap"><Search size={21} aria-hidden="true" /><input id="repository-url" value={url} onChange={event => { setUrl(event.target.value); setValidation(''); analyze.reset() }} disabled={analyze.isPending} placeholder="https://github.com/user/repo" autoComplete="url" type="url" spellCheck={false} aria-invalid={Boolean(validation)} aria-describedby={validation ? 'url-error' : 'url-help'} required /></div><button className="pill primary analyze-button" disabled={analyze.isPending} type="submit">{analyze.isPending ? 'Starting analysis…' : 'Analyze Repository'}{analyze.isPending ? <LoaderCircle className="loading-icon" size={20} aria-hidden="true" /> : <ArrowUpRight size={20} aria-hidden="true" />}</button></form>
      {validation && <p id="url-error" role="alert" className="validation-message">{validation}</p>}
      {analyze.isError && <ErrorState error={analyze.error} retry={() => startAnalysis(url)} />}
      <p id="url-help" className="input-help">Public repositories only. Static analysis. No LLM required.</p>
      {session.localMode && <div className="demo-action">{session.user ? <button className="text-action" disabled={demo.isPending} onClick={() => demo.mutate()}>{demo.isPending ? 'Opening saved analysis…' : 'Explore the saved example'} <ArrowRight size={15} aria-hidden="true" /></button> : <Link className="text-action" to="/signin">Sign in locally to explore a saved example <ArrowRight size={15} aria-hidden="true" /></Link>}<span>Real engine output from a small Python fixture.</span>{demo.isError && <ErrorState error={demo.error} retry={() => demo.mutate()} />}</div>}
    </div><div className="hero-visual"><Constellation /><p className="constellation-caption">A clearer picture. One connection at a time.</p></div></section>
    <section className="feature-section page" aria-label="What you can explore">
      <article className="feature-row"><div><p className="eyebrow">01 / SEE THE SYSTEM</p><h2>Architecture Map</h2></div><div><p>Go from a collection of files to a connected view. Follow the relationships between files and symbols, with the evidence always in reach.</p><span className="feature-aside">Structure, with context.</span></div></article>
      <article className="feature-row"><div><p className="eyebrow">02 / FOLLOW THE TRAIL</p><h2>Verified History</h2></div><div><p>Every codebase has a past. Explore file changes, ownership, and the commits that explain how the system took shape.</p><span className="feature-aside">The story behind the source.</span></div></article>
      <article className="feature-row"><div><p className="eyebrow">03 / KNOW HOW SURE</p><h2>Confidence Tiers</h2></div><div><p>Know what the evidence supports. Extracted, inferred, or ambiguous: every relationship keeps the engine’s confidence label.</p><div className="feature-confidence">{(['EXTRACTED', 'INFERRED', 'AMBIGUOUS'] as const).map(tag => <ConfidenceBadge tag={tag} key={tag} />)}</div></div></article>
    </section>
    {session.user && <div className="page landing-results">
      {recent.isPending ? <Loading label="Loading recent analyses" /> : recent.isError ? <ErrorState error={recent.error} retry={() => recent.refetch()} /> : recent.data?.items.length ? <section><div className="section-heading"><div><p className="eyebrow">PICK UP THE THREAD</p><h2>Recent analyses</h2></div><span>{recent.data.total} saved jobs</span></div><div className="recent-grid">{recent.data.items.map(job => <Link className="recent-card" key={job.id} to={job.state === 'completed' ? `/repo/${job.repoId}/overview` : `/jobs/${job.id}`}><StatusBadge state={job.state} /><h3>{job.repoName}</h3><div className="split"><time>{job.startedAt ? formatDate(job.startedAt) : 'Waiting to start'}</time><ArrowUpRight size={20} aria-hidden="true" /></div></Link>)}</div>{recent.data.total > 6 && <Pagination {...recent.data} change={setJobsPage} />}</section> : null}
      {session.githubConfigured && <section className="github-picker"><div className="section-heading"><div><p className="eyebrow">YOUR PUBLIC REPOSITORIES</p><h2>Choose a starting point</h2></div></div>{github.isPending ? <Loading label="Loading GitHub repositories" /> : github.isError ? <ErrorState error={github.error} retry={() => github.refetch()} /> : github.data?.items.length ? <><ul className="github-repo-list">{github.data.items.map(repo => <li key={repo.id}><div><strong>{repo.fullName}</strong><p>{repo.description || 'No repository description.'}</p></div><button className="pill" disabled={analyze.isPending} onClick={() => startAnalysis(repo.url)}>Analyze <ArrowUpRight size={16} aria-hidden="true" /></button></li>)}</ul><Pagination {...github.data} change={setRepoPage} /></> : <p>No public repositories found. Paste a public GitHub URL above.</p>}</section>}
    </div>}
  </div>
}
