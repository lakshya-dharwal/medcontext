import { Bell, ChevronDown, Grip, HelpCircle, RotateCcw, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { notifyChanged } from '../hooks/useApi'
import { api } from '../services/api'
import type { Patient } from '../types'
import { Wordmark } from './Logo'
import { useToast } from './Toast'
import { cx } from './ui'

const NAV = [
  { to: '/app', label: 'Home', end: true },
  { to: '/app/patients', label: 'Patients' },
  { to: '/app/graph', label: 'Knowledge Graph' },
  { to: '/app/query', label: 'Query' },
  { to: '/app/context', label: 'Context Playground' },
  { to: '/app/agents', label: 'Agents' },
  { to: '/app/decisions', label: 'Decisions' },
  { to: '/app/integrations', label: 'Integrations' },
  { to: '/app/evaluation', label: 'Evaluation' },
]

export default function AppShell() {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Patient[]>([])
  const [rev, setRev] = useState<number | null>(null)
  const nav = useNavigate()
  const toast = useToast()

  useEffect(() => {
    const load = () => api.health().then(h => setRev(h.revision)).catch(() => setRev(null))
    load()
    window.addEventListener('mc:changed', load)
    return () => window.removeEventListener('mc:changed', load)
  }, [])
  useEffect(() => {
    if (!q) return setHits([])
    const t = setTimeout(() => api.patients(q).then(setHits), 150)
    return () => clearTimeout(t)
  }, [q])

  async function reset() {
    await api.reset()
    notifyChanged()
    toast({ tone: 'ok', title: 'Demo graph reset', body: 'Synthetic EHR + simulated CRM data re-ingested, agents re-run.' })
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="h-[52px] bg-white border-b border-line flex items-center gap-4 px-4 sticky top-0 z-30">
        <Link to="/" className="shrink-0"><Wordmark /></Link>
        <div className="flex-1 flex justify-center">
          <div className="relative w-full max-w-[560px]">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search patients by name or MRN..."
              className="w-full h-8 rounded-md border border-line bg-canvas pl-9 pr-3 text-[13px] outline-none focus:bg-white focus:border-brand-400 focus:ring-2 focus:ring-brand-100" />
            {hits.length > 0 && (
              <div className="absolute top-10 left-0 right-0 card shadow-pop py-1 z-40">
                {hits.map(h => (
                  <button key={h.id} onClick={() => { setQ(''); nav(`/app/patients/${h.id}`) }}
                    className="w-full text-left px-3 py-2 hover:bg-canvas flex justify-between">
                    <span className="font-medium">{h.name}</span><span className="code text-ink-3">{h.mrn}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1 text-ink-3">
          <span className="hidden md:inline-flex items-center gap-1.5 code text-[11px] px-2 h-6 rounded bg-canvas border border-line mr-2" title="Graph revision">
            <span className={cx('w-1.5 h-1.5 rounded-full', rev === null ? 'bg-zinc-400' : 'bg-emerald-500')} />
            RELATE · rev {rev ?? '–'}
          </span>
          <button className="btn-ghost !px-2" title="Reset demo data" onClick={reset}><RotateCcw size={16} /></button>
          <button className="btn-ghost !px-2"><HelpCircle size={16} /></button>
          <button className="btn-ghost !px-2"><Bell size={16} /></button>
          <div className="w-7 h-7 rounded-full bg-ink text-white grid place-items-center text-[11px] font-semibold ml-1">DR</div>
        </div>
      </header>
      <nav className="h-11 bg-white border-b border-line flex items-center gap-1 px-3 sticky top-[52px] z-20 overflow-x-auto">
        <div className="flex items-center gap-2 pr-4 mr-1 border-r border-line shrink-0">
          <Grip size={16} className="text-ink-3" />
          <span className="text-[15px] font-semibold">Clinical Context</span>
        </div>
        {NAV.map(n => (
          <NavLink key={n.to} to={n.to} end={n.end}
            className={({ isActive }) => cx('h-11 px-3 flex items-center gap-1 text-[13px] border-b-[3px] whitespace-nowrap',
              isActive ? 'border-brand-500 text-ink font-semibold bg-brand-50/40' : 'border-transparent text-ink-2 hover:bg-canvas')}>
            {n.label}{(n.label === 'Patients' || n.label === 'Decisions') && <ChevronDown size={13} className="text-ink-4" />}
          </NavLink>
        ))}
      </nav>
      <main className="flex-1 p-3 sm:p-4"><Outlet /></main>
    </div>
  )
}
