import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'
import { Check, Copy, Download } from 'lucide-react'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import type { Artifact, ArtifactBundle, Repo } from '@trace-harbor/contracts'
import { api, ApiError, artifactArchive } from '@/lib/api'
import { useRepo, useMotion } from '@/components/layout/state'
import { EmptyState, ErrorState, Loading, PageHeading } from '@/components/layout/Shared'
import { ArtifactDocument } from '@/components/artifacts/ArtifactDocument'

export default function Brief() {
  const { repo } = useRepo()
  return <BriefView key={`${repo.id}:${repo.analyzedCommit}:${repo.analyzedAt}`} repo={repo} />
}

function BriefView({ repo }: { repo: Repo }) {
  const [params, setParams] = useSearchParams()
  const name = params.get('artifact') === 'MENTAL_MODEL' ? 'MENTAL_MODEL' : 'AGENT_BRIEF'
  const queryKey = ['repo', repo.id, 'artifact', repo.analyzedCommit, repo.analyzedAt]
  const query = useQuery({ queryKey: [...queryKey, name], queryFn: ({ signal }) => api<Artifact>(`/repo/${repo.id}/artifacts/${name}`, { signal }), staleTime: 60_000, retry: false })
  const brief = useQuery({ queryKey: [...queryKey, 'AGENT_BRIEF'], queryFn: ({ signal }) => api<Artifact>(`/repo/${repo.id}/artifacts/AGENT_BRIEF`, { signal }), staleTime: 60_000, retry: false })
  const bundle = useQuery({ queryKey: [...queryKey, 'bundle'], queryFn: ({ signal }) => api<ArtifactBundle>(`/repo/${repo.id}/artifacts`, { signal }), staleTime: 60_000, retry: false })
  const [copyState, setCopyState] = useState<'idle' | 'copying' | 'copied' | 'failed'>('idle')
  const [downloadState, setDownloadState] = useState<'idle' | 'downloading' | 'ready'>('idle')
  const [downloadError, setDownloadError] = useState<Error | null>(null)
  const downloadRequest = useRef<AbortController | null>(null)
  const downloadUrl = useRef<string | null>(null)
  const alive = useRef(true)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const scope = useRef<HTMLDivElement>(null)
  const { reduced } = useMotion()
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      downloadRequest.current?.abort()
      if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current)
    }
  }, [])
  useEffect(() => { if (copyState === 'failed') { textarea.current?.focus(); textarea.current?.select() } }, [copyState])
  useEffect(() => {
    if (copyState !== 'copied') return
    const timer = window.setTimeout(() => setCopyState('idle'), 3000)
    return () => window.clearTimeout(timer)
  }, [copyState])
  useGSAP(() => {
    const sections = scope.current?.querySelectorAll('.artifact-section')
    if (!reduced && sections?.length) gsap.from(Array.from(sections).slice(0, 20), { y: 8, duration: 0.3, stagger: 0.03, ease: 'power2.out' })
  }, { scope, dependencies: [query.data, reduced], revertOnUpdate: true })

  async function copy() {
    if (!brief.data?.markdown.trim() || copyState === 'copying') return
    setCopyState('copying')
    try {
      await navigator.clipboard.writeText(brief.data.markdown)
      if (alive.current) setCopyState('copied')
    } catch { if (alive.current) setCopyState('failed') }
  }

  async function download() {
    if (downloadRequest.current) return
    const controller = new AbortController()
    downloadRequest.current = controller
    setDownloadState('downloading')
    setDownloadError(null)
    try {
      const blob = await artifactArchive(`/repo/${repo.id}/artifacts.zip`, controller.signal)
      if (controller.signal.aborted) return
      if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current)
      const url = URL.createObjectURL(blob)
      downloadUrl.current = url
      const link = document.createElement('a')
      link.href = url
      link.download = 'trace-harbor-artifacts.zip'
      document.body.append(link)
      link.click()
      link.remove()
      setDownloadState('ready')
    } catch (error) {
      if (!controller.signal.aborted) {
        setDownloadError(error instanceof Error ? error : new Error('Download failed. Please try again.'))
        setDownloadState('idle')
      }
    } finally { downloadRequest.current = null }
  }

  return <Tabs ref={scope} value={name} onValueChange={value => setParams(previous => { const next = new URLSearchParams(previous); next.set('artifact', value); return next })}>
    <PageHeading eyebrow="TAKE THE CONTEXT WITH YOU" title="AI Brief" description="The engine’s original guides, ready to read or share with your coding assistant." />
    <div className="brief-toolbar">
      <TabsList aria-label="Artifact" className="artifact-tabs"><TabsTrigger value="AGENT_BRIEF">Agent Brief</TabsTrigger><TabsTrigger value="MENTAL_MODEL">Mental Model</TabsTrigger></TabsList>
      <div className="button-row">
        <button className="pill primary" onClick={copy} disabled={!brief.data?.markdown.trim() || brief.isError || copyState === 'copying'}>
          {copyState === 'copied' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
          {copyState === 'copied' ? 'Copied original brief' : copyState === 'copying' ? 'Copying…' : 'Copy for Claude/Cursor'}
        </button>
        <button className="pill-link" onClick={download} disabled={downloadState === 'downloading'}><Download size={16} aria-hidden="true" />{downloadState === 'downloading' ? 'Preparing download…' : 'Download artifacts'}</button>
      </div>
    </div>
    <p className="small-copy">Copy uses the original stored AGENT_BRIEF.md, including its confidence tags. Review generated files before committing them to your repository.</p>
    <p className="small-copy">Badges preserve explicit engine tags; untagged text is not assigned a confidence level. Raw HTML and embedded images are omitted from this reading view.</p>
    {bundle.isPending ? <p role="status" className="small-copy">Checking download contents…</p> : bundle.isError ? <p className="notice">Download contents could not be checked. <button className="text-button" onClick={() => bundle.refetch()}>Retry contents</button></p> : <BundleContents bundle={bundle.data} />}
    {downloadError && <ErrorState error={downloadError} retry={download} />}
    {downloadState === 'ready' && <p role="status" className="small-copy">Archive prepared. Your browser handles saving the file.</p>}
    {copyState === 'copied' && <p role="status" className="sr-only">Original agent brief copied to clipboard.</p>}
    {copyState === 'failed' && <section className="copy-fallback"><label htmlFor="copy-original"><strong>Clipboard access was unavailable.</strong> The original brief is selected below. Use your system’s Copy command.</label><textarea id="copy-original" ref={textarea} value={brief.data?.markdown || ''} readOnly rows={8} onFocus={event => event.target.select()} /></section>}
    {brief.isError && name !== 'AGENT_BRIEF' && <p className="notice">The agent brief is unavailable to copy. <button className="text-button" onClick={() => brief.refetch()}>Retry agent brief</button></p>}
    <TabsContent value={name}>
      {query.isPending ? <Loading label="Loading original artifact" /> : query.isError
        ? query.error instanceof ApiError && query.error.status === 404
          ? <EmptyState title="This artifact is not available." description="The engine did not provide this document for the stored analysis." />
          : <ErrorState error={query.error} retry={() => query.refetch()} />
        : !query.data.markdown.trim() ? <EmptyState title="This artifact is empty." description="No document text was stored for this analysis." />
          : <><ArtifactMetadata artifact={query.data} /><ArtifactDocument markdown={query.data.markdown} /></>}
    </TabsContent>
  </Tabs>
}

