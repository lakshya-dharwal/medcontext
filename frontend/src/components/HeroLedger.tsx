import { useEffect, useState } from 'react'

/**
 * The landing hero's one object: a patient's record as an ordered dot lattice over time.
 * A medication review is made, a penicillin allergy arrives later, the decision goes stale,
 * and the agent re-runs. Loops; shows the end state when the user prefers reduced motion.
 */
const COLS = 44
const X0 = 150, X1 = 1150, DX = (X1 - X0) / (COLS - 1)
const ROWS = [
  { id: 'meds', label: 'MEDICATIONS', y: 150, on: [3, 4, 9, 10, 11, 18, 19, 26, 27, 28, 29] },
  { id: 'allergy', label: 'ALLERGIES', y: 195, on: [] as number[] },
  { id: 'labs', label: 'LABS', y: 240, on: [2, 6, 8, 12, 14, 17, 20, 22, 25, 28, 31, 34, 37, 40] },
  { id: 'cond', label: 'CONDITIONS', y: 285, on: [1, 2, 15, 27] },
  { id: 'enc', label: 'ENCOUNTERS', y: 330, on: [5, 16, 27, 39] },
]
const DECIDE = 29, ARRIVE = 36, RERUN = 40
const WATCHED = ['meds', 'allergy', 'labs']
const x = (c: number) => X0 + c * DX
const LINK = Math.hypot(X0 + ARRIVE * DX - (X0 + DECIDE * DX + 9), 188 - 86)
const CYCLE = 12000
const BRAND = 'rgb(var(--brand-500))', BRAND_HI = 'rgb(var(--brand-400))', BRAND_TXT = 'rgb(var(--brand-300))'
// Columns span Oct 1 to Dec 9, 2026 (the demo's clinical "now").
const day = (c: number) => new Date(Date.UTC(2026, 9, 1) + Math.round(c * 69 / (COLS - 1)) * 864e5)
  .toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).toUpperCase()

