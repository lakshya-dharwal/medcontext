import { ArrowRight, Bot, FlaskConical, Undo2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useApi } from '../hooks/useApi'
import { api } from '../services/api'
import type { WhatIfResult } from '../types'
import { useToast } from './Toast'
import { cx, pretty } from './ui'

const EGFR_LOINC = '33914-3'

/** A hypothetical eGFR result for the patient, as a FHIR Observation. */
function egfrResource(patientId: string, value: number) {
  return {
    resourceType: 'Observation', id: `o-whatif-${patientId}-${Date.now()}`, status: 'final',
    subject: { reference: `Patient/${patientId}` },
    code: { coding: [{ system: 'http://loinc.org', code: EGFR_LOINC, display: 'eGFR' }] },
    effectiveDateTime: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
    valueQuantity: { value, unit: 'mL/min/1.73m2' },
  }
}

type Input = { kind: 'scenario'; id: string; title: string } | { kind: 'egfr'; value: number }

/**
 * Preview a record's impact before it exists. The backend runs the real ingest, invalidation and
 * agent re-runs inside a Relate transaction and rolls it back, so nothing here is saved.
 */
export default function WhatIfPanel({ patientId, onImpact, onClose }: {
  patientId: string; onImpact: (ids: string[]) => void; onClose: () => void
}) {
  const { data: scenarios } = useApi(() => api.scenarios())
  const [egfr, setEgfr] = useState(27)
  const [input, setInput] = useState<Input | null>(null)
  const [res, setRes] = useState<WhatIfResult | null>(null)
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const mine = (scenarios ?? []).filter(s => s.patient_id === patientId)

  useEffect(() => { setRes(null); setInput(null); onImpact([]) }, [patientId]) // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (inp: Input) => {
    setBusy(true); setInput(inp)
    try {
      const r = await api.whatIf(inp.kind === 'scenario' ? { scenario_id: inp.id } : { resources: [egfrResource(patientId, inp.value)] })
      setRes(r); onImpact(r.invalidated.map(i => i.decision_id))
    } catch { toast({ tone: 'error', title: 'Preview failed' }) } finally { setBusy(false) }
  }
  const apply = async () => {
    if (!input) return
    setBusy(true)
    try {
      if (input.kind === 'scenario') await api.applyScenario(input.id)
      else await api.ingestFhir(egfrResource(patientId, input.value))
      toast({ tone: 'warn', title: 'Applied for real', body: 'The affected decisions are now stale and approval is blocked.' })
      window.dispatchEvent(new Event('mc:changed'))
      onClose()
    } finally { setBusy(false) }
  }

  return (
    <aside className="absolute top-[92px] left-3 bottom-16 w-[360px] max-w-[calc(100%-24px)] z-20 rounded-2xl bg-surface border border-line shadow-pop overflow-hidden flex flex-col animate-fadeUp">
      <div className="flex items-start gap-3 px-4 pt-4 pb-3 border-b border-line">
        <span className="w-8 h-8 rounded-xl grid place-items-center shrink-0 bg-brand-500/10 text-brand-600"><FlaskConical size={15} /></span>
        <div className="min-w-0 flex-1">
          <div className="font-medium text-[14px] text-ink">What if…</div>
          <div className="text-[12px] text-ink-3 leading-snug">See which AI decisions a record would break before it arrives. Nothing is saved.</div>
        </div>
        <button type="button" className="btn-ghost !px-1.5 !h-7" onClick={onClose} aria-label="Close"><X size={15} /></button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="space-y-2">
          <div className="text-[11.5px] font-medium text-ink-3">A new lab result</div>
          <div className="flex items-center gap-2">
            <span className="text-[12.5px] text-ink">eGFR</span>
            <input type="number" min={1} max={150} value={egfr} onChange={e => setEgfr(Number(e.target.value))}
              className="input !h-8 w-20 font-mono" aria-label="eGFR value" />
            <span className="text-[11.5px] text-ink-3">mL/min</span>
            <button type="button" className="btn-neutral !h-8 ml-auto" disabled={busy || !egfr}
              onClick={() => run({ kind: 'egfr', value: egfr })}>Preview</button>
          </div>
        </div>

        {mine.length > 0 && (
          <div className="space-y-2">
            <div className="text-[11.5px] font-medium text-ink-3">A pending record</div>
            {mine.map(s => (
              <button key={s.id} type="button" disabled={busy} onClick={() => run({ kind: 'scenario', id: s.id, title: s.title })}
                className={cx('w-full text-left rounded-xl border px-3 py-2.5 transition-colors',
                  input?.kind === 'scenario' && input.id === s.id ? 'border-brand-500 bg-brand-500/5' : 'border-line hover:border-line-strong')}>
                <div className="text-[12.5px] font-medium text-ink">{s.title}</div>
                <div className="text-[11.5px] text-ink-3 line-clamp-2 mt-0.5">{s.description}</div>
              </button>
            ))}
          </div>
        )}

        {busy && !res && <div className="text-[12px] text-ink-3">Running the real pipeline in a Relate transaction…</div>}

        {res && (
          <div className="space-y-3 animate-fadeUp">
            <div className={cx('rounded-xl px-3 py-2.5 text-[12.5px]', res.invalidated.length ? 'bg-brand-500/10 text-brand-600' : 'bg-ok/10 text-ok')}>
              {res.invalidated.length
                ? <><b>{res.invalidated.length} decision{res.invalidated.length > 1 ? 's' : ''}</b> would go stale. Shown dashed on the graph.</>
                : <>No AI decision depends on this. Nothing would go stale.</>}
            </div>
            {res.invalidated.map(i => (
              <div key={i.decision_id} className="rounded-xl border border-line p-3 space-y-2">
                <div className="flex items-center gap-2 text-[11px] text-ink-3 font-mono">
                  <Bot size={12} />{i.agent_id}<span className="ml-auto font-sans">{pretty(i.kind)}</span>
                </div>
                {(!i.after || i.after.title !== i.before.title) && <div className="text-[12.5px] text-ink-3 line-through decoration-ink-4">{i.before.title}</div>}
                {i.after && i.after.title === i.before.title && !i.after.critical.some(c => !i.before.critical.includes(c)) ? (
                  <div className="text-[12px] text-ink-3">Re-run reaches the same conclusion, but it must be re-reviewed: <span className="text-ink">{i.after.title}</span></div>
                ) : i.after ? (
                  <>
                    <div className="flex items-start gap-1.5 text-[12.5px] font-medium text-ink"><ArrowRight size={13} className="mt-0.5 shrink-0 text-brand-500" />{i.after.title}</div>
                    {i.after.critical.filter(c => !i.before.critical.includes(c)).map(c => (
                      <div key={c} className="text-[12px] text-brand-600 bg-brand-500/5 rounded-lg px-2 py-1.5 leading-snug">New critical: {c}</div>
                    ))}
                  </>
                ) : <div className="text-[12px] text-ink-3">{i.after_error ?? 'Re-run not available.'}</div>}
              </div>
            ))}
            <div className="flex items-center gap-2 text-[11.5px] text-ink-3"><Undo2 size={12} />Previewed at graph revision {res.would_be_revision}, then rolled back.</div>
            <button type="button" className="btn-primary w-full" disabled={busy} onClick={apply}>Apply for real</button>
          </div>
        )}
      </div>
    </aside>
  )
}