function ArtifactMetadata({ artifact }: { artifact: Artifact }) {
  return <div className="artifact-meta">
    <code>{artifact.name.endsWith('.md') ? artifact.name : `${artifact.name}.md`}</code>
    <span>Engine {artifact.engineVersion}</span>
    <span>{artifact.timestampSource === 'fixture_capture_day' ? 'Fixture captured' : artifact.timestampSource === 'wrapper_capture' ? 'Captured' : 'Stored timestamp (source unavailable)'} {artifact.generatedAt || 'unavailable'}</span>
    {artifact.analyzedCommit && <span>Analyzed commit <code>{artifact.analyzedCommit}</code></span>}
  </div>
}

function BundleContents({ bundle }: { bundle: ArtifactBundle }) {
  return <details className="bundle-contents">
    <summary>{bundle.artifactNames.length} reports · {bundle.shimPaths.length} generated editor files{bundle.shimStatus === 'not_captured' ? ' · editor files not captured' : ''}{bundle.skippedExistingPaths.length > 0 && ` · ${bundle.skippedExistingPaths.length} existing files omitted`}{bundle.missingShimPaths.length > 0 && ` · ${bundle.missingShimPaths.length} unavailable`}</summary>
    <p className="small-copy">Reports are stored under docs/codebase/; generated editor files keep their engine paths. A manifest records provenance and omissions.</p>
    {bundle.shimStatus === 'not_captured' && <p className="notice">Editor files were not captured for this saved analysis. Re-analyze a live repository to capture newly generated files.</p>}
    {bundle.shimSource === 'fixture_probe' && <p className="small-copy">Editor files come from a separate saved extraction of the tiny fixture with the same engine version.</p>}
    {!!bundle.skippedExistingPaths.length && <p className="small-copy">{bundle.skippedExistingPaths.length} existing repository instruction files were left out; they were not newly generated.</p>}
    {!!bundle.missingShimPaths.length && <p className="notice">{bundle.missingShimPaths.length} documented editor files were not produced by the engine.</p>}
    <ul>{bundle.artifactNames.map(name => <li key={name}><code>docs/codebase/{name}.md</code></li>)}{bundle.shimPaths.map(path => <li key={path}><code>{path}</code></li>)}</ul>
  </details>
}
