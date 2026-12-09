import { CheckCircle2, FlaskConical, Play, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { RecordHeader, Spinner, Stat } from '../components/ui'
import { api } from '../services/api'

export default function Evaluation() {
  const [r, setR] = useState<any>(null)
  const [busy, setBusy] = useState(false)
  async function run() { setBusy(true); try { setR(await api.evaluation()) } finally { setBusy(false) } }
  return (
    <div className="max-w-[1400px] mx-auto space-y-3">
      <RecordHeader icon={<FlaskConical size={18} />} object="Evaluation" title="Reliability benchmarks"
        actions={<button className="btn-primary" onClick={run} disabled={busy}><Play size={14} />{busy ? 'Running…' : 'Run benchmark suite'}</button>}>
        <p className="text-ink-3 mt-3 max-w-[900px]">Runs on a fresh, isolated in-memory Relate graph: scripted clinical changes, temporal replay, missing-data handling, identity safety and retrieval latency. Every number below is measured on this machine, nothing is hard-coded.</p>
      </RecordHeader>
      {busy && <Spinner label="Seeding isolated graphs and running scenarios" />}
      {r && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <Stat label="Checks passed" value={`${r.passed}/${r.total}`} accent={r.passed !== r.total} />
            <Stat label="Invalidation precision" value={r.invalidation.precision.toFixed(2)} hint={`${r.invalidation.fp} false positives`} />
            <Stat label="Invalidation recall" value={r.invalidation.recall.toFixed(2)} hint={`${r.invalidation.fn} missed`} />
            <Stat label="Retrieval p50 / p95" value={`${r.retrieval.p50_ms}ms`} hint={`p95 ${r.retrieval.p95_ms}ms · n=${r.retrieval.iterations}`} />
            <Stat label="Context size" value={`${Math.round(r.retrieval.mean_context_vs_raw_chart * 100)}%`} hint="of raw FHIR chart tokens" />
          </div>
          <div className="grid lg:grid-cols-[1.3fr_1fr] gap-3">
            <div className="card">
              <div className="card-h"><span className="card-t">Checks</span><span className="text-[12px] text-ink-3">{r.duration_ms} ms total</span></div>
              <div className="divide-y divide-line">
                {r.checks.map((c: any) => (
                  <div key={c.name} className="px-4 py-2.5 flex gap-2.5">
                    {c.passed ? <CheckCircle2 size={16} className="text-ok mt-0.5 shrink-0" /> : <XCircle size={16} className="text-brand-600 mt-0.5 shrink-0" />}
                    <div><div className="font-medium">{c.name}</div>{c.detail && <div className="text-[12px] text-ink-3 mt-0.5">{c.detail}</div>}</div>
                  </div>
                ))}
              </div>
            </div>
            <div className="card">
              <div className="card-h"><span className="card-t">Context retrieval latency (ms, sorted)</span></div>
              <div className="p-3 h-[320px]">
                <ResponsiveContainer>
                  <BarChart data={r.retrieval.latencies_ms.map((v: number, i: number) => ({ i, v }))}>
                    <CartesianGrid vertical={false} stroke="rgb(var(--line))" />
                    <XAxis dataKey="i" hide /><YAxis width={34} tick={{ fontSize: 11, fill: 'rgb(var(--ink-3))' }} axisLine={false} tickLine={false} />
                    <Tooltip formatter={(v: number) => [`${v} ms`, 'latency']} labelFormatter={() => ''} />
                    <Bar dataKey="v" fill="#E5484D" radius={[2, 2, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </>
      )}
      {!r && !busy && <div className="card p-10 text-center text-ink-3">Run the suite to produce measured results.</div>}
    </div>
  )
}
