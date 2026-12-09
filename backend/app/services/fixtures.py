"""Deterministic synthetic patients (fictional) and demo scenarios.

Demo "today" is 2026-12-08. Every person here is fictional.
"""
from __future__ import annotations

SNOMED = "http://snomed.info/sct"
LOINC = "http://loinc.org"
RXNORM = "http://www.nlm.nih.gov/research/umls/rxnorm"
ICD10 = "http://hl7.org/fhir/sid/icd-10-cm"
CLIN = "http://terminology.hl7.org/CodeSystem/condition-clinical"
VER = "http://terminology.hl7.org/CodeSystem/condition-ver-status"
ACLIN = "http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical"
AVER = "http://terminology.hl7.org/CodeSystem/allergyintolerance-verification"


def cc(system, code, display):
    return {"coding": [{"system": system, "code": code, "display": display}], "text": display}


def patient(pid, mrn, given, family, gender, birth):
    return {"resourceType": "Patient", "id": pid, "identifier": [{"system": "urn:mrn", "value": mrn}],
            "name": [{"given": [given], "family": family}], "gender": gender, "birthDate": birth}


def meta(ts):
    return {"lastUpdated": ts}


def condition(id, pid, code, display, onset, status="active", ver="confirmed", abate=None, recorded=None):
    r = {"resourceType": "Condition", "id": id, "subject": {"reference": f"Patient/{pid}"},
         "code": cc(SNOMED, code, display), "onsetDateTime": onset, "recordedDate": recorded or onset,
         "clinicalStatus": cc(CLIN, status, status), "verificationStatus": cc(VER, ver, ver),
         "meta": meta(_after(recorded or onset, 6))}
    if abate:
        r["abatementDateTime"] = abate
    return r


def med(id, pid, rx, display, authored, dose, status="active", end=None, enc=None, statement=False):
    if statement:
        r = {"resourceType": "MedicationStatement", "id": id, "subject": {"reference": f"Patient/{pid}"},
             "status": status, "medicationCodeableConcept": cc(RXNORM, rx, display),
             "effectivePeriod": {"start": authored, **({"end": end} if end else {})},
             "dateAsserted": authored, "dosage": [{"text": dose}], "meta": meta(_after(authored, 4))}
        return r
    r = {"resourceType": "MedicationRequest", "id": id, "subject": {"reference": f"Patient/{pid}"},
         "status": status, "intent": "order", "medicationCodeableConcept": cc(RXNORM, rx, display),
         "authoredOn": authored, "dosageInstruction": [{"text": dose}], "meta": meta(_after(authored, 2))}
    if end:
        r["dispenseRequest"] = {"validityPeriod": {"start": authored, "end": end}}
    if enc:
        r["encounter"] = {"reference": f"Encounter/{enc}"}
    return r


def allergy(id, pid, code, display, recorded, reaction=None, crit="high", status="active", ver="confirmed"):
    r = {"resourceType": "AllergyIntolerance", "id": id, "patient": {"reference": f"Patient/{pid}"},
         "code": cc(SNOMED, code, display), "recordedDate": recorded, "criticality": crit,
         "clinicalStatus": cc(ACLIN, status, status), "verificationStatus": cc(AVER, ver, ver),
         "category": ["medication"], "meta": meta(_after(recorded, 3))}
    if reaction:
        r["reaction"] = [{"manifestation": [{"text": reaction, "coding": [{"display": reaction}]}]}]
    return r


def obs(id, pid, loinc, display, value, unit, at, issued=None, interp=None, enc=None):
    r = {"resourceType": "Observation", "id": id, "status": "final", "subject": {"reference": f"Patient/{pid}"},
         "code": cc(LOINC, loinc, display), "effectiveDateTime": at, "issued": issued or _after(at, 5),
         "valueQuantity": {"value": value, "unit": unit}, "meta": meta(issued or _after(at, 6))}
    if interp:
        r["interpretation"] = [cc("http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation", interp, interp)]
    if enc:
        r["encounter"] = {"reference": f"Encounter/{enc}"}
    return r


