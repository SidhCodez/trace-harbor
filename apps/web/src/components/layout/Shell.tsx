import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router'
import { Triangle, ArrowUpRight, Minus, UserRound } from 'lucide-react'
import type { Session } from '@trace-harbor/contracts'
import { api } from '@/lib/api'
import { ErrorState, Loading } from './Shared'
import { MotionContext, SessionContext, useMotion, useSession } from './state'

export function AppState({ children }: { children: ReactNode }) {
  const session = useQuery({ queryKey: ['session'], queryFn: ({ signal }) => api<Session>('/session', { signal }), retry: 1, staleTime: 60_000 })
  const [preference, setPreference] = useState(() => { try { return localStorage.getItem('trace-reduce-motion') === 'true' } catch { return false } })
  const [system, setSystem] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setSystem(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const reduced = preference || system
  useEffect(() => { document.documentElement.dataset.reduceMotion = String(reduced) }, [reduced])
  const toggle = () => setPreference(value => { try { localStorage.setItem('trace-reduce-motion', String(!value)) } catch { /* The setting still applies for this visit. */ } return !value })
  if (session.isPending) return <div className="page"><Loading label="Connecting to Trace Harbor" /></div>
  if (session.isError) return <div className="page"><ErrorState error={session.error} retry={() => session.refetch()} /></div>
  return <SessionContext value={session.data}><MotionContext value={{ reduced, preference, toggle }}>{children}</MotionContext></SessionContext>
}

export function RequireSession() {
  const session = useSession()
  const location = useLocation()
  return session.user ? <Outlet /> : <Navigate to="/signin" replace state={{ from: location.pathname + location.search }} />
}

export function AppShell() {
  const location = useLocation()
  const previousPath = useRef(location.pathname)
  useEffect(() => {
    const path = location.pathname
    const titles: Record<string, string> = { signin: 'Sign in', about: 'About', account: 'Account', overview: 'Repository overview', map: 'Architecture map', hotpaths: 'Hotpaths', archaeology: 'Archaeology', explorer: 'File explorer', brief: 'AI Brief' }
    const title = path === '/' ? 'Analyze' : path.startsWith('/jobs/') ? 'Analysis status' : titles[path.split('/').at(-1) || ''] || 'Explore'
    document.title = `${title} · Trace Harbor`
    if (path !== previousPath.current) {
      document.getElementById('main')?.focus({ preventScroll: true })
      window.scrollTo({ top: 0, behavior: 'instant' })
      previousPath.current = path
    }
  }, [location.pathname])
  const session = useSession()
  const motion = useMotion()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const logout = useMutation({ mutationFn: () => api('/auth/logout', { method: 'POST' }), onSuccess: () => {
    queryClient.setQueryData(['session'], { ...session, user: null })
    queryClient.removeQueries({ predicate: query => query.queryKey[0] !== 'session' })
    navigate('/signin')
  } })
  return <>
    <a href="#main" className="skip-link">Skip to content</a>
    <header className="site-header">
      <Link className="brand" to="/" aria-label="Trace Harbor home"><span className="brand-mark"><Triangle size={23} aria-hidden="true" /></span><span>Trace Harbor</span></Link>
      <nav aria-label="Main navigation" className="header-nav"><Link className="pill-link" to="/">Analyze</Link><Link className="pill-link" to="/about">About <ArrowUpRight size={14} aria-hidden="true" /></Link></nav>
      <div className="header-account">{session.user ? <>
        <Link className="pill-link account-link" to="/account" aria-label={`Account: ${session.user.login}`}><UserRound size={16} aria-hidden="true" /><span>{session.user.login}</span></Link>
        <button className="pill small" onClick={() => logout.mutate()} disabled={logout.isPending}>Sign out</button>
      </> : <Link className="pill-link" to="/signin">Sign in <ArrowUpRight size={16} aria-hidden="true" /></Link>}</div>
    </header>
    {logout.isError && <div className="page compact"><ErrorState error={logout.error} retry={() => logout.mutate()} /></div>}
    <main id="main" tabIndex={-1}><Outlet /></main>
    <footer className="site-footer"><div><span className="footer-wordmark">Trace Harbor</span><p>Read the code. Keep the context.</p></div><div className="footer-links"><a href="https://github.com/Dhevenddra/forensic-deepdive" target="_blank" rel="noopener noreferrer">Built on forensic-deepdive (Apache-2.0) <ArrowUpRight size={14} aria-hidden="true" /></a><button className="motion-control" aria-pressed={motion.reduced} onClick={motion.toggle}><Minus size={14} aria-hidden="true" /> Reduce motion: {motion.preference ? 'on' : motion.reduced ? 'on (system)' : 'off'}</button></div></footer>
  </>
}
