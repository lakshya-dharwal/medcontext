"""FHIR R4 -> ClinicalFact normalization.

Rules we hold to:
- Preserve source identifiers, timestamps, units, codings, clinical + verification status.
- Never invent a value. Missing fields stay None.
- Absence of AllergyIntolerance resources is NOT a "no known allergies" assertion.
"""
from __future__ import annotations

import hashlib
import json
from typing import Any, Optional

from app.graph.schema import RESOURCE_MAP


class MalformedResource(ValueError):
    pass


def _ref_id(ref: Optional[dict]) -> Optional[str]:
    if not ref or not isinstance(ref, dict):
        return None
    raw = ref.get("reference")
    if not raw:
        return None
    return raw.split("/")[-1]


def _first_coding(cc: Optional[dict]) -> tuple[Optional[str], Optional[str], Optional[str]]:
    if not cc or not isinstance(cc, dict):
        return None, None, None
    codings = cc.get("coding") or []
    if codings:
        c = codings[0]
        return c.get("code"), c.get("system"), c.get("display") or cc.get("text")
    return None, None, cc.get("text")


def _status_code(cc: Optional[dict]) -> Optional[str]:
    code, _, _ = _first_coding(cc)
    return code


def _period(p: Optional[dict]) -> tuple[Optional[str], Optional[str]]:
    if not p:
        return None, None
    return p.get("start"), p.get("end")


def patient_ref(resource: dict) -> Optional[str]:
    return _ref_id(resource.get("subject")) or _ref_id(resource.get("patient")) or _ref_id(
        (resource.get("participant") or [{}])[0].get("actor") if resource.get("resourceType") == "Appointment" else None
    )


