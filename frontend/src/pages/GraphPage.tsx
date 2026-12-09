import { Share2 } from 'lucide-react'
import { useState } from 'react'
import GraphView from '../components/GraphView'
import { RecordHeader } from '../components/ui'
import { useApi } from '../hooks/useApi'
import { api } from '../services/api'

export default function GraphPage() {
  const { data } = useApi(() => api.patients())
  const [pid, setPid] = useState('pt-maria')
  return (
    <div className="max-w-[1500px] mx-auto space-y-3">
      <RecordHeader icon={<Share2 size={18} />} object="Relate knowledge graph" title="Patient subgraph explorer"
        actions={<select className="input !w-64" value={pid} onChange={e => setPid(e.target.value)}>
          {(data ?? []).map(p => <option key={p.id} value={p.id}>{p.name} · {p.mrn}</option>)}
        </select>}>
        <p className="text-ink-3 mt-3 max-w-[900px]">Clinical facts orbit the patient. Decisions sit on the right, linked to the dependency scopes they watch.
          When a change event invalidates a decision, the path lights up in red. Click any node for its properties and raw source record.</p>
      </RecordHeader>
      <GraphView patientId={pid} height={720} />
    </div>
  )
}
