import { Background, BackgroundVariant, Controls, Handle, MarkerType, Position, ReactFlow, type Edge, type Node, type NodeProps } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {
  Activity, AlertTriangle, ArrowUpRight, Bot, CalendarClock, ClipboardList, FileText, HeartPulse, MessageSquare,
  FlaskConical, Pause, Pill, Play, Scissors, Send, Stethoscope, X, Zap, type LucideIcon,
} from 'lucide-react'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTheme } from '../hooks/useTheme'
import { api } from '../services/api'
import type { GraphEdge, GraphNode } from '../types'
import { buildSteps, graphAt } from './timeMachine'
import { Json, SourceBadge, StatusPill, cx, fmtDate, pretty } from './ui'
import WhatIfPanel from './WhatIfPanel'

/** One hue per clinical domain. Mid-tone values that read on both light and dark canvases. */
export const TYPE_COLORS: Record<string, string> = {
  Condition: '#8B5CF6', MedicationOrder: '#E5484D', Medication: '#F87171', Allergy: '#F59E0B',
  Observation: '#14B8A6', DiagnosticReport: '#14B8A6', Encounter: '#64748B', Procedure: '#A855F7',
  CarePlan: '#22C55E', Document: '#94A3B8', Appointment: '#3B82F6', Referral: '#06B6D4', Communication: '#6366F1',
  Decision: '#E5484D', DependencyScope: '#71717A', ChangeEvent: '#E5484D', Patient: '#E5484D',
}
const TYPE_ICONS: Record<string, LucideIcon> = {
  Condition: HeartPulse, MedicationOrder: Pill, Medication: Pill, Allergy: AlertTriangle, Observation: Activity,
  DiagnosticReport: Activity, Encounter: Stethoscope, Procedure: Scissors, CarePlan: ClipboardList, Document: FileText,
  Appointment: CalendarClock, Referral: Send, Communication: MessageSquare, Decision: Bot, ChangeEvent: Zap,
}
const TYPE_LABEL: Record<string, string> = { MedicationOrder: 'Medication', Observation: 'Lab / vital', CarePlan: 'Care plan', DependencyScope: 'Scope', ChangeEvent: 'Change' }

type NData = { node?: GraphNode; selected?: boolean; hot?: boolean; ghost?: boolean; wouldStale?: boolean; title?: string; count?: number; color?: string }

const center = { left: '50%', top: '50%', transform: 'translate(-50%,-50%)' }
const Handles = () => (<>
  <Handle type="target" position={Position.Left} className="!opacity-0 !border-0 !w-1 !h-1" style={center} />
  <Handle type="source" position={Position.Right} className="!opacity-0 !border-0 !w-1 !h-1" style={center} />
</>)

const PatientNode = memo(({ data }: NodeProps<Node<NData>>) => {
  const n = data.node!
  const initials = n.label.split(' ').map(w => w[0]).join('').slice(0, 2)
  return (
    <div className="flex flex-col items-center gap-2 w-[150px]">
      <Handles />
      <div className={cx('relative w-[72px] h-[72px] rounded-full grid place-items-center bg-surface border-2 border-brand-500 shadow-pop', data.selected && 'ring-4 ring-brand-500/25')}>
        <span className="absolute -inset-2 rounded-full border border-brand-500/20" />
        <span className="font-display text-[22px] font-semibold text-ink tracking-tight">{initials}</span>
      </div>
      <div className="text-center">
        <div className="font-display text-[15px] font-semibold text-ink leading-tight">{n.label}</div>
        <div className="font-mono text-[10.5px] text-ink-3 mt-0.5">{n.data.mrn ?? n.id}</div>
      </div>
    </div>
  )
})

