import { useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from 'react-router'
import { ArrowRight, ArrowUpRight, LoaderCircle, Search } from 'lucide-react'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { isPublicRepositoryUrl, type AnalyzeResponse, type GithubRepos, type RecentJobs } from '@trace-harbor/contracts'
import { api } from '@/lib/api'
import { useMotion, useSession } from '@/components/layout/state'
import { ErrorState, Loading, Pagination, StatusBadge } from '@/components/layout/Shared'
import { ConfidenceBadge } from '@/components/confidence'
import { formatDate } from '@/components/layout/format'
import { ParticleAgent } from '@/components/ui/particle-agent'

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
  const github = useQuery({ queryKey: ['github', repoPage], queryFn: ({ signal }) => api<GithubRepos>(`/github/repos?page=${repoPage}&pageSize=6`, { signal }), enabled: Boolean(session.user && session.githubConfigured && !session.localMode), retry: false })
  const analyze = useMutation({ mutationFn: (value: string) => api<AnalyzeResponse>('/analyze', { method: 'POST', body: JSON.stringify({ url: value }) }), onSuccess: data => navigate(`/jobs/${data.jobId}`) })
  useGSAP(() => {
    if (reduced) return
    gsap.from('.landing-v2__eyebrow, .landing-v2__title, .landing-v2__lede', { y: 12, duration: 0.45, stagger: 0.06, ease: 'power2.out' })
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
  return <div ref={scope} className="landing landing-v2">
    <section className="landing-v2__hero" aria-labelledby="landing-title">
      <div className="landing-v2__hero-bar"><span>PUBLIC REPOSITORY ORIENTATION / 01</span><span><i aria-hidden="true" /> HONEST MODE READY</span></div>
      <div className="landing-v2__hero-grid">
        <div className="landing-v2__copy">
          <p className="landing-v2__eyebrow">TRACE HARBOR / CODEBASE INTELLIGENCE</p>
          <h1 id="landing-title" className="landing-v2__title">Understand any <em>codebase</em> in minutes.</h1>
          <p className="landing-v2__lede">Map architecture, follow history, and keep every relationship close to its evidence.</p>
          <div className="landing-v2__actions"><button className="landing-v2__button landing-v2__button--lime" type="button" onClick={() => document.getElementById('repository-url')?.focus()}>Analyze repository <ArrowRight size={16} aria-hidden="true" /></button><a className="landing-v2__text-link" href="#features">See how it works <ArrowUpRight size={15} aria-hidden="true" /></a></div>
          <div className="landing-v2__proof"><span>PUBLIC GITHUB</span><span>STRUCTURAL EXTRACTION</span><span>CONFIDENCE INCLUDED</span></div>
        </div>
        <div className="landing-v2__signal" aria-label="A visual summary of architecture, history, and evidence">
          <div className="landing-v2__signal-grid" aria-hidden="true" /><div className="landing-v2__signal-ring landing-v2__signal-ring--one" aria-hidden="true" /><div className="landing-v2__signal-ring landing-v2__signal-ring--two" aria-hidden="true" /><div className="landing-v2__agent-stage"><ParticleAgent /></div><div className="landing-v2__signal-core"><span>TRACE</span><strong>01</strong><small>source map</small></div>
          <div className="landing-v2__signal-label landing-v2__signal-label--top"><b>EXTRACTED</b><span>found in source</span></div><div className="landing-v2__signal-label landing-v2__signal-label--right"><b>HISTORY</b><span>commits connected</span></div><div className="landing-v2__signal-label landing-v2__signal-label--bottom"><b>EVIDENCE</b><span>confidence stays visible</span></div>
          <span className="landing-v2__signal-node landing-v2__signal-node--a" /><span className="landing-v2__signal-node landing-v2__signal-node--b" /><span className="landing-v2__signal-node landing-v2__signal-node--c" />
        </div>
      </div>
      <a className="landing-v2__scroll" href="#analysis-entry">SCROLL TO TRACE <ArrowRight size={14} aria-hidden="true" /></a>
    </section>
    <section id="analysis-entry" className="landing-v2__analyze" aria-labelledby="analysis-entry-title"><div className="landing-v2__section-intro"><p className="landing-v2__eyebrow">START WITH THE SOURCE</p><h2 id="analysis-entry-title">Bring one public repository into focus.</h2><p>Paste a GitHub URL. We’ll keep the analysis visible from the first step to the final relationship.</p></div><form className="landing-v2__form" onSubmit={submit} noValidate><label htmlFor="repository-url">Public GitHub repository URL</label><div className="landing-v2__input"><Search size={19} aria-hidden="true" /><input id="repository-url" value={url} onChange={event => { setUrl(event.target.value); setValidation(''); analyze.reset() }} disabled={analyze.isPending} placeholder="https://github.com/user/repo" autoComplete="url" type="url" spellCheck={false} aria-invalid={Boolean(validation)} aria-describedby={validation ? 'url-error-entry' : undefined} required /></div><button className="landing-v2__button landing-v2__button--dark" disabled={analyze.isPending} type="submit">{analyze.isPending ? 'Starting analysis…' : 'Analyze repository'}{analyze.isPending ? <LoaderCircle className="loading-icon" size={18} aria-hidden="true" /> : <ArrowUpRight size={18} aria-hidden="true" />}</button>{validation && <p id="url-error-entry" role="alert" className="landing-v2__error">{validation}</p>}{analyze.isError && <ErrorState error={analyze.error} retry={() => startAnalysis(url)} />}</form></section>
    <section id="about" className="landing-v2__about" aria-labelledby="about-title"><div><p className="landing-v2__eyebrow">ABOUT TRACE HARBOR</p><h2 id="about-title">A field guide for software you did not write.</h2></div><p>Trace Harbor turns a public repository into a navigable explanation: architecture, history, hot paths, files, and the confidence behind every connection.</p><div className="landing-v2__about-note"><strong>01</strong><span>one source of truth<br />for the way a codebase fits together</span></div></section>
    <section id="features" className="landing-v2__features" aria-label="What you can explore"><div className="landing-v2__feature-heading"><p className="landing-v2__eyebrow">THE WORKSPACE</p><h2>Less searching.<br /><em>More orientation.</em></h2></div><div className="landing-v2__feature-list"><article><span>01</span><div><h3>Architecture Map</h3><p>Follow relationships between files and symbols in one bounded, readable view.</p></div><b>↗</b></article><article><span>02</span><div><h3>Verified History</h3><p>Connect commits, authors, and file changes to the structure they shaped.</p></div><b>↗</b></article><article><span>03</span><div><h3>Confidence Tiers</h3><p>Keep certainty explicit: extracted, inferred, or ambiguous.</p><div className="landing-v2__badges">{(['EXTRACTED', 'INFERRED', 'AMBIGUOUS'] as const).map(tag => <ConfidenceBadge tag={tag} key={tag} />)}</div></div><b>↗</b></article></div></section>
    <section id="how-it-works" className="landing-v2__process" aria-labelledby="process-title"><div><p className="landing-v2__eyebrow">HOW IT WORKS</p><h2 id="process-title">From repository<br /><em>to orientation.</em></h2><p className="landing-v2__process-copy">The engine does the digging. The product keeps the work legible.</p></div><ol><li><span>01</span><div><h3>Ingest</h3><p>Start with a public GitHub repository and the exact snapshot that was analyzed.</p></div></li><li><span>02</span><div><h3>Connect</h3><p>Definitions, imports, calls, commits, and authors become one knowledge graph.</p></div></li><li><span>03</span><div><h3>Explain</h3><p>Explore the map, hotpaths, history, files, and brief with evidence attached.</p></div></li></ol></section>
    <section id="comparison" className="landing-v2__comparison" aria-labelledby="comparison-title"><div className="landing-v2__section-intro"><p className="landing-v2__eyebrow">WHY TRACE HARBOR</p><h2 id="comparison-title">Orientation is a different job from search.</h2><p>Use the right tool for the job. Trace Harbor is built to show how a system fits together and where the evidence comes from.</p></div><div className="landing-v2__comparison-table"><div className="landing-v2__comparison-row landing-v2__comparison-row--head"><span>Capability</span><span>Trace Harbor</span><span>Search / docs</span><span>AI chat alone</span></div><div className="landing-v2__comparison-row"><span>Architecture relationships</span><strong>Graph + evidence</strong><span>Scattered</span><span>Conversation only</span></div><div className="landing-v2__comparison-row"><span>Git history context</span><strong>Connected</strong><span>Manual digging</span><span>Often missing</span></div><div className="landing-v2__comparison-row"><span>Uncertainty labeling</span><strong>Extracted / inferred / ambiguous</strong><span>Not shown</span><span>Implicit</span></div></div></section>
    <section id="developer-note" className="landing-v2__developer" aria-labelledby="developer-note-title"><div className="landing-v2__developer-intro"><p className="landing-v2__eyebrow">A NOTE FROM THE DEVELOPER</p><h2 id="developer-note-title">How Trace Harbor came together.</h2><p>This is a practical map for understanding unfamiliar software: one public repository, one repeatable extraction path, and evidence kept visible at every step.</p><div className="landing-v2__developer-links"><a href="https://github.com/SIDHCODEZ" target="_blank" rel="noreferrer">GitHub / @SIDHCODEZ <ArrowUpRight size={15} aria-hidden="true" /></a><a href="https://www.linkedin.com/in/siddiq-dev" target="_blank" rel="noreferrer">LinkedIn / Siddiq-dev <ArrowUpRight size={15} aria-hidden="true" /></a></div></div><div className="landing-v2__developer-cards"><article><span>01 / ARCHITECTURE</span><h3>Engine first, interface second.</h3><p>The existing forensic-deepdive engine performs the extraction. Trace Harbor runs it on the server, stores a read model of the results, and lets the browser explore the map, hotpaths, history, files, and brief.</p></article><article><span>02 / STACK</span><h3>React, FastAPI, PostgreSQL, AWS.</h3><p>The frontend is a React 19 and TypeScript Vite SPA. FastAPI handles authenticated API requests and job orchestration. PostgreSQL stores users, jobs, and analyzed results. AWS provides the always-on EC2 worker and the production network boundary.</p></article><article><span>03 / WHY AWS</span><h3>Reliable compute for real analysis.</h3><p>Repository analysis needs Python, git, tree-sitter, and persistent worker time. AWS EC2 gives the engine a stable home, while Vercel serves the fast browser client. The two pieces stay focused and easy to inspect.</p></article></div></section>
    <section id="faqs" className="landing-v2__faq" aria-labelledby="faq-title"><div><p className="landing-v2__eyebrow">QUESTIONS, ANSWERED</p><h2 id="faq-title">Before you bring a codebase in.</h2></div><div className="landing-v2__faq-list"><details open><summary>What does Trace Harbor analyze?</summary><p>Public GitHub repositories. It extracts source structure and available git history, then presents the results as an architecture map, hotpaths, archaeology, explorer, and brief.</p></details><details><summary>Does it make up relationships?</summary><p>No. Relationships retain one of three labels: extracted, inferred, or ambiguous. Ambiguous possibilities stay visible instead of being collapsed into a guess.</p></details><details><summary>Do I need an AI provider?</summary><p>No. The extraction path is designed to work in honest mode without LLM calls. The UI presents the engine’s stored output.</p></details><details><summary>Can I analyze a private repository?</summary><p>Private repositories are outside the first version. The landing page accepts public GitHub repository URLs only.</p></details></div></section>
    <section className="landing-v2__final" aria-label="Start an analysis"><div><p className="landing-v2__eyebrow">READY WHEN YOU ARE</p><h2>Bring one codebase<br /><em>into focus.</em></h2></div><button className="landing-v2__button landing-v2__button--lime" type="button" onClick={() => document.getElementById('repository-url')?.focus()}>Analyze a repository <ArrowUpRight size={17} aria-hidden="true" /></button></section>
    {session.user && <div className="page landing-results">
      {recent.isPending ? <Loading label="Loading recent analyses" /> : recent.isError ? <ErrorState error={recent.error} retry={() => recent.refetch()} /> : recent.data?.items.length ? <section><div className="section-heading"><div><p className="eyebrow">PICK UP THE THREAD</p><h2>Recent analyses</h2></div><span>{recent.data.total} saved jobs</span></div><div className="recent-grid">{recent.data.items.map(job => <Link className="recent-card" key={job.id} to={job.state === 'completed' ? `/repo/${job.repoId}/overview` : `/jobs/${job.id}`}><StatusBadge state={job.state} /><h3>{job.repoName}</h3><div className="split"><time>{job.startedAt ? formatDate(job.startedAt) : 'Waiting to start'}</time><ArrowUpRight size={20} aria-hidden="true" /></div></Link>)}</div>{recent.data.total > 6 && <Pagination {...recent.data} change={setJobsPage} />}</section> : null}
      {session.githubConfigured && !session.localMode && <section className="github-picker"><div className="section-heading"><div><p className="eyebrow">YOUR PUBLIC REPOSITORIES</p><h2>Choose a starting point</h2></div></div>{github.isPending ? <Loading label="Loading GitHub repositories" /> : github.isError ? <ErrorState error={github.error} retry={() => github.refetch()} /> : github.data?.items.length ? <><ul className="github-repo-list">{github.data.items.map(repo => <li key={repo.id}><div><strong>{repo.fullName}</strong><p>{repo.description || 'No repository description.'}</p></div><button className="pill" disabled={analyze.isPending} onClick={() => startAnalysis(repo.url)}>Analyze <ArrowUpRight size={16} aria-hidden="true" /></button></li>)}</ul><Pagination {...github.data} change={setRepoPage} /></> : <p>No public repositories found. Paste a public GitHub URL above.</p>}</section>}
    </div>}
  </div>
}
