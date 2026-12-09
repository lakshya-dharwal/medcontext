import { Database, Play, Search, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge, RecordHeader, SourceBadge, StatusPill, cx, fmtDate } from '../components/ui'
import { useApi } from '../hooks/useApi'
import { ApiError, api } from '../services/api'
import type { CypherResult, SearchResponse } from '../types'

const ASK = ['kidney function', 'blood thinner', 'missed cardiology appointment', 'diabetes medication', 'allergy']

const EXAMPLES: { label: string; q: string }[] = [
  { label: 'Decisions and what they watch', q: `MATCH (d:Decision)-[:WATCHES]->(s:DependencyScope)
RETURN d.agent_id AS agent, d.status AS status, d.patient_id AS patient,
       collect(s.domain) AS watches
ORDER BY patient, agent` },
  { label: 'Why a decision went stale', q: `// Empty until you apply a scenario on a patient page
MATCH (f:ClinicalFact)<-[:AFFECTS]-(c:ChangeEvent)-[:INVALIDATES]->(d:Decision)
RETURN f.display AS new_fact, c.kind AS change, d.agent_id AS decision,
       d.status AS status, d.stale_reason AS reason
ORDER BY c.revision DESC LIMIT 20` },
  { label: 'Staleness propagation chain', q: `MATCH path = (down:Decision)-[:DEPENDS_ON_DECISION*1..6]->(up:Decision)
RETURN down.agent_id AS downstream, up.agent_id AS upstream,
       length(path) AS hops, down.status AS downstream_status` },
  { label: 'Fact provenance (Maria)', q: `MATCH (:Patient {id:'pt-maria'})-[r]->(f:ClinicalFact)-[:DERIVED_FROM]->(s:SourceRecord)
WHERE f.superseded_at IS NULL AND NOT f:Observation
RETURN type(r) AS rel, f.display AS fact, f.status AS status, s.source_system AS source
ORDER BY rel` },
  { label: 'Version history (what changed)', q: `// Empty until a scenario updates an existing fact (e.g. warfarin dose change)
MATCH (new:ClinicalFact)-[:SUPERSEDES]->(old:ClinicalFact)
RETURN new.display AS fact, old.value AS before, new.value AS after,
       old.ingested_at AS was_known, new.ingested_at AS now_known` },
  { label: 'Same drug across patients', q: `MATCH (p:Patient)-[:HAS_MEDICATION_ORDER]->(o)-[:REFERS_TO]->(m:Medication)
WHERE o.superseded_at IS NULL
RETURN m.display AS medication, collect(DISTINCT p.name) AS patients, count(DISTINCT p) AS n
ORDER BY n DESC` },
  { label: 'Vector index, from Cypher', q: `// Facts whose embeddings sit nearest to Robert's warfarin order
MATCH (seed:MedicationOrder {patient_id:'pt-robert'}) WHERE seed.display STARTS WITH 'warfarin' AND seed.superseded_at IS NULL
CALL db.index.vector.queryNodes('fact_embedding', 40, seed.embedding) YIELD node, score
WHERE node.superseded_at IS NULL AND node <> seed
RETURN node.patient_id AS patient, node.label AS kind, node.display AS similar_fact,
       round(max(score), 3) AS score
ORDER BY score DESC LIMIT 8` },
]

function Cell({ v }: { v: any }) {
  if (v === null || v === undefined) return <span className="text-ink-4">null</span>
  if (Array.isArray(v)) return <span className="flex flex-wrap gap-1">{v.length ? v.map((x, i) => <span key={i} className="code text-[11px] px-1.5 rounded bg-canvas border border-line"><Cell v={x} /></span>) : <span className="text-ink-4">[]</span>}</span>
  if (typeof v === 'object') {
    if (v._kind === 'node') return <span className="code text-[11px]"><span className="text-brand-700">(:{v.labels.join(':')}</span> {v.properties.id ?? v.properties.display ?? ''}<span className="text-brand-700">)</span></span>
    if (v._kind === 'relationship') return <span className="code text-[11px] text-brand-700">-[:{v.type}]-&gt;</span>
    if (v._kind === 'vector') return <span className="code text-[11px] text-ink-3">vector[{v.dimension}]</span>
    if (v._kind === 'path') return <span className="code text-[11px]">path · {v.nodes.length} nodes</span>
    return <span className="code text-[11px]">{JSON.stringify(v)}</span>
  }
  if (typeof v === 'number') return <span className="code">{Number.isInteger(v) ? v : v.toFixed(4)}</span>
  return <span>{String(v)}</span>
}

