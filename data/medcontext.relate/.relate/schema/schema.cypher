CREATE RANGE INDEX `decision_id` FOR (n:`Decision`) ON (n.`id`);
CREATE RANGE INDEX `fact_id` FOR (n:`ClinicalFact`) ON (n.`id`);
CREATE RANGE INDEX `fact_patient` FOR (n:`ClinicalFact`) ON (n.`patient_id`);
CREATE RANGE INDEX `patient_id` FOR (n:`Patient`) ON (n.`id`);
CREATE RANGE INDEX `scope_patient` FOR (n:`DependencyScope`) ON (n.`patient_id`);
CREATE RANGE INDEX `source_id` FOR (n:`SourceRecord`) ON (n.`id`);