def encounter(id, pid, klass, code, display, start, end=None, reason=None, status="finished"):
    return {"resourceType": "Encounter", "id": id, "status": status, "class": {"code": klass},
            "subject": {"reference": f"Patient/{pid}"}, "type": [cc(SNOMED, code, display)],
            "period": {"start": start, **({"end": end} if end else {})},
            "reasonCode": [{"text": reason}] if reason else [], "meta": meta(_after(start, 1))}


def careplan(id, pid, title, start, status="active", desc=None, enc=None):
    r = {"resourceType": "CarePlan", "id": id, "status": status, "intent": "plan", "title": title,
         "subject": {"reference": f"Patient/{pid}"}, "period": {"start": start}, "created": start,
         "description": desc, "category": [{"text": "discharge"}], "meta": meta(_after(start, 2))}
    if enc:
        r["encounter"] = {"reference": f"Encounter/{enc}"}
    return r


def appointment(id, pid, desc, start, status="booked"):
    return {"resourceType": "Appointment", "id": id, "status": status, "description": desc, "start": start,
            "created": "2026-11-20T10:00:00Z", "participant": [{"actor": {"reference": f"Patient/{pid}"}}],
            "meta": meta("2026-11-20T10:05:00Z")}


def procedure(id, pid, code, display, at, enc=None):
    r = {"resourceType": "Procedure", "id": id, "status": "completed", "subject": {"reference": f"Patient/{pid}"},
         "code": cc(SNOMED, code, display), "performedDateTime": at, "meta": meta(_after(at, 3))}
    if enc:
        r["encounter"] = {"reference": f"Encounter/{enc}"}
    return r


def document(id, pid, title, at, desc):
    return {"resourceType": "DocumentReference", "id": id, "status": "current",
            "subject": {"reference": f"Patient/{pid}"}, "type": cc(LOINC, "18842-5", title), "date": at,
            "description": desc, "meta": meta(_after(at, 2))}


def _after(ts: str, hours: int) -> str:
    from datetime import datetime, timedelta
    d = datetime.fromisoformat(ts.replace("Z", "+00:00")) + timedelta(hours=hours)
    return d.strftime("%Y-%m-%dT%H:%M:%SZ")


