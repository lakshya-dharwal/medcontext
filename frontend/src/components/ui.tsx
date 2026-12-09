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

const STATUS: Record<DecisionStatus, { label: string; dot: string; text: string }> = {
  DRAFT: { label: 'Draft', dot: 'border-ink-4', text: 'text-ink-3' },
  PENDING_REVIEW: { label: 'Pending review', dot: 'border-info bg-info/20', text: 'text-ink-2' },
  APPROVED: { label: 'Approved', dot: 'border-ok bg-ok', text: 'text-ink-2' },
  STALE: { label: 'Stale', dot: 'border-brand-500 bg-brand-500', text: 'text-brand-600' },
  REJECTED: { label: 'Rejected', dot: 'border-ink-4 bg-ink-4', text: 'text-ink-3' },
  SUPERSEDED: { label: 'Superseded', dot: 'border-ink-4 border-dashed', text: 'text-ink-4 line-through' },
}
/** Linear-style status: a small state dot and a label, no filled chip. */
export function StatusPill({ status }: { status: DecisionStatus }) {
  const s = STATUS[status] ?? STATUS.DRAFT
  return (
    <span className={cx('inline-flex items-center gap-1.5 h-[22px] px-2 rounded-full border border-line bg-surface text-[11.5px] font-medium whitespace-nowrap', s.text)}>
      <span className={cx('relative w-2 h-2 rounded-full border-[1.5px]', s.dot)}>
        {status === 'STALE' && <span className="absolute -inset-[3px] rounded-full bg-brand-500/30 animate-ping" />}
      </span>
      {s.label}
    </span>
  )
}

export function Badge({ children, tone = 'neutral', mono }: { children: ReactNode; tone?: 'neutral' | 'brand' | 'warn' | 'ok' | 'dark'; mono?: boolean }) {
  const tones = {
    neutral: 'bg-surface-2 text-ink-2 border-line', brand: 'bg-brand-500/10 text-brand-600 border-brand-500/25',
    warn: 'bg-warn/10 text-warn border-warn/25', ok: 'bg-ok/10 text-ok border-ok/25',
    dark: 'bg-ink text-surface border-ink',
  }
  return <span className={cx('inline-flex items-center gap-1 h-5 px-1.5 rounded-md border text-[11px] font-medium', tones[tone], mono && 'font-mono uppercase tracking-wider text-[10px]')}>{children}</span>
}

export function SourceBadge({ source }: { source: string }) {
  if (source === 'salesforce_simulated') return <Badge tone="warn" mono>CRM · simulated</Badge>
  if (source === 'synthetic_fhir') return <Badge mono>FHIR</Badge>
  return <Badge mono>{source}</Badge>
}

export function SeverityIcon({ s, size = 15 }: { s: Finding['severity']; size?: number }) {
  if (s === 'critical') return <AlertOctagon size={size} className="text-brand-600 shrink-0" />
  if (s === 'warning') return <AlertTriangle size={size} className="text-warn shrink-0" />
  return <Info size={size} className="text-ink-4 shrink-0" />
}

export function Spinner({ label }: { label?: string }) {
  return <div className="flex items-center gap-2 text-ink-3 p-6"><Loader2 size={16} className="animate-spin" />{label ?? 'Loading'}</div>
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="p-8 text-center"><div className="text-[13px] font-medium text-ink-2">{title}</div>{children && <div className="text-ink-3 mt-1">{children}</div>}</div>
}

