import { Bot, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { useApi } from '../hooks/useApi'
import { useNavigate } from 'react-router-dom'
import { notifyChanged } from '../hooks/useApi'
import { api } from '../services/api'
import { useToast } from './Toast'

const AGENTS = [
  { id: 'medication_review', label: 'Medication review' },
  { id: 'discharge_planning', label: 'Discharge planning' },
  { id: 'follow_up', label: 'Follow-up' },
]

export default function AgentRunButtons({ patientId, upstream }: { patientId: string; upstream?: Record<string, string[]> }) {
  const [busy, setBusy] = useState<string | null>(null)
  const toast = useToast()
  const nav = useNavigate()
  const { data: claude } = useApi(() => api.claudeStatus())
  async function run(id: string) {
    setBusy(id)
    try {
      const r = await api.runAgent(id, patientId, upstream?.[id] ?? [])
      notifyChanged()
      toast({ tone: 'ok', title: r.decision.title, body: `${r.context.facts.length} facts · ${r.context.retrieval_latency_ms}ms · rev ${r.context.graph_revision}` })
      nav(`/app/decisions/${r.decision.id}`)
    } catch (e: any) {
      toast({ tone: 'error', title: 'Agent run failed', body: String(e?.body?.detail ?? e) })
    } finally { setBusy(null) }
  }
  return (
    <div className="flex flex-wrap gap-2">
      {AGENTS.map(a => (
        <button key={a.id} className="btn-neutral" disabled={!!busy} onClick={() => run(a.id)}>
          <Bot size={14} />{busy === a.id ? 'Running…' : a.label}
        </button>
      ))}
      <button className="btn-primary" disabled={!!busy || !claude?.available} onClick={() => run('claude_medication_review')}
        title={claude?.available ? `Runs ${claude.model} with MedContext tools` : claude?.reason}>
        <Sparkles size={14} />{busy === 'claude_medication_review' ? 'Claude is reviewing…' : 'Claude review'}
      </button>
    </div>
  )
}