def ehr_resources() -> list[dict]:
    R = []
    # --- 1. Maria Alvarez: T2D + CKD 3b + HTN, recent UTI admission (flagship scenario) ---
    p = "pt-maria"
    R += [patient(p, "MRN-100231", "Maria", "Alvarez", "female", "1959-04-14"),
          condition("c-ma-1", p, "44054006", "Type 2 diabetes mellitus", "2016-03-12T00:00:00Z"),
          condition("c-ma-2", p, "38341003", "Essential hypertension", "2014-08-02T00:00:00Z"),
          condition("c-ma-3", p, "700379002", "Chronic kidney disease stage 3b", "2023-05-20T00:00:00Z"),
          encounter("e-ma-1", p, "IMP", "32485007", "Hospital admission", "2026-12-02T14:00:00Z",
                    None, "Complicated urinary tract infection", status="in-progress"),
          condition("c-ma-4", p, "68566005", "Urinary tract infection", "2026-12-02T15:00:00Z"),
          med("m-ma-1", p, "860975", "metformin 500 MG Oral Tablet", "2016-03-20T00:00:00Z", "500 mg twice daily"),
          med("m-ma-2", p, "314076", "lisinopril 10 MG Oral Tablet", "2014-08-10T00:00:00Z", "10 mg daily"),
          med("m-ma-3", p, "310488", "glipizide 5 MG Oral Tablet", "2019-01-10T00:00:00Z", "5 mg daily",
              status="stopped", end="2026-12-01T00:00:00Z"),
          med("m-ma-4", p, "617993", "amoxicillin-clavulanate 875-125 MG Oral Tablet", "2026-12-03T09:00:00Z",
              "1 tablet twice daily x 7 days", end="2026-12-10T00:00:00Z", enc="e-ma-1"),
          obs("o-ma-1", p, "33914-3", "eGFR", 44, "mL/min/1.73m2", "2026-06-10T08:00:00Z"),
          obs("o-ma-2", p, "33914-3", "eGFR", 38, "mL/min/1.73m2", "2026-11-04T08:00:00Z", interp="L"),
          obs("o-ma-3", p, "4548-4", "Hemoglobin A1c", 7.4, "%", "2026-11-04T08:00:00Z", interp="H"),
          obs("o-ma-4", p, "6690-2", "WBC", 13.1, "10*3/uL", "2026-12-02T16:00:00Z", interp="H", enc="e-ma-1"),
          careplan("cp-ma-1", p, "UTI admission discharge plan", "2026-12-04T10:00:00Z",
                   desc="Complete oral antibiotic course; renal function check in 1 week", enc="e-ma-1"),
          appointment("a-ma-1", p, "Nephrology follow-up", "2026-12-15T15:00:00Z"),
          document("d-ma-1", p, "Admission H&P", "2026-12-02T18:00:00Z",
                   "67F with T2D, CKD3b admitted for complicated UTI. Allergy history not obtained at intake.")]
    # --- 2. James Okafor: heart failure, post-discharge, follow-up gaps in CRM ---
    p = "pt-james"
    R += [patient(p, "MRN-100587", "James", "Okafor", "male", "1972-09-30"),
          condition("c-jo-1", p, "84114007", "Heart failure", "2025-02-11T00:00:00Z"),
          condition("c-jo-2", p, "38341003", "Essential hypertension", "2018-06-01T00:00:00Z"),
          encounter("e-jo-1", p, "IMP", "32485007", "Hospital admission", "2026-11-12T03:00:00Z",
                    "2026-11-17T12:00:00Z", "Acute decompensated heart failure"),
          med("m-jo-1", p, "200031", "carvedilol 12.5 MG Oral Tablet", "2025-02-15T00:00:00Z", "12.5 mg twice daily"),
          med("m-jo-2", p, "310429", "furosemide 40 MG Oral Tablet", "2026-11-17T10:00:00Z", "40 mg daily", enc="e-jo-1"),
          med("m-jo-3", p, "1656340", "sacubitril-valsartan 24-26 MG Oral Tablet", "2026-11-17T10:00:00Z", "1 tablet twice daily", enc="e-jo-1"),
          allergy("al-jo-1", p, "293586001", "Aspirin allergy", "2020-03-02T00:00:00Z", "Bronchospasm", "high"),
          obs("o-jo-1", p, "33762-6", "NT-proBNP", 4200, "pg/mL", "2026-11-12T05:00:00Z", interp="H", enc="e-jo-1"),
          obs("o-jo-2", p, "33762-6", "NT-proBNP", 1350, "pg/mL", "2026-11-17T06:00:00Z", interp="H", enc="e-jo-1"),
          obs("o-jo-3", p, "29463-7", "Body weight", 96.2, "kg", "2026-11-17T06:00:00Z"),
          careplan("cp-jo-1", p, "Heart failure discharge plan", "2026-11-17T09:00:00Z", status="active",
                   desc="Daily weights, 2g sodium diet, cardiology visit within 7 days", enc="e-jo-1"),
          procedure("pr-jo-1", p, "40701008", "Echocardiography", "2026-11-13T11:00:00Z", enc="e-jo-1")]
    # --- 3. Priya Raman: asthma, NSAID allergy in EHR but patient reports ibuprofen use ---
    p = "pt-priya"
    R += [patient(p, "MRN-100912", "Priya", "Raman", "female", "1985-01-22"),
          condition("c-pr-1", p, "195967001", "Asthma", "2001-05-01T00:00:00Z"),
          allergy("al-pr-1", p, "293585002", "NSAID allergy", "2019-07-15T00:00:00Z", "Urticaria", "low"),
          med("m-pr-1", p, "745679", "albuterol 90 MCG/ACTUAT inhaler", "2024-01-10T00:00:00Z", "2 puffs q4h PRN"),
          med("m-pr-2", p, "896188", "fluticasone-salmeterol 250-50 MCG inhaler", "2024-01-10T00:00:00Z", "1 puff twice daily"),
          med("m-pr-3", p, "310965", "ibuprofen 400 MG Oral Tablet", "2026-11-28T00:00:00Z", "400 mg as needed", statement=True),
          encounter("e-pr-1", p, "AMB", "185349003", "Office visit", "2026-11-28T16:00:00Z", "2026-11-28T16:40:00Z", "Asthma review"),
          obs("o-pr-1", p, "19935-6", "Peak expiratory flow", 390, "L/min", "2026-11-28T16:10:00Z", enc="e-pr-1")]
    # --- 4. Robert Chen: atrial fibrillation on warfarin ---
    p = "pt-robert"
    R += [patient(p, "MRN-101144", "Robert", "Chen", "male", "1954-11-03"),
          condition("c-rc-1", p, "49436004", "Atrial fibrillation", "2021-09-14T00:00:00Z"),
          condition("c-rc-2", p, "44054006", "Type 2 diabetes mellitus", "2012-02-01T00:00:00Z"),
          med("m-rc-1", p, "855332", "warfarin 5 MG Oral Tablet", "2021-09-20T00:00:00Z", "5 mg daily"),
          med("m-rc-2", p, "860975", "metformin 500 MG Oral Tablet", "2012-02-10T00:00:00Z", "500 mg twice daily"),
          allergy("al-rc-1", p, "91936005", "Penicillin allergy", "2010-01-01T00:00:00Z", "Rash", "low",
                  ver="unconfirmed"),
          obs("o-rc-1", p, "6301-6", "INR", 2.4, "{INR}", "2026-11-01T09:00:00Z"),
          obs("o-rc-2", p, "6301-6", "INR", 3.6, "{INR}", "2026-11-29T09:00:00Z", interp="H"),
          obs("o-rc-3", p, "33914-3", "eGFR", 61, "mL/min/1.73m2", "2026-11-01T09:00:00Z"),
          appointment("a-rc-1", p, "Anticoagulation clinic", "2026-12-12T10:00:00Z")]
    # --- 5. Aisha Bello: no allergy documentation at all (abstention / missing-data demo) ---
    p = "pt-aisha"
    R += [patient(p, "MRN-101377", "Aisha", "Bello", "female", "1997-06-18"),
          condition("c-ab-1", p, "73211009", "Diabetes mellitus type 1", "2010-04-01T00:00:00Z"),
          med("m-ab-1", p, "285018", "insulin glargine 100 UNT/ML", "2010-04-05T00:00:00Z", "18 units nightly"),
          med("m-ab-2", p, "1653202", "insulin lispro 100 UNT/ML", "2010-04-05T00:00:00Z", "per carb ratio"),
          obs("o-ab-1", p, "4548-4", "Hemoglobin A1c", 8.1, "%", "2026-10-20T08:00:00Z", interp="H")]
    # --- 6. Thomas Reed: CRM record with similar name and no MRN must NOT auto-merge ---
    p = "pt-thomas"
    R += [patient(p, "MRN-101502", "Thomas", "Reed", "male", "1946-02-09"),
          condition("c-tr-1", p, "13645005", "Chronic obstructive pulmonary disease", "2015-10-01T00:00:00Z"),
          med("m-tr-1", p, "1424895", "tiotropium 2.5 MCG/ACTUAT inhaler", "2015-10-05T00:00:00Z", "2 puffs daily"),
          allergy("al-tr-1", p, "294505008", "Sulfonamide allergy", "2016-02-01T00:00:00Z", "Rash", "low"),
          encounter("e-tr-1", p, "AMB", "185349003", "Office visit", "2026-10-30T10:00:00Z", "2026-10-30T10:30:00Z", "COPD review"),
          appointment("a-tr-1", p, "Pulmonology follow-up", "2026-12-20T09:30:00Z")]
    return R


