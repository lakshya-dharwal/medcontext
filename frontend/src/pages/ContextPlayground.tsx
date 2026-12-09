import { Play, Terminal } from 'lucide-react'
import { useState } from 'react'
import { Badge, Json, RecordHeader, SourceBadge, Tabs, cx } from '../components/ui'
import { useApi } from '../hooks/useApi'
import { api } from '../services/api'
import type { ContextPackage } from '../types'

const DOMAINS = ['medications', 'allergies', 'conditions', 'labs', 'encounters', 'care_plans', 'appointments', 'communications', 'referrals', 'procedures', 'documents']

export default function ContextPlayground() {
  const pts = useApi(() => api.patients())
  const [form, setForm] = useState({ patient_id: 'pt-maria', agent_id: 'my_agent', task: 'Review documented medication-related information',
    include: ['medications', 'allergies', 'conditions', 'labs'], as_of: '', known_at: '' })
  const [res, setRes] = useState<ContextPackage | null>(null)
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState('facts')
  const [lang, setLang] = useState('curl')
  const body = { ...form, as_of: form.as_of ? new Date(form.as_of).toISOString() : null, known_at: form.known_at ? new Date(form.known_at).toISOString() : null }

  async function run() { setBusy(true); try { setRes(await api.context(body)) } finally { setBusy(false) } }
  const toggle = (d: string) => setForm(f => ({ ...f, include: f.include.includes(d) ? f.include.filter(x => x !== d) : [...f.include, d] }))
  const snippet = lang === 'curl'
    ? `curl -X POST http://localhost:8000/v1/context/retrieve \\\n  -H 'Content-Type: application/json' \\\n  -d '${JSON.stringify(body)}'`
    : `from medcontext import MedContext\n\nmc = MedContext("http://localhost:8000")\nctx = mc.get_context(\n    patient_id="${form.patient_id}",\n    agent_id="${form.agent_id}",\n    task="${form.task}",\n    include=${JSON.stringify(form.include)},${body.as_of ? `\n    as_of="${body.as_of}",` : ''}${body.known_at ? `\n    known_at="${body.known_at}",` : ''}\n)\nprint(ctx.context_id, len(ctx.facts))`

  return (
    <div className="max-w-[1500px] mx-auto space-y-3">
      <RecordHeader icon={<Terminal size={18} />} object="Developer tools" title="Context playground">
        <p className="text-ink-3 mt-3 max-w-[900px]">Configure a context request exactly as an agent would. Use <b>as of</b> for clinical point-in-time and <b>known at</b> to replay what the system knew at a past moment.</p>
      </RecordHeader>
      <div className="grid lg:grid-cols-[380px_1fr] gap-3">
        <div className="card p-4 space-y-3 self-start">
          <div><label className="label">Patient</label>
            <select className="input" value={form.patient_id} onChange={e => setForm({ ...form, patient_id: e.target.value })}>
              {(pts.data ?? []).map(p => <option key={p.id} value={p.id}>{p.name} · {p.mrn}</option>)}
            </select></div>
          <div><label className="label">Agent ID</label><input className="input code" value={form.agent_id} onChange={e => setForm({ ...form, agent_id: e.target.value })} /></div>
          <div><label className="label">Task</label><input className="input" value={form.task} onChange={e => setForm({ ...form, task: e.target.value })} /></div>
          <div><label className="label">Include domains</label>
            <div className="flex flex-wrap gap-1.5">
              {DOMAINS.map(d => <button key={d} onClick={() => toggle(d)} className={cx('h-7 px-2 rounded-md border text-[12px]', form.include.includes(d) ? 'bg-brand-50 border-brand-300 text-brand-800 font-medium' : 'border-line text-ink-3 hover:bg-canvas')}>{d}</button>)}
            </div></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="label">As of (clinical)</label><input type="datetime-local" className="input !text-[12px]" value={form.as_of} onChange={e => setForm({ ...form, as_of: e.target.value })} /></div>
            <div><label className="label">Known at (system)</label><input type="datetime-local" className="input !text-[12px]" value={form.known_at} onChange={e => setForm({ ...form, known_at: e.target.value })} /></div>
          </div>
          <button className="btn-primary w-full !h-9" onClick={run} disabled={busy}><Play size={14} />{busy ? 'Retrieving…' : 'Retrieve context'}</button>
          <div className="pt-2 border-t border-line">
            <div className="flex gap-1 mb-2">{['curl', 'python'].map(l => <button key={l} onClick={() => setLang(l)} className={cx('code text-[11px] px-2 h-6 rounded', lang === l ? 'bg-ink text-white' : 'text-ink-3 hover:bg-canvas')}>{l}</button>)}</div>
            <pre className="code text-[11px] bg-night text-white/85 rounded-md p-3 overflow-x-auto whitespace-pre">{snippet}</pre>
          </div>
        </div>
        <div className="card overflow-hidden min-h-[480px]">
          {!res ? <div className="h-full grid place-items-center text-ink-3 p-10 text-center">Run a request to see the context package.<br /><span className="text-[12px]">Every fact comes back with its source record.</span></div> : (
            <>
              <div className="px-4 py-3 border-b border-line flex flex-wrap gap-2 items-center">
                <span className="code font-medium">{res.context_id}</span>
                <Badge mono>rev {res.graph_revision}</Badge><Badge mono>{res.facts.length} facts</Badge>
                <Badge tone="ok" mono>{res.retrieval_latency_ms} ms</Badge>
                <Badge tone="brand" mono>~{res.token_estimate} tok · {Math.round((res.token_estimate / res.full_chart_token_estimate) * 100)}% of raw chart</Badge>
              </div>
              <Tabs value={view} onChange={setView} tabs={[
                { id: 'facts', label: `Facts (${res.facts.length})` }, { id: 'missing', label: `Missing (${res.missing_information.length})` },
                { id: 'conflicts', label: `Conflicts (${res.conflicts.length})` }, { id: 'scopes', label: 'Dependency scopes' },
                { id: 'decisions', label: `Prior decisions (${res.previous_decisions.length})` }, { id: 'json', label: 'Raw JSON' },
              ]} />
              {view === 'facts' && (
                <div className="overflow-x-auto"><table className="tbl w-full">
                  <thead><tr><th>Domain</th><th>Fact</th><th>Value</th><th>Status</th><th>Effective</th><th>Source</th></tr></thead>
                  <tbody>{res.facts.map(f => (
                    <tr key={f.id}><td><Badge mono>{f.domain}</Badge></td><td className="font-medium">{f.display ?? f.code}<div className="code text-[10.5px] text-ink-4">{f.id}</div></td>
                      <td>{f.value} {f.unit}</td><td className="text-ink-3">{f.status}</td><td className="text-ink-3 whitespace-nowrap">{f.effective_at?.slice(0, 10)}</td>
                      <td><SourceBadge source={f.source_system} /></td></tr>))}</tbody>
                </table></div>
              )}
              {view === 'missing' && <div className="p-4 space-y-2">{res.missing_information.length ? res.missing_information.map(m => (
                <div key={m.domain} className={cx('rounded-md border px-3 py-2.5', m.required_for_safety ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-canvas border-line')}>
                  <b>{m.domain}</b>{m.required_for_safety && ' · safety-relevant'}: {m.note}</div>)) : <div className="text-ink-3">Every requested domain has data.</div>}</div>}
              {view === 'conflicts' && <div className="p-4">{res.conflicts.length ? <Json value={res.conflicts} /> : <div className="text-ink-3">No cross-source conflicts.</div>}</div>}
              {view === 'scopes' && <div className="p-4"><Json value={res.dependency_scopes} /><p className="text-ink-3 mt-2">Decisions recorded with this context watch these scopes.</p></div>}
              {view === 'decisions' && <div className="p-4"><Json value={res.previous_decisions} /></div>}
              {view === 'json' && <div className="p-4"><Json value={res} className="max-h-[640px]" /></div>}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
