from app.agents.claude_agent import ClaudeMedicationAgent
from app.agents.discharge import DischargePlanningAgent
from app.agents.followup import FollowUpAgent
from app.agents.medication import MedicationReviewAgent

AGENTS = {a.agent_id: a for a in (MedicationReviewAgent(), DischargePlanningAgent(), FollowUpAgent(),
                                   ClaudeMedicationAgent())}


def register_builtin_agents(graph) -> None:
    for a in AGENTS.values():
        graph.run("""MERGE (n:Agent {id:$id}) SET n.name=$name, n.description=$desc, n.owner='medcontext-demo',
                     n.domains=$doms, n.builtin=true""",
                  {"id": a.agent_id, "name": a.name, "desc": a.description, "doms": a.include})