HISTORY = {
    # patient: [(loinc, display, unit, start, monthly drift, jitter)]
    "pt-maria": [("8480-6", "Systolic blood pressure", "mm[Hg]", 142, -0.2, 6), ("2339-0", "Glucose", "mg/dL", 168, -0.4, 18),
                 ("29463-7", "Body weight", "kg", 81, -0.05, 0.8), ("2160-0", "Creatinine", "mg/dL", 1.3, 0.012, 0.08)],
    "pt-james": [("8480-6", "Systolic blood pressure", "mm[Hg]", 150, -0.3, 7), ("29463-7", "Body weight", "kg", 99, -0.08, 1.1),
                 ("2951-2", "Sodium", "mmol/L", 138, 0, 2)],
    "pt-priya": [("19935-6", "Peak expiratory flow", "L/min", 360, 0.6, 15), ("8867-4", "Heart rate", "/min", 78, 0, 6)],
    "pt-robert": [("6301-6", "INR", "{INR}", 2.5, 0, 0.35), ("8480-6", "Systolic blood pressure", "mm[Hg]", 136, 0, 6),
                  ("2339-0", "Glucose", "mg/dL", 140, 0.1, 15)],
    "pt-aisha": [("2339-0", "Glucose", "mg/dL", 170, -0.2, 35), ("8867-4", "Heart rate", "/min", 72, 0, 5)],
    "pt-thomas": [("59408-5", "Oxygen saturation", "%", 93, -0.03, 1.5), ("8867-4", "Heart rate", "/min", 84, 0, 6)],
}


