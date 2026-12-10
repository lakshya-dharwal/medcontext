import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import GraphView from '../components/GraphView'
import { useApi } from '../hooks/useApi'
import { api } from '../services/api'

/** Full-bleed graph canvas. The patient switcher lives in the canvas toolbar. */
export default function GraphPage() {
  const { data } = useApi(() => api.patients())
  const [pid, setPid] = useState('pt-maria')
  const current = data?.find(p => p.id === pid)
  const switcher = (
    <label className="relative h-7 pl-1 pr-7 rounded-lg bg-surface border border-line flex items-center gap-2 text-[12px] text-ink cursor-pointer hover:border-line-strong">
      <span className="w-5 h-5 rounded-full bg-brand-500/15 text-brand-600 grid place-items-center text-[9.5px] font-semibold">
        {current?.name.split(' ').map(w => w[0]).join('').slice(0, 2) ?? '··'}
      </span>
      <span className="font-medium">{current?.name ?? 'Patient'}</span>
      <ChevronDown size={13} className="absolute right-2 text-ink-4" />
      <select className="absolute inset-0 opacity-0 cursor-pointer" value={pid} onChange={e => setPid(e.target.value)} aria-label="Patient">
        {(data ?? []).map(p => <option key={p.id} value={p.id}>{p.name} · {p.mrn}</option>)}
      </select>
    </label>
  )
  return <GraphView patientId={pid} fill toolbar={switcher} />
}