/** Page header: small icon tile, eyebrow, title, actions, optional key fields. */
export function RecordHeader({ icon, tone = 'brand', object, title, actions, fields, children }: {
  icon: ReactNode; tone?: 'brand' | 'ink' | 'amber' | 'sky'; object: string; title: ReactNode; actions?: ReactNode
  fields?: { label: string; value: ReactNode }[]; children?: ReactNode
}) {
  const tones = { brand: 'bg-brand-500/10 text-brand-600', ink: 'bg-surface-2 text-ink-2', amber: 'bg-warn/10 text-warn', sky: 'bg-info/10 text-info' }
  return (
    <div className="px-1 pb-2">
      <div className="flex items-start gap-3">
        <div className={cx('w-9 h-9 rounded-xl grid place-items-center shrink-0', tones[tone])}>{icon}</div>
        <div className="min-w-0 flex-1">
          <div className="text-[12px] text-ink-3">{object}</div>
          <h1 className="font-display text-[22px] leading-tight font-semibold tracking-[-0.02em] text-ink truncate">{title}</h1>
        </div>
        {actions && <div className="flex items-center gap-2 flex-wrap justify-end">{actions}</div>}
      </div>
      {fields && (
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px rounded-xl overflow-hidden border border-line bg-line">
          {fields.map(f => (
            <div key={f.label} className="min-w-0 bg-surface px-3.5 py-2.5">
              <div className="text-[11.5px] text-ink-3">{f.label}</div>
              <div className="text-[13px] text-ink truncate mt-0.5">{f.value}</div>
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
            done && 'bg-brand-500 text-white', current && 'bg-ink text-surface', !done && !current && 'bg-surface-2 text-ink-3',
            off && i <= idx && 'bg-surface-3 text-ink-3')}
            style={{ clipPath: i === 0 ? 'polygon(0 0, calc(100% - 10px) 0, 100% 50%, calc(100% - 10px) 100%, 0 100%)' : i === steps.length - 1 ? 'polygon(0 0, 100% 0, 100% 100%, 0 100%, 10px 50%)' : 'polygon(0 0, calc(100% - 10px) 0, 100% 50%, calc(100% - 10px) 100%, 0 100%, 10px 50%)' }}>
            {done && <Check size={13} />}{s.label}
          </div>
        )
      })}
      {off && (
        <div className={cx('w-40 h-8 rounded-full flex items-center justify-center text-[12px] font-semibold',
          status === 'STALE' ? 'bg-brand-500/10 text-brand-600 ring-1 ring-brand-500/40' : 'bg-surface-2 text-ink-3')}>
          {STATUS[status].label}
        </div>
      )}
    </div>
  )
}

export function Tabs({ tabs, value, onChange }: { tabs: { id: string; label: ReactNode }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div className="flex gap-1 px-3 py-2 border-b border-line overflow-x-auto">
      {tabs.map(t => (
        <button type="button" key={t.id} onClick={() => onChange(t.id)}
          className={cx('h-7 px-2.5 rounded-lg text-[12.5px] whitespace-nowrap transition-colors inline-flex items-center gap-1.5',
            value === t.id ? 'bg-surface-2 text-ink font-medium ring-1 ring-line' : 'text-ink-3 hover:text-ink hover:bg-surface-2/60')}>
          {t.label}
        </button>
      ))}
    </div>
  )
}

/** Small count bubble for tabs and nav. */
export function Count({ n, tone }: { n: number; tone?: 'brand' }) {
  return <span className={cx('min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] font-semibold grid place-items-center tabular-nums',
    tone === 'brand' ? 'bg-brand-500/15 text-brand-600' : 'bg-surface-3 text-ink-3')}>{n}</span>
}

export function Stat({ label, value, hint, accent }: { label: string; value: ReactNode; hint?: ReactNode; accent?: boolean }) {
  return (
    <div className="card px-4 py-4">
      <div className="text-[12px] text-ink-3">{label}</div>
      <div className={cx('mt-1.5 font-display text-[28px] leading-none font-semibold tracking-[-0.02em] tabular-nums', accent ? 'text-brand-600' : 'text-ink')}>{value}</div>
      {hint && <div className="mt-2 text-[12px] text-ink-3">{hint}</div>}
    </div>
  )
}

export function Json({ value, className }: { value: unknown; className?: string }) {
  return <pre className={cx('code bg-[#0F0F12] text-[#E4E4E7] border border-white/[0.06] rounded-lg p-3 overflow-auto leading-relaxed', className)}>{JSON.stringify(value, null, 2)}</pre>
}