def history_resources(months: int = 36) -> list[dict]:
    """Deterministic multi-year vitals/labs so charts have realistic volume (compaction must earn its keep)."""
    import math
    out = []
    for pid, series in HISTORY.items():
        for si, (code, disp, unit, start, drift, jitter) in enumerate(series):
            for m in range(months):
                y, mo = 2023 + (11 + m) // 12, (11 + m) % 12 + 1
                if (y, mo) >= (2026, 11):
                    break
                val = start + drift * m + jitter * math.sin(m * 1.7 + si)
                val = round(val, 2 if val < 10 else 1)
                out.append(obs(f"h-{pid[3:]}-{code}-{m}", pid, code, disp, val, unit,
                               f"{y}-{mo:02d}-{8 + si:02d}T09:00:00Z"))
        for k in range(6):  # routine primary-care visits
            y, mo = 2024 + k // 2, 3 + (k % 2) * 6
            out.append(encounter(f"h-enc-{pid[3:]}-{k}", pid, "AMB", "185349003", "Office visit",
                                 f"{y}-{mo:02d}-15T15:00:00Z", f"{y}-{mo:02d}-15T15:30:00Z", "Routine follow-up"))
    return out


def ehr_bundle() -> dict:
    res = history_resources() + ehr_resources()
    # Patients first is handled by ingest; ordering here does not matter.
    return {"resourceType": "Bundle", "type": "collection", "entry": [{"resource": r} for r in res]}


