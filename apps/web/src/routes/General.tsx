import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { ArrowRight, ArrowUpRight, ShieldCheck } from 'lucide-react'
import type { Session } from '@trace-harbor/contracts'
import { api } from '@/lib/api'
import { useSession } from '@/components/layout/state'
import { ConfidenceLegend, ConfirmDelete, ErrorState, PageHeading } from '@/components/layout/Shared'

export function SignIn() {
  const session = useSession()
  const client = useQueryClient()
  const location = useLocation()
  const state = location.state as { from?: string; repositoryUrl?: string } | null
  const from = state?.from?.startsWith('/') && !state.from.startsWith('//') ? state.from : '/'
  const local = useMutation({ mutationFn: () => api<Session>('/auth/local', { method: 'POST' }), onSuccess: data => client.setQueryData(['session'], data) })
  if (session.user) return <Navigate to={from} replace state={{ repositoryUrl: state?.repositoryUrl }} />
  return <div className="signin-band"><div className="signin-art"><p className="eyebrow">A PLACE FOR THE BIG PICTURE</p><h1>Find your<br />bearings.</h1><p>Connect a repository.<br />Start making sense of the system.</p></div><section className="signin-card"><p className="eyebrow">WELCOME TO TRACE HARBOR</p><h2>Bring your curiosity.</h2><p>Sign in to start analyses and return to your saved results.</p>{session.githubConfigured ? <a className="pill-link primary wide" href="/api/auth/github">Continue with GitHub <ArrowRight size={17} aria-hidden="true" /></a> : <div className="notice">GitHub sign-in is not configured for this installation.</div>}{session.localMode && <div className="local-signin"><h3>Local development session</h3><p>Explore the app on this computer. This session is local and does not connect to GitHub.</p><button className={`pill wide${session.githubConfigured ? '' : ' primary'}`} onClick={() => local.mutate()} disabled={local.isPending}>{local.isPending ? 'Opening local session…' : 'Continue locally'}<ArrowRight size={17} aria-hidden="true" /></button>{local.isError && <ErrorState error={local.error} retry={() => local.mutate()} />}</div>}<p className="small-copy">Only public repositories are supported. Analysis reads code and git history without running repository code.</p><Link className="text-action" to="/about">How Trace Harbor works <ArrowUpRight size={14} aria-hidden="true" /></Link></section></div>
}

export function About() {
  return <div className="page about-page"><PageHeading eyebrow="ABOUT TRACE HARBOR" title="Context, with its receipts." description="A browser workspace for exploring code structure, history, and the evidence behind them." /><div className="two-column"><section className="panel feature-blue"><ShieldCheck size={32} aria-hidden="true" /><h2>Confidence is part of the answer.</h2><p>Trace Harbor presents the output of forensic-deepdive, an assisted analysis engine. It extracts a knowledge graph and written guides from source code and git history.</p><p>Relationships keep the engine’s confidence tags. Missing coverage stays visible. The app does not add new analysis claims or use an LLM.</p></section><section className="panel"><h2>From URL to understanding</h2><ol className="about-steps"><li><span>01</span><p>Choose a public GitHub repository.</p></li><li><span>02</span><p>Watch the server clone, analyze, and save the results.</p></li><li><span>03</span><p>Explore the map, file history, hotpaths, and original written artifacts.</p></li></ol></section></div><section className="panel"><h2>Read the confidence tags</h2><ConfidenceLegend /></section><section className="panel about-attribution"><p className="eyebrow">OPEN SOURCE, ACKNOWLEDGED</p><h2>Built on forensic-deepdive (Apache-2.0)</h2><p>The analysis engine remains its own project. Trace Harbor adds the browser interface, job management, and stored read models. Stored engine artifacts retain their confidence tags; any privacy redactions are disclosed.</p><a className="pill-link" href="https://github.com/Dhevenddra/forensic-deepdive" rel="noopener noreferrer" target="_blank">Visit the engine project <ArrowUpRight size={16} aria-hidden="true" /></a></section></div>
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
