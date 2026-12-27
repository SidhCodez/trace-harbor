import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'
import { FileCode2 } from 'lucide-react'
import type { FileDetail } from '@trace-harbor/contracts'
import { api } from '@/lib/api'
import { useRepo } from '@/components/layout/state'
import { ErrorState, Loading, PageHeading } from '@/components/layout/Shared'
import { FileTree } from '@/components/evidence/FileTree'
import { FileEvidence } from '@/components/evidence/FileEvidence'

export default function Explorer() {
  const { repo } = useRepo()
  const [params, setParams] = useSearchParams()
  const path = params.get('path') || ''
  const version = `${repo.analyzedCommit}:${repo.analyzedAt}`
  const query = useQuery({ queryKey: ['repo', repo.id, 'file', version, path], queryFn: ({ signal }) => api<FileDetail>(`/repo/${encodeURIComponent(repo.id)}/file?path=${encodeURIComponent(path)}`, { signal }), enabled: Boolean(path), staleTime: 60_000, retry: false })
  return <div className="explorer-page"><PageHeading eyebrow="ONE FILE, MORE CONTEXT" title="Explorer" description="Open a file to inspect its symbols, connections, and history." /><div className="explorer-layout">
    <FileTree key={`${repo.id}:${version}`} repoId={repo.id} version={version} selected={path} select={value => setParams({ path: value })} />
    {!path ? <div className="explorer-welcome"><FileCode2 size={46} strokeWidth={1.2} aria-hidden="true" /><h2>Pick a thread.</h2><p>Select a file from the tree to follow its connections.</p></div> : query.isPending ? <Loading label="Loading file context" /> : query.isError ? <ErrorState error={query.error} retry={() => query.refetch()} /> : <FileEvidence data={query.data} key={path} />}
  </div></div>
}
