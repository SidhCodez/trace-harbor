import { memo, useContext, useRef, useState } from 'react'
import { BaseEdge, Handle, Position, getBezierPath, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react'
import type { GraphEdge, GraphNode } from '@trace-harbor/contracts'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { useMotion } from '@/components/layout/state'
import { MapSelectionContext } from './selection'

export type MapNode = Node<{ item: GraphNode; open: (id: string, trigger: HTMLButtonElement) => void }, 'repository'>
export type MapEdge = Edge<{ item: GraphEdge }, 'confidence'>

export const RepositoryNode = memo(function RepositoryNode({ id, data }: NodeProps<MapNode>) {
  const selected = useContext(MapSelectionContext) === id
  const scope = useRef<HTMLButtonElement>(null)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const { reduced } = useMotion()
  // Only label color changes. React Flow exclusively owns positions and the viewport.
  useGSAP(() => {
    const active = selected || hovered || focused
    if (reduced || !active) gsap.set('.map-node-kind', { color: active ? '#ffffff' : '#bdbdbd' })
    else gsap.to('.map-node-kind', { color: '#ffffff', duration: 0.2, overwrite: true })
  }, { scope, dependencies: [selected, hovered, focused, reduced], revertOnUpdate: true })
  return <div className={`map-node${selected ? ' selected' : ''}`}>
    <Handle type="target" position={Position.Left} isConnectable={false} />
    <button ref={scope} onClick={event => data.open(data.item.id, event.currentTarget)} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} className="nodrag nopan" aria-label={`Open ${data.item.kind} ${data.item.name}`} aria-haspopup="dialog">
      <span className="map-node-kind">{data.item.kind}{data.item.language ? ` / ${data.item.language}` : ''}</span>
      <strong title={data.item.name}>{data.item.name}</strong><small title={data.item.path || ''}>{data.item.path || 'Graph node'}</small>
    </button>
    <Handle type="source" position={Position.Right} isConnectable={false} />
  </div>
})
export const ConfidenceEdge = memo(function ConfidenceEdge(props: EdgeProps<MapEdge>) {
  const [path] = getBezierPath(props)
  const item = props.data?.item
  return <g><title>{item ? `${item.kind} · ${item.confidence}${item.evidence ? ` · ${item.evidence}` : ''}` : 'Relationship'}</title><BaseEdge path={path} style={props.style} markerEnd={props.markerEnd} interactionWidth={18} /></g>
})