const FactNode = memo(({ data }: NodeProps<Node<NData>>) => {
  const n = data.node!
  const color = TYPE_COLORS[n.type] ?? '#71717A'
  const Icon = TYPE_ICONS[n.type] ?? FileText
  const value = n.data.value && ['Observation', 'MedicationOrder', 'Allergy'].includes(n.type) ? `${n.data.value}${n.data.unit ? ` ${n.data.unit}` : ''}` : null
  const inactive = ['stopped', 'completed', 'inactive', 'resolved', 'cancelled', 'noshow'].includes(String(n.data.status))
  return (
    <div className={cx('group flex items-center gap-2 pl-1.5 pr-3 h-[34px] rounded-full bg-surface border transition-all max-w-[260px]',
      data.selected ? 'border-ink-3 shadow-pop' : 'border-line shadow-card hover:border-line-strong',
      data.hot && '!border-brand-500 ring-4 ring-brand-500/20', n.data.superseded_at && 'opacity-45',
      data.ghost && '!border-dashed !border-ink-4 !bg-transparent !shadow-none opacity-70')}>
      <Handles />
      <span className="w-[22px] h-[22px] rounded-full grid place-items-center shrink-0" style={{ background: `${color}1f`, color }}><Icon size={12.5} strokeWidth={2.2} /></span>
      <span className={cx('text-[12px] font-medium text-ink truncate', inactive && 'line-through decoration-ink-4 text-ink-3')}>{n.label}</span>
      {value && <span className="font-mono text-[10.5px] text-ink-3 truncate shrink-0 max-w-[90px]">{value}</span>}
      {data.ghost && <span className="font-mono text-[9px] px-1 rounded bg-ink/10 text-ink-2 shrink-0">NOT YET KNOWN</span>}
      {n.data.source_system === 'salesforce_simulated' && <span className="font-mono text-[9px] px-1 rounded bg-warn/15 text-warn shrink-0">CRM</span>}
    </div>
  )
})

const ScopeNode = memo(({ data }: NodeProps<Node<NData>>) => {
  const n = data.node!
  const domain = String(n.data.domain ?? n.label).replace(/_/g, ' ')
  return (
    <div className={cx('flex items-center gap-1.5 h-[26px] px-2.5 rounded-md border border-dashed bg-canvas font-mono text-[10.5px] text-ink-3',
      data.hot ? 'border-brand-500 text-brand-600' : 'border-line-strong', data.selected && 'ring-2 ring-ink-4/40')}>
      <Handles />
      <span className="w-1.5 h-1.5 rounded-full bg-current opacity-60" />watches · {domain}
    </div>
  )
})

const DecisionNode = memo(({ data }: NodeProps<Node<NData>>) => {
  const n = data.node!
  const stale = n.data.status === 'STALE'
  return (
    <div className={cx('w-[244px] rounded-2xl bg-surface border p-3 transition-all',
      stale ? 'border-brand-500 shadow-[0_0_0_4px_rgb(var(--brand-500)/0.15),0_12px_32px_-12px_rgb(var(--brand-500)/0.5)]' : 'border-line shadow-card',
      data.selected && !stale && 'border-ink-3 shadow-pop', n.data.status === 'SUPERSEDED' && 'opacity-50',
      data.wouldStale && !stale && '!border-brand-500 !border-dashed border-2')}>
      <Handles />
      <div className="flex items-center gap-2">
        <span className={cx('w-6 h-6 rounded-lg grid place-items-center', stale ? 'bg-brand-500 text-white' : 'bg-surface-2 text-ink-2')}><Bot size={13} /></span>
        <span className="font-mono text-[10.5px] text-ink-3 truncate">{n.data.agent_id} · v{n.data.version}</span>
      </div>
      <div className="mt-2 text-[12.5px] font-medium text-ink leading-snug line-clamp-2">{n.label}</div>
      {data.wouldStale && !stale && <div className="mt-2 text-[11px] font-medium text-brand-600">Would go stale (preview)</div>}
      <div className="mt-2.5 flex items-center justify-between"><StatusPill status={n.data.status} />
        {n.data.findings_count !== undefined && <span className="text-[11px] text-ink-4">{n.data.findings_count} findings</span>}</div>
    </div>
  )
})

const ChangeNode = memo(({ data }: NodeProps<Node<NData>>) => {
  const n = data.node!
  return (
    <div className={cx('flex items-center gap-2 h-[34px] pl-1.5 pr-3 rounded-full bg-brand-500 text-white shadow-[0_8px_24px_-8px_rgb(var(--brand-500)/0.8)] max-w-[300px]', data.selected && 'ring-4 ring-brand-500/30')}>
      <Handles />
      <span className="relative w-[22px] h-[22px] rounded-full bg-white/20 grid place-items-center"><Zap size={12} />
        <span className="absolute inset-0 rounded-full bg-white/30 animate-ping" /></span>
      <span className="text-[12px] font-medium truncate">{n.label}</span>
    </div>
  )
})

