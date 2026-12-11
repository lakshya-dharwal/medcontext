"""Graph read/write primitives for patients, facts, sources and change events."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from app.graph.schema import PATIENT_FACT_RELS, RESOURCE_MAP
from app.retrieval.embeddings import DIM, embed, fact_text

FACT_FIELDS = [
    "id", "patient_id", "tenant_id", "resource_type", "domain", "label", "source_system",
    "source_resource_id", "code", "code_system", "display", "value", "unit", "status",
    "verification_status", "effective_at", "recorded_at", "ingested_at", "valid_from", "valid_to",
    "superseded_at", "version", "revision", "extraction", "encounter_ref", "content_hash",
    "interpretation", "category", "reason", "period_end", "medium", "reported",
]


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def clinical_now() -> str:
    """The reference time for clinical validity ("still active", "upcoming").

    Audit timestamps (ingested_at, created_at, ...) always use now_iso(). Only questions about the
    patient's clinical state use this, so the synthetic demo can pin it (see config.DEMO_CLINICAL_NOW).
    """
    from app.config import settings
    return settings.clinical_now or now_iso()


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:10]}"


def fact_return(alias: str = "f") -> str:
    return ", ".join(f"{alias}.{k} AS {k}" for k in FACT_FIELDS)


class Repository:
    def __init__(self, graph) -> None:
        self.g = graph

    # ---- revision ---------------------------------------------------------------
    def revision(self) -> int:
        row = self.g.one("MATCH (m:Meta {id:'meta'}) RETURN m.revision AS r")
        return int(row["r"]) if row else 0

    def bump_revision(self) -> int:
        row = self.g.one("MATCH (m:Meta {id:'meta'}) SET m.revision = m.revision + 1 RETURN m.revision AS r")
        return int(row["r"])

    # ---- patients ---------------------------------------------------------------
    def upsert_patient(self, resource: dict, source_system: str) -> str:
        pid = resource["id"]
        name = resource.get("name") or [{}]
        n = name[0]
        full = n.get("text") or " ".join((n.get("given") or []) + [n.get("family", "")]).strip()
        idents = [f"{i.get('system')}|{i.get('value')}" for i in resource.get("identifier") or []]
        self.g.run(
            """MERGE (p:Patient {id:$id})
               ON CREATE SET p.created_at = $now
               SET p.name=$name, p.gender=$gender, p.birth_date=$bd, p.identifiers=$idents,
                   p.mrn=$mrn, p.tenant_id='demo', p.source_system=$src, p.updated_at=$now""",
            {"id": pid, "name": full, "gender": resource.get("gender"), "bd": resource.get("birthDate"),
             "idents": idents, "mrn": next((i.split("|")[1] for i in idents if "mrn" in i.lower()), None),
             "src": source_system, "now": now_iso()},
        )
        return pid

    def list_patients(self, q: Optional[str] = None) -> list[dict]:
        rows = self.g.run(
            f"""MATCH (p:Patient)
               OPTIONAL MATCH (p)-[:{PATIENT_FACT_RELS}]->(f:ClinicalFact) WHERE f.superseded_at IS NULL
               WITH p, count(f) AS facts
               OPTIONAL MATCH (d:Decision {{patient_id: p.id}})
               WITH p, facts, collect(d.status) AS statuses
               RETURN p.id AS id, p.name AS name, p.gender AS gender, p.birth_date AS birth_date,
                      p.mrn AS mrn, facts, statuses
               ORDER BY p.name"""
        )
        out = []
        for r in rows:
            if q and q.lower() not in f"{r['name']} {r['mrn']} {r['id']}".lower():
                continue
            st = r.pop("statuses") or []
            r["stale_decisions"] = st.count("STALE")
            r["pending_decisions"] = st.count("PENDING_REVIEW")
            out.append(r)
        return out

    def get_patient(self, pid: str) -> Optional[dict]:
        return self.g.one(
            """MATCH (p:Patient {id:$id}) RETURN p.id AS id, p.name AS name, p.gender AS gender,
               p.birth_date AS birth_date, p.mrn AS mrn, p.identifiers AS identifiers""",
            {"id": pid},
        )

    # ---- facts ------------------------------------------------------------------
    def current_version(self, source_system: str, source_resource_id: str) -> Optional[dict]:
        return self.g.one(
            f"""MATCH (f:ClinicalFact {{source_system:$s, source_resource_id:$r}})
                WHERE f.superseded_at IS NULL RETURN {fact_return()}""",
            {"s": source_system, "r": source_resource_id},
        )

    def write_fact(self, fact: dict, raw: dict, previous: Optional[dict]) -> None:
        label = fact["label"]
        _, rel, _ = RESOURCE_MAP[fact["resource_type"]]
        props = {k: fact.get(k) for k in FACT_FIELDS if fact.get(k) is not None}
        src_id = f"src_{fact['id']}"
        self.g.run(
            f"""MATCH (p:Patient {{id:$pid}})
                CREATE (f:ClinicalFact:{label})
                SET f = $props
                SET f.embedding = vector($emb, $dim, FLOAT32)
                CREATE (p)-[:{rel}]->(f)
                CREATE (s:SourceRecord {{id:$sid, source_system:$sys, resource_type:$rt,
                        resource_id:$rid, raw_json:$raw, ingested_at:$at}})
                CREATE (f)-[:DERIVED_FROM]->(s)""",
            {"pid": fact["patient_id"], "props": props, "emb": embed(fact_text(fact)), "dim": DIM,
             "sid": src_id, "sys": fact["source_system"],
             "rt": fact["resource_type"], "rid": fact["source_resource_id"], "raw": json.dumps(raw),
             "at": fact["ingested_at"]},
        )
        if previous:
            self.g.run(
                """MATCH (old:ClinicalFact {id:$old}), (new:ClinicalFact {id:$new})
                   SET old.superseded_at = $at
                   CREATE (new)-[:SUPERSEDES]->(old)""",
                {"old": previous["id"], "new": fact["id"], "at": fact["ingested_at"]},
            )
        # Shared concept node for medications so cross-patient questions are one hop away.
        if label == "MedicationOrder" and fact.get("code"):
            self.g.run(
                """MATCH (f:ClinicalFact {id:$fid})
                   MERGE (m:Medication {code:$code})
                   ON CREATE SET m.display=$display, m.code_system=$sys
                   CREATE (f)-[:REFERS_TO]->(m)""",
                {"fid": fact["id"], "code": fact["code"], "display": fact.get("display"),
                 "sys": fact.get("code_system")},
            )
        if fact.get("encounter_ref"):
            self.g.run(
                """MATCH (f:ClinicalFact {id:$fid}), (e:Encounter {source_resource_id:$enc, patient_id:$pid})
                   WHERE e.superseded_at IS NULL
                   CREATE (f)-[:RECORDED_DURING]->(e)""",
                {"fid": fact["id"], "enc": fact["encounter_ref"], "pid": fact["patient_id"]},
            )

    def record_change(self, *, patient_id: str, fact: dict, kind: str, revision: int) -> str:
        cid = new_id("chg")
        self.g.run(
            """MATCH (f:ClinicalFact {id:$fid})
               CREATE (c:ChangeEvent {id:$id, patient_id:$pid, resource_type:$rt, domain:$dom,
                       fact_id:$fid, kind:$kind, revision:$rev, at:$at, source_system:$sys,
                       summary:$summary})
               CREATE (c)-[:AFFECTS]->(f)""",
            {"id": cid, "pid": patient_id, "rt": fact["resource_type"], "dom": fact["domain"],
             "fid": fact["id"], "kind": kind, "rev": revision, "at": fact["ingested_at"],
             "sys": fact["source_system"],
             "summary": f"{kind} {fact['resource_type']}: {fact.get('display') or fact.get('code')}"},
        )
        return cid

    def add_review_item(self, item: dict) -> None:
        self.g.run(
            """CREATE (r:ReviewItem {id:$id, kind:'identity', reason:$reason, payload:$payload,
                       created_at:$at, status:'open'})""",
            {"id": new_id("rev"), "reason": item.get("reason"), "payload": json.dumps(item), "at": now_iso()},
        )

    def review_items(self) -> list[dict]:
        rows = self.g.run(
            "MATCH (r:ReviewItem) RETURN r.id AS id, r.reason AS reason, r.payload AS payload, "
            "r.created_at AS created_at, r.status AS status ORDER BY r.created_at DESC"
        )
        for r in rows:
            r["payload"] = json.loads(r["payload"] or "{}")
        return rows

    def change_events(self, patient_id: Optional[str] = None, since_revision: int = 0, limit: int = 100) -> list[dict]:
        return self.g.run(
            """MATCH (c:ChangeEvent)
               WHERE ($pid IS NULL OR c.patient_id = $pid) AND c.revision > $since
               OPTIONAL MATCH (c)-[:INVALIDATES]->(d:Decision)
               WITH c, collect(d.id) AS invalidated
               RETURN c.id AS id, c.patient_id AS patient_id, c.resource_type AS resource_type,
                      c.domain AS domain, c.fact_id AS fact_id, c.kind AS kind, c.revision AS revision,
                      c.at AS at, c.source_system AS source_system, c.summary AS summary, invalidated
               ORDER BY c.revision DESC, c.at DESC LIMIT $limit""",
            {"pid": patient_id, "since": since_revision, "limit": limit},
        )

    def source_record(self, fact_id: str) -> Optional[dict]:
        row = self.g.one(
            """MATCH (f:ClinicalFact {id:$id})-[:DERIVED_FROM]->(s:SourceRecord)
               RETURN s.id AS id, s.source_system AS source_system, s.resource_type AS resource_type,
                      s.resource_id AS resource_id, s.raw_json AS raw_json, s.ingested_at AS ingested_at""",
            {"id": fact_id},
        )
        if row:
            row["raw"] = json.loads(row.pop("raw_json") or "{}")
        return row
