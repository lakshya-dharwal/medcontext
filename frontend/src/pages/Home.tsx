import { Activity, ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import ScenarioPanel from '../components/ScenarioPanel'
import { SourceBadge, Spinner, Stat, StatusPill, ago } from '../components/ui'
import { useApi } from '../hooks/useApi'
import { api } from '../services/api'

export default function Home() {
  const m = useApi(api.metrics)
  const ev = useApi(() => api.events())
  const dec = useApi(() => api.decisions())
  const pts = useApi(() => api.patients())
  const n = m.data?.nodes ?? {}
  const st = m.data?.decisions_by_status ?? {}
  const queue = (dec.data ?? []).filter(d => ['PENDING_REVIEW', 'STALE'].includes(d.status))

  return (
    <div className="max-w-[1400px] mx-auto space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4 px-1 pt-1">
        <div>
          <h1 className="font-display text-[26px] leading-tight font-semibold tracking-[-0.02em]">Good evening, reviewer</h1>
          <p className="text-ink-3 mt-1">
            <span className={st.STALE ? 'text-brand-600 font-medium' : ''}>{st.STALE ?? 0} stale</span> and {st.PENDING_REVIEW ?? 0} pending decisions across {pts.data?.length ?? '–'} patients.
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/app/context" className="btn-neutral">Context playground</Link>
          <Link to="/app/decisions" className="btn-primary">Open review queue <ArrowRight size={14} /></Link>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Stat label="Patients" value={n.Patient ?? '–'} hint="Synthetic, fictional" />
        <Stat label="Clinical facts" value={n.ClinicalFact ?? '–'} hint={`${n.SourceRecord ?? 0} source records`} />
        <Stat label="Graph" value={(m.data?.relationships ?? 0).toLocaleString()} hint={`relationships · rev ${m.data?.revision ?? '–'}`} />
        <Stat label="Stale decisions" value={st.STALE ?? 0} accent={!!st.STALE} hint="Approval blocked" />
        <Stat label="Context p50" value={m.data?.context_p50_ms != null ? `${m.data.context_p50_ms}ms` : '–'} hint={m.data?.context_token_ratio != null ? `${Math.round(m.data.context_token_ratio * 100)}% of raw chart tokens` : 'measured'} />
      </div>

      <div className="grid lg:grid-cols-[1.25fr_1fr] gap-4">
        <div className="space-y-4">
          <div className="card">
            <div className="card-h"><span className="card-t">Review queue</span><Link to="/app/decisions" className="link-muted text-[12px]">View all</Link></div>
            {dec.loading && !dec.data ? <Spinner /> : (
              <table className="tbl w-full">
                <thead><tr><th>Decision</th><th>Patient</th><th>Agent</th><th>Status</th></tr></thead>
                <tbody>
                  {queue.slice(0, 8).map(d => (
                    <tr key={d.id}>
                      <td><Link to={`/app/decisions/${d.id}`} className="link font-medium">{d.title}</Link>
                        {d.stale_reason && <div className="text-[11.5px] text-brand-600 mt-0.5">{d.stale_reason}</div>}</td>
                      <td><Link to={`/app/patients/${d.patient_id}`} className="link">{d.patient_name}</Link></td>
                      <td className="code text-ink-3">{d.agent_id}</td>
                      <td><StatusPill status={d.status} /></td>
                    </tr>
                  ))}
                  {!queue.length && <tr><td colSpan={4} className="text-ink-3 text-center py-6">Queue is clear.</td></tr>}
                </tbody>
              </table>
            )}
          </div>
          <ScenarioPanel />
        </div>
        <div className="card self-start">
          <div className="card-h"><div className="flex items-center gap-2"><Activity size={15} className="text-brand-500" /><span className="card-t">Change feed</span></div><span className="code text-[11px] text-ink-4">ChangeEvent nodes</span></div>
          <div className="max-h-[640px] overflow-y-auto divide-y divide-line">
            {(ev.data ?? []).slice(0, 30).map(e => (
              <div key={e.id} className="px-4 py-2.5 animate-fadeUp">
                <div className="flex items-center justify-between gap-2">
                  <Link to={`/app/patients/${e.patient_id}`} className="font-medium hover:underline truncate">{e.summary}</Link>
                  <span className="code text-[11px] text-ink-4 shrink-0">rev {e.revision}</span>
                </div>
                <div className="flex items-center gap-2 mt-1 text-[12px] text-ink-3">
                  <SourceBadge source={e.source_system} /><span>{ago(e.at)}</span>
                  {e.invalidated.length > 0 && <span className="text-brand-600 font-medium">→ invalidated {e.invalidated.length}</span>}
                </div>
              </div>
            ))}
            {ev.data && !ev.data.length && <div className="p-6 text-ink-3 text-center">No changes since seed. Ingest a scenario to see propagation.</div>}
          </div>
        </div>
      </div>
    </div>
  )
}
