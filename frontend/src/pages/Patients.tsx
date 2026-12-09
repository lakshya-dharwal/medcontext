import { ChevronDown, Search, Users } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Spinner, age, fmtDate } from '../components/ui'
import { useApi } from '../hooks/useApi'
import { api } from '../services/api'

export default function Patients() {
  const { data, loading } = useApi(() => api.patients())
  const [q, setQ] = useState('')
  const rows = (data ?? []).filter(p => `${p.name} ${p.mrn}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <div className="max-w-[1400px] mx-auto card">
      <div className="px-4 pt-4 pb-3 flex flex-wrap items-end justify-between gap-3 border-b border-line">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-md bg-brand-500 grid place-items-center text-white"><Users size={18} /></div>
          <div>
            <div className="eyebrow !text-[10px]">Patients</div>
            <div className="flex items-center gap-1 text-[18px] font-semibold">All Patients <ChevronDown size={16} className="text-ink-3" /></div>
          </div>
        </div>
        <div className="relative w-64">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
          <input className="input pl-8" placeholder="Search this list..." value={q} onChange={e => setQ(e.target.value)} />
        </div>
      </div>
      <div className="px-4 py-2 text-[12px] text-ink-3 border-b border-line">{rows.length} items · Sorted by Name · Filtered by All patients · Updated just now</div>
      {loading && !data ? <Spinner /> : (
        <div className="overflow-x-auto">
          <table className="tbl w-full">
            <thead><tr><th className="w-10">#</th><th>Patient Name</th><th>MRN</th><th>Age / Sex</th><th>Date of Birth</th><th className="text-right">Facts</th><th>Decisions</th></tr></thead>
            <tbody>
              {rows.map((p, i) => (
                <tr key={p.id}>
                  <td className="text-ink-4">{i + 1}</td>
                  <td><Link to={`/app/patients/${p.id}`} className="link font-medium">{p.name}</Link></td>
                  <td className="code">{p.mrn}</td>
                  <td>{age(p.birth_date)} · {p.gender?.[0]?.toUpperCase()}</td>
                  <td>{fmtDate(p.birth_date)}</td>
                  <td className="text-right tabular-nums">{p.facts}</td>
                  <td className="space-x-2">
                    {!!p.stale_decisions && <span className="text-amber-800 font-medium">{p.stale_decisions} stale</span>}
                    {!!p.pending_decisions && <span className="text-sky-800">{p.pending_decisions} pending</span>}
                    {!p.stale_decisions && !p.pending_decisions && <span className="text-ink-4">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