def crm_records() -> list[dict]:
    """Synthetic CRM-style care-coordination records (SIMULATED Salesforce data)."""
    return [
        {"record_id": "0001", "record_type": "Appointment", "patient_mrn": "MRN-100587", "patient_name": "James Okafor",
         "subject": "Cardiology post-discharge visit", "status": "No Show", "scheduled_at": "2026-11-24T14:00:00Z",
         "created_at": "2026-11-17T13:00:00Z", "last_modified": "2026-11-24T15:30:00Z", "notes": "Patient did not arrive"},
        {"record_id": "0002", "record_type": "Outreach", "patient_mrn": "MRN-100587", "patient_name": "James Okafor",
         "subject": "Reschedule cardiology visit - no response", "status": "No Response", "channel": "Phone",
         "scheduled_at": "2026-11-26T16:00:00Z", "created_at": "2026-11-26T16:00:00Z", "last_modified": "2026-11-26T16:10:00Z"},
        {"record_id": "0003", "record_type": "Outreach", "patient_mrn": "MRN-100587", "patient_name": "James Okafor",
         "subject": "Daily weight log reminder", "status": "Sent", "channel": "SMS",
         "scheduled_at": "2026-12-01T13:00:00Z", "created_at": "2026-12-01T13:00:00Z", "last_modified": "2026-12-01T13:00:00Z"},
        {"record_id": "0004", "record_type": "Referral", "patient_mrn": "MRN-100587", "patient_name": "James Okafor",
         "subject": "Cardiac rehabilitation referral", "status": "Open", "priority": "routine",
         "created_at": "2026-11-17T12:30:00Z", "last_modified": "2026-11-17T12:30:00Z"},
        {"record_id": "0005", "record_type": "Appointment", "patient_mrn": "MRN-100231", "patient_name": "Maria Alvarez",
         "subject": "Diabetes education session", "status": "Scheduled", "scheduled_at": "2026-12-18T17:00:00Z",
         "created_at": "2026-12-04T11:00:00Z", "last_modified": "2026-12-04T11:00:00Z"},
        {"record_id": "0006", "record_type": "Referral", "patient_mrn": "MRN-100231", "patient_name": "Maria Alvarez",
         "subject": "Home health nursing referral", "status": "Open", "priority": "urgent",
         "created_at": "2026-12-05T09:00:00Z", "last_modified": "2026-12-05T09:00:00Z"},
        {"record_id": "0007", "record_type": "Outreach", "patient_mrn": "MRN-101144", "patient_name": "Robert Chen",
         "subject": "INR result follow-up call", "status": "Pending", "channel": "Phone",
         "scheduled_at": "2026-12-09T15:00:00Z", "created_at": "2026-11-30T10:00:00Z", "last_modified": "2026-11-30T10:00:00Z"},
        # Similar name, no MRN: must become an identity review item, never auto-merged.
        {"record_id": "0008", "record_type": "Appointment", "patient_mrn": None, "patient_name": "Tom Reed",
         "subject": "Pulmonary rehab intake", "status": "Scheduled", "scheduled_at": "2026-12-14T13:00:00Z",
         "created_at": "2026-12-01T09:00:00Z", "last_modified": "2026-12-01T09:00:00Z"},
    ]


SCENARIOS = [
    {
        "id": "new-penicillin-allergy",
        "title": "New penicillin allergy documented",
        "patient_id": "pt-maria",
        "source_system": "synthetic_fhir",
        "description": "Pharmacy completes Maria's allergy history: anaphylaxis to penicillin. She is on "
                       "amoxicillin-clavulanate. Her earlier context had zero allergy records, so only scope-level "
                       "dependency tracking can catch this.",
        "resources": [allergy("al-ma-1", "pt-maria", "91936005", "Penicillin allergy", "2026-12-08T09:30:00Z",
                              "Anaphylaxis", "high")],
    },
    {
        "id": "late-egfr",
        "title": "Late-arriving eGFR result",
        "patient_id": "pt-maria",
        "source_system": "synthetic_fhir",
        "description": "A reference-lab eGFR drawn Dec 3 arrives today: 27 mL/min/1.73m2. Clinically it predates "
                       "the agent's run, but the system only learns it now.",
        "resources": [obs("o-ma-5", "pt-maria", "33914-3", "eGFR", 27, "mL/min/1.73m2", "2026-12-03T07:00:00Z",
                          issued="2026-12-08T10:00:00Z", interp="LL")],
    },
    {
        "id": "warfarin-dose-change",
        "title": "Warfarin dose reduced",
        "patient_id": "pt-robert",
        "source_system": "synthetic_fhir",
        "description": "After INR 3.6, warfarin is reduced from 5 mg to 2.5 mg. The original order is versioned, "
                       "not overwritten.",
        "resources": [med("m-rc-1", "pt-robert", "855332", "warfarin 5 MG Oral Tablet", "2021-09-20T00:00:00Z",
                          "2.5 mg daily (reduced 2026-12-08 after INR 3.6)")],
    },
    {
        "id": "cardiology-rebooked",
        "title": "Cardiology visit rebooked (CRM)",
        "patient_id": "pt-james",
        "source_system": "salesforce_simulated",
        "description": "Care coordinator reaches James and books cardiology for Dec 11 in the (simulated) CRM.",
        "crm": [{"record_id": "0009", "record_type": "Appointment", "patient_mrn": "MRN-100587",
                 "patient_name": "James Okafor", "subject": "Cardiology post-discharge visit (rebooked)",
                 "status": "Scheduled", "scheduled_at": "2026-12-11T15:00:00Z", "created_at": "2026-12-08T10:00:00Z",
                 "last_modified": "2026-12-08T10:00:00Z"}],
    },
]
