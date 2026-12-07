#!/usr/bin/env python3
"""Mechanical question-pool validation; not factual or approval verification.

Usage (default stays draft mode):
    python scripts/validate_question_bank.py pool.json
    python scripts/validate_question_bank.py --publication pool.json

Both APIs accept JSON-compatible input and return (issues, warnings), ordered
lists of strings, without mutating input. Both validate structural fields.
Draft mode permits empty pools and any allowed authoring status; recognised
filler explanations warn. Publication additionally requires a nonempty pool,
APPROVED/PUBLISHED states and no recognised filler explanations.

IDs are nonempty, whitespace/control-free strings (no exam-specific slug
grammar). Text needs a visible character; mathematical symbols and multilingual
text are valid. This is NOT a semantic definition of meaningful explanation.
OFFICIAL_PYQ evidence: nonblank examName/keySource, four-digit integer year
1000..9999, nonblank paper label or positive integer paper number, positive
integer questionNumber. Booleans never count as integers. Supplied evidence
fields on other source types use the same types; other metadata is untouched.

Checks do not establish source truth, answer-key accuracy, teaching quality,
complete registry traceability, approval history or lifecycle transitions.
Normalized stem matching is not semantic duplicate detection.
Option matching collapses whitespace and preserves case/punctuation; case-only
variants warn for human review because case can distinguish variables/units.
Exit: 0 no mechanical issues; 1 validation/read failure; 2 CLI usage failure.
"""

import argparse
import json
import re
import unicodedata

ALLOWED_PROVENANCE = {
    "OFFICIAL_PYQ", "VERIFIED_OTHER_EXAM_PYQ", "COACHING_MOCK",
    "ORIGINAL_PRACTICE", "PYQ_STYLE", "DIAGNOSTIC",
}
ALLOWED_STATUS = {
    "DRAFT", "AUTO_VALIDATED", "FACT_REVIEWED", "TEACHING_REVIEWED",
    "APPROVED", "PUBLISHED", "QUARANTINED",
}
ALLOWED_DIFFICULTY = {"L1", "L2", "L3", "L4", "L5"}
REQUIRED_OFFICIAL_PYQ_FIELDS = {"examName", "year", "paper", "questionNumber", "keySource"}
PUBLISH_READY_STATUS = {"APPROVED", "PUBLISHED"}
REQUIRED_FIELDS = (
    "id", "version", "status", "stem", "options", "correctOptionIndex",
    "provenance", "difficulty", "explanation", "conceptIds",
)
_FILLER_RE = re.compile(
    r"(as above|see above|correct as stated|n/a|todo|tbd|placeholder|\[placeholder\])\.?",
    re.IGNORECASE,
)

# These are known failure signatures from the first Week 1 publication.  They
# are deliberately checked at publication time: uniqueness caused by pasting a
# stem or option is not evidence of a useful explanation.
_BANNED_EXPLANATION_PHRASES = (
    "changes the specific status, mechanism",
    "matches the taught fact or reasoning boundary",
    "satisfies the tested criterion",
    "is eliminated for this item because it says",
    "ప్రశ్నలోని ఆధారంతో పోల్చి నిర్ణయించాలి",
)
_TELUGU_RE = re.compile(r"[\u0c00-\u0c7f]")
_PLACEHOLDER_RE = re.compile(r"^\s*(?:seq\.[a-z]\d{3}|[A-Za-z0-9_.-]+):\s*(?:inspect|verify|compare)\b", re.IGNORECASE)


def _has_text(value):
    """Visible text, not a claim of factual or pedagogical meaningfulness."""
    return isinstance(value, str) and any(
        not c.isspace() and unicodedata.category(c)[0] not in "CZM" and not _invisible_mark(c)
        for c in value
    )


def _is_identifier(value):
    return _has_text(value) and not any(
        c.isspace() or unicodedata.category(c)[0] in "CZ" or _invisible_mark(c)
        for c in value
    )


