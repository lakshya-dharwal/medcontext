import { ArrowRight, Github } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Wordmark } from '../components/Logo'
import HeroLedger from '../components/HeroLedger'
import { cx } from '../components/ui'

const STAGES = ['Ingest & Resolve', 'Relate & Trace', 'Serve Context', 'Invalidate & Review']

function ArrowBox() {
  return <span className="w-8 h-8 rounded bg-white text-night grid place-items-center"><ArrowRight size={16} /></span>
}

function StageIngest() {
  const chips = [['EHR · FHIR R4', 8, 18], ['LAB RESULTS', 62, 10], ['CRM · SIMULATED', 14, 70], ['CLINICAL NOTES', 66, 66], ['PHARMACY', 42, 84]]
  return (
    <div className="relative h-full">
      {chips.map(([t, x, y], i) => (
        <div key={t as string} className="absolute font-mono text-[11px] tracking-wider text-white/80 border border-white/15 bg-night-3/80 rounded px-2.5 py-1.5 animate-float"
          style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${i * 0.7}s` }}>
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-brand-400 mr-2" />{t}
        </div>
      ))}
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-center">
        <div className="font-mono text-[11px] text-white/50 tracking-widest">IDENTITY RESOLVED BY</div>
        <div className="font-mono text-[12px] text-white mt-1">MRN · FHIR reference · never by name</div>
      </div>
    </div>
  )
}

function StageRelate() {
  const nodes = [
    ['T2 DIABETES', 20, 22], ['CKD STAGE 3B', 74, 18], ['METFORMIN', 16, 72], ['eGFR 38', 78, 70], ['AMOX-CLAV', 46, 86], ['UTI ADMISSION', 50, 8],
  ]
  return (
    <svg viewBox="0 0 100 100" className="w-full h-full" preserveAspectRatio="none">
      {nodes.map(([, x, y], i) => (
        <line key={i} x1="50" y1="48" x2={x as number} y2={y as number} stroke="#E4646F" strokeOpacity=".55" strokeWidth=".25"
          strokeDasharray="60" strokeDashoffset="60" style={{ animation: `dash 1.2s ${i * 0.15}s forwards` }} />
      ))}
      <line x1="16" y1="72" x2="78" y2="70" stroke="#fff" strokeOpacity=".25" strokeWidth=".2" strokeDasharray="1 1" />
      <circle cx="50" cy="48" r="5" fill="#1B1B1F" stroke="#D63A47" strokeWidth=".6" />
      {nodes.map(([t, x, y]) => (
        <g key={t as string}>
          <circle cx={x as number} cy={y as number} r="1.4" fill="#EE959D" />
          <text x={x as number} y={(y as number) + 5} textAnchor="middle" fontSize="2.6" fill="#ffffffcc" fontFamily="JetBrains Mono">{t}</text>
        </g>
      ))}
      <text x="50" y="49.2" textAnchor="middle" fontSize="2.6" fill="#fff" fontFamily="JetBrains Mono">PATIENT</text>
      <style>{`@keyframes dash { to { stroke-dashoffset: 0 } }`}</style>
    </svg>
  )
}

const CTX = `POST /v1/context/retrieve
{ "patient_id": "pt-maria",
  "agent_id": "medication_review",
  "include": ["medications","allergies","labs"] }

→ 200  context_id: ctx_9f2c…   graph_revision: 14
  facts: 11 (cited → SourceRecord)
  missing_information:
    allergies: "absence ≠ no known allergies"
  dependency_scopes: medications, allergies, labs
  retrieval_latency_ms: 3.1   tokens: 19% of raw chart`

function StageServe() {
  const [n, setN] = useState(0)
  useEffect(() => { const t = setInterval(() => setN(x => Math.min(CTX.length, x + 7)), 30); return () => clearInterval(t) }, [])
  return (
    <div className="h-full grid place-items-center">
      <div className="w-full max-w-[520px] rounded-lg border border-white/10 bg-[#141417] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#F3EFE9] text-night">
          <span className="font-mono text-[11px] tracking-wider"><span className="inline-block w-2 h-2 rounded-full bg-brand-500 mr-2" />CONTEXT_ENGINE · RELATE</span>
          <span className="font-mono text-[10px] text-night/50">SERVE</span>
        </div>
        <pre className="font-mono text-[11.5px] leading-relaxed text-white/85 p-4 whitespace-pre-wrap min-h-[220px]">{CTX.slice(0, n)}<span className="animate-pulse">▍</span></pre>
      </div>
    </div>
  )
}

function StageInvalidate() {
  const [stale, setStale] = useState(false)
  useEffect(() => { const t = setTimeout(() => setStale(true), 1100); return () => clearTimeout(t) }, [])
  return (
    <div className="h-full flex items-center justify-center gap-6 flex-wrap">
      <div className={cx('rounded-lg border px-4 py-3 bg-night-3/90 transition-all duration-500', stale ? 'border-brand-400 shadow-[0_0_0_6px_rgba(214,58,71,.15)]' : 'border-white/10 opacity-60')}>
        <div className="font-mono text-[10px] tracking-widest text-brand-300">NEW FACT · REV 15</div>
        <div className="text-white text-[14px] mt-1">Penicillin allergy: anaphylaxis</div>
      </div>
      <ArrowRight className={cx('text-brand-400 transition-opacity', stale ? 'opacity-100' : 'opacity-20')} />
      <div className="rounded-lg border border-white/10 px-4 py-3 bg-night-3/90 w-[280px]">
        <div className="font-mono text-[10px] tracking-widest text-white/50">DECISION · MEDICATION REVIEW</div>
        <div className="text-white text-[14px] mt-1">No critical discrepancies documented</div>
        <div className={cx('mt-2 inline-flex font-mono text-[10px] tracking-widest px-2 py-1 rounded transition-colors duration-500',
          stale ? 'bg-amber-400 text-night' : 'bg-sky-400/20 text-sky-200')}>{stale ? 'STALE · APPROVAL BLOCKED' : 'PENDING REVIEW'}</div>
      </div>
    </div>
  )
}

export default function Landing() {
  const [stage, setStage] = useState(0)
  useEffect(() => { const t = setInterval(() => setStage(s => (s + 1) % 4), 5200); return () => clearInterval(t) }, [])
  const Stage = [StageIngest, StageRelate, StageServe, StageInvalidate][stage]

  return (
    <div className="min-h-screen bg-night text-white">
      <header className="sticky top-0 z-20 bg-night/90 backdrop-blur border-b border-white/5">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 h-[72px] flex items-center justify-between gap-4">
          <Wordmark dark />
          <nav className="hidden md:flex gap-8 font-mono text-[13px] tracking-[0.12em] text-white/80">
            <a href="#problem" className="hover:text-white">PROBLEM</a>
            <a href="#platform" className="hover:text-white">PLATFORM</a>
            <a href="#developers" className="hover:text-white">DEVELOPERS</a>
          </nav>
          <Link to="/app" className="btn-mono bg-night-4 hover:bg-[#474752] text-white">OPEN THE APP <ArrowBox /></Link>
        </div>
      </header>

      <section className="relative overflow-hidden bg-[#0C0C0E] border-b border-white/5">
        <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(60% 55% at 85% 0%, rgb(var(--brand-500) / .13), transparent 70%)' }} />
        <div className="relative max-w-[1240px] mx-auto px-4 sm:px-6 pt-14 sm:pt-16 pb-10">
          <div className="font-mono text-[12px] tracking-[0.16em] text-white/55 flex items-center gap-3">
            <span className="w-6 h-px bg-white/40" />CLINICAL MEMORY FOR AI AGENTS · BUILT ON RELATE
          </div>
          <h1 className="font-display font-semibold tracking-[-0.04em] leading-[0.95] text-[44px] sm:text-[68px] lg:text-[84px] mt-5 max-w-[1000px]">
            Know when an AI decision has gone <span className="text-brand-400">stale.</span>
          </h1>
          <div className="mt-7 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <p className="max-w-[560px] text-[16px] sm:text-[17px] leading-relaxed text-white/65">
              Agents read cited patient context from one temporal graph. When a fact changes, every decision built on it is flagged,
              blocked from approval and re-run.
            </p>
            <div className="flex gap-3 flex-wrap">
              <Link to="/app" className="btn-mono bg-white text-night hover:bg-white/90">LAUNCH THE CONSOLE <span className="w-8 h-8 rounded bg-night text-white grid place-items-center"><ArrowRight size={16} /></span></Link>
              <a href="#platform" className="btn-mono text-white hover:bg-white/5">HOW IT WORKS</a>
            </div>
          </div>
          <div className="mt-10"><HeroLedger /></div>
        </div>
      </section>

      <section id="platform" className="max-w-[1100px] mx-auto px-4 sm:px-6 py-20">
        <div className="relative h-[380px] rounded-xl border border-white/10 bg-gradient-to-b from-night-2 to-night overflow-hidden">
          <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 1100 380" preserveAspectRatio="none">
            <path d="M-20 60 C 200 40, 260 320, 60 400" stroke="#D63A47" strokeOpacity=".35" fill="none" />
            <path d="M1120 40 C 880 60, 900 300, 1060 420" stroke="#D63A47" strokeOpacity=".3" fill="none" />
          </svg>
          <div key={stage} className="relative h-full p-8 animate-fadeUp"><Stage /></div>
        </div>
        <div className="mt-5 grid grid-cols-4 gap-2">
          {STAGES.map((s, i) => (
            <button key={s} onClick={() => setStage(i)} className="text-left group">
              <div className="h-px bg-white/15 relative overflow-hidden">
                <div className={cx('absolute inset-y-0 left-0 bg-white', i === stage ? 'w-full transition-[width] duration-[5200ms] ease-linear' : i < stage ? 'w-full' : 'w-0')} />
              </div>
              <div className={cx('font-mono text-[11px] tracking-wider mt-2', i === stage ? 'text-white' : 'text-white/40 group-hover:text-white/70')}>
                0{i + 1} · {s}
              </div>
            </button>
          ))}
        </div>
      </section>

      <section id="problem" className="border-t border-white/5">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-20 grid lg:grid-cols-[1fr_1.4fr] gap-12">
          <div>
            <div className="font-mono text-[12px] tracking-[0.14em] text-brand-300">THE PROBLEM</div>
            <h2 className="font-serif text-[40px] leading-tight mt-3">Agents re-read the chart, disagree, and forget.</h2>
          </div>
          <div className="grid sm:grid-cols-2 gap-px bg-white/10 rounded-lg overflow-hidden">
            {[
              ['Fragmented', 'Epic, labs, CRM and notes each hold part of the patient. Every agent stitches them together again.'],
              ['Outdated', 'A decision made at 9:00 can be wrong by 9:30. Nothing tells the agent, or the reviewer.'],
              ['Untraceable', 'Outputs cite no source record and no point in time. Nobody can audit what the agent knew.'],
              ['Uncoordinated', 'A discharge plan built on a medication review does not notice when that review is invalidated.'],
            ].map(([t, d]) => (
              <div key={t} className="bg-night p-6"><div className="text-[15px] font-semibold">{t}</div><p className="text-white/60 mt-2 leading-relaxed">{d}</p></div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-white/5">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-20">
          <div className="font-mono text-[12px] tracking-[0.14em] text-brand-300">THE PLATFORM</div>
          <h2 className="font-serif text-[40px] leading-tight mt-3 max-w-[760px]">One graph-native memory layer, built on Relate.</h2>
          <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              ['Bitemporal memory', 'Clinical time and knowledge time are separate axes. Replay exactly what an agent saw, even after late-arriving labs.'],
              ['Cited context packages', 'Task-scoped facts with provenance, conflicts and missing data spelled out. Absence is never treated as a negative.'],
              ['Decision invalidation', 'Decisions watch patient-scoped clinical domains, not just facts, so a brand-new allergy still triggers re-review.'],
              ['Downstream propagation', 'A stale medication review makes the discharge plan built on it stale too, through DEPENDS_ON_DECISION edges.'],
              ['Human approval', 'Approvals bind to a decision version and context revision, and freshness is re-checked atomically.'],
              ['Open integration', 'REST API, Python SDK and MCP tools. FHIR R4 in. A simulated Salesforce connector shows the CRM path.'],
            ].map(([t, d]) => (
              <div key={t} className="rounded-lg border border-white/10 p-5 bg-night-2">
                <div className="w-2 h-2 rounded-full bg-brand-400" />
                <div className="text-[15px] font-semibold mt-3">{t}</div>
                <p className="text-white/60 mt-1.5 leading-relaxed">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="developers" className="border-t border-white/5">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-20 grid lg:grid-cols-2 gap-10 items-center">
          <div>
            <div className="font-mono text-[12px] tracking-[0.14em] text-brand-300">FOR DEVELOPERS</div>
            <h2 className="font-serif text-[40px] leading-tight mt-3">Three calls to an agent that remembers.</h2>
            <p className="text-white/65 mt-4 leading-relaxed max-w-[480px]">Retrieve context, record the decision with its evidence, and check freshness before acting. MedContext tracks the rest.</p>
            <div className="mt-6 flex gap-3 flex-wrap">
              <Link to="/app/context" className="btn-mono bg-night-4 hover:bg-[#474752] text-white">OPEN PLAYGROUND <ArrowBox /></Link>
              <a href="https://github.com/lakshya-dharwal/medcontext" className="btn-mono text-white hover:bg-white/5 pr-4"><Github size={16} /> GITHUB</a>
            </div>
          </div>
          <pre className="font-mono text-[12.5px] leading-relaxed text-white/85 bg-[#141417] border border-white/10 rounded-lg p-5 overflow-x-auto">{`from medcontext import MedContext

mc = MedContext("http://localhost:8000")

ctx = mc.get_context("pt-maria", task="Medication review",
                     include=["medications", "allergies", "labs"])

d = mc.record_decision(patient_id="pt-maria", agent_id="my_agent",
                       context_id=ctx.context_id, title="Review",
                       summary="...", evidence_ids=ctx.fact_ids)

mc.check_freshness(d["id"])   # {"fresh": false, "changes_since_context": [...]}`}</pre>
        </div>
      </section>

      <footer className="border-t border-white/5">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-8 flex flex-wrap gap-4 justify-between text-white/45 text-[12px]">
          <span>MedContext · open source · synthetic, fictional patient data only</span>
          <span className="font-mono tracking-wider">NOT A MEDICAL DEVICE · DETECTS OUTDATED DECISIONS, NOT CLINICAL CORRECTNESS</span>
        </div>
      </footer>
    </div>
  )
}
