import { Bot, Database, FlaskConical, Home, Inbox, Plug, Share2, Terminal, Users } from 'lucide-react'

export const NAV_GROUPS = [
  { label: '', items: [
    { to: '/app', label: 'Home', icon: Home, end: true },
    { to: '/app/decisions', label: 'Review queue', icon: Inbox },
    { to: '/app/patients', label: 'Patients', icon: Users },
  ] },
  { label: 'Graph', items: [
    { to: '/app/graph', label: 'Knowledge graph', icon: Share2 },
    { to: '/app/query', label: 'Query', icon: Database },
  ] },
  { label: 'Build', items: [
    { to: '/app/context', label: 'Context playground', icon: Terminal },
    { to: '/app/agents', label: 'Agents', icon: Bot },
    { to: '/app/integrations', label: 'Integrations', icon: Plug },
    { to: '/app/evaluation', label: 'Evaluation', icon: FlaskConical },
  ] },
] as const