def _invisible_mark(c):
    # Hangul fillers and Braille blank are letters/symbols, not whitespace.
    return (ord(c) in {0x034F, 0x115F, 0x1160, 0x3164, 0xFFA0, 0x2800}
            or 0xFE00 <= ord(c) <= 0xFE0F or 0xE0100 <= ord(c) <= 0xE01EF)


def _positive_integer(value):
    return isinstance(value, int) and not isinstance(value, bool) and value > 0


def _describe(value):
    """Never repr malformed containers or integers (depth/digit limits)."""
    if isinstance(value, str):
        return repr(value[:80]) + ("..." if len(value) > 80 else "")
    return f"<{type(value).__name__}>"


def _is_filler(value):
    # Normalization is used for detection only; authored input is never changed.
    visible = "".join(c for c in value if
                      (unicodedata.category(c)[0] != "C" or c.isspace())
                      and not _invisible_mark(c))
    text = " ".join(visible.split()).strip("[](){}<>.!?:;\"'… ")
    return bool(_FILLER_RE.fullmatch(text))


def _explanation_quality_findings(q, label):
    """Return quality failures that structural checks cannot see."""
    findings = []
    explanation = q.get("explanation") if isinstance(q, dict) else None
    if not isinstance(explanation, dict):
        explanation = {}
    texts = []

    def collect(value, depth=0):
        if depth > 40:
            return
        if isinstance(value, str):
            texts.append(value)
        elif isinstance(value, list):
            for item in value:
                collect(item, depth + 1)
        elif isinstance(value, dict):
            for item in value.values():
                collect(item, depth + 1)

    collect(q)
    for text in texts:
        lowered = text.casefold()
        for phrase in _BANNED_EXPLANATION_PHRASES:
            if phrase.casefold() in lowered:
                findings.append(f"{label}: explanation contains banned template phrase {_describe(phrase)}")
                break
        if _PLACEHOLDER_RE.search(text):
            findings.append(f"{label}: placeholder explanation field is not allowed")

    te_values = []
    for key in ("teluguReasoning", "telugu", "te"):
        if isinstance(q.get(key), str):
            te_values.append(q[key])
        if isinstance(explanation.get(key), str):
            te_values.append(explanation[key])
    for i, text in enumerate(te_values):
        letters = [c for c in text if c.isalpha()]
        te_count = sum(bool(_TELUGU_RE.match(c)) for c in letters)
        if letters and te_count / len(letters) < 0.50:
            findings.append(f"{label}: Telugu reasoning field {i} is mostly Latin script")

    # Remove the data that a generator can legitimately quote, then look for
    # repeated 10-word runs.  This catches a copied explanatory skeleton while
    # allowing a short shared label such as "Correct option:".
    stem = q.get("stem") if isinstance(q.get("stem"), str) else ""
    options = q.get("options") if isinstance(q.get("options"), list) else []
    per = explanation.get("perOption") if isinstance(explanation.get("perOption"), list) else []
    runs = {}
    for reason in per:
        if not isinstance(reason, str):
            continue
        cleaned = reason
        for value in [stem, *[x for x in options if isinstance(x, str)]]:
            if value:
                cleaned = cleaned.replace(value, " ")
        words = re.findall(r"[A-Za-zÀ-ÖØ-öø-ÿ]+", cleaned.casefold())
        for start in range(max(0, len(words) - 9)):
            run = " ".join(words[start:start + 10])
            runs.setdefault(run, 0)
            runs[run] += 1
    repeated = [(run, count) for run, count in runs.items() if count > 3]
    if repeated:
        run, count = max(repeated, key=lambda item: item[1])
        findings.append(f"{label}: more than 3 explanations share a repeated 10-word skeleton ({count} uses: {run})")
    return findings


