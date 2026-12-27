import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'
import { Check, Copy, Download } from 'lucide-react'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import ReactMarkdown from 'react-markdown'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import type { Artifact } from '@trace-harbor/contracts'
import { api, ApiError } from '@/lib/api'
import { useRepo, useMotion } from '@/components/layout/state'
import { EmptyState, ErrorState, Loading, PageHeading } from '@/components/layout/Shared'

export default function Brief() {
  const { repo } = useRepo()
  const [params, setParams] = useSearchParams()
  const name = params.get('artifact') === 'MENTAL_MODEL' ? 'MENTAL_MODEL' : 'AGENT_BRIEF'
  const query = useQuery({ queryKey: ['repo', repo.id, 'artifact', name], queryFn: ({ signal }) => api<Artifact>(`/repo/${repo.id}/artifacts/${name}`, { signal }), staleTime: 60_000, retry: false })
  const brief = useQuery({ queryKey: ['repo', repo.id, 'artifact', 'AGENT_BRIEF'], queryFn: ({ signal }) => api<Artifact>(`/repo/${repo.id}/artifacts/AGENT_BRIEF`, { signal }), staleTime: 60_000, retry: false })
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const scope = useRef<HTMLDivElement>(null)
  const { reduced } = useMotion()
  useEffect(() => { if (copyFailed) { textarea.current?.focus(); textarea.current?.select() } }, [copyFailed])
  useEffect(() => { if (!copied) return; const timer = window.setTimeout(() => setCopied(false), 3000); return () => window.clearTimeout(timer) }, [copied])
  useGSAP(() => { if (!reduced && query.data) gsap.from('.artifact-document > h2', { y: 8, duration: 0.3, stagger: 0.03, ease: 'power2.out' }) }, { scope, dependencies: [query.data, reduced], revertOnUpdate: true })
  async function copy() {
    if (!brief.data) return
    try { await navigator.clipboard.writeText(brief.data.markdown); setCopied(true); setCopyFailed(false) } catch { setCopyFailed(true) }
  }
  return <Tabs ref={scope} value={name} onValueChange={value => setParams({ artifact: value })}><PageHeading eyebrow="TAKE THE CONTEXT WITH YOU" title="AI Brief" description="The engine’s original guides, ready to read or share with your coding assistant." /><div className="brief-toolbar"><TabsList aria-label="Artifact" className="artifact-tabs"><TabsTrigger value="AGENT_BRIEF">Agent Brief</TabsTrigger><TabsTrigger value="MENTAL_MODEL">Mental Model</TabsTrigger></TabsList><div className="button-row"><button className="pill primary" onClick={copy} disabled={!brief.data}>{copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}{copied ? 'Copied original brief' : 'Copy for Claude/Cursor'}</button><a className="pill-link" href={`/api/repo/${repo.id}/artifacts.zip`} download><Download size={16} aria-hidden="true" />Download artifacts</a></div></div><p className="small-copy">Copy uses the original AGENT_BRIEF.md, including its confidence tags. Review generated files before committing them to your repository.</p>{copied && <p role="status" className="sr-only">Original agent brief copied to clipboard.</p>}{copyFailed && <section className="panel copy-fallback"><label htmlFor="copy-original"><strong>Clipboard access was unavailable.</strong> The original brief is selected below. Use your system’s Copy command.</label><textarea id="copy-original" ref={textarea} value={brief.data?.markdown || ''} readOnly rows={8} onFocus={event => event.target.select()} /></section>}{brief.isError && name !== 'AGENT_BRIEF' && <p className="notice">The agent brief is unavailable to copy.</p>}<TabsContent value={name}>{query.isPending ? <Loading label="Loading original artifact" /> : query.isError ? query.error instanceof ApiError && query.error.status === 404 ? <EmptyState title="This artifact is not available." description="The engine did not provide this document for the stored analysis." /> : <ErrorState error={query.error} retry={() => query.refetch()} /> : <><div className="artifact-meta"><code>{query.data.name.endsWith('.md') ? query.data.name : `${query.data.name}.md`}</code><span>Engine {query.data.engineVersion} · Generated {query.data.generatedAt || 'date unavailable'}</span></div><article className="artifact-document panel"><ReactMarkdown skipHtml components={{ img: () => null, a: ({ href, children }) => href && /^https?:\/\//i.test(href) ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span> }}>{query.data.markdown}</ReactMarkdown></article></>}</TabsContent></Tabs>
}
