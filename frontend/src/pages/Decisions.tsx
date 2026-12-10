import { ClipboardCheck } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { Count, RecordHeader, Spinner, StatusPill, Tabs, ago } from '../components/ui'
import { useApi } from '../hooks/useApi'
import { api } from '../services/api'

const FILTERS = [
  { id: '', label: 'All' }, { id: 'PENDING_REVIEW', label: 'Pending review' }, { id: 'STALE', label: 'Stale' },
  { id: 'APPROVED', label: 'Approved' }, { id: 'SUPERSEDED', label: 'Superseded' }, { id: 'REJECTED', label: 'Rejected' },
]

export default function Decisions() {
  const [sp, setSp] = useSearchParams()
  const status = sp.get('status') ?? ''
  const patient = sp.get('patient_id') ?? ''
  const { data, loading } = useApi(() => api.decisions({ ...(status && { status }), ...(patient && { patient_id: patient }) }), [status, patient])
  const all = useApi(() => api.decisions())
  const counts = (all.data ?? []).reduce<Record<string, number>>((a, d) => ({ ...a, [d.status]: (a[d.status] ?? 0) + 1 }), {})
  return (
    <div className="max-w-[1400px] mx-auto space-y-3">
      <RecordHeader icon={<ClipboardCheck size={18} />} object="Human review" title="Review queue" />
      <div className="card overflow-hidden">
      <Tabs value={status} onChange={id => { const n = new URLSearchParams(sp); id ? n.set('status', id) : n.delete('status'); setSp(n) }}
        tabs={FILTERS.map(f => ({ id: f.id, label: <>{f.label}{f.id && counts[f.id] ? <Count n={counts[f.id]} tone={f.id === 'STALE' ? 'brand' : undefined} /> : null}</> }))} />
      {patient && <div className="px-4 py-2 text-[12px] text-ink-3 border-b border-line">Filtered by patient <span className="code">{patient}</span> · <button type="button" className="link" onClick={() => { const n = new URLSearchParams(sp); n.delete('patient_id'); setSp(n) }}>clear</button></div>}
      {loading && !data ? <Spinner /> : (
        <div className="overflow-x-auto">
          <table className="tbl w-full">
            <thead><tr><th>Decision</th><th>Patient</th><th>Agent</th><th>Version</th><th>Context rev</th><th>Status</th><th>Updated</th></tr></thead>
            <tbody>
              {(data ?? []).map(d => (
                <tr key={d.id}>
                  <td><Link to={`/app/decisions/${d.id}`} className="link font-medium">{d.title}</Link>
                    {d.stale_reason && d.status === 'STALE' && <div className="text-[11.5px] text-brand-600 mt-0.5">{d.stale_reason}</div>}</td>
                  <td><Link to={`/app/patients/${d.patient_id}`} className="link">{d.patient_name}</Link></td>
                  <td className="code text-ink-3">{d.agent_id}</td>
                  <td className="code">v{d.version}</td>
                  <td className="code">{d.context_revision}</td>
                  <td><StatusPill status={d.status} /></td>
                  <td className="text-ink-3 whitespace-nowrap">{ago(d.updated_at)}</td>
                </tr>
              ))}
              {data && !data.length && <tr><td colSpan={7} className="text-center text-ink-3 py-8">No decisions match.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      </div>
    </div>
  )
}
