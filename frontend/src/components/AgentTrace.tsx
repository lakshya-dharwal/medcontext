import { Sparkles } from 'lucide-react'
import { useApi } from '../hooks/useApi'
import { api } from '../services/api'

const STEP: Record<string, string> = {
  get_patient_context: 'Pulled cited context',
  search_patient_record: 'Searched the record',
  record_decision: 'Recorded its decision',
}

/** What an LLM agent did, step by step: which MedContext tools it called, with what, and the cost. */
export default function AgentTrace({ runId }: { runId: string }) {
  const { data: r } = useApi(() => api.run(runId), [runId])
  if (!r || !r.trace?.length) return null
  return (
    <div className="card">
      <div className="card-h"><span className="card-t inline-flex items-center gap-1.5"><Sparkles size={13} className="text-brand-500" />Agent trace</span>
        <span className="font-mono text-[11px] text-ink-3">{r.model}</span></div>
      <ol className="p-4 space-y-2.5">
        {r.trace.map((t, i) => (
          <li key={i} className="flex gap-2.5 text-[12.5px]">
            <span className="w-5 h-5 rounded-full bg-surface-2 border border-line grid place-items-center font-mono text-[10px] text-ink-3 shrink-0">{i + 1}</span>
            <div className="min-w-0">
              <div className="text-ink">{STEP[t.tool] ?? t.tool}</div>
              <div className="font-mono text-[11px] text-ink-3 truncate">
                {t.tool}({Object.entries(t.args).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`).join(' · ')})
              </div>
            </div>
          </li>
        ))}
      </ol>
      <div className="px-4 pb-4 text-[11.5px] text-ink-3">
        {r.latency_ms != null && <>{(r.latency_ms / 1000).toFixed(1)}s</>}
        {r.input_tokens != null && <> · {r.input_tokens.toLocaleString()} in / {r.output_tokens?.toLocaleString()} out tokens</>}
        <> · Claude saw the patient only through these tools.</>
      </div>
    </div>
  )
}