def _pool_explanation_quality_findings(pool):
    """Catch a copied explanation skeleton recurring across a whole bank."""
    runs = {}
    for q in pool:
        if not isinstance(q, dict):
            continue
        explanation = q.get("explanation") if isinstance(q.get("explanation"), dict) else {}
        stem = q.get("stem") if isinstance(q.get("stem"), str) else ""
        options = q.get("options") if isinstance(q.get("options"), list) else []
        all_text = []
        def collect(value, depth=0):
            if depth > 40:
                return
            if isinstance(value, str):
                all_text.append(value)
            elif isinstance(value, list):
                for item in value:
                    collect(item, depth + 1)
            elif isinstance(value, dict):
                for item in value.values():
                    collect(item, depth + 1)
        collect(explanation)
        for reason in all_text:
            cleaned = reason
            for value in [stem, *[x for x in options if isinstance(x, str)]]:
                if value:
                    cleaned = cleaned.replace(value, " ")
            words = re.findall(r"[A-Za-zÀ-ÖØ-öø-ÿ]+", cleaned.casefold())
            for start in range(max(0, len(words) - 9)):
                run = " ".join(words[start:start + 10])
                runs[run] = runs.get(run, 0) + 1
    repeated = [(run, count) for run, count in runs.items() if count > 3]
    if not repeated:
        return []
    run, count = max(repeated, key=lambda item: item[1])
    return [f"(pool-level): more than 3 explanations share a repeated 10-word skeleton across the bank ({count} uses: {run})"]


def _label(q, index):
    value = q.get("id")
    return value if _is_identifier(value) else f"<index {index}>"


def _normalize_stem(stem: str) -> str:
    """Existing lossy screening, used only for human-review warnings.

    Dropping operators or vowel marks cannot establish duplicate meaning.
    """
    s = stem.lower()
    s = re.sub(r"[^\w\s]", "", s)
    return re.sub(r"\s+", " ", s).strip()


def _check_provenance(value, label, issues):
    if not isinstance(value, dict):
        issues.append(f"{label}: provenance must be a JSON object")
        return

    source_type = value.get("sourceType")
    if not isinstance(source_type, str) or source_type not in ALLOWED_PROVENANCE:
        if source_type is None:
            issues.append(f"{label}: no provenance.sourceType recorded; expected an allowed string")
        else:
            issues.append(f"{label}: unknown provenance.sourceType {_describe(source_type)}; expected an allowed string")

    if source_type == "OFFICIAL_PYQ":
        missing = REQUIRED_OFFICIAL_PYQ_FIELDS - value.keys()
        if missing:
            issues.append(f"{label}: OFFICIAL_PYQ claim missing required evidence fields: {sorted(missing)}")

    # Fixed field order makes diagnostics independent of input object key order.
    for field in ("examName", "year", "paper", "questionNumber", "keySource"):
        if field not in value:
            continue
        item = value[field]
        if field == "year":
            valid = _positive_integer(item) and 1000 <= item <= 9999
            expected = "a non-boolean integer year between 1000 and 9999"
        elif field == "questionNumber":
            valid = _positive_integer(item)
            expected = "a positive non-boolean integer"
        elif field == "paper":
            valid = _has_text(item) or _positive_integer(item)
            expected = "a nonempty string label or positive non-boolean integer"
        else:
            valid = _has_text(item)
            expected = "a nonempty string"
        if not valid:
            issues.append(f"{label}: provenance.{field} must be {expected}")


MIN_SEQUENCE_FOR_PATTERN_CHECK = 8  # below this, coincidence is too likely to flag


def _correct_index_sequence(pool):
    """Well-formed correctOptionIndex values only, in pool order."""
    seq = []
    for q in pool:
        if not isinstance(q, dict):
            continue
        idx = q.get("correctOptionIndex")
        if isinstance(idx, int) and not isinstance(idx, bool) and 0 <= idx < 4:
            seq.append(idx)
    return seq


def _periodic_from_start(seq, period):
    return all(seq[i] == seq[i % period] for i in range(len(seq)))


