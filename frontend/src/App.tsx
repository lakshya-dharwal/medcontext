import { Navigate, Route, Routes } from 'react-router-dom'
import AppShell from './components/AppShell'
import { ToastProvider } from './components/Toast'
import Agents from './pages/Agents'
import ContextPlayground from './pages/ContextPlayground'
import DecisionDetail from './pages/DecisionDetail'
import Decisions from './pages/Decisions'
import Evaluation from './pages/Evaluation'
import GraphPage from './pages/GraphPage'
import Home from './pages/Home'
import Integrations from './pages/Integrations'
import Landing from './pages/Landing'
import PatientRecord from './pages/PatientRecord'
import Patients from './pages/Patients'
import QueryPage from './pages/QueryPage'

export default function App() {
  return (
    <ToastProvider>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/app" element={<AppShell />}>
          <Route index element={<Home />} />
          <Route path="patients" element={<Patients />} />
          <Route path="patients/:id" element={<PatientRecord />} />
          <Route path="graph" element={<GraphPage />} />
          <Route path="query" element={<QueryPage />} />
          <Route path="context" element={<ContextPlayground />} />
          <Route path="agents" element={<Agents />} />
          <Route path="decisions" element={<Decisions />} />
          <Route path="decisions/:id" element={<DecisionDetail />} />
          <Route path="integrations" element={<Integrations />} />
          <Route path="evaluation" element={<Evaluation />} />
        </Route>
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </ToastProvider>
  )
}
