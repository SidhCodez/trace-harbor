import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { Background, Controls, MiniMap, ReactFlow } from '@xyflow/react'
import type { Graph, NodeDetail } from '@trace-harbor/contracts'
import { api } from '@/lib/api'
import { ConfidenceMixBar } from '@/components/confidence'
import { useRepo, useMotion } from '@/components/layout/state'
import { ConfidenceLegend, Drawer, EmptyState, ErrorState, Loading, PageHeading, Pagination, Relationships } from '@/components/layout/Shared'
import { ConfidenceEdge, RepositoryNode, type MapEdge, type MapNode } from '@/components/graph/GraphElements'
import { MapSelectionContext } from '@/components/graph/selection'
import { layoutGraph } from '@/components/graph/layout'
import '@xyflow/react/dist/style.css'

const nodeTypes = { repository: RepositoryNode }
const edgeTypes = { confidence: ConfidenceEdge }
const edgeColors = { EXTRACTED: 'var(--color-mint-pop)', INFERRED: 'var(--color-sunburst)', AMBIGUOUS: 'var(--color-ember)' }
const MAX_VIEW_NODES = 900
// React Flow 13 interprets numbers as pixels; reserve space for legend and controls.
const fitViewOptions = { padding: { x: 24, top: 96, bottom: 60 }, duration: 0 }
function pageNumber(value: string | null) {
  const number = Number(value)
  return Number.isInteger(number) && number >= 1 && number <= 10000 ? number : 1
}

