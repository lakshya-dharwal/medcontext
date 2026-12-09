import { AlertOctagon, AlertTriangle, Check, Info, Loader2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { DecisionStatus, Finding } from '../types'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

export function fmtDate(s?: string | null, time = false) {
  if (!s) return '—'
  const d = new Date(s)
  if (isNaN(+d)) return s
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', ...(time ? { hour: 'numeric', minute: '2-digit' } : {}) })
}
export function ago(s?: string) {
  if (!s) return ''
  const m = Math.round((Date.now() - +new Date(s)) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 48) return `${h}h ago`
  return fmtDate(s)
}
export function age(birth?: string) {
  if (!birth) return '—'
  return Math.floor((Date.now() - +new Date(birth)) / 3.15576e10)
}
export const pretty = (s?: string) => (s || '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())

const STATUS: Record<DecisionStatus, { label: string; cls: string }> = {
  DRAFT: { label: 'Draft', cls: 'bg-canvas text-ink-2 border-line' },
  PENDING_REVIEW: { label: 'Pending review', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  APPROVED: { label: 'Approved', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  STALE: { label: 'Stale', cls: 'bg-amber-50 text-amber-900 border-amber-300' },
  REJECTED: { label: 'Rejected', cls: 'bg-zinc-100 text-zinc-600 border-zinc-200' },
  SUPERSEDED: { label: 'Superseded', cls: 'bg-zinc-50 text-zinc-500 border-zinc-200 line-through' },
}
export function StatusPill({ status }: { status: DecisionStatus }) {
  const s = STATUS[status] ?? STATUS.DRAFT
  return (
    <span className={cx('inline-flex items-center gap-1 h-[22px] px-2 rounded-full border text-[11px] font-semibold', s.cls)}>
      {status === 'STALE' && <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />}
      {s.label}
    </span>
  )
}

export function Badge({ children, tone = 'neutral', mono }: { children: ReactNode; tone?: 'neutral' | 'brand' | 'warn' | 'ok' | 'dark'; mono?: boolean }) {
  const tones = {
    neutral: 'bg-canvas text-ink-2 border-line', brand: 'bg-brand-50 text-brand-700 border-brand-200',
    warn: 'bg-amber-50 text-amber-900 border-amber-200', ok: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dark: 'bg-ink text-white border-ink',
  }
  return <span className={cx('inline-flex items-center gap-1 h-5 px-1.5 rounded border text-[11px] font-medium', tones[tone], mono && 'font-mono uppercase tracking-wider text-[10px]')}>{children}</span>
}

export function SourceBadge({ source }: { source: string }) {
  if (source === 'salesforce_simulated') return <Badge tone="warn" mono>CRM · simulated</Badge>
  if (source === 'synthetic_fhir') return <Badge mono>FHIR</Badge>
  return <Badge mono>{source}</Badge>
}

export function SeverityIcon({ s, size = 15 }: { s: Finding['severity']; size?: number }) {
  if (s === 'critical') return <AlertOctagon size={size} className="text-brand-600 shrink-0" />
  if (s === 'warning') return <AlertTriangle size={size} className="text-amber-600 shrink-0" />
  return <Info size={size} className="text-ink-4 shrink-0" />
}

export function Spinner({ label }: { label?: string }) {
  return <div className="flex items-center gap-2 text-ink-3 p-6"><Loader2 size={16} className="animate-spin" />{label ?? 'Loading'}</div>
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="p-8 text-center"><div className="text-[13px] font-medium text-ink-2">{title}</div>{children && <div className="text-ink-3 mt-1">{children}</div>}</div>
}

/** Salesforce-style record header: object icon tile, object label, record name, actions, highlight fields. */
export function RecordHeader({ icon, tone = 'brand', object, title, actions, fields, children }: {
  icon: ReactNode; tone?: 'brand' | 'ink' | 'amber' | 'sky'; object: string; title: ReactNode; actions?: ReactNode
  fields?: { label: string; value: ReactNode }[]; children?: ReactNode
}) {
  const tones = { brand: 'bg-brand-500', ink: 'bg-ink', amber: 'bg-amber-500', sky: 'bg-sky-600' }
  return (
    <div className="card px-5 pt-4 pb-4">
      <div className="flex items-start gap-3">
        <div className={cx('w-9 h-9 rounded-md grid place-items-center text-white shrink-0', tones[tone])}>{icon}</div>
        <div className="min-w-0 flex-1">
          <div className="eyebrow !text-[10px]">{object}</div>
          <h1 className="text-[20px] leading-tight font-semibold text-ink truncate">{title}</h1>
        </div>
        {actions && <div className="flex items-center gap-2 flex-wrap justify-end">{actions}</div>}
      </div>
      {fields && (
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-6 gap-y-3">
          {fields.map(f => (
            <div key={f.label} className="min-w-0">
              <div className="text-[11px] text-ink-3">{f.label}</div>
              <div className="text-[13px] text-ink truncate">{f.value}</div>
            </div>
          ))}
        </div>
      )}
      {children}
    </div>
  )
}

/** Lifecycle path (chevrons), with STALE shown as an off-path state. */
export function LifecyclePath({ status }: { status: DecisionStatus }) {
  const steps: { key: DecisionStatus; label: string }[] = [
    { key: 'DRAFT', label: 'Draft' }, { key: 'PENDING_REVIEW', label: 'Pending review' }, { key: 'APPROVED', label: 'Approved' },
  ]
  const order = steps.map(s => s.key)
  const idx = status === 'STALE' || status === 'SUPERSEDED' || status === 'REJECTED' ? 1 : order.indexOf(status)
  const off = status === 'STALE' || status === 'SUPERSEDED' || status === 'REJECTED'
  return (
    <div className="flex items-stretch gap-1 mt-4">
      {steps.map((s, i) => {
        const done = !off && i < idx, current = !off && i === idx
        return (
          <div key={s.key} className={cx('flex-1 h-8 flex items-center justify-center gap-1.5 text-[12px] font-medium first:rounded-l-full last:rounded-r-full',
            done && 'bg-brand-500 text-white', current && 'bg-ink text-white', !done && !current && 'bg-canvas text-ink-3',
            off && i <= idx && 'bg-zinc-200 text-ink-3')}
            style={{ clipPath: i === 0 ? 'polygon(0 0, calc(100% - 10px) 0, 100% 50%, calc(100% - 10px) 100%, 0 100%)' : i === steps.length - 1 ? 'polygon(0 0, 100% 0, 100% 100%, 0 100%, 10px 50%)' : 'polygon(0 0, calc(100% - 10px) 0, 100% 50%, calc(100% - 10px) 100%, 0 100%, 10px 50%)' }}>
            {done && <Check size={13} />}{s.label}
          </div>
        )
      })}
      {off && (
        <div className={cx('w-40 h-8 rounded-full flex items-center justify-center text-[12px] font-semibold',
          status === 'STALE' ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-300' : 'bg-zinc-100 text-zinc-600')}>
          {STATUS[status].label}
        </div>
      )}
    </div>
  )
}

export function Tabs({ tabs, value, onChange }: { tabs: { id: string; label: ReactNode }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div className="flex gap-1 border-b border-line px-2 overflow-x-auto">
      {tabs.map(t => (
        <button key={t.id} onClick={() => onChange(t.id)}
          className={cx('h-10 px-3 text-[13px] font-medium border-b-2 -mb-px whitespace-nowrap', value === t.id ? 'border-brand-500 text-ink' : 'border-transparent text-ink-3 hover:text-ink')}>
          {t.label}
        </button>
      ))}
    </div>
  )
}

export function Stat({ label, value, hint, accent }: { label: string; value: ReactNode; hint?: ReactNode; accent?: boolean }) {
  return (
    <div className="card px-4 py-3.5">
      <div className="eyebrow !text-[10px]">{label}</div>
      <div className={cx('mt-1 text-[26px] leading-none font-semibold tabular-nums', accent ? 'text-brand-600' : 'text-ink')}>{value}</div>
      {hint && <div className="mt-1.5 text-[12px] text-ink-3">{hint}</div>}
    </div>
  )
}

export function Json({ value, className }: { value: unknown; className?: string }) {
  return <pre className={cx('code bg-night text-[#E6E6EA] rounded-md p-3 overflow-auto leading-relaxed', className)}>{JSON.stringify(value, null, 2)}</pre>
}
