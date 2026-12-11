"""Healthcare ontology for the Relate graph: node labels, relationship types, indexes."""

NODE_LABELS = [
    "Patient", "Encounter", "Condition", "Medication", "MedicationOrder", "Allergy",
    "Observation", "Procedure", "DiagnosticReport", "Document", "CarePlan", "Appointment",
    "Communication", "Referral", "Provider", "Organization", "SourceRecord", "ClinicalFact",
    "ContextSnapshot", "DependencyScope", "Agent", "AgentRun", "Decision", "Approval",
    "ChangeEvent", "Meta",
]

# FHIR resource type -> (clinical label, patient relationship, clinical domain)
RESOURCE_MAP: dict[str, tuple[str, str, str]] = {
    "Encounter": ("Encounter", "HAS_ENCOUNTER", "encounters"),
    "Condition": ("Condition", "HAS_CONDITION", "conditions"),
    "Observation": ("Observation", "HAS_OBSERVATION", "labs"),
    "MedicationRequest": ("MedicationOrder", "HAS_MEDICATION_ORDER", "medications"),
    "MedicationStatement": ("MedicationOrder", "HAS_MEDICATION_ORDER", "medications"),
    "AllergyIntolerance": ("Allergy", "HAS_ALLERGY", "allergies"),
    "Procedure": ("Procedure", "HAS_PROCEDURE", "procedures"),
    "DiagnosticReport": ("DiagnosticReport", "HAS_REPORT", "labs"),
    "DocumentReference": ("Document", "HAS_DOCUMENT", "documents"),
    "CarePlan": ("CarePlan", "HAS_CARE_PLAN", "care_plans"),
    "Appointment": ("Appointment", "HAS_APPOINTMENT", "appointments"),
    "Communication": ("Communication", "HAS_COMMUNICATION", "communications"),
    "ServiceRequest": ("Referral", "HAS_REFERRAL", "referrals"),
}

DOMAINS = sorted({d for _, _, d in RESOURCE_MAP.values()})

# Every Patient -> ClinicalFact relationship type, for patterns like (p)-[:HAS_A|HAS_B]->(f).
PATIENT_FACT_RELS = "|".join(sorted({rel for _, rel, _ in RESOURCE_MAP.values()}))

# Domain -> FHIR resource types that feed it (used by dependency scopes)
DOMAIN_RESOURCES: dict[str, list[str]] = {}
for rtype, (_, _, dom) in RESOURCE_MAP.items():
    DOMAIN_RESOURCES.setdefault(dom, []).append(rtype)

INDEXES = [
    "CREATE INDEX patient_id IF NOT EXISTS FOR (n:Patient) ON (n.id)",
    "CREATE INDEX fact_id IF NOT EXISTS FOR (n:ClinicalFact) ON (n.id)",
    "CREATE INDEX fact_patient IF NOT EXISTS FOR (n:ClinicalFact) ON (n.patient_id)",
    "CREATE INDEX decision_id IF NOT EXISTS FOR (n:Decision) ON (n.id)",
    "CREATE INDEX scope_patient IF NOT EXISTS FOR (n:DependencyScope) ON (n.patient_id)",
    "CREATE INDEX source_id IF NOT EXISTS FOR (n:SourceRecord) ON (n.id)",
    # Relate vector index over fact embeddings (see retrieval/embeddings.py).
    "CREATE VECTOR INDEX fact_embedding IF NOT EXISTS FOR (n:ClinicalFact) ON (n.embedding) "
    "OPTIONS {indexConfig: {`vector.dimensions`: 256, `vector.similarity_function`: 'cosine'}}",
]


def apply_schema(graph) -> None:
    for stmt in INDEXES:
        graph.run(stmt)
    graph.run("MERGE (m:Meta {id: 'meta'}) ON CREATE SET m.revision = 0")
