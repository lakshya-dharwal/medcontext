"""Patient subgraph shaped for the React Flow explorer."""
from __future__ import annotations

from app.graph.schema import PATIENT_FACT_RELS


def patient_graph(graph, pid: str, include_history: bool = False) -> dict:
    nodes, edges = [], []
    p = graph.one("MATCH (p:Patient {id:$id}) RETURN p.id AS id, p.name AS name, p.mrn AS mrn", {"id": pid})
    if not p:
        return {"nodes": [], "edges": []}
    nodes.append({"id": pid, "type": "Patient", "label": p["name"], "data": p})
    hist = "" if include_history else "AND f.superseded_at IS NULL"
    facts = graph.run(
        f"""MATCH (pt:Patient {{id:$id}})-[r]->(f:ClinicalFact) WHERE true {hist}
            RETURN f.id AS id, f.label AS type, coalesce(f.display, f.code) AS label, f.domain AS domain,
                   f.status AS status, f.value AS value, f.unit AS unit, f.effective_at AS effective_at,
                   f.source_system AS source_system, f.version AS version, f.superseded_at AS superseded_at,
                   f.verification_status AS verification_status, f.revision AS revision, f.ingested_at AS ingested_at,
                   f.valid_from AS valid_from, f.valid_to AS valid_to, type(r) AS rel""",
        {"id": pid})
    if not include_history:
        facts = _compact(facts)
    fact_ids = set()
    for f in facts:
        fact_ids.add(f["id"])
        nodes.append({"id": f["id"], "type": f["type"], "label": f["label"], "data": f})
        edges.append({"source": pid, "target": f["id"], "type": f["rel"]})
    for r in graph.run(
        f"""MATCH (:Patient {{id:$id}})-[:{PATIENT_FACT_RELS}]->(f:ClinicalFact)-[r:RECORDED_DURING|SUPERSEDES]->(t:ClinicalFact)
           RETURN f.id AS s, t.id AS t, type(r) AS type""", {"id": pid}):
        if r["s"] in fact_ids and r["t"] in fact_ids:
            edges.append({"source": r["s"], "target": r["t"], "type": r["type"]})
    meds = graph.run(
        f"""MATCH (:Patient {{id:$id}})-[:{PATIENT_FACT_RELS}]->(f:ClinicalFact)-[:REFERS_TO]->(m:Medication)
           RETURN DISTINCT f.id AS f, m.code AS code, m.display AS display""", {"id": pid})
    seen = set()
    for m in meds:
        if m["f"] not in fact_ids:
            continue
        mid = f"med:{m['code']}"
        if mid not in seen:
            seen.add(mid)
            nodes.append({"id": mid, "type": "Medication", "label": (m["display"] or m["code"]).split(" ")[0],
                          "data": {"code": m["code"], "display": m["display"], "shared_concept": True}})
        edges.append({"source": m["f"], "target": mid, "type": "REFERS_TO"})
    # With history, superseded decision versions are kept so the time machine can show them.
    dec_filter = "" if include_history else "WHERE d.status <> 'SUPERSEDED'"
    decs = graph.run(
        f"""MATCH (d:Decision {{patient_id:$id}}) {dec_filter}
           RETURN d.id AS id, d.title AS label, d.status AS status, d.agent_id AS agent_id,
                  d.watch_domains AS watch, d.version AS version, d.created_at AS created_at,
                  d.updated_at AS updated_at, d.context_revision AS context_revision""", {"id": pid})
    dec_ids = {d["id"] for d in decs}
    for d in decs:
        nodes.append({"id": d["id"], "type": "Decision", "label": d["label"], "data": d})
    for r in graph.run(
        """MATCH (d:Decision {patient_id:$id})-[:DEPENDS_ON]->(f:ClinicalFact) RETURN d.id AS d, f.id AS f""",
        {"id": pid}):
        if r["d"] in dec_ids and r["f"] in fact_ids:
            edges.append({"source": r["d"], "target": r["f"], "type": "DEPENDS_ON"})
    for r in graph.run(
        """MATCH (d:Decision {patient_id:$id})-[:DEPENDS_ON_DECISION]->(u:Decision) RETURN d.id AS d, u.id AS u""",
        {"id": pid}):
        if r["d"] in dec_ids and r["u"] in dec_ids:
            edges.append({"source": r["d"], "target": r["u"], "type": "DEPENDS_ON_DECISION"})
    for r in graph.run(
        """MATCH (d:Decision {patient_id:$id})-[:WATCHES]->(s:DependencyScope)
           RETURN d.id AS d, s.id AS s, s.domain AS domain""", {"id": pid}):
        if r["d"] not in dec_ids:
            continue
        if not any(n["id"] == r["s"] for n in nodes):
            nodes.append({"id": r["s"], "type": "DependencyScope", "label": f"scope: {r['domain']}",
                          "data": {"domain": r["domain"]}})
        edges.append({"source": r["d"], "target": r["s"], "type": "WATCHES"})
    for c in graph.run(
        """MATCH (c:ChangeEvent {patient_id:$id})-[:INVALIDATES]->(d:Decision)
           RETURN DISTINCT c.id AS id, c.summary AS label, c.fact_id AS fact, c.at AS at, c.revision AS revision""",
        {"id": pid}):
        nodes.append({"id": c["id"], "type": "ChangeEvent", "label": c["label"], "data": c})
        if c["fact"] in fact_ids:
            edges.append({"source": c["id"], "target": c["fact"], "type": "AFFECTS"})
    for r in graph.run(
        """MATCH (c:ChangeEvent {patient_id:$id})-[:INVALIDATES]->(d:Decision) RETURN c.id AS c, d.id AS d""",
        {"id": pid}):
        if r["d"] in dec_ids:
            edges.append({"source": r["c"], "target": r["d"], "type": "INVALIDATES"})
    return {"nodes": nodes, "edges": edges}


def _compact(facts: list[dict]) -> list[dict]:
    """Latest observation per code and latest 3 encounters; everything else as-is."""
    facts = sorted(facts, key=lambda f: f.get("effective_at") or "", reverse=True)
    seen_codes, enc, out = set(), 0, []
    for f in facts:
        if f["type"] == "Observation":
            key = f["label"]
            if key in seen_codes:
                continue
            seen_codes.add(key)
        if f["type"] == "Encounter":
            enc += 1
            if enc > 3:
                continue
        out.append(f)
    return out