export default function ArchitectureMap() {
  const { repo, warnings } = useRepo()
  const { reduced } = useMotion()
  const [params, setParams] = useSearchParams()
  const requestedLimit = Number(params.get('limit'))
  const limit = [300, 600, MAX_VIEW_NODES].includes(requestedLimit) ? requestedLimit : 300
  const search = params.get('search') || ''
  const hideAmbiguous = params.get('ambiguous') === 'hide'
  const selected = params.get('node') || ''
  const importsPage = pageNumber(params.get('importsPage'))
  const dependentsPage = pageNumber(params.get('dependentsPage'))
  const searchControl = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  // React Router replaces setSearchParams on every location change. Read it through
  // a ref so callbacks in the graph node array keep a stable identity.
  const setParamsRef = useRef(setParams)
  useLayoutEffect(() => { setParamsRef.current = setParams }, [setParams])
  const update = useCallback((changes: Record<string, string>) => setParamsRef.current(previous => {
    const next = new URLSearchParams(previous)
    for (const [key, value] of Object.entries(changes)) { if (value) next.set(key, value); else next.delete(key) }
    return next
  }, { replace: true }), [])
  const open = useCallback((id: string, element: HTMLButtonElement) => {
    trigger.current = element
    update({ node: id, importsPage: '', dependentsPage: '' })
  }, [update])
  const close = () => update({ node: '', importsPage: '', dependentsPage: '' })
  const version = `${repo.analyzedCommit}:${repo.analyzedAt}`
  const graph = useQuery({
    queryKey: ['repo', repo.id, 'graph', version, limit],
    queryFn: ({ signal }) => api<Graph>(`/repo/${encodeURIComponent(repo.id)}/graph?limit=${limit}`, { signal }),
    staleTime: 60_000, retry: false,
  })
  // Only geometry enters the layout cache. Filtering, selection and labels cannot reposition nodes.
  const layoutInput = useMemo(() => ({
    nodes: (graph.data?.nodes || []).map(({ id }) => ({ id })),
    edges: (graph.data?.edges || []).map(({ source, target }) => ({ source, target })),
  }), [graph.data])
  const positions = useQuery({
    queryKey: ['repo', repo.id, 'graph-layout', layoutInput],
    queryFn: ({ signal }) => layoutGraph(layoutInput, signal),
    enabled: Boolean(graph.data?.nodes.length), staleTime: Infinity, retry: false,
  })
  const detail = useQuery({
    queryKey: ['repo', repo.id, 'node', version, selected, importsPage, dependentsPage],
    queryFn: ({ signal }) => api<NodeDetail>(`/repo/${encodeURIComponent(repo.id)}/node/${encodeURIComponent(selected)}?importsPage=${importsPage}&dependentsPage=${dependentsPage}&pageSize=40`, { signal }),
    enabled: Boolean(selected), staleTime: 60_000, retry: false,
  })
  const nodes = useMemo<MapNode[]>(() => (graph.data?.nodes || []).map(item => ({
    id: item.id, type: 'repository', data: { item, open }, position: positions.data?.[item.id] || { x: 0, y: 0 },
    focusable: false,
    hidden: Boolean(search && !`${item.name} ${item.path || ''}`.toLowerCase().includes(search.toLowerCase())),
  })), [graph.data, positions.data, open, search])
  const visibleIds = useMemo(() => new Set(nodes.filter(node => !node.hidden).map(node => node.id)), [nodes])
  const edges = useMemo<MapEdge[]>(() => (graph.data?.edges || [])
    .filter(item => visibleIds.has(item.source) && visibleIds.has(item.target) && (!hideAmbiguous || item.confidence !== 'AMBIGUOUS'))
    .map(item => ({
      id: item.id, source: item.source, target: item.target, type: 'confidence', data: { item },
      ariaLabel: `${item.kind}: ${item.confidence}`, focusable: true,
      className: item.confidence === 'EXTRACTED' && !reduced && (graph.data?.edges.length || 0) <= 300 ? 'edge-flow' : '',
      style: { stroke: edgeColors[item.confidence], strokeWidth: item.confidence === 'INFERRED' ? 2 : 3, strokeDasharray: item.confidence === 'AMBIGUOUS' ? '3 7' : undefined },
    })), [graph.data, hideAmbiguous, reduced, visibleIds])
  const ambiguousCount = graph.data?.edges.filter(edge => edge.confidence === 'AMBIGUOUS').length || 0
  const hasMoreNodes = Boolean(graph.data && graph.data.nodes.length < graph.data.totalNodes)
  const ready = Boolean(graph.data?.nodes.length && positions.data)

  return <section className="architecture-map" aria-label="Architecture exploration">
    <PageHeading eyebrow="FOLLOW A CONNECTION" title="Architecture Map" description="Explore the stored code relationships, with confidence attached." />
    <p className="map-small-screen notice">The map is best on a larger screen. You can also explore each file in the <Link to={`/repo/${repo.id}/explorer`}>Explorer</Link>.</p>
    <div className="map-toolbar">
      <label className="search-control"><span>Find a file or symbol</span><input ref={searchControl} type="search" value={search} placeholder="Search this loaded graph…" onChange={event => update({ search: event.target.value })} /></label>
      {search && <button className="text-action" onClick={() => update({ search: '' })}>Clear search</button>}
      <label className="checkbox-control"><input type="checkbox" checked={hideAmbiguous} onChange={event => update({ ambiguous: event.target.checked ? 'hide' : '' })} /> Hide ambiguous edges</label>
      <span className="small-copy" role="status">{graph.data ? hideAmbiguous ? `${ambiguousCount} ambiguous edges hidden by this filter` : `${ambiguousCount} ambiguous edges in the loaded graph` : 'Confidence counts load with the graph'}</span>
    </div>
    <div className="map-meta" aria-live="polite">
      <span>{graph.data ? `Loaded ${graph.data.nodes.length} of ${graph.data.totalNodes} nodes · ${graph.data.edges.length} of ${graph.data.totalEdges} code relationships` : 'Loading graph'}</span>
      {graph.data && <span>Visible after filters: {visibleIds.size} nodes · {edges.length} relationships</span>}
    </div>
    <p className="small-copy map-scope">Files first, then name order. Uniform sizes: centrality and entry-point metadata are unavailable.</p>
    {graph.data?.truncated && <aside className="map-limit notice" aria-label="Graph limits">
      <p>This is a bounded view: up to {graph.data.nodeLimit} nodes and {graph.data.edgeLimit} relationships. Filters search this loaded subset.</p>
      {hasMoreNodes && (limit < MAX_VIEW_NODES ? <button className="pill small" onClick={() => update({ limit: String(limit + 300) })}>Load more nodes</button> : <p>View capped at {MAX_VIEW_NODES} nodes. Use <Link to={`/repo/${repo.id}/explorer`}>Explorer</Link> to find other files.</p>)}
      {!hasMoreNodes && <p>All nodes are loaded; additional relationships exceed the edge limit. Inspect a node for its complete paginated imports and callers.</p>}
    </aside>}
    {graph.isError && <ErrorState error={graph.error} retry={() => graph.refetch()} />}
    {!graph.data ? graph.isPending && <Loading label="Loading graph" />
      : !graph.data.nodes.length ? <EmptyState title="No code nodes were exported for this analysis." description="There is no stored architecture graph to display." />
      : positions.isError ? <ErrorState error={positions.error} retry={() => positions.refetch()} />
      : !positions.data ? <Loading label="Arranging the architecture map" />
      : <div className="map-canvas" role="region" aria-label="Repository architecture map">
        <MapSelectionContext.Provider value={selected}>
          <ReactFlow forceColorMode="dark" nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} fitView fitViewOptions={fitViewOptions} minZoom={0.12} maxZoom={2} nodesDraggable={false} nodesConnectable={false} edgesFocusable deleteKeyCode={null}>
            <Background color="#9a9a9a" gap={24} /><Controls showInteractive={false} fitViewOptions={fitViewOptions} />
            {nodes.length > 50 && <MiniMap pannable zoomable nodeColor="#8052ff" maskColor="rgba(0, 0, 0, 0.8)" />}
          </ReactFlow>
        </MapSelectionContext.Provider>
        <div className="map-canvas-legend"><ConfidenceLegend compact /></div>
        {visibleIds.size === 0 && <div className="map-empty-overlay" role="status">No nodes match “{search}”. <button className="text-action" onClick={() => update({ search: '' })}>Clear this search</button></div>}
      </div>}
    {!ready && <ConfidenceLegend compact />}
    {ready && !graph.data?.edges.length && <p className="notice">Nodes were exported, but no code relationships were found in this view.</p>}
    <p className="small-copy map-instructions">Drag the background to pan. Use the zoom controls or scroll to zoom. Tab to a node and press Enter to inspect it; Escape closes its detail panel.</p>
    {warnings.length > 0 && <details className="coverage-notes map-coverage"><summary>Analysis coverage · {warnings.length} limitations to review</summary><ul>{warnings.map(warning => <li key={warning}>{warning}</li>)}</ul></details>}
    <Drawer title={detail.data?.node.name || 'Node details'} description={detail.data?.node.path || 'Relationships from the stored graph.'} open={Boolean(selected)} close={close} returnFocus={() => {
      const element = trigger.current
      if (element?.isConnected && element.getClientRects().length) element.focus({ preventScroll: true })
      else searchControl.current?.focus({ preventScroll: true })
    }}>
      {detail.isPending ? <Loading label="Loading node" /> : detail.isError ? <ErrorState error={detail.error} retry={() => detail.refetch()} /> : <>
        <p className="small-copy">{detail.data.node.kind}{detail.data.node.symbolKind ? ` · ${detail.data.node.symbolKind}` : ''}</p>
        {!nodes.some(node => node.id === selected && !node.hidden) && <p className="notice">This node is outside the currently visible map. Its stored details are shown below.</p>}
        <h3>Relationship confidence</h3><p className="small-copy">All stored code relationships touching this node, across every page and regardless of map filters.</p><ConfidenceMixBar counts={detail.data.confidence} />
        <section aria-label="Imports and calls" className="node-relations"><h3>Imports &amp; calls</h3><Relationships key={`${selected}-imports-${importsPage}`} items={detail.data.imports} empty="No outgoing imports or calls were exported for this node." />
          {detail.data.importsTotal > detail.data.pageSize && <Pagination page={detail.data.importsPage} total={detail.data.importsTotal} pageSize={detail.data.pageSize} change={page => update({ importsPage: String(page) })} />}
        </section>
        <section aria-label="Dependents and callers" className="node-relations"><h3>Dependents &amp; callers</h3><Relationships key={`${selected}-dependents-${dependentsPage}`} items={detail.data.dependents} empty="No incoming imports or calls were exported for this node." />
          {detail.data.dependentsTotal > detail.data.pageSize && <Pagination page={detail.data.dependentsPage} total={detail.data.dependentsTotal} pageSize={detail.data.pageSize} change={page => update({ dependentsPage: String(page) })} />}
        </section>
        {detail.data.node.path && <Link className="pill-link" to={`/repo/${repo.id}/explorer?path=${encodeURIComponent(detail.data.node.path)}`}>Explore this file</Link>}
      </>}
    </Drawer>
  </section>
}
