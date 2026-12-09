import { Background, Controls, Handle, MarkerType, Position, ReactFlow, type Edge, type Node, type NodeProps } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { ExternalLink, X } from 'lucide-react'
import { memo, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../services/api'
import type { GraphEdge, GraphNode } from '../types'
import { Json, SourceBadge, StatusPill, cx, fmtDate, pretty } from './ui'

export const TYPE_COLORS: Record<string, string> = {
  Patient: '#17181C', Condition: '#7C3AED', MedicationOrder: '#D63A47', Medication: '#F08A93', Allergy: '#B45309',
  Observation: '#0E7490', Encounter: '#475569', CarePlan: '#15803D', Appointment: '#2563EB', Communication: '#6366F1',
  Referral: '#0891B2', Procedure: '#9333EA', Document: '#64748B', DiagnosticReport: '#0F766E',
  Decision: '#17181C', DependencyScope: '#A1A1AA', ChangeEvent: '#D63A47',
}
const LEGEND = ['Condition', 'MedicationOrder', 'Allergy', 'Observation', 'Encounter', 'Appointment', 'Referral', 'Decision', 'ChangeEvent']

type NData = { node: GraphNode; selected?: boolean; hot?: boolean }

const MCNode = memo(({ data }: NodeProps<Node<NData>>) => {
  const n = data.node
  const color = TYPE_COLORS[n.type] ?? '#71717A'
  const isPatient = n.type === 'Patient'
  const isDecision = n.type === 'Decision'
  const stale = isDecision && n.data.status === 'STALE'
  const superseded = n.data.superseded_at
  return (
    <div className={cx('relative rounded-lg bg-white border text-left transition-shadow',
      isPatient ? 'px-4 py-3 border-ink shadow-pop' : 'px-2.5 py-1.5 border-line shadow-card',
      isDecision && 'min-w-[200px] max-w-[240px] px-3 py-2',
      data.selected && 'ring-2 ring-brand-400', stale && 'ring-2 ring-amber-400 animate-pulseRing',
      data.hot && 'ring-2 ring-brand-500 animate-pulseRing', superseded && 'opacity-50')}>
      <Handle type="target" position={Position.Left} className="!opacity-0" />
      <Handle type="source" position={Position.Right} className="!opacity-0" />
      <div className="flex items-center gap-1.5">
        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: color }} />
        <span className="font-mono text-[9px] uppercase tracking-wider text-ink-3">{n.type === 'MedicationOrder' ? 'Med order' : pretty(n.type)}</span>
        {n.data.source_system === 'salesforce_simulated' && <span className="font-mono text-[9px] text-amber-700">CRM</span>}
      </div>
      <div className={cx('mt-0.5 leading-snug text-ink', isPatient ? 'font-serif text-[18px]' : 'text-[11.5px] font-medium max-w-[190px] truncate', isDecision && '!whitespace-normal !text-[12px]')}>
        {n.label}
      </div>
      {isDecision && <div className="mt-1.5"><StatusPill status={n.data.status} /></div>}
      {n.type === 'Observation' && n.data.value && <div className="code text-[10px] text-ink-3">{n.data.value} {n.data.unit}</div>}
    </div>
  )
})

const nodeTypes = { mc: MCNode }

// Domain clusters arranged around the patient (left half), decisions on the right.
const GROUPS: { types: string[]; angle: number }[] = [
  { types: ['Condition'], angle: 118 },
  { types: ['Allergy'], angle: 90 },
  { types: ['MedicationOrder'], angle: 150 },
  { types: ['Observation', 'DiagnosticReport'], angle: 188 },
  { types: ['Encounter', 'Procedure'], angle: 222 },
  { types: ['CarePlan', 'Document'], angle: 252 },
  { types: ['Appointment', 'Referral', 'Communication'], angle: 282 },
]