const ClusterLabel = memo(({ data }: NodeProps<Node<NData>>) => (
  <div className="flex items-center gap-1.5 text-[11px] font-medium text-ink-3 pointer-events-none whitespace-nowrap">
    <span className="w-1.5 h-1.5 rounded-full" style={{ background: data.color }} />{data.title}
    <span className="text-ink-4 font-normal">{data.count}</span>
  </div>
))

const nodeTypes = { patient: PatientNode, fact: FactNode, scope: ScopeNode, decision: DecisionNode, change: ChangeNode, cluster: ClusterLabel }
const kindOf = (t: string) => t === 'Patient' ? 'patient' : t === 'Decision' ? 'decision' : t === 'DependencyScope' ? 'scope' : t === 'ChangeEvent' ? 'change' : 'fact'

// Clinical domains fan out around the patient (left half); scopes and decisions run in columns on the right.
const GROUPS: { title: string; types: string[]; angle: number }[] = [
  { title: 'Allergies', types: ['Allergy'], angle: 92 },
  { title: 'Conditions', types: ['Condition'], angle: 124 },
  { title: 'Medications', types: ['MedicationOrder', 'Medication'], angle: 158 },
  { title: 'Labs & vitals', types: ['Observation', 'DiagnosticReport'], angle: 192 },
  { title: 'Encounters', types: ['Encounter', 'Procedure'], angle: 224 },
  { title: 'Care plans & notes', types: ['CarePlan', 'Document'], angle: 254 },
  { title: 'Appointments & outreach', types: ['Appointment', 'Referral', 'Communication'], angle: 284 },
]

function layout(nodes: GraphNode[]) {
  const pos: Record<string, { x: number; y: number }> = {}
  const clusters: Node<NData>[] = []
  const p = nodes.find(n => n.type === 'Patient')
  if (p) pos[p.id] = { x: -75, y: -60 }
  const R = 360, GAP = 42
  for (const g of GROUPS) {
    const list = nodes.filter(n => g.types.includes(n.type) && n.type !== 'Medication')
    if (!list.length) continue
    const a = (g.angle * Math.PI) / 180
    const cx = Math.cos(a) * R * 1.25 - 150, cy = -Math.sin(a) * R * 0.9
    const top = cy - ((list.length - 1) / 2) * GAP
    list.forEach((n, i) => { pos[n.id] = { x: cx, y: top + i * GAP } })
    clusters.push({ id: `cluster-${g.title}`, type: 'cluster', position: { x: cx + 6, y: top - 26 }, selectable: false, draggable: false,
      data: { title: g.title, count: list.length, color: TYPE_COLORS[g.types[0]] } })
  }
  // Shared drug concepts sit just outside their order.
  nodes.filter(n => n.type === 'Medication').forEach((m, i) => {
    const order = nodes.find(o => o.type === 'MedicationOrder' && o.data.code && o.data.code === m.data.code)
    const o = order && pos[order.id]
    pos[m.id] = o ? { x: o.x - 270, y: o.y } : { x: -900, y: i * GAP }
  })
  const col = (type: string, x: number, gap: number, y0 = 0) => {
    const list = nodes.filter(n => n.type === type)
    list.forEach((n, i) => { pos[n.id] = { x, y: y0 + (i - (list.length - 1) / 2) * gap } })
  }
  col('DependencyScope', 300, 40)
  col('Decision', 540, 160)
  col('ChangeEvent', 220, 60, -330)
  return { pos, clusters }
}

const EDGE: Record<string, { stroke: string; width?: number; dash?: string; animated?: boolean; label?: string }> = {
  INVALIDATES: { stroke: 'rgb(var(--brand-500))', width: 2, animated: true, label: 'invalidates' },
  AFFECTS: { stroke: 'rgb(var(--brand-500))', width: 1.6, animated: true },
  DEPENDS_ON_DECISION: { stroke: 'rgb(var(--ink-3))', width: 1.6, label: 'depends on' },
  WATCHES: { stroke: 'rgb(var(--ink-4))', dash: '4 4' },
  DEPENDS_ON: { stroke: 'rgb(var(--ink-4))', dash: '2 5' },
  SUPERSEDES: { stroke: 'rgb(var(--warn))', dash: '6 3', label: 'supersedes' },
  REFERS_TO: { stroke: 'rgb(var(--line-strong))', dash: '3 3' },
}

