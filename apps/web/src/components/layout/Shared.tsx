import { useRef, useState, type ReactNode, type RefObject } from 'react'
import { Link } from 'react-router'
import { AlertCircle, ArrowRight, Check, LoaderCircle } from 'lucide-react'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import type { AuthorShare, Commit, Relationship } from '@trace-harbor/contracts'
import { ConfidenceBadge } from '@/components/confidence'
import { confidenceDescriptions } from '@/components/confidence/confidence'
import { ApiError } from '@/lib/api'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useMotion } from './state'
import { formatDate } from './format'

gsap.registerPlugin(useGSAP)

export function Loading({ label = 'Loading analysis' }: { label?: string }) {
  return <div className="loading-state" role="status"><LoaderCircle className="loading-icon" aria-hidden="true" /><span>{label}…</span><div className="skeleton-lines" aria-hidden="true"><i /><i /><i /></div></div>
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const message = error instanceof Error ? error.message : 'Something went wrong. Please try again.'
  return <div className="error-state" role="alert"><AlertCircle size={22} aria-hidden="true" /><div><strong>{message}</strong>{error instanceof ApiError && error.hint && <p>{error.hint}</p>}<div className="button-row">{retry && <button className="pill small" onClick={retry}>Try again</button>}{error instanceof ApiError && error.status === 401 && <Link className="pill-link small" to="/signin">Sign in</Link>}</div></div></div>
}

export function EmptyState({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <div className="empty-state"><strong>{title}</strong>{description && <p>{description}</p>}{children}</div>
}

export function PageHeading({ eyebrow, title, description, children }: { eyebrow?: string; title: string; description?: string; children?: ReactNode }) {
  return <div className="page-heading"><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h1>{title}</h1>{description && <p className="lede">{description}</p>}</div>{children}</div>
}

export function ConfidenceLegend({ compact = false }: { compact?: boolean }) {
  return <div className={`confidence-legend ${compact ? 'compact' : ''}`} aria-label="Confidence guide">{(['EXTRACTED', 'INFERRED', 'AMBIGUOUS'] as const).map(tag => <div key={tag}><ConfidenceBadge tag={tag} />{!compact && <p>{confidenceDescriptions[tag]}</p>}</div>)}</div>
}

export function Relationships({ items, empty = 'No relationships were found.' }: { items: Relationship[]; empty?: string }) {
  const [all, setAll] = useState(false)
  if (!items.length) return <p className="muted">{empty}</p>
  return <><ul className="relationship-list">{(all ? items : items.slice(0, 40)).map((item, index) => <li key={`${item.nodeId}-${item.kind}-${index}`}><div><code>{item.name}</code>{item.path && <small>{item.path}</small>}<span className="relationship-kind">{item.kind}</span></div><ConfidenceBadge tag={item.confidence} /></li>)}</ul>{items.length > 40 && !all && <button className="pill small" onClick={() => setAll(true)}>Show all {items.length}</button>}</>
}

export function CommitList({ commits }: { commits: Commit[] }) {
  const [all, setAll] = useState(false)
  if (!commits.length) return <p className="muted">No recent commits are available in this analysis.</p>
  return <><p className="small-copy">Git metadata reported by the engine; no confidence tag supplied for these entries.</p><ol className="commit-list">{(all ? commits : commits.slice(0, 20)).map(commit => <li key={commit.sha}><div className="commit-point" aria-hidden="true" /><div><p className="commit-message">{commit.message}</p><p className="commit-meta"><code>{commit.sha.slice(0, 7)}</code><span>{commit.author || 'Author unavailable'}</span><time dateTime={commit.date}>{formatDate(commit.date)}</time></p></div></li>)}</ol>{commits.length > 20 && !all && <button className="pill small" onClick={() => setAll(true)}>Show all {commits.length} commits</button>}</>
}

export function Ownership({ authors }: { authors: AuthorShare[] }) {
  if (!authors.length) return <p className="muted">Author shares are not available for this scope.</p>
  return <><p className="small-copy">Engine-reported ownership shares; no confidence tag supplied.</p><ul className="ownership-list">{authors.map((author, index) => <li key={`${author.name}-${index}`}><div className="split"><strong>{author.name}</strong><span>{author.sharePercent}% · {author.commits} commits</span></div><div className="ownership-track" role="img" aria-label={`${author.name}: ${author.sharePercent} percent of commits in this scope`}><span style={{ width: `${Math.max(0, Math.min(100, author.sharePercent))}%` }} /></div></li>)}</ul></>
}

export function Pagination({ page, total, pageSize, change }: { page: number; total: number; pageSize: number; change: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  return <nav className="pagination" aria-label="Pagination"><span>{total} {total === 1 ? 'result' : 'results'} · Page {page} of {pages}</span><div className="button-row"><button className="pill small" disabled={page <= 1} onClick={() => change(page - 1)}>Previous</button><button className="pill small" disabled={page >= pages} onClick={() => change(page + 1)}>Next <ArrowRight size={14} aria-hidden="true" /></button></div></nav>
}

export function Drawer({ title, description, open, close, children, returnFocus }: { title: string; description: string; open: boolean; close: () => void; children: ReactNode; returnFocus?: () => void }) {
  return <Dialog open={open} onOpenChange={value => { if (!value) close() }}><DialogContent placement="drawer" className="detail-drawer" onCloseAutoFocus={event => { if (returnFocus) { event.preventDefault(); returnFocus() } }}><DialogTitle className="drawer-title">{title}</DialogTitle><DialogDescription>{description}</DialogDescription><div className="drawer-body">{children}</div></DialogContent></Dialog>
}

export function ConfirmDelete({ title, description, open, close, action, pending, error, returnFocusRef }: { returnFocusRef?: RefObject<HTMLButtonElement | null>; title: string; description: string; open: boolean; close: () => void; action: () => void; pending: boolean; error: unknown }) {
  return <Dialog open={open} onOpenChange={value => { if (!value && !pending) close() }}><DialogContent showCloseButton={!pending} onCloseAutoFocus={event => { if (returnFocusRef?.current) { event.preventDefault(); returnFocusRef.current.focus() } }}><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription>{Boolean(error) && <ErrorState error={error} />}<div className="button-row"><button className="pill" onClick={close} disabled={pending}>Keep it</button><button className="pill primary" onClick={action} disabled={pending}>{pending ? 'Deleting…' : 'Delete permanently'}</button></div></DialogContent></Dialog>
}

export function AnimatedNumber({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const { reduced } = useMotion()
  useGSAP(() => {
    if (ref.current) ref.current.textContent = value.toLocaleString()
    if (reduced || !ref.current) return
    const counter = { value: Math.max(0, value - 10) }
    gsap.to(counter, { value, duration: 0.6, ease: 'power2.out', onUpdate: () => { if (ref.current) ref.current.textContent = Math.round(counter.value).toLocaleString() } })
  }, { dependencies: [value, reduced], revertOnUpdate: true })
  return <span><span className="sr-only">{value.toLocaleString()}</span><span ref={ref} aria-hidden="true">{value.toLocaleString()}</span></span>
}

export function StatusBadge({ state }: { state: string }) {
  return <span className={`status-badge state-${state}`}>{state === 'completed' && <Check size={13} aria-hidden="true" />}{state}</span>
}
