import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, FileCode2, FileQuestion, Folder } from 'lucide-react'
import type { FileEntry, Files } from '@trace-harbor/contracts'
import { api } from '@/lib/api'
import { ErrorState, Loading } from '@/components/layout/Shared'

interface TreeProps { repoId: string; version: string; selected: string; select: (path: string) => void; focused: string; focus: (path: string) => void }

function TreeEntry({ entry, depth, first, ...props }: TreeProps & { entry: FileEntry; depth: number; first: boolean }) {
  const labelId = useId()
  const directory = entry.kind === 'directory'
  const [expansion, setExpansion] = useState({ selected: props.selected, open: props.selected.startsWith(`${entry.path}/`) })
  const expanded = expansion.selected !== props.selected && props.selected.startsWith(`${entry.path}/`) ? true : expansion.open
  const setExpanded = (value: boolean) => setExpansion({ selected: props.selected, open: value })
  const ref = useRef<HTMLLIElement>(null)
  const query = useQuery({ queryKey: ['repo', props.repoId, 'files', props.version, entry.path], queryFn: ({ signal }) => api<Files>(`/repo/${encodeURIComponent(props.repoId)}/files?parent=${encodeURIComponent(entry.path)}`, { signal }), enabled: directory && expanded, staleTime: 60_000, retry: false })
  const activate = () => { if (directory) setExpanded(!expanded); else props.select(entry.path) }
  const keyDown = (event: KeyboardEvent<HTMLLIElement>) => {
    if (event.target !== event.currentTarget) return
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); activate() }
    if (event.key === 'ArrowRight' && directory) { event.preventDefault(); event.stopPropagation(); if (!expanded) setExpanded(true); else ref.current?.querySelector<HTMLElement>('[role="treeitem"]')?.focus() }
    if (event.key === 'ArrowLeft') { event.preventDefault(); event.stopPropagation(); if (directory && expanded) setExpanded(false); else ref.current?.parentElement?.closest<HTMLElement>('[role="treeitem"]')?.focus() }
  }
  const Icon = directory ? Folder : entry.supported ? FileCode2 : FileQuestion
  return <li ref={ref} role="treeitem" aria-expanded={directory ? expanded : undefined} aria-selected={!directory ? props.selected === entry.path : undefined} aria-labelledby={directory ? undefined : labelId} tabIndex={props.focused === entry.path || (!props.focused && first && depth === 0) ? 0 : -1} onKeyDown={keyDown} onFocus={event => { if (event.target === event.currentTarget) props.focus(entry.path) }}><div className={`tree-row${props.selected === entry.path ? ' selected' : ''}`} style={{ paddingLeft: `${12 + depth * 16}px` }} onClick={event => { event.stopPropagation(); ref.current?.focus(); activate() }}>{directory ? expanded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" /> : <span className="tree-spacer" />}<Icon size={16} aria-hidden="true" /><span id={labelId}>{entry.name}</span>{!directory && !entry.supported && <span className="unsupported-dot" title="No exported File node; parser coverage is unknown">?</span>}</div>{directory && expanded && <ul role="group">{query.isPending ? <li role="none" className="tree-message">Loading…</li> : query.isError ? <li role="none"><ErrorState error={query.error} retry={() => query.refetch()} /></li> : query.data.items.length ? query.data.items.map((child, index) => <TreeEntry key={child.path} entry={child} depth={depth + 1} first={index === 0} {...props} />) : <li role="none" className="tree-message">Empty folder</li>}</ul>}</li>
}

export function FileTree(input: Omit<TreeProps, 'focused' | 'focus'>) {
  const [focused, focus] = useState('')
  const props = { ...input, focused, focus }
  const root = useQuery({ queryKey: ['repo', props.repoId, 'files', props.version, ''], queryFn: ({ signal }) => api<Files>(`/repo/${encodeURIComponent(props.repoId)}/files?parent=`, { signal }), staleTime: 60_000, retry: false })
  const keyboard = (event: KeyboardEvent<HTMLUListElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const nodes = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]'))
    const current = nodes.indexOf(document.activeElement as HTMLElement)
    if (current < 0) return
    event.preventDefault()
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? nodes.length - 1 : Math.max(0, Math.min(nodes.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1)))
    nodes[next]?.focus()
  }
  return <aside className="file-tree-panel"><div className="tree-header"><h2>Files</h2><p>Use arrow keys to navigate.</p></div>{root.isPending ? <Loading label="Loading files" /> : root.isError ? <ErrorState error={root.error} retry={() => root.refetch()} /> : !root.data.items.length ? <p className="tree-message">No files are available.</p> : <ul className="file-tree" role="tree" aria-label="Repository files" onKeyDown={keyboard}>{root.data.items.map((entry, index) => <TreeEntry key={entry.path} entry={entry} depth={0} first={index === 0} {...props} />)}</ul>}</aside>
}
