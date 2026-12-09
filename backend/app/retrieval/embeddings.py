"""Local, deterministic text embeddings for clinical facts.

The default embedder needs no model download and no API key, so the demo and tests run offline
and give identical results on every machine. It hashes word unigrams, bigrams and character
trigrams into a fixed-size vector, after expanding a small clinical synonym table ("kidney" also
counts as "renal", "egfr", "ckd"). That is enough for "kidney function" to find an eGFR result or
"blood thinner" to find warfarin. It is a lexical embedding, not a learned language model.

The vectors live on `ClinicalFact.embedding` and are searched by Relate's vector index
(`fact_embedding`), so swapping in a real model only means changing `embed()` and DIM.
"""
from __future__ import annotations

import hashlib
import math
import re

DIM = 256

# Clinical synonym groups. Every term in a group expands to the whole group.
SYNONYMS: list[set[str]] = [
    {"kidney", "renal", "egfr", "ckd", "creatinine", "nephro", "glomerular", "filtration"},
    {"blood", "thinner", "anticoagulant", "anticoagulation", "warfarin", "inr", "bleeding", "coagulation"},
    {"sugar", "glucose", "diabetes", "diabetic", "a1c", "hba1c", "hemoglobin", "metformin", "glipizide", "insulin"},
    {"allergy", "allergic", "anaphylaxis", "intolerance", "reaction", "hypersensitivity"},
    {"penicillin", "amoxicillin", "clavulanate", "betalactam", "antibiotic"},
    {"heart", "cardiac", "cardiology", "failure", "hfref", "ejection", "bnp"},
    {"pressure", "hypertension", "systolic", "diastolic", "lisinopril", "bp"},
    {"pain", "nsaid", "ibuprofen", "naproxen", "aspirin", "analgesic"},
    {"infection", "uti", "urinary", "cystitis", "sepsis"},
    {"appointment", "visit", "followup", "follow", "scheduled", "booked", "noshow", "missed"},
    {"referral", "refer", "specialist", "consult"},
    {"discharge", "admission", "inpatient", "hospital", "encounter"},
    {"weight", "bmi", "obesity"},
    {"potassium", "electrolyte", "sodium"},
]
_EXPAND: dict[str, set[str]] = {}
for group in SYNONYMS:
    for term in group:
        _EXPAND.setdefault(term, set()).update(group)

_TOKEN = re.compile(r"[a-z][a-z0-9]*")
# Dose-form and boilerplate words that every medication or record shares; they carry no meaning
# for search and would otherwise pull unrelated facts together.
STOP = {"mg", "ml", "oral", "tablet", "capsule", "the", "of", "and", "a", "an", "in", "to", "for", "with",
        "on", "at", "by", "is", "no", "none", "true", "false", "active", "final", "completed", "unknown"}


def tokens(text: str) -> list[str]:
    return [t for t in _TOKEN.findall(text.lower()) if t not in STOP]


def _bucket(feature: str) -> tuple[int, float]:
    h = hashlib.blake2b(feature.encode(), digest_size=8).digest()
    n = int.from_bytes(h, "little")
    return n % DIM, (1.0 if (n >> 63) & 1 else -1.0)


def embed(text: str) -> list[float]:
    """Unit-length hashed embedding of `text` with synonym expansion."""
    vec = [0.0] * DIM
    words = tokens(text)
    features: list[tuple[str, float]] = []
    for w in words:
        features.append((f"w:{w}", 1.0))
        for syn in _EXPAND.get(w, ()):
            if syn != w:
                features.append((f"w:{syn}", 0.6))
        if len(w) > 3:
            padded = f"^{w}$"
            features.extend((f"c:{padded[i:i + 3]}", 0.15) for i in range(len(padded) - 2))
    features.extend((f"b:{a}_{b}", 0.5) for a, b in zip(words, words[1:]))
    for feat, weight in features:
        i, sign = _bucket(feat)
        vec[i] += sign * weight
    norm = math.sqrt(sum(x * x for x in vec)) or 1.0
    return [x / norm for x in vec]


def fact_text(fact: dict) -> str:
    """The text a fact is embedded from: what it is, its value, and its context."""
    parts = [fact.get("label"), fact.get("domain"), fact.get("display"),
             fact.get("value"), fact.get("unit"), fact.get("status"), fact.get("verification_status"),
             fact.get("interpretation"), fact.get("category"), fact.get("reason")]
    return " ".join(str(p) for p in parts if p not in (None, ""))