def detect_answer_key_pattern(pool: list) -> list:
    """Flags a mechanical/deterministic correctOptionIndex sequence.

    This is NOT an equal-A/B/C/D-distribution requirement — a pool is not
    required to have a uniform split, and forcing one would just trade one
    mechanical pattern for another. It flags two concrete generator
    artifacts instead: (1) the whole sequence following an exact short
    repeating cycle (period 1-4) from the very first item — e.g. the
    A,B,C,D,A,B,C,D,... pattern found in Task 008B1's pilot pools — and
    (2) a long run of identical consecutive correct answers. Either is
    something a genuinely independent per-question answer placement does
    not produce, regardless of how the overall counts balance out.
    """
    issues = []
    seq = _correct_index_sequence(pool)
    if len(seq) < MIN_SEQUENCE_FOR_PATTERN_CHECK:
        return issues

    for period in (1, 2, 3, 4):
        if period >= len(seq):
            continue
        if _periodic_from_start(seq, period):
            issues.append(
                f"correctOptionIndex sequence repeats with period {period} "
                f"across all {len(seq)} questions ({seq[:period]} repeating) "
                "— a mechanical/predictable answer-key pattern, not "
                "independently chosen per question."
            )
            break  # the shortest matching period is the clearest diagnosis

    run_length, run_value, longest_run, longest_value = 1, seq[0], 1, seq[0]
    for value in seq[1:]:
        run_length = run_length + 1 if value == run_value else 1
        run_value = value
        if run_length > longest_run:
            longest_run, longest_value = run_length, value
    if longest_run >= 5:
        issues.append(
            f"correctOptionIndex is the same value ({longest_value}) for "
            f"{longest_run} consecutive questions — confirm this run is a "
            "genuine coincidence, not a generation artifact."
        )
    return issues


