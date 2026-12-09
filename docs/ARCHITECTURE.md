# Architecture

## Graph model (Relate)

Relate is embedded in-process (`relate-db` on PyPI) and queried with Cypher. Notes from verifying it directly:

- Supports `MERGE … ON CREATE/ON MATCH`, `OPTIONAL MATCH`, `collect`, `UNWIND`, variable-length paths, list properties, indexes and constraints.
- **Map-valued properties are not allowed**, so raw FHIR is stored as a JSON string on `SourceRecord.raw_json`.
- **Connections are thread-affine** (DB-API threadsafety 1). `GraphClient` owns a single worker thread that opens the
  connection and runs every query. Multi-statement units (ingest, agent run, re-evaluation, approval) run in a real
  Relate transaction via `GraphClient.transaction()`: commit with a bookmark, or roll back on any error. A re-entrant
  lock keeps other threads' statements out of an open transaction.
- **Vector index + `classify()`**: `fact_embedding` indexes a 256-d embedding on every fact for `/v1/search`, and
  `classify()` gates the read-only Cypher console (`/v1/graph/query`).

### Nodes

| Label | Purpose |
|---|---|
| `Patient` | Identity, MRN and identifier list (`system|value`) |
| `ClinicalFact` + domain label (`Allergy`, `MedicationOrder`, `Observation`, …) | One version of one clinical assertion |
| `SourceRecord` | Raw source payload for provenance |
| `Medication` | Shared concept node (RxNorm code) across patients |
| `ContextSnapshot` | What an agent was given: revision, domains, fact ids, as_of/known_at |
| `Agent`, `AgentRun` | Episodic memory |
| `Decision` | Output, findings, evidence, status, version, context revision |
| `DependencyScope` | `patient × clinical domain` predicate a decision watches |
| `ChangeEvent` | Every new, updated or corrected fact, with graph revision |
| `Approval` | Reviewer, outcome, decision version, context revision |
| `ReviewItem` | Identity matches needing a human (never auto-merged) |

### Relationships

`HAS_ALLERGY | HAS_MEDICATION_ORDER | HAS_OBSERVATION | …` (patient → fact), `DERIVED_FROM` (fact → source),
`SUPERSEDES` (fact → older fact; decision → older decision), `REFERS_TO` (order → medication), `RECORDED_DURING`
(fact → encounter), `EXECUTED`, `USED_CONTEXT`, `PRODUCED`, `DEPENDS_ON` (decision → fact), `WATCHES`
(decision → scope), `DEPENDS_ON_DECISION`, `REVIEWED_BY`, `AFFECTS` (event → fact), `INVALIDATES` (event → decision).

## Time

Each fact carries `valid_from / valid_to` (clinical) and `ingested_at / superseded_at` (system knowledge).

- `as_of=T`: facts clinically valid at T. A medication stopped on Dec 1 is active `as_of` Nov 15.
- `known_at=K`: facts the system knew at K. A lab drawn Dec 3 but received Dec 8 is invisible at `known_at=Dec 5`.
- New versions never overwrite old ones. The old version gets `superseded_at`, and the new one links to it with `SUPERSEDES`.
- Re-ingesting identical content is a no-op (content hash per `source_system + resource id`).

## Invalidation

On every `ChangeEvent(patient, domain)`:

1. Find live decisions (`DRAFT | PENDING_REVIEW | APPROVED`) that `WATCHES` the matching `DependencyScope` → set `STALE` and link `INVALIDATES`.
2. Walk `DEPENDS_ON_DECISION*1..6` from those decisions → downstream decisions also become `STALE`.

Category-level matching is intentionally conservative: a false positive costs one re-run, while a false negative could let an outdated decision be approved.

`approve()` re-checks, inside one transaction, that the decision is `PENDING_REVIEW`, that the version matches, and that no
`ChangeEvent` in its watched domains has a revision greater than its context revision.

## Context packages

`POST /v1/context/retrieve` returns task-scoped facts (inactive meds/conditions/allergies dropped, at most 3 most recent results per lab code),
relationships, one source reference per fact, cross-source conflicts (shown side by side, never auto-resolved),
missing-information notes (missing allergies flagged as safety-relevant, never read as "NKA"), dependency scopes,
prior decisions, measured latency and a token estimate against the raw chart.

## Not yet built

- Live FHIR endpoints and a real Salesforce org (requires verified schema + OAuth)
- LLM-backed summaries / clinical-note extraction (extracted facts would carry `extraction=llm_extracted`)
- A learned embedding model (the default embedder is local and lexical), auth/tenancy, Docker packaging
