import { CheckCircle2, ClipboardCheck, RefreshCw, ShieldAlert, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import AgentTrace from '../components/AgentTrace'
import { useToast } from '../components/Toast'
import { Badge, LifecyclePath, RecordHeader, SeverityIcon, Spinner, StatusPill, fmtDate } from '../components/ui'
import { notifyChanged, useApi } from '../hooks/useApi'
import { ApiError, api } from '../services/api'

export default function DecisionDetail() {
  const { id = '' } = useParams()
  const { data: d, loading, reload } = useApi(() => api.decision(id), [id])
  const [busy, setBusy] = useState('')
  const [blocked, setBlocked] = useState<any>(null)
  const toast = useToast()
  const nav = useNavigate()
  if (loading && !d) return <Spinner label="Loading decision" />
  if (!d) return <div className="card p-6">Decision not found.</div>

  async function act(kind: 'approve' | 'reject' | 'revalidate') {
    setBusy(kind); setBlocked(null)
    try {
      if (kind === 'approve') { await api.approve(d!.id, d!.version); toast({ tone: 'ok', title: 'Approved', body: `Bound to v${d!.version} at context revision ${d!.context_revision}` }) }
      if (kind === 'reject') { await api.reject(d!.id); toast({ tone: 'ok', title: 'Rejected' }) }
      if (kind === 'revalidate') {
        const r = await api.revalidate(d!.id)
        toast({ tone: 'ok', title: `Re-evaluated → v${r.decision.version}`, body: r.decision.title })
        notifyChanged(); nav(`/app/decisions/${r.decision.id}`); return
      }
      notifyChanged(); reload()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) { setBlocked(e.body); toast({ tone: 'error', title: 'Approval blocked', body: e.body?.reason }) ; reload() }
      else toast({ tone: 'error', title: 'Request failed', body: String((e as any)?.body?.detail ?? e) })
    } finally { setBusy('') }
  }
  const evidence = new Set(d.evidence_ids)
  const canAct = d.status === 'PENDING_REVIEW' || d.status === 'STALE' || d.status === 'DRAFT'

  return (
    <div className="max-w-[1400px] mx-auto space-y-3">
      <RecordHeader icon={<ClipboardCheck size={18} />} tone={d.status === 'STALE' ? 'brand' : 'ink'} object={`Decision · ${d.agent_id}`} title={d.title}
        actions={<>
          {d.status === 'STALE' && <button className="btn-primary" disabled={!!busy} onClick={() => act('revalidate')}><RefreshCw size={14} className={busy === 'revalidate' ? 'animate-spin' : ''} />Re-evaluate</button>}
          {canAct && <button className="btn-neutral" disabled={!!busy} onClick={() => act('approve')}><CheckCircle2 size={14} />Approve</button>}
          {canAct && <button className="btn-neutral" disabled={!!busy} onClick={() => act('reject')}><XCircle size={14} />Reject</button>}
        </>}
        fields={[
          { label: 'Patient', value: <Link to={`/app/patients/${d.patient_id}`} className="link">{d.patient_id}</Link> },
          { label: 'Status', value: <StatusPill status={d.status} /> },
          { label: 'Version', value: <span className="code">v{d.version}</span> },
          { label: 'Context revision', value: <span className="code">rev {d.context_revision}</span> },
          { label: 'Freshness', value: d.freshness?.fresh ? <span className="text-ok font-medium">Fresh</span> : <span className="text-warn font-medium">Outdated</span> },
          { label: 'Created', value: fmtDate(d.created_at, true) },
        ]}>
        <LifecyclePath status={d.status} />
      </RecordHeader>

      {(d.status === 'STALE' || blocked) && (
        <div className="callout-stale">
          <ShieldAlert size={18} className="shrink-0 mt-0.5 text-brand-500" />
          <div>
            <div className="font-semibold text-ink">Approval blocked: patient context changed after this decision was made.</div>
            <div className="mt-0.5">{d.stale_reason}</div>
            {d.freshness?.changes_since_context?.length ? (
              <ul className="mt-1.5 list-disc ml-4 text-[12.5px]">{d.freshness.changes_since_context.map(c => <li key={c.id}>{c.summary} <span className="code">(rev {c.revision})</span></li>)}</ul>
            ) : null}
            <div className="mt-1.5 text-[12px]">Re-evaluate re-runs only this agent against fresh context; the old version is kept as SUPERSEDED.</div>
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-[1fr_380px] gap-3">
        <div className="card">
          <div className="card-h"><span className="card-t shrink-0">Findings</span><span className="text-[12px] text-ink-3 text-right">{d.summary}</span></div>
          <div className="divide-y divide-line">
            {d.findings.map((f, i) => (
              <div key={i} className="px-4 py-3 flex gap-3">
                <SeverityIcon s={f.severity} />
                <div className="flex-1">
                  <div className={f.severity === 'critical' ? 'font-medium text-ink' : 'text-ink-2'}>{f.text}</div>
                  {f.evidence_ids.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{f.evidence_ids.map(e => <span key={e} className="code text-[10.5px] text-ink-3 bg-surface-2 border border-line rounded px-1.5">{e}</span>)}</div>}
                </div>
              </div>
            ))}
          </div>
          {d.proposed_action && (
            <div className="px-4 py-3 border-t border-line bg-surface-2/50 flex items-center gap-2">
              <span className="eyebrow !text-[10px]">Proposed action</span><span className="font-medium">{d.proposed_action}</span>
              <Badge tone="warn" mono>requires human approval</Badge>
            </div>
          )}
        </div>

        <div className="space-y-3">
          <div className="card">
            <div className="card-h"><span className="card-t">Dependencies</span></div>
            <div className="p-4 space-y-3 text-[12.5px]">
              <div><div className="eyebrow !text-[10px] mb-1">Watched scopes</div>
                <div className="flex flex-wrap gap-1">{d.watch_domains.map(w => <Badge key={w} mono>{d.patient_id}:{w}</Badge>)}</div>
                <p className="text-ink-3 mt-1">Any new, updated or corrected fact in these domains marks this decision stale, even if the domain was empty.</p></div>
              <div><div className="eyebrow !text-[10px] mb-1">Evidence facts</div><span className="code">{evidence.size} facts cited</span></div>
              {!!d.depends_on_decisions?.length && <div><div className="eyebrow !text-[10px] mb-1">Upstream decisions</div>
                {d.depends_on_decisions.map(u => <Link key={u} to={`/app/decisions/${u}`} className="link code block">{u}</Link>)}</div>}
              {!!d.downstream_decisions?.length && <div><div className="eyebrow !text-[10px] mb-1">Downstream decisions</div>
                {d.downstream_decisions.map(u => <Link key={u} to={`/app/decisions/${u}`} className="link code block">{u}</Link>)}</div>}
            </div>
          </div>
          {d.agent_id === 'claude_medication_review' && d.run_id && <AgentTrace runId={d.run_id} />}
          <div className="card">
            <div className="card-h"><span className="card-t">Audit trail</span></div>
            <div className="p-4 space-y-2 text-[12.5px]">
              <div>Context <span className="code">{d.context_id}</span> at rev {d.context_revision}{d.context && <> · {d.context.fact_ids.length} facts · task "{d.context.task}"</>}</div>
              {d.invalidated_by?.map(c => <div key={c.id} className="text-brand-600">Invalidated by {c.summary} (rev {c.revision}) · {fmtDate(c.at, true)}</div>)}
              {d.approvals?.map(a => <div key={a.id}>{a.outcome} by <b>{a.reviewer}</b> · v{a.decision_version} @ rev {a.context_revision} · {fmtDate(a.at, true)}</div>)}
              {d.supersedes && <div>Supersedes <Link to={`/app/decisions/${d.supersedes}`} className="link code">{d.supersedes}</Link> (re-evaluation)</div>}
              {d.superseded_by && <div>Superseded by <Link to={`/app/decisions/${d.superseded_by}`} className="link code">{d.superseded_by}</Link></div>}
              <div className="text-ink-4 pt-1">Stores application-provided findings and evidence references, not model chain-of-thought.</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