def validate_pool(pool: list) -> tuple:
    """Draft structural checks. Empty draft and valid quarantined items allowed.

    Missing/invalid structural fields are issues even in draft mode; incomplete
    authoring records can be saved, but are not mechanically valid yet.
    """
    issues, warnings = [], []
    if not isinstance(pool, list):
        return (["Top-level JSON must be a list of question objects."], [])

    seen_ids, seen_stems, similar_stems = {}, {}, {}
    for index, q in enumerate(pool):
        if not isinstance(q, dict):
            issues.append(f"<index {index}>: question entry must be a JSON object, found {type(q).__name__}")
            continue
        label = _label(q, index)
        for field in REQUIRED_FIELDS:
            if field not in q:
                issues.append(f"{label}: missing required field '{field}'")

        identifier = q.get("id")
        if not _is_identifier(identifier):
            issues.append(f"{label}: id must be a nonempty string identifier without whitespace or controls")
        elif identifier in seen_ids:
            issues.append(f"Duplicate question id: '{identifier}' (also at index {seen_ids[identifier]})")
        else:
            seen_ids[identifier] = index

        if not _positive_integer(q.get("version")):
            issues.append(f"{label}: version must be a positive non-boolean integer")

        stem = q.get("stem")
        if not _has_text(stem):
            issues.append(f"{label}: stem must be a nonempty string")

        status = q.get("status")
        if not isinstance(status, str) or status not in ALLOWED_STATUS:
            issues.append(f"{label}: unknown status {_describe(status)}; expected one of {sorted(ALLOWED_STATUS)}")
        if status == "QUARANTINED":
            warnings.append(f"{label}: QUARANTINED item present in this file — confirm it's excluded from the published pool")

        difficulty = q.get("difficulty")
        if not isinstance(difficulty, str) or difficulty not in ALLOWED_DIFFICULTY:
            issues.append(f"{label}: unknown difficulty {_describe(difficulty)} (expected one of {sorted(ALLOWED_DIFFICULTY)})")

        options = q.get("options")
        if not isinstance(options, list):
            issues.append(f"{label}: expected exactly 4 options as a JSON list")
        else:
            if len(options) != 4:
                issues.append(f"{label}: expected exactly 4 options, found {len(options)}")
            seen_options, casefold_options = {}, {}
            for i, option in enumerate(options):
                if not _has_text(option):
                    issues.append(f"{label}: options[{i}] must be a nonempty string")
                    continue
                normal = " ".join(unicodedata.normalize("NFC", option).split())
                if normal in seen_options:
                    issues.append(f"{label}: options[{i}] duplicates options[{seen_options[normal]}] after whitespace normalization")
                elif normal.casefold() in casefold_options:
                    warnings.append(f"{label}: options[{i}] differs only in case from options[{casefold_options[normal.casefold()]}]; independently check whether case is meaningful")
                seen_options.setdefault(normal, i)
                casefold_options.setdefault(normal.casefold(), i)

        # Independent of options shape: null options cannot skip answer checking.
        correct_idx = q.get("correctOptionIndex")
        if correct_idx is None:
            issues.append(f"{label}: correctOptionIndex is missing/null — INVALID for publication")
        elif isinstance(correct_idx, bool) or not isinstance(correct_idx, int) or not 0 <= correct_idx < 4:
            issues.append(f"{label}: correctOptionIndex {_describe(correct_idx)} is not a valid integer index (expected 0–3)")

        explanation = q.get("explanation")
        if not isinstance(explanation, dict):
            issues.append(f"{label}: explanation must be a JSON object")
        else:
            per_option = explanation.get("perOption")
            if not isinstance(per_option, list):
                issues.append(f"{label}: explanation.perOption must be a JSON list with one entry per option (4)")
            else:
                if len(per_option) != 4:
                    issues.append(f"{label}: explanation.perOption must have one entry per option (found {len(per_option)}, need 4)")
                for i, reason in enumerate(per_option):
                    if not _has_text(reason):
                        issues.append(f"{label}: explanation.perOption[{i}] has an empty entry or is not a string")
                    elif _is_filler(reason):
                        warnings.append(f"{label}: option {i} explanation looks like a placeholder/tautology: {_describe(reason)}")

        concepts = q.get("conceptIds")
        if not isinstance(concepts, list) or not concepts:
            issues.append(f"{label}: no conceptIds recorded as a nonempty JSON list — required for question-to-content traceability")
        else:
            for i, concept in enumerate(concepts):
                if not _is_identifier(concept):
                    issues.append(f"{label}: conceptIds[{i}] must be a nonempty string identifier without whitespace or controls")

        _check_provenance(q.get("provenance"), label, issues)
        issues.extend(_explanation_quality_findings(q, label))

        if _has_text(stem):
            exact = " ".join(unicodedata.normalize("NFC", stem).split())
            norm = _normalize_stem(stem)
            if exact in seen_stems:
                issues.append(f"{label}: duplicate stem of '{seen_stems[exact]}' after NFC/whitespace normalization")
            elif norm and norm in similar_stems:
                warnings.append(f"{label}: near-duplicate stem of '{similar_stems[norm]}' after lossy normalization; independently review operators, case and multilingual marks")
            seen_stems.setdefault(exact, label)
            if norm:
                similar_stems.setdefault(norm, label)

    warnings.extend(f"(pool-level) {w}" for w in detect_answer_key_pattern(pool))
    issues.extend(_pool_explanation_quality_findings(pool))
    return issues, warnings


def validate_pool_for_publication(pool: list) -> tuple:
    """Strict structural/status preconditions, not factual or user approval."""
    issues, warnings = validate_pool(pool)
    if not isinstance(pool, list):
        return issues, warnings
    if not pool:
        issues.append("Pool is empty — an empty pool is never publishable.")

    pattern_findings = detect_answer_key_pattern(pool)
    if pattern_findings:
        warnings[:] = [w for w in warnings if not w.startswith("(pool-level) ")]
        issues.extend(f"(pool-level) {f}; not publication-ready" for f in pattern_findings)

    for index, q in enumerate(pool):
        if not isinstance(q, dict):
            continue
        label = _label(q, index)
        status = q.get("status")
        if not isinstance(status, str) or status not in PUBLISH_READY_STATUS:
            issues.append(f"{label}: status {_describe(status)} is not publication-ready (must be one of {sorted(PUBLISH_READY_STATUS)})")
        explanation = q.get("explanation")
        per_option = explanation.get("perOption") if isinstance(explanation, dict) else None
        if isinstance(per_option, list):
            for i, reason in enumerate(per_option):
                if isinstance(reason, str) and _is_filler(reason):
                    issues.append(f"{label}: explanation.perOption[{i}] contains recognised placeholder/tautology; not publication-ready")
    return issues, warnings


