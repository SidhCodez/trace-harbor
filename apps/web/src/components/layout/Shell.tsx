import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router'
import { Triangle, ArrowUpRight, Menu, Minus, UserRound, X } from 'lucide-react'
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
  const [menuOpen, setMenuOpen] = useState(false)
  const previousPath = useRef(location.pathname)
  useEffect(() => {
    const path = location.pathname
    const titles: Record<string, string> = { signin: 'Sign in', login: 'Sign in', about: 'About', account: 'Account', overview: 'Repository overview', map: 'Architecture map', hotpaths: 'Hotpaths', archaeology: 'Archaeology', explorer: 'File explorer', brief: 'AI Brief' }
    const title = path === '/' ? 'Analyze' : path.startsWith('/jobs/') ? 'Analysis status' : titles[path.split('/').at(-1) || ''] || 'Explore'
    document.title = `${title} · Trace Harbor`
    if (path !== previousPath.current) {
      setMenuOpen(false)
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
  const isLanding = location.pathname === '/'
  return <div className={isLanding ? 'site-frame landing-theme' : 'site-frame'}>
    <a href="#main" className="skip-link">Skip to content</a>
    <header className="site-header">
      <Link className="brand" to="/" aria-label="Trace Harbor home"><span className="brand-mark"><Triangle size={23} aria-hidden="true" /></span><span>Trace Harbor<sup>°</sup></span></Link>
      <button className="mobile-menu-toggle" type="button" aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={menuOpen} onClick={() => setMenuOpen(open => !open)}>{menuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}</button>
      {isLanding ? <>
        <nav aria-label="Main navigation" className={`header-nav landing-nav${menuOpen ? ' is-open' : ''}`}><a className="pill-link" href="#about" onClick={() => setMenuOpen(false)}>About</a><a className="pill-link" href="#how-it-works" onClick={() => setMenuOpen(false)}>How it works</a><a className="pill-link active" href="#comparison" onClick={() => setMenuOpen(false)}>Compare</a><a className="pill-link" href="#faqs" onClick={() => setMenuOpen(false)}>FAQs</a></nav>
        <div className="header-account landing-account">{session.user ? <><Link className="pill-link account-link" to="/account" aria-label={`Account: ${session.user.login}`}><UserRound size={16} aria-hidden="true" /><span>{session.user.login}</span></Link><button className="pill small" onClick={() => logout.mutate()} disabled={logout.isPending}>Sign out</button></> : <a className="pill-link github-signin" href="/signin">Sign in with GitHub</a>}<a className="pill primary" href="#repository-url">Analyze <ArrowUpRight size={14} aria-hidden="true" /></a></div>
      </> : <>
        <nav aria-label="Main navigation" className={`header-nav${menuOpen ? ' is-open' : ''}`}><Link className="pill-link" to="/" onClick={() => setMenuOpen(false)}>Analyze</Link><Link className="pill-link" to="/about" onClick={() => setMenuOpen(false)}>About <ArrowUpRight size={14} aria-hidden="true" /></Link></nav>
        <div className="header-account">{session.user ? <>
          <Link className="pill-link account-link" to="/account" aria-label={`Account: ${session.user.login}`}><UserRound size={16} aria-hidden="true" /><span>{session.user.login}</span></Link>
          <button className="pill small" onClick={() => logout.mutate()} disabled={logout.isPending}>Sign out</button>
        </> : <Link className="pill-link" to="/signin">Sign in <ArrowUpRight size={16} aria-hidden="true" /></Link>}</div>
      </>}
    </header>
    {logout.isError && <div className="page compact"><ErrorState error={logout.error} retry={() => logout.mutate()} /></div>}
    <main id="main" tabIndex={-1}><Outlet /></main>
    <footer className={`site-footer cinematic-footer landing-footer${isLanding ? '' : ' workspace-footer'}`}><div className="landing-footer__marquee footer-marquee" aria-hidden="true">TRACE HARBOR <span>✦</span> PUBLIC SOURCE <span>✦</span> EVIDENCE FIRST <span>✦</span> TRACE HARBOR <span>✦</span></div><div className="landing-footer__main footer-main"><div className="landing-footer__brand"><span className="footer-wordmark">Trace Harbor<sup>°</sup></span><p>Read the code.<br />Keep the context.</p></div><div className="landing-footer__links footer-links"><a href="#about">About</a><a href="#faqs">FAQs</a><Link to="/about">Built on repo-clone <ArrowUpRight size={14} aria-hidden="true" /></Link></div><button className="landing-footer__top footer-top" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="Back to top">↑</button></div><div className="landing-footer__bottom footer-bottom"><span>© 2026 Trace Harbor</span><button className="motion-control" aria-pressed={motion.reduced} onClick={motion.toggle}><Minus size={14} aria-hidden="true" /> Reduce motion: {motion.preference ? 'on' : motion.reduced ? 'on (system)' : 'off'}</button></div></footer>
  </div>
}
