import { ChevronDown, ClipboardCheck } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { Spinner, StatusPill, ago, cx } from '../components/ui'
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
    <div className="max-w-[1400px] mx-auto card">
      <div className="px-4 pt-4 pb-3 flex items-start gap-3 border-b border-line">
        <div className="w-9 h-9 rounded-md bg-ink grid place-items-center text-white"><ClipboardCheck size={18} /></div>
        <div className="flex-1">
          <div className="eyebrow !text-[10px]">Decision center</div>
          <div className="flex items-center gap-1 text-[18px] font-semibold">{FILTERS.find(f => f.id === status)?.label} decisions <ChevronDown size={16} className="text-ink-3" /></div>
        </div>
      </div>
      <div className="flex gap-1 px-3 border-b border-line overflow-x-auto">
        {FILTERS.map(f => (
          <button key={f.id} onClick={() => { const n = new URLSearchParams(sp); f.id ? n.set('status', f.id) : n.delete('status'); setSp(n) }}
            className={cx('h-10 px-3 text-[13px] border-b-2 -mb-px whitespace-nowrap', status === f.id ? 'border-brand-500 font-semibold' : 'border-transparent text-ink-3 hover:text-ink')}>
            {f.label}{f.id && counts[f.id] ? <span className={cx('ml-1.5 text-[11px] px-1.5 rounded-full', f.id === 'STALE' ? 'bg-amber-100 text-amber-900' : 'bg-canvas')}>{counts[f.id]}</span> : null}
          </button>
        ))}
      </div>
      {patient && <div className="px-4 py-2 text-[12px] text-ink-3 border-b border-line">Filtered by patient <span className="code">{patient}</span> · <button className="link" onClick={() => { const n = new URLSearchParams(sp); n.delete('patient_id'); setSp(n) }}>clear</button></div>}
      {loading && !data ? <Spinner /> : (
        <div className="overflow-x-auto">
          <table className="tbl w-full">
            <thead><tr><th>Decision</th><th>Patient</th><th>Agent</th><th>Version</th><th>Context rev</th><th>Status</th><th>Updated</th></tr></thead>
            <tbody>
              {(data ?? []).map(d => (
                <tr key={d.id}>
                  <td><Link to={`/app/decisions/${d.id}`} className="link font-medium">{d.title}</Link>
                    {d.stale_reason && d.status === 'STALE' && <div className="text-[11.5px] text-amber-800 mt-0.5">{d.stale_reason}</div>}</td>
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
  )
}
