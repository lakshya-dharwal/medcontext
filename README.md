# MedContext

**Context, connected, for healthcare AI agents: a clinical memory graph on Relate that knows when an agent's decision has gone stale.**

> Synthetic, fictional patient data only. MedContext detects *potentially outdated* decisions. It does not
> determine whether a clinical recommendation is correct and is not a medical device.

## Use case

Hospitals are putting AI agents to work on medication review, discharge planning, and follow-up. Each agent
reads a snapshot of the patient's chart and produces a recommendation that a clinician later approves. The
problem: **the chart keeps changing after the agent has read it.** An allergy is documented an hour later, a
late lab arrives, a dose changes. The recommendation still looks fine in the queue, and nobody knows that the
facts underneath it have moved.

MedContext is the shared memory layer those agents read from and write to. It answers three questions:

1. **What does this agent need to know right now?** A compact, cited context package for one patient, not the whole chart.
2. **What did the agent rely on?** Every decision is linked to the facts, sources, and context snapshot it used.
3. **Is that decision still valid?** When a new fact lands, every decision that depends on it, directly or
   through another decision, is marked `STALE`, and approval is blocked until it is re-evaluated.

The relationships that matter:

- **Patient → clinical fact → source record**: every fact can be traced back to the raw record it came from.
- **Fact → older version** (`superseded_at`): facts are never overwritten, so you can ask what was true at a point in time and also what the system knew then.
- **Decision → facts it used** (`DEPENDS_ON`), and **decision → domains it watches** (`WATCHES` a `DependencyScope` such as *Maria's allergies*).
- **Decision → upstream decision** (`DEPENDS_ON_DECISION`): the discharge plan builds on the medication review, so staleness propagates.
- **Agent → run → context snapshot → decision**: a complete audit trail of who decided what, from which context.

The scope edge is the key idea. Maria has **zero** allergy records when the medication agent reviews her chart,
so a tracker that only follows facts has nothing to link to. Because the decision `WATCHES` *Maria's allergies*,
a penicillin allergy documented later still invalidates it, along with the discharge plan built on top.

## How it uses Relate

- **Mode: directory** (`relate.connect("data/medcontext.relate")`). Relate stores the graph as a folder of Parquet files plus a write-ahead log.
- **Why this mode:**
  - The product *is* memory. Fact versions, decisions, approvals, and change events have to survive restarts, or the audit trail is meaningless.
  - The store is committed to this repo, so you can open it with Cypher straight after cloning, with no server and no seeding step (see [Where the data lives](#where-the-data-lives)).
  - It's small (about 180 KB for 6 patients, 1,365 nodes, and 1,392 relationships) and inspectable with ordinary Parquet tools.
  - Tests and the evaluation harness use **in-memory** mode instead, so every run starts from a clean graph and never touches the committed store.
- **What the graph models:**

| Node | Meaning |
|---|---|
| `Patient` | Identity, resolved by MRN or FHIR reference, never by name alone |
| `ClinicalFact` (+ `Allergy`, `MedicationOrder`, `Observation`, `Condition`, `Encounter`, `Appointment`, `Referral`, …) | One version of one fact, with `valid_from`/`valid_to` (clinical time) and `ingested_at`/`superseded_at` (system time) |
| `SourceRecord` | The raw FHIR or CRM payload, stored as a JSON string, behind every fact (`DERIVED_FROM`) |
| `Medication` | A shared drug concept that orders `REFERS_TO`, so agents can reason across patients |
| `Decision` | An agent's output, with status (`PENDING_REVIEW`, `STALE`, `APPROVED`, `SUPERSEDED`, …) and a version |
| `DependencyScope` | A (patient, domain) pair that a decision `WATCHES`, e.g. `scope:pt-maria:allergies` |
| `ChangeEvent` | Emitted on every new or updated fact; it `AFFECTS` a scope and drives invalidation |
| `Agent`, `AgentRun`, `ContextSnapshot` | Who ran, when, and exactly which context they saw |
| `Approval`, `ReviewItem` | Version-bound human sign-off, and identity matches waiting for a human (e.g. a CRM "Tom Reed" with no MRN) |

Graph work happens in Cypher through one serialized client (`backend/app/graph/client.py`). Relate connections
are thread-affine, so the client owns a dedicated worker thread that FastAPI's thread pool calls into.
Invalidation is a single traversal: from a `ChangeEvent` to the scope it affects, to every decision that watches
the scope, then along `DEPENDS_ON_DECISION*1..6` to everything built on top of those decisions.

## Setup and run

Requires Python 3.11+, and Node 20+ with pnpm for the console.

```bash
git clone https://github.com/lakshya-dharwal/medcontext && cd medcontext
./scripts/setup.sh      # venv, backend + SDK + MCP deps, frontend deps
```

**First result in under a minute, no server:** query the committed graph directly.

```bash
backend/.venv/bin/python scripts/query_store.py
```

This prints node counts, the four seeded agent decisions and the domains each one watches, Maria's medication
orders with their sources, and the decision chain. Run any Cypher you like:

```bash
backend/.venv/bin/python scripts/query_store.py "MATCH (d:Decision)-[:WATCHES]->(s:DependencyScope {domain:'allergies'}) RETURN d.agent_id, s.id"
```

**The full app:**

```bash
./scripts/dev.sh        # API on :8000 (opens the committed store), console on :5173
```

Open http://localhost:5173, then **Open the app**. To see invalidation:

1. Go to **Patients → Maria Alvarez**. Two decisions are pending review, and she has no allergy records.
2. In **Simulate a clinical change** on the right, apply **New penicillin allergy documented**. Both decisions turn `STALE`, and the **Graph** tab
   highlights the path from the allergy to the change event to the decisions.
3. Open the medication review decision and try **Approve**. It's blocked with `409` (`status_stale`).
   **Re-evaluate** produces v2, which flags the allergy against her amoxicillin-clavulanate order.
   v1 stays in the graph as `SUPERSEDED`.

Stop the API and rerun `scripts/query_store.py`: the stale decisions, the new allergy version, and the change
event are all on disk. The reset icon (↺) in the header (or `scripts/build_store.py` with the API stopped) restores
the original state.

API docs are at http://localhost:8000/docs. Other entry points:

```bash
cd backend && .venv/bin/python -m pytest   # backend tests (in-memory graph)
backend/.venv/bin/python benchmarks/run.py # evaluation suite
python -m mcp_server                       # MCP server (stdio); needs the API running
```

## Where the data lives

- **Store:** [`data/medcontext.relate/`](data/medcontext.relate) (Relate directory mode: `manifest.json`, `nodes/*.parquet`, `relationships/*.parquet`, `wal/`, and the index definitions in `.relate/schema/schema.cypher`).
- **Rebuild it:** `backend/.venv/bin/python scripts/build_store.py` (stop the API first, since Relate allows one writer per store).
- **Use a different store:** set `MEDCONTEXT_GRAPH_PATH` to another path, or to `:memory:` for a throwaway graph that is reseeded on every start.
- **Source data:** synthetic FHIR bundles and simulated CRM records are exported to [`datasets/`](datasets).

## What's real and what's simulated

| Capability | Status | Where |
|---|---|---|
| FHIR R4 ingestion (13 resource types), idempotent and versioned | ✅ real | `backend/app/ingestion/fhir.py`, `services/ingest.py` |
| Deterministic identity resolution (MRN / FHIR refs, never by name) | ✅ real | `ingestion/entity_resolution.py` |
| Relate knowledge graph, persisted in directory mode | ✅ real | `graph/`, `data/medcontext.relate/` |
| Bitemporal memory: clinical `as_of` vs system `known_at` | ✅ real | `memory/temporal.py` |
| Context retrieval with provenance, conflicts, missing-information notes | ✅ real | `retrieval/context_builder.py` |
| Decision invalidation (fact-level + **scope-level**) with downstream propagation | ✅ real | `decisions/invalidation.py` |
| Version-bound human approval with atomic freshness re-check | ✅ real | `decisions/approval.py` |
| Selective re-evaluation (re-run only the producing agent) | ✅ real | `services/revalidate.py` |
| 3 demo agents: medication review, discharge planning, follow-up | ✅ real (deterministic, no LLM key needed) | `agents/` |
| REST API, Python SDK, MCP server (7 tools) | ✅ real | `api/`, `sdk/python`, `mcp_server/` |
| Salesforce Health Cloud connector | ⚠️ **simulated** (synthetic CRM records, no API calls) | `connectors/salesforce.py` |
| Live EHR (Epic/Oracle/MEDITECH) connectivity | ⏳ not yet: synthetic FHIR stands in | `connectors/fhir_connector.py` |
| Optional LLM summaries, semantic retrieval | ⏳ not yet | |

## Measured results

`backend/.venv/bin/python benchmarks/run.py` runs the evaluation harness (`backend/app/services/evaluation.py`)
against fresh in-memory graphs. On an Apple Silicon laptop with 6 patients and about 660 facts:

| Metric | Result |
|---|---|
| Scripted checks | 12 / 12 pass |
| Invalidation precision / recall (4 scripted change scenarios) | 1.00 / 1.00 |
| Context retrieval p50 / p95 | ~2–3 ms / ~4 ms |
| Context package size vs. raw FHIR chart | ~19% of tokens |

These are scripted scenarios we designed, not a clinical validation, and numbers vary by machine. The
**Evaluation** page in the console runs the same harness live.

## Architecture

```mermaid
flowchart LR
  A[Synthetic FHIR R4<br/>EHR stand-in] --> I[Ingestion<br/>normalize · resolve · version]
  B[CRM records<br/>Salesforce SIMULATED] --> I
  C[Documents] --> I
  I --> G[(Relate graph<br/>data/medcontext.relate)]
  G --> T[Temporal memory]
  G --> X[Context engine]
  G --> D[Decision engine<br/>dependencies · invalidation · approval]
  X --> API[REST /v1 · SDK · MCP]
  D --> API
  API --> AG[Agents: medication · discharge · follow-up · external]
  AG -->|decisions + evidence| D
  API --> UI[Console]
```

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · demo walkthrough: [docs/DEMO.md](docs/DEMO.md).

## Repository layout

```
backend/        FastAPI app: graph/, ingestion/, memory/, retrieval/, decisions/, agents/, connectors/, services/
frontend/       React + TypeScript + Vite + Tailwind console and landing page (React Flow graph, Recharts)
data/           The committed Relate store (medcontext.relate/)
sdk/python/     Thin Python client
mcp_server/     MCP tools over the REST API
datasets/       Exported synthetic FHIR bundle, simulated CRM records, change scenarios
benchmarks/     CLI for the evaluation suite
scripts/        setup, dev, build_store, query_store, dataset export
docs/           Architecture and demo script
```

## License

MIT. See [LICENSE](LICENSE).