function layout(nodes: GraphNode[], edges: GraphEdge[]) {
  const pos: Record<string, { x: number; y: number }> = {}
  const p = nodes.find(n => n.type === 'Patient')
  if (p) pos[p.id] = { x: -70, y: -24 }
  const R = 470, GAP = 50
  for (const g of GROUPS) {
    const list = nodes.filter(n => g.types.includes(n.type))
    if (!list.length) continue
    const a = (g.angle * Math.PI) / 180
    const cx = Math.cos(a) * R * 1.15 - 80, cy = -Math.sin(a) * R * 0.95
    list.forEach((n, i) => { pos[n.id] = { x: cx, y: cy + (i - (list.length - 1) / 2) * GAP } })
  }
  nodes.filter(n => n.type === 'Medication').forEach(m => {
    const order = edges.find(e => e.target === m.id && e.type === 'REFERS_TO')
    const o = order && pos[order.source]
    if (o) pos[m.id] = { x: o.x - 250, y: o.y }
  })
  const col = (type: string, x: number, gap: number, y0 = 0) => {
    const list = nodes.filter(n => n.type === type)
    list.forEach((n, i) => { pos[n.id] = { x, y: y0 + (i - (list.length - 1) / 2) * gap } })
  }
  col('DependencyScope', 440, 54)
  col('Decision', 720, 150)
  col('ChangeEvent', 330, 90, -440)
  return pos
}

const EDGE_STYLE: Record<string, Partial<Edge>> = {
  INVALIDATES: { animated: true, style: { stroke: '#D63A47', strokeWidth: 2 } },
  AFFECTS: { animated: true, style: { stroke: '#D63A47', strokeWidth: 1.5 } },
  DEPENDS_ON_DECISION: { style: { stroke: '#17181C', strokeWidth: 1.6 } },
  WATCHES: { style: { stroke: '#A1A1AA', strokeDasharray: '4 4' } },
  DEPENDS_ON: { style: { stroke: '#D4D4D8', strokeDasharray: '2 4' } },
  SUPERSEDES: { style: { stroke: '#B45309', strokeDasharray: '6 3' } },
}

