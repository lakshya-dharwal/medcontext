import { AlertTriangle, GitBranch, User } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import AgentRunButtons from '../components/AgentRunButtons'
import GraphView from '../components/GraphView'
import ScenarioPanel from '../components/ScenarioPanel'
import { Badge, Json, RecordHeader, SourceBadge, Spinner, StatusPill, Tabs, age, ago, cx, fmtDate, pretty } from '../components/ui'
import { useApi } from '../hooks/useApi'
import { api } from '../services/api'
import type { Fact } from '../types'

function FactTable({ facts, cols }: { facts: Fact[]; cols: ('status' | 'value' | 'date' | 'source')[] }) {
  if (!facts.length) return <div className="px-4 py-4 text-ink-3">None documented.</div>
  return (
    <table className="tbl w-full">
      <tbody>
        {facts.map(f => (
          <tr key={f.id}>
            <td className="font-medium">{f.display ?? f.code}
              {f.reported && <Badge tone="neutral">patient-reported</Badge>}
              {f.verification_status && f.verification_status !== 'confirmed' && <span className="ml-1"><Badge tone="warn">{f.verification_status}</Badge></span>}
              {f.code && <div className="code text-[10.5px] text-ink-4">{f.code}</div>}
            </td>
            {cols.includes('value') && <td className="text-ink-2">{f.value} {f.unit}</td>}
            {cols.includes('status') && <td className="text-ink-3 whitespace-nowrap">{f.status}</td>}
            {cols.includes('date') && <td className="text-ink-3 whitespace-nowrap">{fmtDate(f.effective_at)}</td>}
            {cols.includes('source') && <td className="text-right"><SourceBadge source={f.source_system} /></td>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Section({ title, count, children, tone }: { title: string; count?: number; children: React.ReactNode; tone?: 'warn' }) {
  return (
    <div className={cx('card overflow-hidden', tone === 'warn' && 'ring-1 ring-amber-300')}>
      <div className="card-h"><span className="card-t">{title}{count !== undefined && <span className="text-ink-4 font-normal"> ({count})</span>}</span></div>
      {children}
    </div>
  )
}

function Timeline({ pid }: { pid: string }) {
  const { data } = useApi(() => api.timeline(pid), [pid])
  if (!data) return <Spinner />
  // Routine vitals/labs older than ~4 months are collapsed so the timeline stays readable.
  const cutoff = new Date(Date.now() - 120 * 864e5).toISOString()
  const items = data.facts.filter((f: any) => !['labs', 'encounters'].includes(f.domain) || (f.at ?? '') >= cutoff || f.version > 1).slice(0, 160)
  return (
    <div className="p-4">
      <ol className="relative border-l border-line ml-2 space-y-3">
        {items.map((f: any) => (
          <li key={f.fact_id} className="ml-4">
            <span className={cx('absolute -left-[5px] w-2.5 h-2.5 rounded-full mt-1.5', f.superseded ? 'bg-zinc-300' : f.late_arriving ? 'bg-brand-500' : 'bg-ink-3')} />
            <div className="flex flex-wrap items-center gap-2">
              <span className="code text-[11px] text-ink-3 w-24">{fmtDate(f.at)}</span>
              <span className={cx('font-medium', f.superseded && 'line-through text-ink-4')}>{f.title}</span>
              {f.value && <span className="text-ink-2">{f.value} {f.unit}</span>}
              <Badge mono>{f.domain}</Badge>
              {f.version > 1 && <Badge tone="dark" mono>v{f.version}</Badge>}
              {f.superseded && <Badge mono>superseded</Badge>}
              {f.late_arriving && <Badge tone="brand" mono>late · known {fmtDate(f.ingested_at)}</Badge>}
              {f.valid_to && <span className="text-[11.5px] text-ink-3">until {fmtDate(f.valid_to)}</span>}
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}

export default function PatientRecord() {
  const { id = '' } = useParams()
  const { data, loading } = useApi(() => api.patient(id), [id])
  const ev = useApi(() => api.events(id), [id])
  const [tab, setTab] = useState('summary')
  if (loading && !data) return <Spinner label="Loading patient" />
  if (!data) return <div className="card p-6">Patient not found.</div>
  const { patient: p, context: c, decisions } = data
  const by = (d: string) => c.facts.filter(f => f.domain === d)
  const labs = Object.values(by('labs').reduce<Record<string, Fact>>((acc, f) => { const k = f.code ?? f.display ?? f.id; if (!acc[k]) acc[k] = f; return acc }, {}))
  const allergyMissing = c.missing_information.find(m => m.domain === 'allergies')
  const live = decisions.filter(d => d.status !== 'SUPERSEDED')
  const medDecision = live.find(d => d.agent_id === 'medication_review' && d.status !== 'REJECTED')

  return (
    <div className="max-w-[1400px] mx-auto space-y-3">
      <RecordHeader icon={<User size={18} />} object="Patient" title={p.name}
        actions={<AgentRunButtons patientId={p.id} upstream={medDecision ? { discharge_planning: [medDecision.id] } : {}} />}
        fields={[
          { label: 'MRN', value: <span className="code">{p.mrn}</span> },
          { label: 'Age / Sex', value: `${age(p.birth_date)} · ${pretty(p.gender)}` },
          { label: 'Date of birth', value: fmtDate(p.birth_date) },
          { label: 'Active medications', value: by('medications').length },
          { label: 'Allergies', value: allergyMissing ? <span className="text-amber-800 font-medium">Not documented</span> : by('allergies').length },
          { label: 'Graph revision', value: <span className="code">rev {c.graph_revision}</span> },
        ]} />

      {(allergyMissing || c.conflicts.length > 0) && (
        <div className="flex flex-col gap-2">
          {allergyMissing && (
            <div className="flex items-start gap-2 rounded-md bg-amber-50 border border-amber-300 px-4 py-2.5 text-amber-900">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" /><span><b>Allergy status unknown.</b> {allergyMissing.note}</span>
            </div>
          )}
          {c.conflicts.map(cf => (
            <div key={cf.concept} className="flex items-start gap-2 rounded-md bg-brand-50 border border-brand-200 px-4 py-2.5 text-brand-900">
              <GitBranch size={16} className="mt-0.5 shrink-0" /><span><b>Sources disagree on {cf.concept}.</b> {cf.note}</span>
            </div>
          ))}
        </div>
      )}

      <div className="grid xl:grid-cols-[1fr_380px] gap-3">
        <div className="card overflow-hidden">
          <Tabs value={tab} onChange={setTab} tabs={[
            { id: 'summary', label: 'Summary' }, { id: 'graph', label: 'Knowledge graph' },
            { id: 'timeline', label: 'Timeline' }, { id: 'context', label: 'Context package' },
          ]} />
          {tab === 'summary' && (
            <div className="p-3 grid lg:grid-cols-2 gap-3 bg-canvas/60">
              <Section title="Conditions" count={by('conditions').length}><FactTable facts={by('conditions')} cols={['date', 'source']} /></Section>
              <Section title="Allergies" count={by('allergies').length} tone={allergyMissing ? 'warn' : undefined}>
                {allergyMissing ? <div className="px-4 py-4 text-amber-900">No AllergyIntolerance records. This is <b>unknown</b>, not "no known allergies".</div>
                  : <FactTable facts={by('allergies')} cols={['value', 'source']} />}
              </Section>
              <Section title="Active medications" count={by('medications').length}><FactTable facts={by('medications')} cols={['value', 'source']} /></Section>
              <Section title="Latest results" count={labs.length}><FactTable facts={labs} cols={['value', 'date']} /></Section>
              <Section title="Encounters & care plans"><FactTable facts={[...by('encounters').slice(0, 4), ...by('care_plans')]} cols={['status', 'date']} /></Section>
              <Section title="Follow-up: appointments, referrals, outreach">
                <FactTable facts={[...by('appointments'), ...by('referrals'), ...by('communications')]} cols={['status', 'date', 'source']} />
              </Section>
            </div>
          )}
          {tab === 'graph' && <div className="p-3"><GraphView patientId={p.id} height={660} /></div>}
          {tab === 'timeline' && <Timeline pid={p.id} />}
          {tab === 'context' && (
            <div className="p-4 space-y-3">
              <div className="flex flex-wrap gap-2 text-[12px]">
                <Badge mono>{c.facts.length} facts</Badge><Badge mono>{c.source_references.length} citations</Badge>
                <Badge mono>{c.retrieval_latency_ms} ms</Badge><Badge mono>~{c.token_estimate} tokens vs {c.full_chart_token_estimate} raw</Badge>
              </div>
              <Json value={c} className="max-h-[620px]" />
            </div>
          )}
        </div>

        <div className="space-y-3">
          <div className="card">
            <div className="card-h"><span className="card-t">Decisions ({live.length})</span><Link to={`/app/decisions?patient_id=${p.id}`} className="link text-[12px]">View all</Link></div>
            <div className="divide-y divide-line">
              {live.map(d => (
                <Link key={d.id} to={`/app/decisions/${d.id}`} className={cx('block px-4 py-3 hover:bg-canvas', d.status === 'STALE' && 'bg-amber-50/60')}>
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium leading-snug">{d.title}</span><StatusPill status={d.status} />
                  </div>
                  <div className="code text-[11px] text-ink-3 mt-1">{d.agent_id} · v{d.version} · ctx rev {d.context_revision}</div>
                  {d.stale_reason && <div className="text-[12px] text-amber-800 mt-1">{d.stale_reason}</div>}
                </Link>
              ))}
              {!live.length && <div className="px-4 py-5 text-ink-3">No decisions yet. Run an agent above.</div>}
            </div>
          </div>
          <ScenarioPanel patientId={p.id} compact />
          <div className="card">
            <div className="card-h"><span className="card-t">Activity</span></div>
            <div className="divide-y divide-line max-h-[320px] overflow-y-auto">
              {(ev.data ?? []).map(e => (
                <div key={e.id} className="px-4 py-2.5">
                  <div className="font-medium">{e.summary}</div>
                  <div className="text-[12px] text-ink-3 mt-0.5 flex gap-2 items-center"><SourceBadge source={e.source_system} />rev {e.revision} · {ago(e.at)}
                    {e.invalidated.length > 0 && <span className="text-amber-800">· {e.invalidated.length} invalidated</span>}</div>
                </div>
              ))}
              {ev.data && !ev.data.length && <div className="px-4 py-4 text-ink-3">No changes since initial load.</div>}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
