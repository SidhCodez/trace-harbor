import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Search } from 'lucide-react'
import type { GithubRepos } from '@trace-harbor/contracts'
import { api } from '@/lib/api'
import { useSession } from '@/components/layout/state'
import { ErrorState, Loading, Pagination } from '@/components/layout/Shared'

export function PublicRepositorySearch({ onAnalyze }: { onAnalyze: (url: string) => void }) {
  const session = useSession()
  const [draft, setDraft] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const enabled = Boolean(session.user && session.githubConfigured && !session.localMode)
  const query = useQuery<GithubRepos>({
    queryKey: ['github', 'repositories', search, page],
    queryFn: ({ signal }) => api<GithubRepos>(`/github/repos?page=${page}&pageSize=8${search ? `&search=${encodeURIComponent(search)}` : ''}`, { signal }),
    enabled,
    retry: false,
  })
  function submit(event: FormEvent) {
    event.preventDefault()
    setPage(1)
    setSearch(draft.trim())
  }
  if (!session.user) return null
  return <section className="public-repository-search" aria-labelledby="public-repository-search-title">
    <div className="section-heading"><div><p className="eyebrow">YOUR PUBLIC GITHUB</p><h2 id="public-repository-search-title">Analyze a repository</h2></div><span className="small-copy">Search your public repositories</span></div>
    {session.localMode ? <p className="notice">Connect with GitHub to search your public repositories. Local sessions can still analyze a pasted public URL.</p> : <>
      <form className="repository-search-form" onSubmit={submit}><label htmlFor="repository-search">Search repositories</label><div><Search size={18} aria-hidden="true" /><input id="repository-search" value={draft} onChange={event => setDraft(event.target.value)} placeholder="Search by repository name" /><button className="pill primary" type="submit">Search</button></div></form>
      {query.isPending ? <Loading label="Loading your public repositories" /> : query.isError ? <ErrorState error={query.error} retry={() => query.refetch()} /> : query.data?.items.length ? <><ul className="public-repository-list">{query.data.items.map(repository => <li key={repository.id}><div><strong>{repository.fullName}</strong><p>{repository.description || 'No repository description.'}</p></div><button className="pill small" onClick={() => onAnalyze(repository.url)}>Analyze <ArrowUpRight size={15} aria-hidden="true" /></button></li>)}</ul><Pagination {...query.data} change={setPage} /></> : <p className="muted">{search ? 'No public repositories matched that search.' : 'No public repositories found.'}</p>}
    </>}
  </section>
}
