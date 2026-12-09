CREATE RANGE INDEX `decision_id` FOR (n:`Decision`) ON (n.`id`);
CREATE VECTOR INDEX `fact_embedding` FOR (n:`ClinicalFact`) ON (n.`embedding`) OPTIONS {indexConfig: {`vector.default_search_expansion_factor`: 3.0,`vector.dimensions`: 256,`vector.hnsw.ef_construction`: 100,`vector.hnsw.m`: 16,`vector.quantization.type`: 'BINARY',`vector.similarity_function`: 'COSINE'}};
CREATE RANGE INDEX `fact_id` FOR (n:`ClinicalFact`) ON (n.`id`);
CREATE RANGE INDEX `fact_patient` FOR (n:`ClinicalFact`) ON (n.`patient_id`);
CREATE RANGE INDEX `patient_id` FOR (n:`Patient`) ON (n.`id`);
CREATE RANGE INDEX `scope_patient` FOR (n:`DependencyScope`) ON (n.`patient_id`);
CREATE RANGE INDEX `source_id` FOR (n:`SourceRecord`) ON (n.`id`);