export default function QueryPage() {
  const pts = useApi(() => api.patients())
  const [q, setQ] = useState('kidney function')
  const [pid, setPid] = useState('pt-maria')
  const [hits, setHits] = useState<SearchResponse | null>(null)
  const [searchErr, setSearchErr] = useState<string | null>(null)
  const [cy, setCy] = useState(EXAMPLES[0].q)
  const [res, setRes] = useState<CypherResult | null>(null)
  const [err, setErr] = useState<{ msg: string; type?: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function ask(text = q, patient = pid) {
    if (!text.trim()) return
    setSearchErr(null)
    try { setHits(await api.search(text, patient || undefined, 6)) }
    catch (e) { setHits(null); setSearchErr(e instanceof ApiError ? `Search failed (HTTP ${e.status}).` : 'Search failed. Is the API running?') }
  }
  async function run(text = cy) {
    setBusy(true); setErr(null)
    try { setRes(await api.cypher(text)) }
    catch (e) {
      setRes(null)
      setErr(e instanceof ApiError ? { msg: e.body?.error ?? `HTTP ${e.status}`, type: e.body?.query_type } : { msg: String(e) })
    } finally { setBusy(false) }
  }
  useEffect(() => { void ask(); void run() }, [])

  return (
    <div className="max-w-[1500px] mx-auto space-y-3">
      <RecordHeader icon={<Database size={18} />} object="Relate" title="Query the graph">
        <p className="text-ink-3 mt-3 max-w-[920px]">Two ways in. <b>Ask by meaning</b> runs Relate's vector index over every current fact, then walks the graph to each fact's source and to the agent decisions that depend on it. The <b>Cypher console</b> runs your query on the live graph; Relate classifies it first and refuses anything that writes.</p>
      </RecordHeader>

      <div className="card">
        <div className="card-h">
          <div className="flex items-center gap-2"><Sparkles size={15} className="text-brand-500" /><span className="card-t">Ask by meaning</span></div>
          <span className="eyebrow !text-[10px]">vector index · fact_embedding</span>
        </div>
        <div className="p-4 space-y-3">
          <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); void ask() }}>
            <div className="relative flex-1 min-w-[260px]">
              <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
              <input className="input !pl-8" value={q} onChange={e => setQ(e.target.value)} placeholder="kidney function" />
            </div>
            <select className="input !w-[220px]" value={pid} onChange={e => { setPid(e.target.value); void ask(q, e.target.value) }}>
              <option value="">All patients</option>
              {(pts.data ?? []).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button type="submit" className="btn-primary">Search</button>
          </form>
          <div className="flex flex-wrap gap-1.5">
            {ASK.map(a => <button type="button" key={a} onClick={() => { setQ(a); void ask(a) }} className={cx('h-7 px-2 rounded-md border text-[12px]', q === a ? 'bg-brand-50 border-brand-300 text-brand-800 font-medium' : 'border-line text-ink-3 hover:bg-canvas')}>{a}</button>)}
          </div>
          {searchErr && <div className="rounded-md border border-brand-200 bg-brand-50 text-brand-800 px-3 py-2 text-[13px]">{searchErr}</div>}
          {hits && (
            <div className="border border-line rounded-md divide-y divide-line">
              {!hits.results.length && <div className="p-4 text-ink-3">No matching facts.</div>}
              {hits.results.map(h => (
                <div key={h.id} className="px-3 py-2.5 grid grid-cols-[64px_1fr_auto] gap-3 items-start">
                  <div>
                    <div className="code text-[12px] font-semibold">{h.score.toFixed(3)}</div>
                    <div className="h-1 rounded bg-canvas mt-1 overflow-hidden"><div className="h-full bg-brand-500" style={{ width: `${Math.max(0, Math.min(1, h.score)) * 100}%` }} /></div>
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium">{h.display}</span>
                      {h.value && <span className="code text-ink-2">{h.value}{h.unit ? ` ${h.unit}` : ''}</span>}
                      <Badge mono>{h.label}</Badge>
                      {h.status && h.status !== 'final' && <Badge tone={h.status === 'stopped' ? 'warn' : 'neutral'}>{h.status}</Badge>}
                      {h.series_count > 1 && <span className="text-[12px] text-ink-3">latest of {h.series_count} readings</span>}
                    </div>
                    <div className="text-[12px] text-ink-3 mt-0.5 flex items-center gap-2 flex-wrap">
                      <Link to={`/app/patients/${h.patient_id}`} className="hover:text-brand-700">{h.patient_name}</Link>
                      <span>·</span><span>{fmtDate(h.effective_at)}</span><span>·</span><SourceBadge source={h.source_system} />
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 max-w-[360px]">
                    {h.used_by.map(d => <Link key={'u' + d.id} to={`/app/decisions/${d.id}`} className="flex items-center gap-1.5 text-[12px] hover:underline"><span className="text-ink-3">used by</span><span className="code">{d.agent_id}</span><StatusPill status={d.status} /></Link>)}
                    {h.watched_by.filter(d => !h.used_by.some(u => u.id === d.id)).map(d => <Link key={'w' + d.id} to={`/app/decisions/${d.id}`} className="flex items-center gap-1.5 text-[12px] hover:underline"><span className="text-ink-3">watched by</span><span className="code">{d.agent_id}</span><StatusPill status={d.status} /></Link>)}
                    {!h.used_by.length && !h.watched_by.length && <span className="text-[12px] text-ink-4">no decisions depend on this</span>}
                  </div>
                </div>
              ))}
              <div className="px-3 py-2 text-[11px] text-ink-3 code flex gap-3 flex-wrap bg-[#FAFAFB]">
                <span>{hits.latency_ms} ms</span><span>{hits.embedding}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="grid lg:grid-cols-[300px_1fr] gap-3">
        <div className="card self-start">
          <div className="card-h"><span className="card-t">Example queries</span></div>
          <div className="divide-y divide-line">
            {EXAMPLES.map(x => (
              <button type="button" key={x.label} onClick={() => { setCy(x.q); void run(x.q) }} className={cx('w-full text-left px-4 py-2.5 text-[13px] hover:bg-canvas', cy === x.q && 'bg-brand-50 text-brand-800 font-medium')}>{x.label}</button>
            ))}
          </div>
        </div>
        <div className="card overflow-hidden">
          <div className="card-h">
            <div className="flex items-center gap-2"><Database size={15} className="text-brand-500" /><span className="card-t">Cypher console</span><Badge mono>read-only</Badge></div>
            <span className="text-[11px] text-ink-3">⌘/Ctrl + Enter to run</span>
          </div>
          <div className="p-4 space-y-3">
            <textarea className="input code !h-auto !py-2 leading-relaxed" rows={6} spellCheck={false} value={cy}
              onChange={e => setCy(e.target.value)}
              onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); void run() } }} />
            <div className="flex items-center gap-2 flex-wrap">
              <button type="button" className="btn-primary" onClick={() => void run()} disabled={busy}><Play size={14} />{busy ? 'Running…' : 'Run'}</button>
              {res && <><Badge tone="ok" mono>query type: {res.query_type}</Badge><Badge mono>{res.row_count} rows</Badge><Badge mono>{res.elapsed_ms} ms</Badge>{res.truncated && <Badge tone="warn">showing first {res.rows.length}</Badge>}</>}
            </div>
            {err && (
              <div className="rounded-md border border-brand-200 bg-brand-50 text-brand-800 px-3 py-2 text-[13px]">
                {err.type && <span className="code font-semibold mr-2">query type: {err.type}</span>}{err.msg}
              </div>
            )}
          </div>
          {res && (
            <div className="overflow-x-auto border-t border-line max-h-[520px]">
              {!res.rows.length ? <div className="p-4 text-ink-3">No rows.</div> : (
                <table className="tbl w-full">
                  <thead><tr>{res.columns.map(c => <th key={c} className="code">{c}</th>)}</tr></thead>
                  <tbody>{res.rows.map((r, i) => <tr key={i}>{res.columns.map(c => <td key={c}><Cell v={r[c]} /></td>)}</tr>)}</tbody>
                </table>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
