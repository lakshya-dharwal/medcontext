import { Search, Users } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { RecordHeader, Spinner, age, fmtDate } from '../components/ui'
import { useApi } from '../hooks/useApi'
import { api } from '../services/api'

export default function Patients() {
  const { data, loading } = useApi(() => api.patients())
  const [q, setQ] = useState('')
  const rows = (data ?? []).filter(p => `${p.name} ${p.mrn}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <div className="max-w-[1400px] mx-auto space-y-3">
      <RecordHeader icon={<Users size={18} />} object="Synthetic cohort" title="Patients"
        actions={<div className="relative w-64">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
          <input className="input pl-8" placeholder="Filter by name or MRN" value={q} onChange={e => setQ(e.target.value)} />
        </div>} />
      <div className="card overflow-hidden">
      {loading && !data ? <Spinner /> : (
        <div className="overflow-x-auto">
          <table className="tbl w-full">
            <thead><tr><th>Patient</th><th>MRN</th><th>Age / Sex</th><th>Date of birth</th><th className="text-right">Facts</th><th>Decisions</th></tr></thead>
            <tbody>
              {rows.map(p => (
                <tr key={p.id}>
                  <td><Link to={`/app/patients/${p.id}`} className="flex items-center gap-2.5 link font-medium">
                    <span className="w-7 h-7 rounded-full bg-surface-2 border border-line grid place-items-center text-[10.5px] font-semibold text-ink-2 no-underline">{p.name.split(' ').map(w => w[0]).join('').slice(0, 2)}</span>{p.name}</Link></td>
                  <td className="code">{p.mrn}</td>
                  <td>{age(p.birth_date)} · {p.gender?.[0]?.toUpperCase()}</td>
                  <td>{fmtDate(p.birth_date)}</td>
                  <td className="text-right tabular-nums">{p.facts}</td>
                  <td className="space-x-2">
                    {!!p.stale_decisions && <span className="inline-flex items-center gap-1.5 text-brand-600 font-medium"><span className="w-1.5 h-1.5 rounded-full bg-brand-500" />{p.stale_decisions} stale</span>}
                    {!!p.pending_decisions && <span className="inline-flex items-center gap-1.5 text-ink-2"><span className="w-1.5 h-1.5 rounded-full bg-info" />{p.pending_decisions} pending</span>}
                    {!p.stale_decisions && !p.pending_decisions && <span className="text-ink-4">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </div>
    </div>
  )
}