export default function GraphView({ patientId, height, fill, toolbar }: { patientId: string; height?: number; fill?: boolean; toolbar?: React.ReactNode }) {
  const [g, setG] = useState<{ nodes: GraphNode[]; edges: GraphEdge[] } | null>(null)
  const [mode, setMode] = useState<'current' | 'history' | 'time'>('current')
  const history = mode !== 'current'
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [whatIf, setWhatIf] = useState(false)
  const [impact, setImpact] = useState<string[]>([])
  const [sel, setSel] = useState<GraphNode | null>(null)
  const [src, setSrc] = useState<any>(null)
  const [showDeps, setShowDeps] = useState(false)
  const { theme } = useTheme()

  useEffect(() => {
    const load = () => api.graph(patientId, history).then(setG).catch(() => setG(null))
    load()
    window.addEventListener('mc:changed', load)
    return () => window.removeEventListener('mc:changed', load)
  }, [patientId, history])
  useEffect(() => { setSel(null); setPlaying(false) }, [patientId])

  const steps = useMemo(() => (g && mode === 'time' ? buildSteps(g.nodes) : []), [g, mode])
  useEffect(() => { setStep(Math.max(0, steps.length - 1)) }, [steps.length])
  // Playback: quick through clinical history, a pause on each decision, arrival and change.
  const timer = useRef<number>()
  useEffect(() => {
    if (!playing) return
    if (step >= steps.length - 1) { setPlaying(false); return }
    const next = steps[step + 1]
    timer.current = window.setTimeout(() => setStep(s => s + 1), next.kind === 'clinical' ? 70 : 1400)
    return () => window.clearTimeout(timer.current)
  }, [playing, step, steps])
  useEffect(() => {
    setSrc(null)
    if (sel && kindOf(sel.type) === 'fact' && sel.type !== 'Medication') api.source(sel.id).then(setSrc).catch(() => {})
  }, [sel])

  const { nodes, edges, stats } = useMemo((): { nodes: Node<NData>[]; edges: Edge[]; stats: { nodes: number; edges: number; stale: number; ghosts: number } | null } => {
    if (!g) return { nodes: [], edges: [], stats: null }
    const at = mode === 'time' && steps[step] ? graphAt(g.nodes, g.edges, steps[step].t) : null
    const view = at ?? g
    const wouldStale = new Set(impact)
    const hot = new Set<string>()
    view.edges.filter(e => e.type === 'AFFECTS' || e.type === 'INVALIDATES').forEach(e => { hot.add(e.source); hot.add(e.target) })
    const { pos, clusters } = layout(view.nodes)
    const nodes: Node<NData>[] = [...clusters, ...view.nodes.map(n => ({
      id: n.id, type: kindOf(n.type), position: pos[n.id] ?? { x: 0, y: 0 },
      data: { node: n, selected: sel?.id === n.id, hot: hot.has(n.id) && n.type !== 'Decision',
        ghost: at?.state.get(n.id) === 'ghost', wouldStale: wouldStale.has(n.id) },
      zIndex: n.type === 'Decision' || n.type === 'ChangeEvent' ? 2 : 1,
    }))]
    const edges: Edge[] = view.edges
      .filter(e => showDeps || e.type !== 'DEPENDS_ON')
      .map((e, i) => {
        const s = EDGE[e.type] ?? { stroke: 'rgb(var(--line-strong))' }
        const radial = e.type.startsWith('HAS_')
        return {
          id: `${e.source}-${e.target}-${e.type}-${i}`, source: e.source, target: e.target,
          type: radial ? 'straight' : 'default', animated: s.animated,
          style: { stroke: s.stroke, strokeWidth: s.width ?? 1, strokeDasharray: s.dash },
          markerEnd: radial ? undefined : { type: MarkerType.ArrowClosed, width: 12, height: 12, color: s.stroke },
          label: s.label, labelStyle: { fontSize: 10, fontFamily: 'JetBrains Mono', fill: 'rgb(var(--ink-3))' },
          labelBgStyle: { fill: 'rgb(var(--canvas))' }, labelBgPadding: [4, 2] as [number, number], labelBgBorderRadius: 4,
          zIndex: s.animated ? 1 : 0,
        }
      })
    const stale = view.nodes.filter(n => n.type === 'Decision' && n.data.status === 'STALE').length
    const ghosts = at ? [...at.state.values()].filter(v => v === 'ghost').length : 0
    return { nodes, edges, stats: { nodes: view.nodes.length, edges: view.edges.length, stale, ghosts } }
  }, [g, sel, showDeps, mode, steps, step, impact])

  const legend = GROUPS.filter(gr => g?.nodes.some(n => gr.types.includes(n.type)))

  return (
    <div className={cx('relative bg-canvas overflow-hidden', mode === 'time' && 'mc-timemachine', fill ? 'h-full' : 'rounded-xl border border-line')} style={fill ? undefined : { height: height ?? 640 }}>
      <div className="absolute top-3 left-3 right-3 z-10 flex flex-wrap gap-2 items-center pointer-events-none">
        <div className="flex flex-wrap gap-2 items-center pointer-events-auto">
          {toolbar}
          <div className="seg">
            <button type="button" data-on={mode === 'current'} onClick={() => setMode('current')}>Current</button>
            <button type="button" data-on={mode === 'history'} onClick={() => setMode('history')}>Full history</button>
            <button type="button" data-on={mode === 'time'} onClick={() => { setMode('time'); setWhatIf(false); setImpact([]) }}>Time machine</button>
          </div>
          {mode !== 'time' && <button type="button" onClick={() => { setWhatIf(v => !v); setImpact([]) }}
            className={cx('h-7 px-2.5 rounded-lg border text-[12px] inline-flex items-center gap-1.5 transition-colors', whatIf ? 'bg-brand-500 text-white border-brand-500' : 'bg-surface border-line text-ink-2 hover:text-ink')}>
            <FlaskConical size={13} />What if…
          </button>}
          <button type="button" onClick={() => setShowDeps(v => !v)}
            className={cx('h-7 px-2.5 rounded-lg border text-[12px] transition-colors', showDeps ? 'bg-ink text-surface border-ink' : 'bg-surface border-line text-ink-3 hover:text-ink')}>
            Evidence edges
          </button>
        </div>
        {stats && (
          <div className="ml-auto flex items-center gap-2 pointer-events-auto">
            {stats.stale > 0 && <span className="h-7 px-2.5 rounded-lg bg-brand-500/10 border border-brand-500/30 text-brand-600 text-[12px] font-medium inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-brand-500 animate-pulse" />{stats.stale} stale decision{stats.stale > 1 ? 's' : ''}</span>}
            {stats.ghosts > 0 && <span className="h-7 px-2.5 rounded-lg border border-dashed border-ink-4 text-ink-2 text-[12px] inline-flex items-center">{stats.ghosts} happened, not yet known</span>}
            <span className="h-7 px-2.5 rounded-lg bg-surface border border-line font-mono text-[11px] text-ink-3 inline-flex items-center">{stats.nodes} nodes · {stats.edges} edges</span>
          </div>
        )}
      </div>

      {mode === 'time' && steps.length > 0 && (
        <div className="absolute bottom-3 left-3 right-16 z-10 rounded-xl bg-surface/90 backdrop-blur border border-line shadow-card px-3 py-2.5 flex items-center gap-3">
          <button type="button" aria-label={playing ? 'Pause' : 'Play'} onClick={() => { if (!playing && step >= steps.length - 1) setStep(0); setPlaying(p => !p) }}
            className="w-8 h-8 rounded-full bg-brand-500 text-white grid place-items-center shrink-0 hover:bg-brand-600">
            {playing ? <Pause size={14} /> : <Play size={14} className="ml-0.5" />}
          </button>
          <div className="w-[120px] sm:w-[190px] shrink-0 min-w-0">
            <div className="font-mono text-[12px] text-ink">{fmtDate(steps[step]?.t, steps[step]?.kind !== 'clinical')}</div>
            <div className={cx('text-[11px] truncate', steps[step]?.kind === 'clinical' ? 'text-ink-3' : 'text-brand-600 font-medium')}>
              {steps[step]?.kind === 'clinical' ? 'Patient history' : steps[step]?.label}</div>
          </div>
          <div className="relative flex-1 h-8 flex items-center">
            <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-1 rounded-full bg-line" />
            {steps.map((s, i) => s.kind !== 'clinical' && (
              <span key={i} title={s.label} className={cx('absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-2 rounded-full pointer-events-none',
                s.kind === 'decision' ? 'bg-ink-2' : s.kind === 'arrival' ? 'border border-ink-3 bg-surface' : 'bg-brand-500')}
                style={{ left: `${(i / Math.max(1, steps.length - 1)) * 100}%` }} />
            ))}
            <input type="range" min={0} max={steps.length - 1} value={step} aria-label="Time"
              onChange={e => { setPlaying(false); setStep(Number(e.target.value)) }}
              className="relative w-full accent-[rgb(var(--brand-500))] bg-transparent cursor-pointer" />
          </div>
        </div>
      )}

      {whatIf && mode !== 'time' && <WhatIfPanel patientId={patientId} onImpact={setImpact} onClose={() => { setWhatIf(false); setImpact([]) }} />}

      <div className={cx('absolute bottom-3 left-3 z-10 hidden flex-wrap items-center gap-x-3.5 gap-y-1.5 rounded-xl bg-surface/85 backdrop-blur border border-line px-3 py-2 max-w-[640px]', mode !== 'time' && 'md:flex')}>
        {legend.map(l => <span key={l.title} className="flex items-center gap-1.5 text-[11px] text-ink-3"><span className="w-2 h-2 rounded-full" style={{ background: TYPE_COLORS[l.types[0]] }} />{l.title}</span>)}
        <span className="flex items-center gap-1.5 text-[11px] text-ink-3"><span className="w-3 border-t border-dashed border-ink-4" />watches</span>
        <span className="flex items-center gap-1.5 text-[11px] text-brand-600"><span className="w-3 border-t-2 border-brand-500" />invalidates</span>
      </div>

      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} colorMode={theme} fitView fitViewOptions={{ padding: 0.08 }}
        minZoom={0.2} maxZoom={1.8} onNodeClick={(_, n) => (n.data as NData).node && setSel((n.data as NData).node!)}
        onPaneClick={() => setSel(null)} nodesDraggable proOptions={{ hideAttribution: true }} className="!bg-transparent">
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color="rgb(var(--dot))" />
        <Controls showInteractive={false} position="bottom-right" className="!shadow-card !rounded-lg overflow-hidden !border !border-line" />
      </ReactFlow>

      {sel && (
        <aside className="absolute top-3 right-3 bottom-3 w-[360px] max-w-[calc(100%-24px)] z-20 rounded-2xl bg-surface border border-line shadow-pop overflow-hidden flex flex-col animate-fadeUp">
          <div className="flex items-start gap-3 px-4 pt-4 pb-3 border-b border-line">
            <span className="w-8 h-8 rounded-xl grid place-items-center shrink-0" style={{ background: `${TYPE_COLORS[sel.type] ?? '#71717A'}1f`, color: TYPE_COLORS[sel.type] ?? '#71717A' }}>
              {(() => { const I = TYPE_ICONS[sel.type] ?? FileText; return <I size={15} /> })()}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[11.5px] text-ink-3">{TYPE_LABEL[sel.type] ?? pretty(sel.type)}</div>
              <div className="font-medium text-[14px] text-ink leading-snug">{sel.label}</div>
            </div>
            <button type="button" className="btn-ghost !px-1.5 !h-7" onClick={() => setSel(null)} aria-label="Close"><X size={15} /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {sel.type === 'Decision' && <Link to={`/app/decisions/${sel.id}`} className="btn-primary w-full">Open decision <ArrowUpRight size={14} /></Link>}
            {sel.data.source_system && <SourceBadge source={sel.data.source_system} />}
            <dl className="rounded-xl border border-line divide-y divide-line overflow-hidden">
              {Object.entries(sel.data).filter(([, v]) => v !== null && v !== undefined && v !== '' && typeof v !== 'object').map(([k, v]) => (
                <div key={k} className="grid grid-cols-[112px_1fr] gap-3 px-3 py-2 text-[12px]">
                  <dt className="text-ink-3">{pretty(k)}</dt>
                  <dd className="text-ink break-words">{/_at$|^at$/.test(k) ? fmtDate(String(v), true) : String(v)}</dd>
                </div>
              ))}
            </dl>
            {src && (
              <div>
                <div className="text-[12px] font-medium text-ink mb-1">Source record</div>
                <div className="text-[12px] text-ink-3 mb-2">{src.resource_type}/{src.resource_id} from {src.source_system}, ingested {fmtDate(src.ingested_at, true)}</div>
                <Json value={src.raw} className="max-h-[320px] text-[11px]" />
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  )
}