export default function GraphView({ patientId, height = 640 }: { patientId: string; height?: number }) {
  const [g, setG] = useState<{ nodes: GraphNode[]; edges: GraphEdge[] } | null>(null)
  const [history, setHistory] = useState(false)
  const [sel, setSel] = useState<GraphNode | null>(null)
  const [src, setSrc] = useState<any>(null)
  const [showDeps, setShowDeps] = useState(false)

  useEffect(() => {
    const load = () => api.graph(patientId, history).then(setG)
    load()
    window.addEventListener('mc:changed', load)
    return () => window.removeEventListener('mc:changed', load)
  }, [patientId, history])
  useEffect(() => {
    setSrc(null)
    if (sel && !['Patient', 'Decision', 'DependencyScope', 'ChangeEvent', 'Medication'].includes(sel.type)) api.source(sel.id).then(setSrc).catch(() => {})
  }, [sel])

  const { nodes, edges } = useMemo(() => {
    if (!g) return { nodes: [], edges: [] }
    const hotFacts = new Set(g.edges.filter(e => e.type === 'AFFECTS').map(e => e.target))
    const pos = layout(g.nodes, g.edges)
    const nodes: Node<NData>[] = g.nodes.map(n => ({
      id: n.id, type: 'mc', position: pos[n.id] ?? { x: 0, y: 0 },
      data: { node: n, selected: sel?.id === n.id, hot: hotFacts.has(n.id) },
    }))
    const edges: Edge[] = g.edges
      .filter(e => showDeps || e.type !== 'DEPENDS_ON')
      .map((e, i) => ({
        id: `${e.source}-${e.target}-${e.type}-${i}`, source: e.source, target: e.target, type: 'default',
        style: { stroke: '#D4D4D8' }, markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: '#A1A1AA' },
        ...(EDGE_STYLE[e.type] ?? {}),
        label: ['INVALIDATES', 'DEPENDS_ON_DECISION', 'SUPERSEDES'].includes(e.type) ? e.type.replace(/_/g, ' ').toLowerCase() : undefined,
        labelStyle: { fontSize: 9, fontFamily: 'JetBrains Mono', fill: '#6B6F7A' }, labelBgStyle: { fill: '#fff' },
      }))
    return { nodes, edges }
  }, [g, sel, showDeps])

  return (
    <div className="relative bg-[#FBFBFC] rounded-lg overflow-hidden border border-line" style={{ height }}>
      <div className="absolute top-3 left-3 z-10 flex flex-wrap gap-2 items-center">
        <label className="flex items-center gap-1.5 bg-white border border-line rounded-md h-7 px-2 text-[12px] cursor-pointer">
          <input type="checkbox" checked={history} onChange={e => setHistory(e.target.checked)} className="accent-brand-500" /> Full history
        </label>
        <label className="flex items-center gap-1.5 bg-white border border-line rounded-md h-7 px-2 text-[12px] cursor-pointer">
          <input type="checkbox" checked={showDeps} onChange={e => setShowDeps(e.target.checked)} className="accent-brand-500" /> Evidence edges
        </label>
        {g && <span className="code text-[11px] text-ink-3 bg-white border border-line rounded-md h-7 px-2 inline-flex items-center">{g.nodes.length} nodes · {g.edges.length} edges</span>}
      </div>
      <div className="absolute bottom-3 left-3 z-10 hidden md:flex flex-wrap gap-x-3 gap-y-1 bg-white/90 border border-line rounded-md px-2.5 py-1.5 max-w-[560px]">
        {LEGEND.map(t => <span key={t} className="flex items-center gap-1 text-[10.5px] text-ink-3"><span className="w-2 h-2 rounded-full" style={{ background: TYPE_COLORS[t] }} />{t === 'MedicationOrder' ? 'Med order' : pretty(t)}</span>)}
      </div>
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.15 }} minZoom={0.2}
        onNodeClick={(_, n) => setSel((n.data as NData).node)} onPaneClick={() => setSel(null)} nodesDraggable proOptions={{ hideAttribution: true }}>
        <Background gap={22} size={1} color="#E4E4E7" />
        <Controls showInteractive={false} position="bottom-right" />
      </ReactFlow>
      {sel && (
        <aside className="absolute top-0 right-0 bottom-0 w-[360px] max-w-full bg-white border-l border-line z-20 overflow-y-auto animate-fadeUp">
          <div className="card-h sticky top-0 bg-white">
            <div className="min-w-0">
              <div className="eyebrow !text-[10px]" style={{ color: TYPE_COLORS[sel.type] }}>{pretty(sel.type)}</div>
              <div className="font-semibold text-[14px] truncate">{sel.label}</div>
            </div>
            <button className="btn-ghost !px-1.5" onClick={() => setSel(null)}><X size={16} /></button>
          </div>
          <div className="p-4 space-y-3">
            {sel.type === 'Decision' && <Link to={`/app/decisions/${sel.id}`} className="btn-primary w-full">Open decision <ExternalLink size={13} /></Link>}
            {sel.data.source_system && <SourceBadge source={sel.data.source_system} />}
            <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 text-[12px]">
              {Object.entries(sel.data).filter(([, v]) => v !== null && v !== undefined && v !== '' && typeof v !== 'object').map(([k, v]) => (
                <div key={k} className="contents"><dt className="text-ink-3">{pretty(k)}</dt>
                  <dd className="text-ink break-words">{/_at$|^at$/.test(k) ? fmtDate(String(v), true) : String(v)}</dd></div>
              ))}
            </dl>
            {src && (
              <div>
                <div className="eyebrow mb-1.5">Source record · provenance</div>
                <div className="text-[12px] text-ink-2 mb-2">{src.resource_type}/{src.resource_id} from <b>{src.source_system}</b>, ingested {fmtDate(src.ingested_at, true)}</div>
                <Json value={src.raw} className="max-h-[320px] text-[11px]" />
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  )
}