export default function HeroLedger() {
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const [p, setP] = useState(reduce ? 1 : 0)
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches)
  useEffect(() => {
    const m = window.matchMedia('(max-width: 640px)'); const on = () => setNarrow(m.matches)
    m.addEventListener('change', on); return () => m.removeEventListener('change', on)
  }, [])
  // On phones, frame only the last weeks: that is where the decision, the late fact and the re-run happen.
  const VX = narrow ? 600 : 0, LX = VX + 24, C0 = narrow ? Math.ceil((VX + 140 - X0) / DX) : 0
  const cols = Array.from({ length: COLS - C0 }, (_, i) => i + C0)
  useEffect(() => {
    if (reduce) return
    let raf = 0; const t0 = performance.now()
    const tick = (t: number) => { setP(((t - t0) % CYCLE) / CYCLE); raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [reduce])

  // Piecewise playhead: sweep to the decision, on to the late fact, pause on the stale state, then re-run and hold.
  const KEYS: [number, number][] = [[0, 0], [0.38, DECIDE], [0.5, ARRIVE], [0.72, ARRIVE + 0.01], [0.8, RERUN], [0.86, COLS - 1], [1, COLS - 1]]
  const k = KEYS.findIndex(([t]) => t >= p)
  const [ta, ca] = KEYS[Math.max(0, k - 1)], [tb, cb] = KEYS[Math.max(0, k)]
  const head = tb === ta ? cb : ca + ((p - ta) / (tb - ta)) * (cb - ca)
  const decided = head >= DECIDE, arrived = head >= ARRIVE, rerun = head >= RERUN
  const rev = arrived ? 15 : 14

  return (
    <div className="relative">
      <svg viewBox={`${VX} 0 ${1200 - VX} 420`} className="w-full h-auto block" role="img"
        aria-label="A patient's record over time. A medication review is decided, a penicillin allergy arrives later, the review goes stale and is re-run.">
        {/* corner marks */}
        {[[VX + 8, 8, 1, 1], [1192, 8, -1, 1], [VX + 8, 412, 1, -1], [1192, 412, -1, -1]].map(([cx, cy, sx, sy], i) => (
          <path key={i} d={`M${cx} ${cy + 14 * sy}V${cy}H${cx + 14 * sx}`} fill="none" stroke="#fff" strokeOpacity=".35" />
        ))}

        {/* decision lane */}
        <text x={LX} y="84" className="hl-label">DECISIONS</text>
        <line x1={x(C0)} x2={X1} y1="80" y2="80" stroke="#fff" strokeOpacity=".08" />
        {decided && (
          <g>
            {WATCHED.map(r => {
              const row = ROWS.find(rr => rr.id === r)!
              return <line key={r} x1={x(DECIDE)} y1="88" x2={x(DECIDE)} y2={row.y - 7} stroke="#fff" strokeOpacity=".22" strokeDasharray="2 4" />
            })}
            <rect x={x(DECIDE) - 7} y="73" width="14" height="14" transform={`rotate(45 ${x(DECIDE)} 80)`}
              strokeWidth="1.5" style={{ fill: arrived && !rerun ? BRAND : '#0C0C0E', stroke: arrived ? BRAND_HI : '#fff', transition: 'fill .5s' }} />
            <text x={x(DECIDE)} y="56" textAnchor="middle" className="hl-label" style={{ fill: arrived && !rerun ? BRAND_TXT : '#fff', fillOpacity: rerun ? 0.45 : 0.85 }}>
              {rerun ? 'MEDICATION REVIEW v1 · SUPERSEDED' : arrived ? 'MEDICATION REVIEW v1 · STALE' : 'MEDICATION REVIEW v1'}
            </text>
          </g>
        )}
        {rerun && (
          <g className="hl-pop">
            <rect x={x(RERUN) - 7} y="73" width="14" height="14" transform={`rotate(45 ${x(RERUN)} 80)`} fill="#fff" />
            <text x={x(RERUN)} y="56" textAnchor="middle" className="hl-label" style={{ fillOpacity: 0.95 }}>v2 · 1 CRITICAL</text>
          </g>
        )}

        {/* fact lattice */}
        {ROWS.map(row => (
          <g key={row.id}>
            <text x={LX} y={row.y + 4} className="hl-label" style={decided && WATCHED.includes(row.id) ? { fillOpacity: 0.85 } : undefined}>{row.label}</text>
            {cols.map(c => {
              const known = row.on.includes(c) && c <= head
              return <circle key={c} cx={x(c)} cy={row.y} r={known ? 4 : 1.6} fill="#fff" fillOpacity={known ? 0.9 : 0.16} />
            })}
          </g>
        ))}
        {!arrived && <text x={x(DECIDE + 1)} y={199} className="hl-label" fillOpacity=".45">NOT DOCUMENTED · NOT "NONE"</text>}

        {/* the late fact and the invalidation it causes */}
        {arrived && (
          <g>
            <line x1={x(ARRIVE)} y1="188" x2={x(DECIDE) + 9} y2="86" strokeWidth="1.5" className="hl-draw" style={{ stroke: BRAND_HI, strokeDasharray: LINK, strokeDashoffset: LINK }} />
            <circle cx={x(ARRIVE)} cy="195" r="6" style={{ fill: BRAND }} />
            <circle cx={x(ARRIVE)} cy="195" r="6" fill="none" className="hl-ring" style={{ stroke: BRAND_HI }} />
            <text x={x(ARRIVE) + 14} y="221" className="hl-label" style={{ fill: BRAND_TXT, fillOpacity: 1 }}>PENICILLIN · ANAPHYLAXIS</text>
          </g>
        )}

        {/* time ruler + playhead */}
        <line x1={x(C0)} x2={X1} y1="372" y2="372" stroke="#fff" strokeOpacity=".3" />
        {cols.map(c => (
          <line key={c} x1={x(c)} x2={x(c)} y1="372" y2={c % 7 === 0 ? 384 : 378} stroke="#fff" strokeOpacity=".3" />
        ))}
        {[0, 7, 14, 21, 28, 35, COLS - 1].filter(c => c >= C0 + 2).map(c => (
          <text key={c} x={x(c)} y="402" textAnchor="middle" className="hl-label">{day(c)}</text>
        ))}
        <line x1={x(head)} x2={x(head)} y1="44" y2="372" stroke="#fff" strokeOpacity=".5" />
        <rect x={x(head) - 3} y="368" width="6" height="8" fill="#fff" />
      </svg>

      {/* readout: one line in the top-left corner, which the decision labels and playhead never reach */}
      <div className="mt-3 sm:mt-0 flex justify-end sm:justify-start gap-5 sm:absolute sm:left-9 sm:top-3 font-mono text-[10.5px] sm:text-[11px] tracking-[0.12em] text-white/55">
        <div>GRAPH REV <span className="text-white tabular-nums">{rev}</span></div>
        <div>STALE DECISIONS <span className={arrived && !rerun ? 'text-brand-300' : 'text-white'}>{arrived && !rerun ? 1 : 0}</span></div>
      </div>
    </div>
  )
}
