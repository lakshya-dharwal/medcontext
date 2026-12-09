import { ArrowRight, CornerDownLeft, Search, User } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../services/api'
import type { Patient } from '../types'
import { NAV_GROUPS } from './nav'
import { cx } from './ui'

type Item = { id: string; label: string; hint?: string; group: string; to: string; icon: JSX.Element }

/** ⌘K palette: jump to any page or patient. */
export default function CommandMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [patients, setPatients] = useState<Patient[]>([])
  const [active, setActive] = useState(0)
  const nav = useNavigate()
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setQ(''); setActive(0)
    api.patients().then(setPatients).catch(() => setPatients([]))
    setTimeout(() => input.current?.focus(), 0)
  }, [open])

  const items = useMemo<Item[]>(() => {
    const pages: Item[] = NAV_GROUPS.flatMap(g => g.items.map(i => ({
      id: i.to, label: i.label, group: 'Go to', to: i.to, icon: <i.icon size={15} />,
    })))
    const pts: Item[] = patients.map(p => ({
      id: p.id, label: p.name, hint: p.mrn, group: 'Patients', to: `/app/patients/${p.id}`, icon: <User size={15} />,
    }))
    const needle = q.trim().toLowerCase()
    return [...pts, ...pages].filter(i => !needle || `${i.label} ${i.hint ?? ''}`.toLowerCase().includes(needle))
  }, [patients, q])

  if (!open) return null
  const go = (i?: Item) => { if (i) { nav(i.to); onClose() } }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-start justify-center pt-[14vh] px-4" onMouseDown={onClose}>
      <div className="w-full max-w-[560px] rounded-2xl bg-surface shadow-pop overflow-hidden animate-fadeUp" onMouseDown={e => e.stopPropagation()}>
        <div className="flex items-center gap-2.5 px-4 h-12 border-b border-line">
          <Search size={16} className="text-ink-4" />
          <input ref={input} value={q} placeholder="Search patients, pages…"
            onChange={e => { setQ(e.target.value); setActive(0) }}
            onKeyDown={e => {
              if (e.key === 'Escape') onClose()
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, items.length - 1)) }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)) }
              if (e.key === 'Enter') go(items[active])
            }}
            className="flex-1 bg-transparent outline-none text-[14px] text-ink placeholder:text-ink-4" />
          <span className="kbd">esc</span>
        </div>
        <div className="max-h-[360px] overflow-y-auto p-1.5">
          {!items.length && <div className="px-3 py-6 text-center text-ink-3">No results</div>}
          {items.map((it, i) => (
            <div key={it.id}>
              {(i === 0 || items[i - 1].group !== it.group) && <div className="px-2.5 pt-2 pb-1 text-[11px] text-ink-4">{it.group}</div>}
              <button type="button" onMouseEnter={() => setActive(i)} onClick={() => go(it)}
                className={cx('w-full flex items-center gap-2.5 px-2.5 h-9 rounded-lg text-left', i === active ? 'bg-surface-2 text-ink' : 'text-ink-2')}>
                <span className="text-ink-3">{it.icon}</span>
                <span className="flex-1 truncate">{it.label}</span>
                {it.hint && <span className="code text-[11px] text-ink-4">{it.hint}</span>}
                {i === active ? <CornerDownLeft size={13} className="text-ink-4" /> : <ArrowRight size={13} className="text-transparent" />}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
