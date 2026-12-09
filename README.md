# MedContext

**The shared context and memory layer for healthcare AI agents.**

MedContext turns fragmented clinical and operational records into a temporal knowledge graph on
[Relate](https://neo4j.com/labs/genai-ecosystem/relate/) (Neo4j Labs' embedded graph database). It serves
compact, cited context to any AI agent and tracks every agent decision against the facts it depends on.
When the patient's record changes, affected decisions are marked stale and approval is blocked until they are re-evaluated.

> Synthetic, fictional patient data only. MedContext detects *potentially outdated* decisions. It does not
> determine whether a clinical recommendation is correct and is not a medical device.

## What it does

| Capability | Status | Where |
|---|---|---|
| FHIR R4 ingestion (13 resource types), idempotent and versioned | ✅ real | `backend/app/ingestion/fhir.py`, `services/ingest.py` |
| Deterministic identity resolution (MRN / FHIR refs, never by name) | ✅ real | `ingestion/entity_resolution.py` |
| Relate knowledge graph: patient, facts, sources, decisions, scopes, change events | ✅ real | `graph/` |
| Bitemporal memory: clinical `as_of` vs system `known_at` | ✅ real | `memory/temporal.py` |
| Context retrieval with provenance, conflicts, missing-information notes | ✅ real | `retrieval/context_builder.py` |
| Decision invalidation (fact-level + **scope-level**) with downstream propagation | ✅ real | `decisions/invalidation.py` |
| Version-bound human approval with atomic freshness re-check | ✅ real | `decisions/approval.py` |
| Selective re-evaluation (re-run only the producing agent) | ✅ real | `services/revalidate.py` |
| 3 demo agents: medication review, discharge planning, follow-up | ✅ real (deterministic) | `agents/` |
| Salesforce Health Cloud connector | ⚠️ **simulated** (synthetic CRM records, no API calls) | `connectors/salesforce.py` |
| Live EHR (Epic/Oracle/MEDITECH) connectivity | ⏳ not yet: synthetic FHIR stands in | `connectors/fhir_connector.py` |
| REST API + OpenAPI docs | ✅ real | `api/routes.py`, `/docs` |
| Python SDK | ✅ real | `sdk/python` |
| MCP server (7 tools) | ✅ real (stdio) | `mcp_server/` |
| Optional LLM summaries | ⏳ not yet: core demo needs no LLM credentials | `config.py` |
| Semantic / embedding retrieval | ⏳ not yet | |

## The core idea, in one scenario

1. The **Medication Review Agent** retrieves Maria's context. She has **zero allergy records**. It reports
   "no critical discrepancies" and records a decision that **watches** the `medications`, `allergies`, `conditions`
   and `labs` scopes for this patient. The **Discharge Planning Agent** builds on that decision.
2. Pharmacy documents a **penicillin allergy (anaphylaxis)**. Maria is on amoxicillin-clavulanate.
3. Ingestion emits a `ChangeEvent`. The allergy scope matches, so both decisions turn **STALE**: the review directly, and the
   discharge plan through `DEPENDS_ON_DECISION`. A fact-only dependency tracker would miss this, because the original context held no allergy facts.
4. Approval returns `409 stale_context`. **Re-evaluate** re-runs only that agent: v2 flags the allergy/order overlap
   as critical, and v1 is kept as `SUPERSEDED` for audit.

## Measured results

`python benchmarks/run.py` runs against a fresh in-memory graph (Apple Silicon laptop, 6 patients, ~660 facts):

| Metric | Result |
|---|---|
| Scripted checks | 12 / 12 pass |
| Invalidation precision / recall (4 scripted change scenarios, 5 decisions each) | 1.00 / 1.00 |
| Context retrieval p50 / p95 | ~3.3 ms / ~4.2 ms |
| Context package size vs. raw FHIR chart | ~19% of tokens |

These are scripted scenarios we designed, not a clinical validation. Numbers vary by machine. Re-run them yourself.

## Quick start

Requires Python 3.11+ and Node 20+ with pnpm.

```bash
./scripts/setup.sh      # venv + backend, SDK, MCP deps + frontend deps
./scripts/dev.sh        # API on :8000, web on :5173
```

Open http://localhost:5173 (landing page) → **Open the app**. API docs: http://localhost:8000/docs.

The graph is in-memory and reseeded on every start by default. To persist it, set `MEDCONTEXT_GRAPH_PATH=data/medcontext.relate`.

```bash
cd backend && .venv/bin/python -m pytest      # backend tests
python benchmarks/run.py                      # evaluation suite
python -m mcp_server                          # MCP server (stdio), needs the API running
```

## Architecture

```mermaid
flowchart LR
  A[Synthetic FHIR R4<br/>EHR stand-in] --> I[Ingestion<br/>normalize · resolve · version]
  B[CRM records<br/>Salesforce SIMULATED] --> I
  C[Documents] --> I
  I --> G[(Relate graph)]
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
sdk/python/     Thin Python client
mcp_server/     MCP tools over the REST API
datasets/       Exported synthetic FHIR bundle, simulated CRM records, change scenarios
benchmarks/     CLI for the evaluation suite
scripts/        setup / dev / dataset export
docs/           Architecture and demo script
```

## License

MIT. See [LICENSE](LICENSE).
