import { Cable, RefreshCw, UserX } from 'lucide-react'
import { useState } from 'react'
import { useToast } from '../components/Toast'
import { Badge, RecordHeader, cx } from '../components/ui'
import { notifyChanged, useApi } from '../hooks/useApi'
import { api } from '../services/api'

const ENDPOINTS = [
  ['POST', '/v1/ingest/fhir', 'Ingest a FHIR R4 Bundle or resource (idempotent, versioned)'],
  ['POST', '/v1/ingest/documents', 'Store a clinical document as unverified narrative'],
  ['GET', '/v1/patients/{id}/graph', 'Patient subgraph'], ['GET', '/v1/patients/{id}/timeline', 'All fact versions + change events'],
  ['POST', '/v1/context/retrieve', 'Task-scoped, cited context package (as_of / known_at)'],
  ['GET', '/v1/search', 'Vector search over facts (Relate vector index) + graph expansion'],
  ['POST', '/v1/graph/query', 'Read-only Cypher (Relate classify() refuses writes)'],
  ['POST', '/v1/agents/register', 'Register an external agent'], ['POST', '/v1/agents/run', 'Run a demo agent'],
  ['POST', '/v1/decisions', 'Record a decision with evidence + watched scopes'],
  ['GET', '/v1/decisions/{id}/freshness', 'Has the context changed since?'],
  ['POST', '/v1/decisions/{id}/approve', 'Approve (version-bound, freshness re-checked)'],
  ['POST', '/v1/decisions/{id}/revalidate', 'Selectively re-run the producing agent'],
  ['GET', '/v1/events', 'Change events'], ['GET', '/v1/metrics', 'Measured system metrics'],
]
const MCP_TOOLS = ['get_patient_context', 'get_patient_timeline', 'search_patient_records', 'get_previous_decisions', 'record_agent_decision', 'check_decision_freshness', 'get_source_evidence', 'find_patient', 'query_graph']

export default function Integrations() {
  const { data } = useApi(api.integrations)
  const rev = useApi(api.reviewItems)
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  async function sync() {
    setBusy(true)
    try {
      const r = await api.salesforceSync()
      notifyChanged()
      toast({ tone: 'ok', title: 'Simulated CRM sync complete', body: `${r.created} new · ${r.updated} updated · ${r.unchanged} unchanged · ${r.review_items.length} need identity review` })
    } finally { setBusy(false) }
  }
  return (
    <div className="max-w-[1400px] mx-auto space-y-3">
      <RecordHeader icon={<Cable size={18} />} object="Setup" title="Integrations" />
      <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-3">
        {(data ?? []).map(c => (
          <div key={c.source_system} className="card p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="font-semibold text-[14px]">{c.label}</div>
              <span className={cx('w-2 h-2 rounded-full mt-1.5', c.health.ok ? 'bg-emerald-500' : 'bg-brand-500')} />
            </div>
            <div className="mt-2 flex gap-1 flex-wrap">{c.simulated ? <Badge tone="warn" mono>simulated</Badge> : <Badge tone="ok" mono>live</Badge>}<Badge mono>{c.health.mode}</Badge></div>
            <p className="text-ink-3 mt-2 leading-relaxed text-[12.5px]">{c.health.detail}</p>
            {c.facts > 0 && <div className="mt-2 code text-[12px]">{c.facts} current facts</div>}
            {c.source_system === 'salesforce_simulated' && <button className="btn-neutral mt-3 w-full" onClick={sync} disabled={busy}><RefreshCw size={13} className={busy ? 'animate-spin' : ''} />Run sync</button>}
          </div>
        ))}
      </div>
      <div className="grid lg:grid-cols-[1.4fr_1fr] gap-3">
        <div className="card">
          <div className="card-h"><span className="card-t">REST API · /v1</span><a className="link text-[12px]" href="http://localhost:8000/docs" target="_blank">OpenAPI docs</a></div>
          <table className="tbl w-full"><tbody>
            {ENDPOINTS.map(([m, p, d]) => <tr key={p + m}><td className="w-14"><span className={cx('code text-[10.5px] font-semibold', m === 'GET' ? 'text-sky-700' : 'text-brand-600')}>{m}</span></td><td className="code">{p}</td><td className="text-ink-3">{d}</td></tr>)}
          </tbody></table>
        </div>
        <div className="space-y-3">
          <div className="card">
            <div className="card-h"><div className="flex items-center gap-2"><UserX size={15} className="text-amber-600" /><span className="card-t">Identity review queue</span></div><Badge tone="warn">{rev.data?.length ?? 0}</Badge></div>
            <div className="divide-y divide-line">
              {(rev.data ?? []).map(r => (
                <div key={r.id} className="px-4 py-3">
                  <div className="font-medium">{r.payload.name ?? r.payload.identifier ?? 'Unknown'} <span className="text-ink-3 font-normal">· {r.payload.resource_type} from {r.payload.source_system}</span></div>
                  <div className="text-[12px] text-amber-800 mt-0.5">{r.reason}</div>
                  {r.payload.candidates?.map((c: any) => <div key={c.patient_id} className="text-[12px] text-ink-3 mt-0.5">Possible match: {c.name} ({c.patient_id}) · similarity {c.similarity}. Not merged.</div>)}
                </div>
              ))}
            </div>
          </div>
          <div className="card">
            <div className="card-h"><span className="card-t">MCP tools</span><Badge mono>stdio</Badge></div>
            <div className="p-4 flex flex-wrap gap-1.5">{MCP_TOOLS.map(t => <span key={t} className="code text-[11.5px] bg-canvas border border-line rounded px-2 py-0.5">{t}</span>)}</div>
            <div className="px-4 pb-4 text-ink-3 text-[12px]">Run <span className="code">python -m mcp_server</span> and point any MCP client at it.</div>
          </div>
        </div>
      </div>
    </div>
  )
}
