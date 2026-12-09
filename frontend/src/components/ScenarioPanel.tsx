import { Zap } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { notifyChanged, useApi } from '../hooks/useApi'
import { api } from '../services/api'
import { useToast } from './Toast'
import { SourceBadge, cx } from './ui'

/** Demo control: push a real clinical change through the ingestion pipeline. */
export default function ScenarioPanel({ patientId, compact }: { patientId?: string; compact?: boolean }) {
  const { data } = useApi(api.scenarios)
  const [busy, setBusy] = useState<string | null>(null)
  const [done, setDone] = useState<Record<string, number>>({})
  const toast = useToast()
  const nav = useNavigate()
  const list = (data ?? []).filter(s => !patientId || s.patient_id === patientId)

  async function run(id: string) {
    setBusy(id)
    try {
      const r = await api.applyScenario(id)
      setDone(d => ({ ...d, [id]: r.invalidated_decisions.length }))
      notifyChanged()
      if (r.invalidated_decisions.length)
        toast({ tone: 'warn', title: `${r.invalidated_decisions.length} decision${r.invalidated_decisions.length > 1 ? 's' : ''} marked stale`, body: `Graph revision ${r.graph_revision}. Approvals are blocked until re-evaluated.` })
      else toast({ tone: 'ok', title: r.unchanged ? 'No change (idempotent re-ingest)' : 'Ingested', body: `${r.created} new, ${r.updated} updated, ${r.unchanged} unchanged · rev ${r.graph_revision}` })
    } finally { setBusy(null) }
  }
  if (!list.length) return null
  return (
    <div className="card">
      <div className="card-h">
        <div className="flex items-center gap-2"><Zap size={15} className="text-brand-500" /><span className="card-t">Simulate a clinical change</span></div>
        <span className="eyebrow !text-[10px]">Live ingest</span>
      </div>
      <div className="divide-y divide-line">
        {list.map(s => (
          <div key={s.id} className="px-4 py-3 flex gap-3 items-start">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-medium">{s.title}</span><SourceBadge source={s.source_system} />
              </div>
              {!compact && <p className="text-ink-3 mt-1 leading-relaxed">{s.description}</p>}
              {done[s.id] !== undefined && (
                <button onClick={() => nav(`/app/patients/${s.patient_id}`)} className={cx('mt-1.5 text-[12px] font-medium', done[s.id] ? 'text-brand-600' : 'text-ok')}>
                  {done[s.id] ? `${done[s.id]} decision(s) invalidated → view patient` : 'Applied → view patient'}
                </button>
              )}
            </div>
            <button type="button" className="btn-neutral shrink-0" disabled={busy === s.id} onClick={() => run(s.id)}>{busy === s.id ? 'Ingesting…' : 'Ingest'}</button>
          </div>
        ))}
      </div>
    </div>
  )
}
