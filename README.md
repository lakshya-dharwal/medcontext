# MedContext

**Context, connected, for healthcare AI agents: a clinical memory graph on Relate that knows when an agent's decision has gone stale.**

> Synthetic, fictional patient data only. MedContext detects *potentially outdated* decisions. It does not
> determine whether a clinical recommendation is correct and is not a medical device.

![Maria's medication review goes stale when a penicillin allergy arrives, approval is blocked, and the re-run flags the conflict](docs/media/medcontext-demo.gif)

*A penicillin allergy is documented after Maria's medication review. Both decisions that relied on her allergy record go `STALE`, approval is blocked, and the re-run (v2) flags the allergy against her amoxicillin-clavulanate order.*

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
  - It's small (about 260 KB for 6 patients, 1,365 nodes, 1,392 relationships, and a 256-dimension embedding on every fact) and inspectable with ordinary Parquet tools.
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
| `ChangeEvent` | Emitted on every new or updated fact; it `AFFECTS` that fact and `INVALIDATES` the decisions it made stale |
| `Agent`, `AgentRun`, `ContextSnapshot` | Who ran, when, and exactly which context they saw |
| `Approval`, `ReviewItem` | Version-bound human sign-off, and identity matches waiting for a human (e.g. a CRM "Tom Reed" with no MRN) |

### Relate features this project relies on

| Relate feature | What MedContext does with it | Where |
|---|---|---|
| **Cypher traversals** | Invalidation is a traversal: from the changed fact's (patient, domain) to every decision that `WATCHES` that scope, then along `DEPENDS_ON_DECISION*1..6` to everything built on those decisions | `decisions/invalidation.py` |
| **Transactions** (`autocommit = False`, `commit()` / `rollback()`) | Each ingest, agent run, re-evaluation, and approval is one transaction. A failure halfway through an ingest leaves no fact, change event, or revision bump behind. The commit bookmark (`relate:<n>`) is returned on every ingest and shown in `/v1/health` | `graph/client.py`, `services/ingest.py`, `decisions/approval.py` |
| **Vector index** (`CREATE VECTOR INDEX`, `db.index.vector.queryNodes`) | Every fact version carries an embedding. `/v1/search` finds facts by meaning, then walks the graph in the same Cypher statement to the fact's source record and to the decisions that rely on or watch it | `retrieval/search.py`, `retrieval/embeddings.py` |
| **`classify()`** (plan a statement without running it) | The Cypher console and the `query_graph` MCP tool run only statements Relate classifies as reads (`r`). Writes, read-writes, and schema changes are refused before execution | `services/cypher.py` |
| **Read-only opens** (`connect(..., read_only=True)`) | `scripts/query_store.py` inspects the store while the API is running and can never change it | `scripts/query_store.py` |
| **Rollback** as a feature | **What-if preview:** a record that hasn't arrived yet runs through the real ingest, invalidation and agent re-runs inside one transaction, which is then rolled back. You see exactly which decisions would go stale and what each agent would conclude instead, and nothing is saved (`POST /v1/what-if`) | `services/whatif.py` |
| **Directory persistence** | The store above, committed to the repo | `data/medcontext.relate/` |

**Time machine.** Because every fact keeps both its clinical time and its system time, the graph page can replay a
patient through time. A fact that had happened but hadn't reached MedContext yet shows as *not yet known*: it was
true for the patient, but no agent could have seen it. Scrub to the moment an agent decided, and you see what it
knew next to what was actually true, then watch the late result arrive and the decision go stale.

Relate connections are thread-affine, so `GraphClient` owns a dedicated worker thread that FastAPI's thread pool
calls into, and a re-entrant lock keeps other requests out of an open transaction. Concurrent approvals of the same
decision are tested: exactly one wins and the rest get `status_approved`.

The embeddings are deliberately simple: hashed words, word pairs, and character trigrams, with a small clinical
synonym table, so "kidney function" finds eGFR and "blood thinner" finds warfarin. They need no model download and
no API key, and they give the same results on every machine. Swapping in a learned embedding model only means
changing `embed()` and the index dimension.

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
2. In the **Simulate a clinical change** panel, click **Ingest** on **New penicillin allergy documented**. Both decisions turn `STALE`, and the **Graph** tab
   highlights the path from the allergy to the change event to the decisions.
3. Open the medication review decision and try **Approve**. It's blocked with `409` (`status_stale`).
   **Re-evaluate** produces v2, which flags the allergy against her amoxicillin-clavulanate order.
   v1 stays in the graph as `SUPERSEDED`.

Then:

4. Open **Query**. Under **Ask by meaning**, search "kidney function" or "blood thinner". Each hit shows its
   similarity score, its source, and the decisions that use or watch it, with their live status.
5. In the **Cypher console**, pick **Why a decision went stale** to see the allergy, the change event, and the
   two decisions it invalidated. Try a write (`MATCH (d:Decision) SET d.status = 'APPROVED'`): Relate classifies it
   as `w` and it is refused.

Everything you just did is on disk. Rerun `scripts/query_store.py` (it opens the store read-only, so the API can
keep running) and the stale decisions, the new allergy version, and the change event are there. The reset icon (↺)
in the header, or `scripts/build_store.py` with the API stopped, restores the original state.

API docs are at http://localhost:8000/docs. Other entry points:

```bash
cd backend && .venv/bin/python -m pytest   # backend tests (in-memory graph)
cd frontend && pnpm test                    # frontend tests (Vitest)
backend/.venv/bin/python benchmarks/run.py # evaluation suite
python -m mcp_server                       # MCP server (stdio); needs the API running
```

### Claude as a MedContext agent

The fourth agent is Claude itself. It sees the patient only through three MedContext tools:
`get_patient_context`, `search_patient_record` and `record_decision`. Its decision is stored like any other:
it watches the domains Claude asked for and cites only fact ids the tools returned (a made-up id is refused
and Claude is asked to fix it). When a new allergy or lab lands, Claude's decision goes stale with the rest,
and **Re-evaluate** runs Claude again on the new graph. The decision page shows the tool-call trace, tokens and time.

```bash
pip install "anthropic>=2"   # or: pip install -e "backend[llm]"
ant auth login               # or set ANTHROPIC_API_KEY
```

Without credentials the **Claude review** button stays disabled and says why. What-if previews never call the
model (a model call inside a held transaction would lock the graph); Claude re-runs after the change is applied.
The same loop works from Claude Desktop or Claude Code through the MCP server (`python -m mcp_server`), using
`get_patient_context` and `record_agent_decision`.

## Where the data lives

- **Store:** [`data/medcontext.relate/`](data/medcontext.relate) (Relate directory mode: `manifest.json`, `nodes/*.parquet`, `relationships/*.parquet`, `wal/`, and the index definitions in `.relate/schema/schema.cypher`).
- **Rebuild it:** `backend/.venv/bin/python scripts/build_store.py` (stop the API first, since Relate allows one writer per store).
- **Use a different store:** set `MEDCONTEXT_GRAPH_PATH` to another path, or to `:memory:` for a throwaway graph that is reseeded on every start.
- **Other web front ends:** the API accepts browser requests only from the console's dev server. Add origins with `MEDCONTEXT_CORS_ORIGINS` (comma-separated).
- **Demo date:** the synthetic data is written as of 9 Dec 2026, so clinical checks ("is this antibiotic course still running?", "is this appointment upcoming?") use that date, not today's. Audit timestamps still use the real clock. Set `MEDCONTEXT_CLINICAL_NOW` to another ISO time, or to an empty string for the real clock.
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
| Vector search over facts, expanded through the graph | ✅ real (local hashed embeddings, no model download) | `retrieval/search.py` |
| Read-only Cypher console (UI, REST, MCP) | ✅ real | `services/cypher.py`, `frontend/src/pages/QueryPage.tsx` |
| REST API, Python SDK, MCP server (9 tools) | ✅ real | `api/`, `sdk/python`, `mcp_server/` |
| Salesforce Health Cloud connector | ⚠️ **simulated** (synthetic CRM records, no API calls) | `connectors/salesforce.py` |
| Live EHR (Epic/Oracle/MEDITECH) connectivity | ⏳ not yet: synthetic FHIR stands in | `connectors/fhir_connector.py` |
| Claude medication review agent (`claude-opus-5-5`, tool use over MedContext) | ✅ real, optional; needs Anthropic credentials. CI tests it with a scripted model | `agents/claude_agent.py` |
| Learned embedding model | ⏳ not yet | |

## Measured results

`backend/.venv/bin/python benchmarks/run.py` runs the evaluation harness (`backend/app/services/evaluation.py`)
against fresh in-memory graphs. On an Apple Silicon laptop with 6 patients and about 660 facts:

| Metric | Result |
|---|---|
| Scripted checks | 12 / 12 pass |
| Invalidation precision / recall (4 scripted change scenarios) | 1.00 / 1.00 |
| Context retrieval p50 / p95 | ~1.5 ms / ~1.9 ms |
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