def extract(resource: dict) -> dict[str, Any]:
    """Return normalized fact fields for one FHIR resource (without identity/versioning)."""
    rtype = resource.get("resourceType")
    if rtype not in RESOURCE_MAP:
        raise MalformedResource(f"unsupported resourceType: {rtype}")
    if not resource.get("id"):
        raise MalformedResource(f"{rtype} missing id")
    label, _, domain = RESOURCE_MAP[rtype]
    f: dict[str, Any] = {"resource_type": rtype, "label": label, "domain": domain}
    code = system = display = value = unit = status = verification = None
    effective = recorded = valid_to = None

    if rtype == "Condition":
        code, system, display = _first_coding(resource.get("code"))
        status = _status_code(resource.get("clinicalStatus"))
        verification = _status_code(resource.get("verificationStatus"))
        effective = resource.get("onsetDateTime")
        recorded = resource.get("recordedDate")
        valid_to = resource.get("abatementDateTime")
        value = resource.get("severity", {}).get("text") if resource.get("severity") else None
    elif rtype == "AllergyIntolerance":
        code, system, display = _first_coding(resource.get("code"))
        status = _status_code(resource.get("clinicalStatus"))
        verification = _status_code(resource.get("verificationStatus"))
        effective = resource.get("onsetDateTime") or resource.get("recordedDate")
        recorded = resource.get("recordedDate")
        reactions = []
        for r in resource.get("reaction") or []:
            for m in r.get("manifestation") or []:
                reactions.append(_first_coding(m)[2] or "")
        crit = resource.get("criticality")
        value = ", ".join(x for x in reactions if x) or None
        if crit:
            value = f"{value} (criticality: {crit})" if value else f"criticality: {crit}"
        f["category"] = ",".join(resource.get("category") or []) or None
    elif rtype == "Observation":
        code, system, display = _first_coding(resource.get("code"))
        status = resource.get("status")
        effective = resource.get("effectiveDateTime")
        recorded = resource.get("issued")
        vq = resource.get("valueQuantity")
        if vq:
            value = str(vq.get("value"))
            unit = vq.get("unit")
        elif resource.get("valueString") is not None:
            value = resource["valueString"]
        interp = _first_coding((resource.get("interpretation") or [None])[0])
        f["interpretation"] = interp[0]
    elif rtype in ("MedicationRequest", "MedicationStatement"):
        code, system, display = _first_coding(resource.get("medicationCodeableConcept"))
        status = resource.get("status")
        if rtype == "MedicationRequest":
            effective = resource.get("authoredOn")
            recorded = resource.get("authoredOn")
            _, valid_to = _period((resource.get("dispenseRequest") or {}).get("validityPeriod"))
        else:
            effective, valid_to = _period(resource.get("effectivePeriod"))
            effective = effective or resource.get("effectiveDateTime")
            recorded = resource.get("dateAsserted")
            f["reported"] = True
        dosage = (resource.get("dosageInstruction") or resource.get("dosage") or [{}])[0]
        value = dosage.get("text")
    elif rtype == "Encounter":
        code, system, display = _first_coding((resource.get("type") or [None])[0])
        status = resource.get("status")
        effective, end = _period(resource.get("period"))
        recorded = effective
        value = (resource.get("class") or {}).get("code")
        f["period_end"] = end
        reason = _first_coding((resource.get("reasonCode") or [None])[0])[2]
        f["reason"] = reason
    elif rtype == "Procedure":
        code, system, display = _first_coding(resource.get("code"))
        status = resource.get("status")
        effective = resource.get("performedDateTime") or _period(resource.get("performedPeriod"))[0]
        recorded = effective
    elif rtype == "DiagnosticReport":
        code, system, display = _first_coding(resource.get("code"))
        status = resource.get("status")
        effective = resource.get("effectiveDateTime")
        recorded = resource.get("issued")
        value = resource.get("conclusion")
    elif rtype == "DocumentReference":
        code, system, display = _first_coding(resource.get("type"))
        status = resource.get("status")
        effective = resource.get("date")
        recorded = resource.get("date")
        value = resource.get("description")
    elif rtype == "CarePlan":
        code, system, display = _first_coding((resource.get("category") or [None])[0])
        display = resource.get("title") or display
        status = resource.get("status")
        effective, valid_to = _period(resource.get("period"))
        recorded = resource.get("created")
        value = resource.get("description")
    elif rtype == "Appointment":
        code, system, display = _first_coding((resource.get("serviceType") or [None])[0])
        display = resource.get("description") or display
        status = resource.get("status")
        effective = resource.get("start")
        recorded = resource.get("created")
        value = resource.get("comment")
    elif rtype == "Communication":
        code, system, display = _first_coding((resource.get("category") or [None])[0])
        status = resource.get("status")
        effective = resource.get("sent")
        recorded = resource.get("sent")
        payload = (resource.get("payload") or [{}])[0]
        value = payload.get("contentString")
        f["medium"] = _first_coding((resource.get("medium") or [None])[0])[2]
    elif rtype == "ServiceRequest":
        code, system, display = _first_coding(resource.get("code"))
        status = resource.get("status")
        effective = resource.get("authoredOn")
        recorded = resource.get("authoredOn")
        value = resource.get("priority")

    f.update(
        code=code, code_system=system, display=display, value=value, unit=unit, status=status,
        verification_status=verification, effective_at=effective, recorded_at=recorded,
        valid_from=effective, valid_to=valid_to, encounter_ref=_ref_id(resource.get("encounter")),
    )
    return f


def content_hash(fields: dict[str, Any]) -> str:
    keys = sorted(k for k in fields if k not in {"ingested_at", "revision", "version", "id", "superseded_at"})
    blob = json.dumps({k: fields.get(k) for k in keys}, sort_keys=True, default=str)
    return hashlib.sha256(blob.encode()).hexdigest()[:16]


def iter_bundle(payload: dict) -> list[dict]:
    if payload.get("resourceType") == "Bundle":
        return [e.get("resource") for e in payload.get("entry") or [] if e.get("resource")]
    if payload.get("resourceType"):
        return [payload]
    raise MalformedResource("payload is neither a Bundle nor a FHIR resource")
