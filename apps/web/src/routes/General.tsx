import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { ArrowRight, ArrowUpRight, ShieldCheck } from 'lucide-react'
import type { Session } from '@trace-harbor/contracts'
import { api } from '@/lib/api'
import { useSession } from '@/components/layout/state'
import { ConfidenceLegend, ConfirmDelete, ErrorState, PageHeading } from '@/components/layout/Shared'

function GitHubMark() {
  return <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor"><path d="M12 .3a12 12 0 0 0-3.79 23.39c.6.11.82-.26.82-.58v-2.25c-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.33-1.76-1.33-1.76-1.09-.75.08-.74.08-.74 1.2.09 1.84 1.23 1.84 1.23 1.07 1.84 2.8 1.31 3.49 1 .11-.78.42-1.31.76-1.61-2.67-.3-5.47-1.34-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.12-.3-.54-1.52.12-3.17 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.29-1.55 3.3-1.23 3.3-1.23.66 1.65.24 2.87.12 3.17.77.84 1.24 1.91 1.24 3.22 0 4.6-2.8 5.62-5.48 5.92.43.37.81 1.1.81 2.22v3.29c0 .32.22.69.83.57A12 12 0 0 0 12 .3Z" /></svg>
}

export function SignIn() {
  const session = useSession()
  const client = useQueryClient()
  const location = useLocation()
  const state = location.state as { from?: string; repositoryUrl?: string } | null
  const from = state?.from?.startsWith('/') && !state.from.startsWith('//') ? state.from : '/'
  const local = useMutation({ mutationFn: () => api<Session>('/auth/local', { method: 'POST' }), onSuccess: data => client.setQueryData(['session'], data) })
  if (session.user) return <Navigate to={from} replace state={{ repositoryUrl: state?.repositoryUrl }} />
  return <div className="signin-band"><div className="signin-art"><p className="eyebrow">A PLACE FOR THE BIG PICTURE</p><h1>Find your<br />bearings.</h1><p>Connect a repository.<br />Start making sense of the system.</p></div><section className="signin-card"><p className="eyebrow">WELCOME TO TRACE HARBOR</p><h2>Bring your curiosity.</h2><p>Sign in to start analyses and return to your saved results.</p>{session.githubConfigured ? <a className="pill-link primary wide github-signin-button" href="/api/auth/github"><GitHubMark />Continue with GitHub <ArrowRight size={17} aria-hidden="true" /></a> : <div className="notice">GitHub sign-in is not configured for this installation.</div>}{session.localMode && <div className="local-signin"><h3>Local development session</h3><p>Explore the app on this computer. This session is local and does not connect to GitHub.</p><button className={`pill wide local-signin-button${session.githubConfigured ? '' : ' primary'}`} onClick={() => local.mutate()} disabled={local.isPending}>{local.isPending ? 'Opening local session…' : 'Continue locally'}<ArrowRight size={17} aria-hidden="true" /></button>{local.isError && <ErrorState error={local.error} retry={() => local.mutate()} />}</div>}<p className="small-copy">Only public repositories are supported. Analysis reads code and git history without running repository code.</p><Link className="text-action" to="/about">How Trace Harbor works <ArrowUpRight size={14} aria-hidden="true" /></Link></section></div>
}

export function About() {
  return <div className="page about-page"><PageHeading eyebrow="ABOUT TRACE HARBOR" title="Context, with its receipts." description="A browser workspace for exploring code structure, history, and the evidence behind them." /><div className="two-column"><section className="panel feature-blue"><ShieldCheck size={32} aria-hidden="true" /><h2>Confidence is part of the answer.</h2><p>Trace Harbor presents the output of repo-clone, an assisted analysis engine. It extracts a knowledge graph and written guides from source code and git history.</p><p>Relationships keep the engine’s confidence tags. Missing coverage stays visible. The app does not add new analysis claims or use an LLM.</p></section><section className="panel"><h2>From URL to understanding</h2><ol className="about-steps"><li><span>01</span><p>Choose a public GitHub repository.</p></li><li><span>02</span><p>Watch the server clone, analyze, and save the results.</p></li><li><span>03</span><p>Explore the map, file history, hotpaths, and original written artifacts.</p></li></ol></section></div><section className="panel"><h2>Read the confidence tags</h2><ConfidenceLegend /></section><section className="panel about-attribution"><p className="eyebrow">OPEN SOURCE, ACKNOWLEDGED</p><h2>Built on repo-clone</h2><p>repo-clone supplies the analysis engine. Trace Harbor adds the browser interface, job management, and stored read models. Stored engine artifacts retain their confidence tags; any privacy redactions are disclosed.</p></section></div>
}

export function Account() {
  const session = useSession()
  const [confirming, setConfirming] = useState(false)
  const deleteTrigger = useRef<HTMLButtonElement>(null)
  const client = useQueryClient()
  const navigate = useNavigate()
  const remove = useMutation({ mutationFn: () => api('/account', { method: 'DELETE' }), onSuccess: () => {
    client.setQueryData(['session'], { ...session, user: null })
    client.removeQueries({ predicate: query => query.queryKey[0] !== 'session' })
    navigate('/signin')
  } })
  return <div className="page account-page"><PageHeading eyebrow="YOUR WORKSPACE" title="Account" /><section className="panel"><h2>{session.user?.login}</h2><p>{session.localMode ? 'Local development session on this computer.' : 'Connected through GitHub.'}</p></section><section className="panel"><h2>Delete your account</h2><p>Remove your account, repository analyses, and stored artifacts. This cannot be undone.</p><button ref={deleteTrigger} className="pill" onClick={() => setConfirming(true)}>Delete account</button></section><ConfirmDelete returnFocusRef={deleteTrigger} title="Delete your account?" description="All your stored repository analyses and artifacts will be permanently removed. Your GitHub account and repositories are not changed." open={confirming} close={() => setConfirming(false)} action={() => remove.mutate()} pending={remove.isPending} error={remove.error} /></div>
}