def validate_history_report(report, lesson_html):
    """Check recorded History evidence consistently; never decide historical truth."""
    from html.parser import HTMLParser
    issues = []
    if not isinstance(report, dict) or not isinstance(lesson_html, str):
        return ["History report must be an object and lesson must be text."]
    class Anchors(HTMLParser):
        def __init__(self):
            super().__init__(); self.ids = set()
        def handle_starttag(self, tag, attrs):
            self.ids.update(v for k,v in attrs if k == 'id' and v)
    parser = Anchors(); parser.feed(lesson_html)
    for name in ('topic', 'concept_id', 'scope'):
        if not _has_text(report.get(name)): issues.append('History missing '+name)
    for name in ('sources','claims','benchmarks','evidence_inventory'):
        if not isinstance(report.get(name), list): issues.append('History '+name+' must be a list')
    sources = report.get('sources') if isinstance(report.get('sources'), list) else []
    if not sources: issues.append('History source register must not be empty')
    if not report.get('claims'): issues.append('History claim register must not be empty')
    if not report.get('evidence_inventory'): issues.append('History evidence inventory must record inspected evidence or an explicit evidence-limited gap')
    source_ids = set()
    for s in sources:
        if not isinstance(s,dict) or not _has_text(s.get('id')) or not _has_text(s.get('locator')) or not _has_text(s.get('reference')):
            issues.append('History source requires id, reference and locator'); continue
        if s['id'] in source_ids: issues.append('History duplicate source '+s['id'])
        source_ids.add(s['id'])
    claims = report.get('claims') if isinstance(report.get('claims'),list) else []
    claim_ids = set()
    for c in claims:
        if not isinstance(c,dict): issues.append('History claim must be an object'); continue
        label=c.get('id')
        if not _has_text(label) or label in claim_ids: issues.append('History claim id missing/duplicate')
        if isinstance(label,str): claim_ids.add(label)
        classification=c.get('classification')
        if classification not in ('ESTABLISHED','INTERPRETATION','DISPUTED','UNKNOWN'): issues.append('History invalid claim classification')
        if not _has_text(c.get('text')): issues.append('History claim text missing')
        refs=c.get('source_ids')
        if not isinstance(refs,list) or not refs or any(not isinstance(x,str) or x not in source_ids for x in refs): issues.append('History claim source reference missing/unknown')
        if type(c.get('verified')) is not bool: issues.append('History claim verified must be boolean')
        if classification == 'ESTABLISHED' and c.get('verified') is not True: issues.append('History unverified assertion presented as established: '+str(label))
    if report.get('benchmark_inventory_complete') is not True: issues.append('History requested benchmark inventory incomplete; G8 BLOCKED')
    benchmarks=report.get('benchmarks') if isinstance(report.get('benchmarks'),list) else []
    seen=set(); valid_count=0
    for b in benchmarks:
        if not isinstance(b,dict): issues.append('History benchmark must be an object'); continue
        bid=b.get('id')
        if not _has_text(bid) or bid in seen: issues.append('History benchmark id missing/duplicate')
        if isinstance(bid,str): seen.add(bid)
        if type(b.get('in_scope')) is not bool: issues.append('History benchmark in_scope must be boolean')
        validity=b.get('validity'); disposition=b.get('disposition')
        if validity not in ('VALID','INVALID','UNVERIFIED'): issues.append('History invalid benchmark validity')
        if disposition not in ('DIRECTLY_SUPPORTED','DERIVABLE','MISSING','INVALID_UNVERIFIED'): issues.append('History invalid coverage disposition')
        if not _has_text(b.get('required_knowledge')): issues.append('History benchmark knowledge missing')
        if validity!='VALID':
            if disposition!='INVALID_UNVERIFIED' or not _has_text(b.get('reason')): issues.append('History questionable benchmark requires reason and INVALID_UNVERIFIED')
        elif disposition == 'INVALID_UNVERIFIED':
            issues.append('History VALID benchmark cannot use invalid disposition: '+str(bid))
        elif b.get('in_scope') is True:
            valid_count+=1
            if disposition not in ('DIRECTLY_SUPPORTED','DERIVABLE'): issues.append('History valid in-scope benchmark unsupported: '+str(bid))
            ids=b.get('section_ids')
            if not isinstance(ids,list) or not ids or any(not isinstance(x,str) or x not in parser.ids for x in ids): issues.append('History benchmark exact section missing/unknown: '+str(bid))
            for key in ('answer_verified','explanation_verified','independent_attempt'):
                if b.get(key) is not True: issues.append('History benchmark '+str(bid)+' lacks '+key)
            if not _has_text(b.get('lesson_evidence')): issues.append('History benchmark lesson evidence missing: '+str(bid))
        elif not _has_text(b.get('reason')): issues.append('History excluded benchmark requires reason')
    if not valid_count: issues.append('History no validated in-scope benchmarks; cannot infer complete coverage')
    gates=report.get('gates')
    if not isinstance(gates,dict): gates={}; issues.append('History gates must be an object')
    for i in range(1,11):
        g=gates.get('G'+str(i))
        if not isinstance(g,dict) or g.get('status') not in ('PASS','FAIL','BLOCKED') or not _has_text(g.get('evidence')):
            issues.append('History gate G'+str(i)+' missing valid status/evidence')
        elif g['status']!='PASS': issues.append('History G'+str(i)+' '+g['status'])
    if report.get('owner_approval') not in ('PENDING','APPROVED'): issues.append('History invalid owner approval state')
    recommendation=report.get('publication_recommendation')
    if recommendation not in ('HOLD','ELIGIBLE_FOR_OWNER_APPROVAL'): issues.append('History invalid publication recommendation')
    if issues and recommendation!='HOLD': issues.append('History unresolved gates require HOLD')
    return issues


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--publication", action="store_true",
                        help="strict publication gate; default is draft validation only")
    parser.add_argument("path", help="UTF-8 question-pool JSON file")
    parser.add_argument('--history-report', help='optional recorded History gate evidence JSON')
    parser.add_argument('--lesson', help='bare lesson fragment for History section checks')
    args = parser.parse_args(argv)
    mode = "publication" if args.publication else "draft"
    try:
        with open(args.path, "r", encoding="utf-8") as source:
            pool = json.load(source)
    except (OSError, ValueError, UnicodeError, RecursionError) as exc:
        print(f"Could not read/parse {args.path}: {exc}")
        return 1

    validate = validate_pool_for_publication if args.publication else validate_pool
    issues, warnings = validate(pool)
    if args.history_report:
        if not args.lesson:
            issues.append('--history-report requires --lesson')
        else:
            try:
                with open(args.history_report, encoding='utf-8') as f: history = json.load(f)
                with open(args.lesson, encoding='utf-8') as f: lesson = f.read()
                issues.extend(validate_history_report(history, lesson))
            except (OSError, ValueError, UnicodeError, RecursionError) as exc:
                issues.append('Could not read History evidence: '+str(exc))
    elif args.lesson:
        issues.append('--lesson requires --history-report')
    print(f"Validating ({mode} mode): {args.path} ({len(pool) if isinstance(pool, list) else '?'} questions)\n")
    for title, messages in (("WARNINGS", warnings), ("ISSUES", issues)):
        if messages:
            print(f"{title} ({len(messages)}):")
            for message in messages:
                print(f"  - {message}")
            print()
    if not issues:
        print("No mechanical issues found.")
    if not args.publication:
        print("Draft validation only — use --publication before proposing a pool for publication.")
    print("Independent factual/pedagogical review and explicit approval are still required; "
          "this cannot verify source truth or answer-key correctness.")
    return 1 if issues else 0


if __name__ == "__main__":
    raise SystemExit(main())
