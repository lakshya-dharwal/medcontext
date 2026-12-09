import { ChevronsUpDown, Moon, RotateCcw, Search, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { notifyChanged } from '../hooks/useApi'
import { useTheme } from '../hooks/useTheme'
import { api } from '../services/api'
import CommandMenu from './CommandMenu'
import { LogoMark } from './Logo'
import { NAV_GROUPS } from './nav'
import { useToast } from './Toast'
import { cx } from './ui'

type Health = { revision: number; last_bookmark: string | null }

/** Linear-style shell: a dark sidebar framing a rounded content panel, in both light and dark themes. */
export default function AppShell() {
  const [health, setHealth] = useState<Health | null>(null)
  const [stale, setStale] = useState(0)
  const [cmd, setCmd] = useState(false)
  const { theme, toggle } = useTheme()
  const toast = useToast()
  const loc = useLocation()

  useEffect(() => {
    const load = () => {
      api.health().then(setHealth).catch(() => setHealth(null))
      api.patients().then(ps => setStale(ps.reduce((n, p) => n + (p.stale_decisions ?? 0), 0))).catch(() => {})
    }
    load()
    window.addEventListener('mc:changed', load)
    return () => window.removeEventListener('mc:changed', load)
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setCmd(o => !o) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  async function reset() {
    await api.reset()
    notifyChanged()
    toast({ tone: 'ok', title: 'Demo graph reset', body: 'Synthetic EHR and simulated CRM data re-ingested, agents re-run.' })
  }

  const current = NAV_GROUPS.flatMap(g => g.items.map(i => ({ ...i, group: g.label })))
    .filter(i => (i.to === '/app' ? loc.pathname === '/app' : loc.pathname.startsWith(i.to)))
    .sort((a, b) => b.to.length - a.to.length)[0]
  const fullBleed = loc.pathname.startsWith('/app/graph')

  return (
    <div className="h-screen flex bg-[#0A0A0C] text-[13px]">
      <aside className="w-[236px] shrink-0 flex flex-col text-[#A1A1AA] select-none">
        <div className="h-14 flex items-center gap-2.5 px-4">
          <Link to="/" className="flex items-center gap-2.5 min-w-0">
            <LogoMark size={22} />
            <span className="font-display font-semibold text-[14.5px] text-white tracking-[-0.01em]">MedContext</span>
          </Link>
          <ChevronsUpDown size={13} className="ml-auto text-[#52525B]" />
        </div>
        <div className="px-3">
          <button type="button" onClick={() => setCmd(true)}
            className="w-full h-8 flex items-center gap-2 px-2.5 rounded-lg bg-white/[0.04] border border-white/[0.06] text-[#71717A] hover:text-[#A1A1AA] hover:bg-white/[0.06]">
            <Search size={14} /><span className="flex-1 text-left">Search</span>
            <span className="text-[11px] text-[#52525B]">⌘K</span>
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
          {NAV_GROUPS.map(g => (
            <div key={g.label || 'main'}>
              {g.label && <div className="px-2.5 mb-1 text-[11px] font-medium text-[#52525B]">{g.label}</div>}
              <div className="space-y-px">
                {g.items.map(i => (
                  <NavLink key={i.to} to={i.to} end={'end' in i ? i.end : false}
                    className={({ isActive }) => cx('h-8 flex items-center gap-2.5 px-2.5 rounded-lg transition-colors',
                      isActive ? 'bg-white/[0.08] text-white' : 'hover:bg-white/[0.04] hover:text-[#E4E4E7]')}>
                    {({ isActive }) => (<>
                      <i.icon size={15} className={isActive ? 'text-[#E5484D]' : ''} />
                      <span className="flex-1">{i.label}</span>
                      {i.to === '/app/decisions' && stale > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#E5484D] text-white text-[10.5px] font-semibold grid place-items-center" title="Stale decisions">{stale}</span>
                      )}
                    </>)}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <div className="p-3 space-y-2">
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-3">
            <div className="flex items-center gap-2">
              <span className="relative flex w-2 h-2">
                <span className={cx('absolute inset-0 rounded-full', health ? 'bg-emerald-400 animate-ping opacity-40' : '')} />
                <span className={cx('relative w-2 h-2 rounded-full', health ? 'bg-emerald-400' : 'bg-zinc-600')} />
              </span>
              <span className="text-[12px] text-[#D4D4D8] font-medium">Relate</span>
              <span className="ml-auto font-mono text-[11px] text-[#71717A]">rev {health?.revision ?? '–'}</span>
            </div>
            <div className="mt-1 font-mono text-[10.5px] text-[#52525B] truncate" title="Last commit bookmark">
              {health?.last_bookmark ? `last commit ${health.last_bookmark}` : 'embedded · directory store'}
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={toggle} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              className="h-8 w-8 grid place-items-center rounded-lg hover:bg-white/[0.06] hover:text-white">
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <button type="button" onClick={() => void reset()} title="Reset demo data"
              className="h-8 w-8 grid place-items-center rounded-lg hover:bg-white/[0.06] hover:text-white"><RotateCcw size={15} /></button>
            <div className="ml-auto flex items-center gap-2 pr-1">
              <span className="text-[12px] text-[#71717A]">Demo reviewer</span>
              <span className="w-6 h-6 rounded-full bg-[#27272A] text-[#D4D4D8] grid place-items-center text-[10px] font-semibold">DR</span>
            </div>
          </div>
        </div>
      </aside>

      <div className="flex-1 min-w-0 py-2 pr-2">
        <div className="h-full rounded-2xl bg-canvas border border-white/[0.06] dark:border-line overflow-hidden flex flex-col">
          <header className="h-12 shrink-0 flex items-center gap-2 px-5 border-b border-line bg-surface/70 backdrop-blur">
            {current?.group && <><span className="text-ink-3">{current.group}</span><span className="text-ink-4">/</span></>}
            <span className="font-medium text-ink">{current?.label ?? 'MedContext'}</span>
            <div className="ml-auto flex items-center gap-2 text-ink-3">
              <span className="hidden md:inline text-[12px]">Synthetic data · Salesforce simulated</span>
            </div>
          </header>
          <main className={cx('flex-1 min-h-0 overflow-y-auto', !fullBleed && 'p-5')}><Outlet /></main>
        </div>
      </div>
      <CommandMenu open={cmd} onClose={() => setCmd(false)} />
    </div>
  )
}
