import { Bot, Play } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useToast } from '../components/Toast'
import { Badge, RecordHeader, StatusPill, ago } from '../components/ui'
import { notifyChanged, useApi } from '../hooks/useApi'
import { api } from '../services/api'

function AgentCard({ a, patients }: { a: any; patients: { id: string; name: string }[] }) {
  const [pid, setPid] = useState('pt-maria')
  const [busy, setBusy] = useState(false)
  const mem = useApi(() => api.agentMemory(a.id), [a.id])
  const toast = useToast()
  const nav = useNavigate()
  async function run() {
    setBusy(true)
    try {
      const r = await api.runAgent(a.id, pid)
      notifyChanged()
      toast({ tone: 'ok', title: r.decision.title, body: `${r.context.facts.length} facts in ${r.context.retrieval_latency_ms}ms` })
      nav(`/app/decisions/${r.decision.id}`)
    } finally { setBusy(false) }
  }
  return (
    <div className="card flex flex-col">
      <div className="p-4 border-b border-line">
        <div className="flex items-center gap-2"><div className="w-8 h-8 rounded-xl bg-brand-500/10 text-brand-600 grid place-items-center"><Bot size={16} /></div>
          <div><div className="font-semibold text-[14px]">{a.name}</div><div className="code text-[11px] text-ink-3">{a.id} · {a.runs} runs</div></div></div>
        <p className="text-ink-3 mt-2 leading-relaxed">{a.description}</p>
        <div className="flex flex-wrap gap-1 mt-2">{(a.domains ?? []).map((d: string) => <Badge key={d} mono>{d}</Badge>)}</div>
      </div>
      {a.builtin && (
        <div className="p-4 border-b border-line flex gap-2">
          <select className="input" value={pid} onChange={e => setPid(e.target.value)}>{patients.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <button className="btn-primary" onClick={run} disabled={busy}><Play size={13} />{busy ? 'Running' : 'Run'}</button>
        </div>
      )}
      <div className="flex-1">
        <div className="px-4 pt-3 eyebrow !text-[10px]">Decision memory</div>
        <div className="divide-y divide-line">
          {(mem.data?.decisions ?? []).slice(0, 5).map(d => (
            <Link key={d.id} to={`/app/decisions/${d.id}`} className="block px-4 py-2 hover:bg-surface-2">
              <div className="flex justify-between gap-2"><span className="truncate">{d.title}</span><StatusPill status={d.status} /></div>
              <div className="text-[11.5px] text-ink-3">{d.patient_name} · {ago(d.created_at)}</div>
            </Link>
          ))}
          {mem.data && !mem.data.decisions.length && <div className="px-4 py-3 text-ink-3">No runs yet.</div>}
        </div>
      </div>
    </div>
  )
}

export default function Agents() {
  const ag = useApi(api.agents)
  const pts = useApi(() => api.patients())
  return (
    <div className="max-w-[1400px] mx-auto space-y-3">
      <RecordHeader icon={<Bot size={18} />} object="Agent workspace" title="Connected agents">
        <p className="text-ink-3 mt-3 max-w-[900px]">These demo agents are consumers of MedContext: they see patients only through the context API, cite the facts they used, register dependencies, and always route consequential actions to human review. External agents register via <span className="code">POST /v1/agents/register</span>.</p>
      </RecordHeader>
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
        {(ag.data ?? []).map(a => <AgentCard key={a.id} a={a} patients={pts.data ?? []} />)}
      </div>
    </div>
  )
}
