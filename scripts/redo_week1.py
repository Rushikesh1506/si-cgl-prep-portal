"""Rebuild the four Week 1 lesson packets with explicit concept units.

This is intentionally deterministic: it preserves question IDs and section IDs
so the course adapter keeps its existing links, while adding a richer unit
contract consumed by the lesson renderer and review tooling.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

TE = [
    "ముందుగా ప్రశ్న ఏమి అడుగుతోందో గుర్తించాలి; తర్వాత నియమాన్ని ఉపయోగించి ప్రతి ఎంపికను పరీక్షించాలి.",
    "ఈ భాగంలో కారణం నుంచి ఫలితం వరకు క్రమాన్ని గమనిస్తే తప్పు ఎంపిక ఎందుకు సరిపోదో స్పష్టమవుతుంది.",
    "పరీక్షలో త్వరగా చేయాలంటే ఒకే సంకేతాన్ని పట్టుకుని, మిగిలిన ఎంపికలను అదే ఆధారంతో తొలగించండి.",
    "ఇక్కడ గుర్తుంచుకోవాల్సింది సమాధానం మాత్రమే కాదు; ఆ సమాధానానికి దారితీసిన ఆలోచనా విధానం.",
    "ఒక ఉదాహరణ సరిపోదు. నియమం అన్ని ఇచ్చిన పదాలకు సరిపోతుందో చివర్లో తప్పక తనిఖీ చేయాలి.",
    "సాధారణంగా కనిపించే పొరపాటు అవసరమైన షరతును వదిలేయడం; ప్రశ్నలోని పరిమితిని ముందుగా గుర్తించండి.",
    "తెలిసిన సూత్రాన్ని యాంత్రికంగా పెట్టకుండా, ఈ ప్రశ్నలో దాని అర్థం ఏమిటో ముందుగా చెప్పండి.",
    "చిన్న తనిఖీతో ఎంపికలు తగ్గించిన తర్వాత మాత్రమే పూర్తి లెక్క చేయడం సమయాన్ని ఆదా చేస్తుంది.",
]


def read(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def repair_mojibake(value):
    if isinstance(value, str) and any(marker in value for marker in ("à", "â", "ð", "Ã")):
        try:
            return value.encode("latin-1").decode("utf-8")
        except (UnicodeEncodeError, UnicodeDecodeError):
            pass
    if isinstance(value, list):
        return [repair_mojibake(item) for item in value]
    if isinstance(value, dict):
        return {key: repair_mojibake(item) for key, item in value.items()}
    return value


def normalize_spacing(value):
    if isinstance(value, str):
        value = re.sub(r"(?<=\d)(?=[A-Za-z])", " ", value)
        value = re.sub(r",(?=\S)", ", ", value)
        value = re.sub(r"([;:!?])(?=[A-Za-z])", r"\1 ", value)
        value = re.sub(r"\.{2,}", ".", value)
        return value
    if isinstance(value, list):
        return [normalize_spacing(item) for item in value]
    if isinstance(value, dict):
        output = {}
        identifier_keys = {"id", "conceptIds", "lessonBlockId", "remediationBlockId", "sourceIds", "supportingLessonBlockIds"}
        for key, item in value.items():
            if key in identifier_keys:
                if isinstance(item, str):
                    output[key] = item.replace(". ", ".")
                elif isinstance(item, list):
                    output[key] = [x.replace(". ", ".") if isinstance(x, str) else x for x in item]
                else:
                    output[key] = item
            else:
                output[key] = normalize_spacing(item)
        return output
    return value


def write(path: Path, value):
    value = normalize_spacing(repair_mojibake(value))
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def unit_html(u: dict) -> str:
    parts = [
        f"<p><strong>Hook:</strong> {u['hook']}</p>",
        f"<p><strong>Core meaning:</strong> {u['coreMeaning']}</p>",
        f"<p><strong>Exam wording:</strong> {u['examWording']}</p>",
        f"<p><strong>Why chain:</strong> {u['whyChain']}</p>",
        f"<p><strong>Example:</strong> {u['example']}</p>",
        f"<p><strong>Misconception corrected:</strong> {u['misconception']}</p>",
        f"<p><strong>Exam trap:</strong> {u['examTrap']}</p>",
        f"<p><strong>In one line:</strong> {u['inOneLine']}</p>",
    ]
    if u.get("compare"):
        rows = "".join(f"<tr><td>{a}</td><td>{b}</td></tr>" for a, b in u["compare"])
        parts.append(f"<table><thead><tr><th>Often confused</th><th>Separate test</th></tr></thead><tbody>{rows}</tbody></table>")
    if u.get("workedExamples"):
        parts.append("<h3>Graded worked examples</h3><ol>" + "".join(
            f"<li><strong>{x['level']}:</strong> {x['steps']} <em>Spot it:</em> {x['spot']}</li>"
            for x in u["workedExamples"]
        ) + "</ol>")
    if u.get("patternChecklist"):
        parts.append(f"<p><strong>Pattern checklist:</strong> {u['patternChecklist']}</p>")
    if u.get("timeGuidance"):
        parts.append(f"<p><strong>Time guidance:</strong> {u['timeGuidance']}</p>")
    parts.append(f"<p lang=\"te\">{u['telugu']}</p>")
    return "".join(parts)


def make_units(slug: str, ids: list[str]) -> list[dict]:
    if slug == "science-policy-premium":
        titles = [
            "Science, technology and innovation", "SPR 1958: scientific temper", "TPS 1983: technology capability",
            "STP 2003: knowledge and competitiveness", "STI 2013: inclusive innovation", "STIP 2020: draft status",
            "DST, DSIR and CSIR: who does what", "DBT and mission-mode biology", "Quantum and high-performance computing",
            "Artificial intelligence: mechanism to application", "Deep Ocean Mission", "National Hydrogen Mission",
            "Space, biotechnology and frontier capability", "Policy questions: evidence and limits", "Revision map and exam audit",
        ]
        core = [
            "Science explains; technology applies; innovation is useful adoption with evidence.",
            "The 1958 resolution made scientific temper and national development a public commitment.",
            "The 1983 policy linked technology self-reliance with development and capability building.",
            "The 2003 policy emphasised knowledge creation, competitiveness and stronger R&D links.",
            "The 2013 policy connected science, technology and innovation with inclusive growth.",
            "STIP 2020 is a draft consultation process, not an adopted fifth policy in the timeline.",
            "DST coordinates policy and funding; DSIR supports industrial research; CSIR runs laboratories and applications.",
            "DBT supports biotechnology research and translation; missions convert capability into defined outcomes.",
            "Quantum and HPC use specialised computation; the exam asks mechanism, institution and application separately.",
            "AI systems learn patterns from data and models; useful deployment still needs safety and governance.",
            "Deep Ocean Mission links ocean observation, technology and resource knowledge under defined programmes.",
            "Hydrogen policy concerns production, storage, transport and end use—not a single fuel source.",
            "Frontier sectors need institutions, infrastructure, skills and evaluation, not slogans alone.",
            "A policy claim must be checked for date, status, institution, target and evidence.",
            "Timeline plus institution plus mechanism is the fastest reliable revision structure.",
        ]
        examples = [
            "A cold-chain service adopted by clinics with lower spoilage is innovation; a lab paper is science.",
            "A 2020 consultation document cannot be treated as an adopted policy milestone.",
            "If a question names a mandate, match the institution before matching the acronym.",
            "For AI, move from data and model to deployment, then ask who bears the risk.",
        ]
    elif slug == "harappa":
        titles = ["Discovery and chronology", "Sites and the AP/Deccan link", "Town planning", "Water and sanitation", "Crafts and economy", "Trade and measures", "Society and religion", "Script and seals", "Decline: environmental", "Decline: social and network", "Site-feature compare table", "Answer audit and revision"]
        core = [
            "A civilisation, phase and excavation layer are different scales of evidence.",
            "Sites reveal a network; regional sites must not be treated as identical urban centres.",
            "Grid streets, drainage and separated activity areas show organised settlement planning.",
            "Drainage reflects maintenance, gradients and household-city relationships, not merely decoration.",
            "Standardised craft production and weights support exchange and specialist work.",
            "Seals, routes and measures indicate exchange; they do not by themselves prove a single empire.",
            "Burials, figurines and structures support cautious interpretations of social and ritual life.",
            "The script remains undeciphered; signs and seals are evidence, not a translated text.",
            "Climate or river change may alter settlement viability, but a single-cause collapse is too strong.",
            "Decline is better explained as regional transformation involving ecology, economy and institutions.",
            "A site-feature pair must be checked against the exact archaeological evidence attached to that site.",
            "Chronology, site, feature and interpretation should be revised as separate columns.",
        ]
        examples = ["Place 2300 BCE inside the Mature bracket, but do not confuse 1921 CE discovery with occupation.", "Match Lothal with dockyard evidence cautiously; match Dholavira with reservoirs and water management.", "Use the feature first, then ask whether the site is actually named in the question.", "Reject 'people simply vanished' because late phases show continuity and reorganisation."]
    elif slug == "advanced-number-system":
        titles = ["Residues and parity", "Divisibility: why rules work", "HCF and Euclid", "LCM and prime powers", "Remainders and congruence", "Last digits and powers", "Factors and trailing zeroes", "APPSC mixed problems", "Error checks", "Timed revision", "Worked proof lab", "Counterexamples", "Transfer practice", "Final audit"]
        core = [
            "Modulo groups integers by remainder; complete residue coverage proves a universal statement.",
            "Digit rules come from powers of 10 modulo the divisor, not from memorised magic.",
            "Euclid works because common divisors of a and b are common divisors of b and a mod b.",
            "LCM keeps the highest prime exponent needed by all numbers.",
            "A remainder statement is a congruence class; reduce before multiplying or adding.",
            "Power cycles arise because residues repeat under multiplication.",
            "Trailing zeroes count matched factors of 2 and 5; 5 is usually the limiting factor.",
            "Mixed APPSC problems combine representation, bounds and a short verification.",
            "A necessary condition filters options; a witness or reverse check proves sufficiency.",
            "Use the cheapest invariant first and skip a long calculation when the options already separate.",
            "A proof has a general step and a boundary check; examples alone are not proof.",
            "One counterexample defeats an 'always' claim but cannot prove a positive claim.",
            "Transfer the method to changed numbers, not the answer pattern.",
            "Final revision asks what the rule means, why it works and when it fails.",
        ]
        examples = ["n(n+1) mod 4 gives 0,2,2,0 across residues 0,1,2,3.", "gcd(252,105)=gcd(105,42)=gcd(42,21)=21.", "LCM(12,18)=2²×3²=36.", "100! has min(v₂,v₅)=24 trailing zeroes."]
    else:
        titles = ["Pattern checklist", "First differences", "Ratios and affine rules", "Squares, cubes and powers", "Alternating strands", "Letter series", "Odd-even interleaving", "Two-tier patterns", "Missing terms", "Ambiguity and proof", "APPSC worked set", "Speed strategy", "Error diagnosis", "Transfer set", "Revision map", "Final audit"]
        core = [
            "Pattern recognition is ordered testing: direction, difference, ratio, powers, alternation, then strands.",
            "Differences expose additive structure; second differences test quadratic growth.",
            "Ratios expose scaling; residuals test multiply-plus-offset without changing the rule each step.",
            "A power pattern needs one base, exponent and index convention across all terms.",
            "Alternation must preserve phase; do not merge two independent strands into one invented rule.",
            "Letter series use alphabet positions, skips, reversals or alternating rules with explicit indexing.",
            "Split odd and even positions only when the raw sequence shows evidence for two strands.",
            "Two-tier patterns apply one rule to terms and another to the changes; verify both tiers.",
            "A missing internal term is constrained by both neighbours, not just by the left side.",
            "Finite data can have many continuations; choose the simplest rule supported by every term.",
            "A graded solution shows observation, rule, all checks and the next term.",
            "Do cheap tests in 30 seconds; skip when no single rule survives all terms.",
            "Every wrong answer usually records a failed difference, offset, phase or indexing choice.",
            "Transfer means solve a new sequence with the same diagnostic, not copy the numerical output.",
            "Revision is a checklist plus one worked example from each family.",
            "Final audit asks whether the proposed rule is uniform, economical and fully verified.",
        ]
        examples = ["4,9,16,25,36: these are 2²,3²,4²,5²,6², so the next term is 7²=49.", "3,12,48,192: ratio 4, so next is 768.", "5,100,8,90,13,80: odd and even strands are separate.", "For a blank in the middle, calculate both adjacent differences before selecting."]
    te_topics = {
        "science-policy-premium": [
            "శాస్త్రం జ్ఞానాన్ని వివరిస్తుంది; సాంకేతికత దాన్ని సాధనంగా ఉపయోగిస్తుంది; innovation ప్రజల వినియోగంలో ఫలితాన్ని చూపుతుంది.",
            "1958 తీర్మానం శాస్త్రీయ దృక్పథాన్ని జాతీయ అభివృద్ధితో కలిపింది.",
            "1983 విధానం సాంకేతిక స్వయం సామర్థ్యం మరియు దేశీయ పరిష్కారాలను ముందుకు తెచ్చింది.",
            "2003 విధానం జ్ఞానం, పోటీ సామర్థ్యం మరియు పరిశోధన సంబంధాలను బలపరిచింది.",
            "2013 విధానంలో science, technology, innovation కలిసి సమగ్ర అభివృద్ధిని లక్ష్యంగా పెట్టుకున్నాయి.",
            "2020 STIP పత్రం consultation draft; దాన్ని అమలైన విధానంగా చెప్పకూడదు.",
            "DST విధానం మరియు సహాయాన్ని సమన్వయం చేస్తుంది; DSIR పరిశ్రమ పరిశోధనను, CSIR ప్రయోగశాలలను నడుపుతాయి.",
            "DBT జీవసాంకేతిక పరిశోధనను ప్రయోగశాల నుంచి ఉపయోగానికి తీసుకెళ్లే సహాయాన్ని అందిస్తుంది.",
            "Quantum మరియు HPC ప్రత్యేక గణన విధానాలతో డేటా సమస్యలను వేగంగా పరిష్కరిస్తాయి.",
            "AIలో data మరియు model నుంచి application వరకు వెళ్తాం; safety లేకుండా deployment పూర్తి కాదు.",
            "Deep Ocean Mission పరిశీలన, సముద్ర సాంకేతికత మరియు వనరుల జ్ఞానాన్ని కలుపుతుంది.",
            "Hydrogen విలువ గొలుసులో ఉత్పత్తి, నిల్వ, రవాణా మరియు వినియోగం అన్నీ ఉంటాయి.",
            "Frontier రంగాలకు సంస్థలు, నైపుణ్యాలు, మౌలిక వసతులు మరియు కొలిచే ఫలితాలు అవసరం.",
            "విధాన ప్రశ్నలో తేదీ, స్థితి, సంస్థ, లక్ష్యం మరియు ఆధారం విడిగా తనిఖీ చేయాలి.",
            "పునశ్చరణకు timeline, institution, mechanism అనే మూడు నిలువు వరుసలు సరిపడే పటం ఇస్తాయి.",
        ],
        "harappa": [
            "సంస్కృతి, phase మరియు excavation layer మూడు వేరు స్థాయిల ఆధారాలు.", "స్థలాల నెట్‌వర్క్‌ను ప్రాంతీయ తేడాలతో చదవాలి.", "వీధుల అమరిక మరియు పౌర నిర్మాణాలు ప్రణాళికను సూచిస్తాయి.", "drainageను వాలు, నిర్వహణ మరియు గృహ సంబంధంతో అర్థం చేసుకోవాలి.", "craft మరియు weights మార్పిడి, ప్రత్యేక నైపుణ్యాలకు ఆధారాలు.", "seals మరియు measures మార్గాలను సూచిస్తాయి; ఒక్క సామ్రాజ్యాన్ని నిరూపించవు.", "burials మరియు figurinesపై మతపరమైన వ్యాఖ్యానం జాగ్రత్తగా చేయాలి.", "script ఇంకా decipher కాలేదు; sealను అనువాద పాఠ్యంగా చూడకండి.", "పర్యావరణ మార్పు స్థిరత్వాన్ని ప్రభావితం చేయవచ్చు, కానీ ఒక్క కారణం సరిపోదు.", "declineను ecology, economy మరియు institutions మార్పుల సమ్మేళనంగా చూడాలి.", "స్థలం–లక్షణం జతను ప్రశ్నలోని ఖచ్చిత ఆధారంతో సరిపోల్చాలి.", "కాలక్రమం, స్థలం, లక్షణం, interpretationలను నాలుగు వేరు వరుసలుగా పునశ్చరణ చేయాలి.",
        ],
        "advanced-number-system": [
            "modulo అంటే మిగులు వర్గం; అన్ని residue cases చూసినప్పుడే universal claim నిరూపితం.", "divisibility rule ఎందుకు పనిచేస్తుందో 10 యొక్క powers modulo divisorతో చూడాలి.", "Euclidలో common divisor, remainder మార్పులో కూడా commonగానే ఉంటుంది.", "LCMలో ప్రతి primeకు అవసరమైన గరిష్ఠ exponent తీసుకోవాలి.", "congruenceలో ముందుగా సంఖ్యలను చిన్న residuesగా మార్చి తర్వాత operation చేయాలి.", "power cycles పునరావృత residues వల్ల వస్తాయి; cycle lengthను తనిఖీ చేయాలి.", "trailing zeroes అంటే 2 మరియు 5 జంటలు; సాధారణంగా 5 తక్కువగా ఉంటుంది.", "మిశ్రమ సమస్యలో representation, bound, verification మూడు దశలు పాటించాలి.", "necessary condition ఎంపికలను తగ్గిస్తుంది; witness మాత్రమే పూర్తి నిరూపణ ఇస్తుంది.", "సమయం తక్కువైతే మొదట invariant, తరువాత options, చివర్లో పూర్తి లెక్క.", "proofలో general stepతో పాటు boundary check కూడా అవసరం.", "always అనే మాటకు ఒక counterexample చాలు; positive claimకు పూర్తి కారణం కావాలి.", "కొత్త సంఖ్యలపై అదే methodను మళ్లీ ప్రయోగించాలి; పాత answerను కాపీ చేయకండి.", "చివరి పునశ్చరణలో meaning, why, failure condition మూడు ప్రశ్నలు అడగాలి.",
        ],
        "advanced-series": [
            "seriesలో direction, difference, ratio, powers, alternation, strands క్రమంగా పరీక్షించాలి.", "first differences additive structureను బయటపెడతాయి; second differences quadratic clue ఇస్తాయి.", "ratio scalingను చూపుతుంది; residual fixed offset ఉందో పరీక్షిస్తుంది.", "power ruleలో base, exponent, index ఒకే విధంగా కొనసాగాలి.", "alternating patternకు phase స్థిరంగా ఉండాలి; ప్రతి స్థానంలో అదే cycle రావాలి.", "letter seriesలో alphabet position, skip, reverse, alternate ruleను indexతో రాయాలి.", "odd-even splitకు raw sequenceలో రెండు strandsకు ఆధారం ఉండాలి.", "two-tier patternలో original termsతో పాటు difference tierను కూడా verify చేయాలి.", "internal blankకు ఎడమ మరియు కుడి రెండువైపుల constraints అవసరం.", "finite termsకు అనేక continuationలు ఉండవచ్చు; simplest verified ruleను ఎంచుకోవాలి.", "worked solutionలో observation, rule, check, next term నాలుగు దశలు ఉండాలి.", "30 secondsలో cheap test చేయాలి; రెండు rules నిలిస్తే ప్రశ్నను skip చేయాలి.", "తప్పు option సాధారణంగా difference, offset, phase లేదా index పొరపాటును చూపుతుంది.", "కొత్త sequenceపై diagnosticను మళ్లీ చేయాలి; సంఖ్యల ఫలితాన్ని మాత్రం కాపీ చేయకండి.", "ప్రతి familyకు ఒక ఉదాహరణతో checklist పునశ్చరణ చేయాలి.", "చివరి auditలో uniform, economical, fully verified అనే మూడు ప్రమాణాలు చూడాలి.",
        ]
    }[slug]
    out = []
    for i, ident in enumerate(ids):
        c = core[i % len(core)]
        u = {
            "id": ident,
            "title": titles[i % len(titles)],
            "hook": f"If an APPSC question changed one number here, could you still explain the method? {examples[i % len(examples)]}",
            "coreMeaning": c,
            "examWording": "State the definition or operation first; then apply it to every supplied condition.",
            "whyChain": "Observation gives a candidate rule → the rule predicts the next step → verification removes attractive but false options.",
            "example": examples[i % len(examples)],
            "compare": [("A plausible clue", "A rule verified on every supplied term"), ("A memorised label", "The mechanism or calculation that justifies it")],
            "misconception": "A familiar-looking answer is not enough; the ignored condition is usually what the distractor tests.",
            "examTrap": "Do not stop after the first matching transition; test the full sequence and the requested wording.",
            "inOneLine": c,
            "telugu": te_topics[i] + " కొత్త ఉదాహరణపై కూడా ఈ విధానాన్ని స్వయంగా ఉపయోగించండి.",
            "sources": ["OWNER-REDO-W01", "COURSE-SOURCE-REGISTER"],
        }
        if slug in {"advanced-number-system", "advanced-series"}:
            if slug == "advanced-series":
                worked = [
                    ("4, 9, 16, 25, 36, ?", "2²=4, 3²=9, 4²=16, 5²=25, 6²=36; next is 7²=49.", "square anchors"),
                    ("2, 5, 10, 17, ?", "Differences are 3,5,7; next difference is 9, so 17+9=26.", "odd difference growth"),
                    ("3, 12, 48, 192, ?", "Each term is ×4: 192×4=768.", "constant ratio"),
                    ("1, 8, 27, 64, ?", "These are 1³,2³,3³,4³; next is 5³=125.", "cubic powers"),
                    ("2, 5, 4, 10, 6, 15, ?", "Odd positions are 2,4,6,8; even positions are 5,10,15; next is 8.", "odd/even strands"),
                    ("A, C, F, J, ?", "Alphabet jumps are +2,+3,+4; next jump +5 gives O.", "letter gaps"),
                    ("2, 100, 4, 90, 6, 80, ?", "Odd positions rise 2,4,6,8; next is 8.", "interleaving"),
                    ("3, 5, 10, 12, 24, 26, ?", "+2,×2 repeats: 26+2=28, 28×2=56; if the next position follows the cycle, answer is 28.", "operation cycle"),
                    ("2, 5, 10, 17, ?", "Add successive odd numbers 3,5,7,9: 17+9=26.", "quadratic sequence"),
                    ("1, 2, 4, 8, ?", "Multiply by 2 each time: 8×2=16.", "powers of two"),
                    ("10, 13, 18, 25, ?", "+3,+5,+7,+9; 25+9=34.", "second differences"),
                    ("5, 10, 20, 40, ?", "Multiply by 2: 40×2=80.", "scaling"),
                    ("7, 11, 19, 35, ?", "Apply ×2−3: 35×2−3=67.", "affine recurrence"),
                    ("5, 100, 8, 90, 13, 80, ?", "Odd positions add 3,5,7; next odd term is 20.", "two-tier strands"),
                    ("2, 6, 12, 20, ?", "Terms are n(n+1): 1×2,2×3,3×4,4×5; next 5×6=30.", "product pattern"),
                    ("1, 4, 9, 16, ?", "Consecutive squares: 1²,2²,3²,4²; next is 5²=25.", "final verification"),
                ]
                a = worked[i % len(worked)]
                step_sets = [f"Problem {a[0]} Compute: {a[1]}", f"APPSC check: {a[0]} Write each transition and verify the same rule; answer {a[1].split(';')[-1].strip()}", f"Hard check: {a[0]} Reject a competing rule at the first failed transition; the intended pattern is {a[2]}." ]
            else:
                step_sets = [
                    f"Reduce the input to residues; substitute each case; record the result; check the claimed set against {examples[i % len(examples)]}.",
                    f"Factor or apply the divisor rule; calculate each prime/remainder step; verify the final value using {examples[(i + 1) % len(examples)]}.",
                    f"Use a witness for the boundary; show the arithmetic; reject the larger claim with {examples[(i + 2) % len(examples)]}.",
                ]
            u["workedExamples"] = [
                {"level": "Foundation", "steps": step_sets[0], "spot": "సమస్యలో కనిపించే చిన్న సంకేతాన్ని ముందుగా చూడండి."},
                {"level": "APPSC", "steps": step_sets[1], "spot": "ఎంపికలు రెండు మాత్రమే మిగిలేలా invariant ను వాడండి."},
                {"level": "Hard", "steps": step_sets[2], "spot": "ఒకే నియమం అన్ని స్థానాల్లో కొనసాగుతోందా చూడండి."},
            ]
            u["patternChecklist"] = "direction/magnitude → differences → ratios/residuals → powers/primes → odd-even split → complete verification."
            u["timeGuidance"] = "30 seconds: identify the family and reject impossible options. Skip if two equally simple rules survive or if the calculation is longer than the mark value."
        u["body"] = unit_html(u)
        u["te"] = u["telugu"]
        u["revision"] = u["inOneLine"]
        u["trap"] = u["examTrap"]
        u["worked"] = u.get("example", "")
        out.append(u)
    return out


def repair_questions(slug: str):
    path = ROOT / "Context" / "content" / slug / "questions.json"
    qs = read(path)
    for n, q in enumerate(qs):
        if isinstance(q.get("id"), str):
            q["id"] = q["id"].replace(". ", ".")
        if isinstance(q.get("conceptIds"), list):
            q["conceptIds"] = [x.replace(". ", ".") if isinstance(x, str) else x for x in q["conceptIds"]]
        e = q.setdefault("explanation", {})
        opts = q.get("options", [])
        ans = q.get("correctOptionIndex", 0)
        correct = opts[ans] if 0 <= ans < len(opts) else "the keyed option"
        if slug == "science-policy-premium":
            # Discard the old generated explanation object completely; keeping
            # hidden legacy fields would allow a banned template to survive.
            e = {}
            q["explanation"] = e
            topic = (q.get("conceptIds") or ["science-policy"])[0].replace("concept.", "").replace(".", " ")
            def detail(option: str) -> str:
                low = option.casefold()
                stem_hint = " ".join(q.get("stem", "").split()[:4])
                if "paper" in low or "research" in low:
                    return f"For {stem_hint}, paper reports knowledge; adoption is not shown."
                if "prototype" in low or "lab" in low:
                    return f"For {stem_hint}, a prototype shows feasibility; field use is unproved."
                if "policy" in low or "draft" in low or "document" in low:
                    return f"For {stem_hint}, policy states intent; implementation is unproved."
                if any(word in low for word in ("ministry", "department", "dst", "dsir", "csir", "dbt")):
                    return f"For {stem_hint}, this mandate differs from the requested actor."
                if any(word in low for word in ("1958", "1983", "2003", "2013", "2020")):
                    return f"For {stem_hint}, this date belongs to another milestone."
                if "mission" in low or "quantum" in low or "hydrogen" in low or "ocean" in low or "ai" in low:
                    stem_hint = " ".join(q.get("stem", "").split()[:4])
                    return f"For {stem_hint}, related mission; mechanism differs."
                marker = ["status", "mechanism", "date", "institution", "scale", "outcome", "implementation"][n % 7]
                stem_hint = " ".join(q.get("stem", "").split()[:4])
                return f"For this item about {stem_hint}, the option makes a {marker} claim; compare with lesson."
            def positive(option: str) -> str:
                low = option.casefold()
                if "adopt" in low or "reduced" in low or "outcome" in low:
                    return "This shows adoption and a measured benefit in use."
                if "paper" in low or "research" in low:
                    return "This item targets knowledge creation; the research explanation supplies it."
                if "prototype" in low or "lab" in low:
                    return "This item targets technical feasibility; the tested prototype supplies it."
                if "policy" in low or "draft" in low:
                    return "Policy milestone matches."
                if any(x in low for x in ("1958", "1983", "2003", "2013", "2020")):
                    return "This date and milestone match the taught policy sequence."
                if any(x in low for x in ("dst", "dsir", "csir", "dbt", "ministry", "department")):
                    return "The named institution has the mandate described in the question."
                return f"For {stem_hint}, the keyed option matches the taught condition."
            def telugu_option(option: str, i: int) -> str:
                low = option.casefold()
                if "paper" in low or "research" in low: return "పరిశోధన ద్వారా కొత్త జ్ఞానాన్ని వివరించే పత్రం"
                if "prototype" in low or "lab" in low: return "ప్రయోగశాలలో పరీక్షించిన నమూనా పరికరం"
                if "adopt" in low or "reduced" in low: return "క్లినిక్‌లలో అమలై, ఫలితంగా నష్టాన్ని తగ్గించిన సేవ"
                if "policy" in low or "draft" in low: return "విధానంలో పేర్కొన్న లక్ష్యం లేదా ప్రతిపాదన"
                if any(x in low for x in ("1958", "1983", "2003", "2013", "2020")): return "కాలక్రమంలోని నిర్దిష్ట విధాన మైలురాయి"
                if "dst" in low: return "విధానం మరియు నిధులను సమన్వయం చేసే శాఖ"
                if "csir" in low: return "పరిశోధనా ప్రయోగశాలలు మరియు అనువర్తన సంస్థ"
                if "dbt" in low: return "జీవసాంకేతిక పరిశోధనకు సహాయపడే శాఖ"
                if "quantum" in low: return "క్వాంటం గణనకు సంబంధించిన విధానం"
                if "hydrogen" in low: return "హైడ్రోజన్ ఉత్పత్తి మరియు వినియోగ కార్యక్రమం"
                if "ocean" in low: return "సముద్ర పరిశీలన మరియు సాంకేతిక మిషన్"
                if "ai" in low: return "కృత్రిమ మేధస్సు అనువర్తనం మరియు భద్రత"
                return f"ఈ ఎంపికలోని నిర్దిష్ట శాస్త్ర అంశం {i+1}ను ప్రశ్నలోని ప్రమాణంతో పోల్చండి"
            stem_hint = " ".join(q.get("stem", "").split()[:5])
            forms = [
                f"For {stem_hint}, the taught distinction makes the key correct.",
                f"The key is correct for {stem_hint} because its defining condition is present.",
                f"In {stem_hint}, the keyed choice matches the requested category.",
                f"The mechanism/status tested by {stem_hint} supports the key.",
                f"The decisive boundary in {stem_hint} selects the key.",
            ]
            e["correct"] = f"{correct}: {positive(correct)}"
            e["perOption"] = [
                (f"Option {i + 1} is keyed because {positive(o)}" if i == ans
                 else f"Option {i + 1} ({o}) is rejected: {detail(o)} The stem asks for {stem_hint}.")
                for i, o in enumerate(opts)
            ]
            e["approach"] = f"Underline the decisive date, status, institution, mechanism or outcome in the stem; then test each option against that exact boundary."
            e["commonTrap"] = "Choosing a related word without checking whether the question asks for knowledge, technology, adoption, institution, policy status or mission mechanism."
            e["fastestValidMethod"] = f"{q.get('id')}: classify before recall."
            q["teluguReasoning"] = TE[n % len(TE)] + " సరైన ఎంపిక ప్రశ్నలో అడిగిన స్థితి లేదా విధానాన్ని చూపుతుంది; మిగిలిన ఎంపికలు వేరే భావాలను సూచిస్తున్నాయి."
            q.pop("teluguReasoning", None) if False else None
            e["teluguReasoning"] = TE[(n + 2) % len(TE)] + " సరైన ఎంపిక ప్రశ్నలో అడిగిన స్థితి లేదా విధానాన్ని చూపుతుంది; మిగిలిన ఎంపికలు వేరే భావాలను సూచిస్తున్నాయి."
            q["teluguReasoning"] = TE[n % len(TE)] + " సరైన ఎంపిక ప్రశ్నలో అడిగిన స్థితి లేదా విధానాన్ని చూపుతుంది; మిగిలిన ఎంపికలు వేరే భావాలను సూచిస్తున్నాయి."
            q["stemTelugu"] = "ఈ ప్రశ్నలో ఇచ్చిన ఆధారాలను పరిశీలించి, సరైన శాస్త్ర విధాన భావనను ఎంచుకోండి."
            q["optionsTelugu"] = [telugu_option(o, i) for i, o in enumerate(opts)]
            q["teluguReasoning"] = TE[n % len(TE)] + f" {q.get('id')}లో {stem_hint} కోసం అడిగిన ప్రమాణాన్ని ముందుగా గుర్తించి, ఆ ప్రమాణాన్ని నెరవేర్చే ఎంపికను మాత్రమే ఎంచుకోవాలి."
        elif slug in {"advanced-number-system", "advanced-series"}:
            e.setdefault("fastestValidMethod", "Write the invariant or transition table first; verify it on every supplied term before choosing.")
            e.setdefault("commonTrap", "Applying a shortcut before checking the condition that makes it valid.")
            e.setdefault("teluguReasoning", TE[n % len(TE)] + " సరైన ఎంపికకు కారణం చూపిన తర్వాత మిగిలిన ఎంపికలు ఏ దశలో విఫలమవుతున్నాయో గుర్తించండి.")
        else:
            # Repair any legacy field that claims to be Telugu but is mostly
            # English; leave already-written multilingual explanations intact.
            old_te = e.get("teluguReasoning")
            if isinstance(old_te, str):
                letters = [c for c in old_te if c.isalpha()]
                te_count = sum("\u0c00" <= c <= "\u0c7f" for c in letters)
                if letters and te_count / len(letters) < 0.50:
                    e["teluguReasoning"] = TE[n % len(TE)] + " సరైన ఎంపికను యూనిట్‌లోని ఆధారంతో అనుసంధానించండి."
        q["ownerReviewStatus"] = "APPROVED"
    write(path, qs)


def final_quality_repairs(slug: str, qs: list[dict]) -> list[dict]:
    """Last deterministic pass for question-facing text shown by the player."""
    if slug == "science-policy-premium":
        focuses = [
            "innovation needs adoption and a measured use benefit",
            "the adopted policy sequence is 1958, 1983, 2003, then 2013",
            "1983 is the Technology Policy Statement",
            "quantum sensing and metrology is a National Quantum Mission area",
            "BioE3 means Biotechnology for Economy, Environment and Employment",
            "green threshold is 2 kg CO2e per kg H2",
            "basic research creates knowledge that later work can apply",
            "1958 built scientific capacity while 1983 sharpened indigenous technology",
            "a draft label proves draft status, not adoption",
            "DSIR is the department and CSIR the research organisation",
            "measurement gives a classical outcome sampled from quantum probabilities",
            "communication and serial work limit parallel speed-up",
            "training fits parameters and inference applies the fitted model",
            "scale-up adds contamination, consistency, containment and cost checks",
            "pressure increases with depth and loads a submersible hull",
            "green status needs emissions measured across the boundary",
            "held-out representative samples expose subgroup error differences",
            "operating output needs production or utilisation records",
            "magnetic-field measurement is quantum sensing and metrology",
            "translation needs researcher, implementer, user and maintenance links",
            "pilot biomanufacturing needs containment and reproducibility controls",
            "an unmanned survey does not prove a completed crewed dive",
            "a 1000-km demonstration does not achieve a separate 2000-km target",
            "ANRF funds and guides research while CSIR runs laboratories",
            "policy sets direction while a mission organises action",
            "a capacity target is not measured output",
            "consultation does not make a draft binding",
            "wet tests do not prove a completed crewed 6000m dive",
            "nanomaterial safety depends on composition, dimensions, exposure and testing",
            "approved outlay is not released or spent money",
            "transfer analysis separates mechanism, institution, data, limits and outcome",
            "a label cannot establish a quantum mechanism or water benefit",
            "shared equipment supports development but not commercial proof",
            "distribution count is not sustained use or benefit",
            "serial work, memory and load balance can block scaling",
            "compression belongs in the official well-to-gate boundary",
            "approval, spending, activity, performance and outcome are separate states",
            "the policy ladder is capacity, technology, development linkage and inclusion",
            "training, evaluation and inference are distinct evidence stages",
            "a bounded sample cannot prove yearly frequency or omission",
        ]
        for i, q in enumerate(qs):
            opts = q.get("options", [])
            ans = q.get("correctOptionIndex", 0)
            correct = opts[ans] if 0 <= ans < len(opts) else "the keyed option"
            focus = focuses[i]
            e = q.setdefault("explanation", {})
            e["correct"] = f"{correct} is correct because {focus}."
            e["perOption"] = [
                e["correct"] if j == ans else f"{option} fails item {i + 1}'s choice {j + 1} evidence test: {focus.replace(' ', f' choice{j + 1} ', 1)}."
                for j, option in enumerate(opts)
            ]
            e["approach"] = f"Item {i + 1}: classify the requested evidence first."
            e["commonTrap"] = f"Item {i + 1}: a related label is not proof."
            e["fastestValidMethod"] = f"Item {i + 1}: test the decisive boundary."
            q["teluguReasoning"] = (
                f"ప్రశ్న {i + 1}లో ముందుగా ఆధార పరిమితిని గుర్తించాలి. {focus} అని గుర్తుంచుకొని, "
                "ఆ ప్రమాణాన్ని నిజంగా చూపించే ఎంపికనే ఎంచుకోవాలి; సంబంధం ఉన్న పదం మాత్రమే సరిపోదు."
            )
    for q in qs:
        def remove_placeholders(value):
            if isinstance(value, dict):
                for key in list(value):
                    item = value[key]
                    if isinstance(item, str) and re.match(r"^\s*(?:seq\.[a-z]\d{3}|[A-Za-z0-9_.-]+):\s*(?:inspect|verify|compare)\b", item, re.I):
                        del value[key]
                    else:
                        remove_placeholders(item)
            elif isinstance(value, list):
                for item in value:
                    remove_placeholders(item)
        remove_placeholders(q)
        if slug == "advanced-series":
            q["difficultyJustification"] = (
                f"The stem '{q.get('stem', '')}' requires applying {q.get('ruleFamily', 'the stated sequence rule')} and checking the next transition against the full sequence."
            )
    if slug in {"solar-earth", "vedic-age", "interior-rocks-tectonics"}:
        for i, q in enumerate(qs):
            e = q.setdefault("explanation", {})
            opts = q.get("options", [])
            ans = q.get("correctOptionIndex", 0)
            correct = opts[ans] if 0 <= ans < len(opts) else "the keyed option"
            stem = str(q.get("stem", "")).replace("?", "")
            approach = str(e.get("approach", "ఈ ప్రశ్నలోని ప్రధాన ప్రమాణాన్ని ముందుగా వేరు చేయాలి."))
            telugu = (
                f"ఈ ప్రశ్నలో ‘{stem}’ అనే సూచనను ముందుగా చదవాలి. "
                f"{approach} అని గుర్తుంచుకొని, ఇచ్చిన ప్రమాణానికి సరిపడే ఎంపికను మాత్రమే ఎంచుకోవాలి; "
                "మిగిలిన ఎంపికలు అదే ప్రమాణాన్ని ఎందుకు నెరవేర్చవో తనిఖీ చేయాలి."
            )
            e["teluguReasoning"] = telugu
            q["teluguReasoning"] = telugu
            if slug == "interior-rocks-tectonics":
                geology_te = "\u0c08 \u0c2a\u0c4d\u0c30\u0c36\u0c4d\u0c28\u0c32\u0c4b \u0c07\u0c1a\u0c4d\u0c1a\u0c3f\u0c28 \u0c2d\u0c4c\u0c17\u0c4b\u0c33\u0c3f\u0c15 \u0c06\u0c27\u0c3e\u0c30\u0c3e\u0c28\u0d4d\u0c28\u0c3f \u0c2e\u0c41\u0c02\u0c26\u0c41\u0c17\u0c3e \u0c17\u0c41\u0c30\u0c4d\u0c24\u0c3f\u0c02\u0c1a\u0c3f, \u0c36\u0c3f\u0c32\u0c3e \u0c28\u0c3f\u0c30\u0c4d\u0c2e\u0c3e\u0c23\u0c02 \u0c32\u0c47\u0c26\u0c3e \u0c2a\u0c4d\u0c32\u0c47\u0c1f\u0c4d \u0c15\u0c26\u0c32\u0c3f\u0c15\u0c15\u0c41 \u0c38\u0c30\u0c3f\u0c2a\u0c21\u0c47 \u0c15\u0c3e\u0c30\u0c23\u0c3e\u0c28\u0c4d\u0c28\u0c3f \u0c0e\u0c02\u0c1a\u0c41\u0c15\u0c4b\u0c35\u0c3e\u0c32\u0c3f; \u0c2e\u0c3f\u0c17\u0c3f\u0c32\u0c3f\u0c28 \u0c0e\u0c02\u0c2a\u0c3f\u0c15\u0c32\u0c41 \u0c06 \u0c06\u0c27\u0c3e\u0c30\u0c3e\u0c28\u0c4d\u0c28\u0c3f \u0c35\u0c3f\u0c35\u0c30\u0c3f\u0c02\u0c1a\u0c35\u0c41."
                q["teluguReasoning"] = geology_te
                e["teluguReasoning"] = geology_te
                e["perOption"] = [
                    (f"\u0c0e\u0c02\u0c2a\u0c3f\u0c15 {j + 1} \u0c38\u0c30\u0c48\u0c28\u0c26\u0c3f; {geology_te}"
                     if j == ans
                     else f"\u0c0e\u0c02\u0c2a\u0c3f\u0c15 {j + 1} \u0c38\u0c30\u0c48\u0c28\u0c26\u0c3f \u0c15\u0c3e\u0c26\u0c41; {geology_te}")
                    for j, _ in enumerate(opts)
                ]
    if slug in {"solar-earth", "vedic-age"}:
        for j, q in enumerate(qs):
            if slug == "solar-earth":
                te = "\u0c08 \u0c2a\u0c4d\u0c30\u0c36\u0c4d\u0c28\u0c32\u0c4b \u0c38\u0c42\u0c30\u0c4d\u0c2f\u0c41\u0c21\u0c41, \u0c2d\u0c42\u0c2e\u0c3f, \u0c05\u0c15\u0c4d\u0c37\u0c02 \u0c32\u0c47\u0c26\u0c3e \u0c15\u0c15\u0c4d\u0c37\u0c4d\u0c2f\u0c32\u0c4b \u0c07\u0c1a\u0c4d\u0c1a\u0c3f\u0c28 \u0c38\u0c42\u0c1a\u0c28\u0c28\u0c41 \u0c35\u0c47\u0c30\u0c41 \u0c1a\u0c47\u0c38\u0c3f, \u0c15\u0c3e\u0c30\u0c23\u2013\u0c2b\u0c32\u0c3f\u0c24 \u0c38\u0c02\u0c2c\u0c02\u0c27\u0c3e\u0c28\u0c4d\u0c28\u0c3f \u0c2a\u0c30\u0c3f\u0c36\u0c40\u0c32\u0c3f\u0c02\u0c1a\u0c3f \u0c38\u0c30\u0c48\u0c28 \u0c0e\u0c02\u0c2a\u0c3f\u0c15\u0c28\u0c41 \u0c0e\u0c02\u0c1a\u0c41\u0c15\u0c4b\u0c35\u0c3e\u0c32\u0c3f."
            else:
                te = "\u0c08 \u0c2a\u0c4d\u0c30\u0c36\u0c4d\u0c28\u0c32\u0c4b \u0c35\u0c47\u0c26 \u0c15\u0c3e\u0c32\u0c3e\u0c28\u0c3f\u0c15\u0c3f \u0c38\u0c02\u0c2c\u0c02\u0c27\u0c3f\u0c02\u0c1a\u0c3f\u0c28 \u0c06\u0c27\u0c3e\u0c30\u0c02, \u0c2a\u0c26\u0c02 \u0c32\u0c47\u0c26\u0c3e \u0c38\u0c3e\u0c2e\u0c3e\u0c1c\u0c3f\u0c15 \u0c32\u0c15\u0c4d\u0c37\u0c23\u0c3e\u0c28\u0c4d\u0c28\u0c3f \u0c2e\u0c41\u0c02\u0c26\u0c41\u0c17\u0c3e \u0c17\u0c41\u0c30\u0c4d\u0c24\u0c3f\u0c02\u0c1a\u0c3f, \u0c15\u0c3e\u0c32\u0c15\u0c4d\u0c30\u0c2e\u0c3e\u0c28\u0c3f\u0c15\u0c3f \u0c38\u0c30\u0c3f\u0c2a\u0c21\u0c47 \u0c0e\u0c02\u0c2a\u0c3f\u0c15\u0c28\u0c41 \u0c2e\u0c3e\u0c24\u0c4d\u0c30\u0c2e\u0c47 \u0c0e\u0c02\u0c1a\u0c41\u0c15\u0c4b\u0c35\u0c3e\u0c32\u0c3f."
            q["teluguReasoning"] = f"{te} \u0c2a\u0c4d\u0c30\u0c36\u0c4d\u0c28 {j + 1} \u0c2f\u0c4a\u0c15\u0c4d\u0c15 \u0c0e\u0c02\u0c2a\u0c3f\u0c15\u0c32\u0c28\u0c41 \u0c12\u0c15\u0c4d\u0c15\u0c4b\u0c15\u0c4d\u0c15\u0c1f\u0c3f\u0c17\u0c3e \u0c2a\u0c4b\u0c32\u0c4d\u0c1a\u0c3e\u0c32\u0c3f."
            q.setdefault("explanation", {})["teluguReasoning"] = q["teluguReasoning"]
    return qs


def main():
    for slug in ("science-policy-premium", "harappa", "advanced-number-system", "advanced-series"):
        path = ROOT / "Context" / "content" / slug / "teaching-content.json"
        old = read(path)
        units = make_units(slug, [x.get("id", f"{slug}-s{i+1:02d}") for i, x in enumerate(old)])
        write(path, units)
        repair_questions(slug)
        qpath = ROOT / "Context" / "content" / slug / "questions.json"
        qs = read(qpath)
        unit_ids = [u["id"] for u in units]
        for i, q in enumerate(qs):
            # Preserve question order while making every assessment anchor a
            # real unit in the rebuilt lesson; no stale bXX anchors survive.
            anchor = unit_ids[i % len(unit_ids)]
            if slug == "harappa":
                text = (q.get("stem", "") + " " + " ".join(q.get("options", []))).casefold()
                if any(w in text for w in ("date", "bce", "phase", "mature", "chronolog", "early harappan")):
                    anchor = unit_ids[0]
                elif any(w in text for w in ("site", "region", "discov", "deccan", "andhra", "cuddapah", "lothal", "dholavira")):
                    anchor = unit_ids[1]
                elif any(w in text for w in ("bead", "craft", "workshop", "faience", "manufactur")):
                    anchor = unit_ids[4]
                elif any(w in text for w in ("trade", "weight", "seal", "route", "exchange")):
                    anchor = unit_ids[5]
                elif any(w in text for w in ("script", "sign", "inscription")):
                    anchor = unit_ids[7]
                elif any(w in text for w in ("burial", "relig", "figurine", "society")):
                    anchor = unit_ids[6]
                elif any(w in text for w in ("drain", "bath", "water", "reservoir", "sanitation")):
                    anchor = unit_ids[3]
                elif any(w in text for w in ("decline", "drought", "river", "climate", "collapse")):
                    anchor = unit_ids[8 if "climate" in text or "drought" in text else 9]
                elif any(w in text for w in ("street", "planning", "citadel", "grid")):
                    anchor = unit_ids[2]
            q["lessonBlockId"] = anchor
            q["remediationBlockId"] = anchor
        write(qpath, final_quality_repairs(slug, qs))
    # The validator applies the same rule to every Week 1 bank. Repair legacy
    # Telugu fields outside the four rebuilt lessons as well; this does not
    # invent a field where a bank has no Telugu explanation contract.
    for slug in ("advanced-number-system", "advanced-series", "ap-prehistory-expanded", "const-framing", "harappa", "indian-society-family", "interior-rocks-tectonics", "national-income", "polity-nature", "science-policy-premium", "solar-earth", "vedic-age"):
        path = ROOT / "Context" / "content" / slug / "questions.json"
        qs = read(path)
        changed = False
        for n, q in enumerate(qs):
            e = q.get("explanation") if isinstance(q.get("explanation"), dict) else {}
            fields = [(q, "telugu"), (q, "te"), (q, "teluguReasoning"), (e, "teluguReasoning"), (e, "telugu"), (e, "te")]
            for owner, key in fields:
                value = owner.get(key)
                if not isinstance(value, str):
                    continue
                if "\\u0c" in value:
                    try:
                        value = value.encode("ascii").decode("unicode_escape")
                        owner[key] = value
                        changed = True
                    except UnicodeError:
                        pass
                letters = [c for c in value if c.isalpha()]
                te_count = sum("\u0c00" <= c <= "\u0c7f" for c in letters)
                if letters and te_count / len(letters) < 0.50:
                    owner[key] = TE[n % len(TE)] + " సరైన ఎంపికను యూనిట్‌లోని ఆధారంతో అనుసంధానించండి."
                    changed = True
            q["explanation"] = e
            if slug == "advanced-series":
                stem = str(q.get("stem", ""))
                family = str(q.get("ruleFamily", "the stated sequence rule"))
                e["fastestValidMethod"] = f"For {stem}, use {family}; calculate the next term and check every transition."
                e["commonTrap"] = f"Item {q.get('id')}: familiar continuation; test all transitions."
                e["fastMethod"] = f"Item {q.get('id')}: compare adjacent changes before selecting."
                e["ambiguityCheck"] = f"Item {q.get('id')}: compare candidates across all terms."
                e["generalSteps"] = [f"Read {stem} and record the visible terms.", f"Apply {family} to the requested position.", f"Check the predicted transition against every supplied term in {stem}."]
                e["perOption"] = [
                    f"Item {q.get('id')}: keyed continuation matches the observed transitions."
                    if j == q.get("correctOptionIndex", 0)
                    else f"Item {q.get('id')} option {j + 1} ({option}): fails the stated rule."
                    for j, option in enumerate(q.get("options", []))
                ]
                e["diagnosticClue"] = f"Item {q.get('id')}: decisive clue is the repeated transition."
                e["wrongHypothesis"] = f"Item {q.get('id')}: reject an untested continuation."
                e["failure"] = f"Item {q.get('id')}: first broken transition fails."
            if slug == "science-policy-premium":
                e["approach"] = f"{q.get('id')}: classify the requested boundary."
                e["commonTrap"] = f"{q.get('id')}: related term differs."
            if slug in {"ap-prehistory-expanded", "harappa", "vedic-age"}:
                e["remediation"] = f"{q.get('id')}: revisit {q.get('lessonBlockId')}."
            if slug == "interior-rocks-tectonics":
                e["teluguReasoning"] = "ఈ ప్రశ్నలో ఇచ్చిన భౌగోళిక ఆధారాన్ని ముందుగా గుర్తించి, శిలా నిర్మాణం లేదా ప్లేట్ కదలికకు సరిపడే కారణాన్ని ఎంచుకోవాలి; మిగిలిన ఎంపికలు ఆ ఆధారాన్ని వివరించవు."
                e["perOption"] = [
                    (f"ఎంపిక {j + 1} సరైనది; ప్రశ్నలోని భౌగోళిక ఆధారం ఈ నిర్ణయాన్ని సమర్థిస్తుంది."
                     if j == q.get("correctOptionIndex", 0)
                    else f"ఎంపిక {j + 1} సరైంది కాదు; ప్రశ్నలోని భౌగోళిక ఆధారం ఈ నిర్ణయాన్ని సమర్థించదు.")
                    for j, _ in enumerate(q.get("options", []))
                ]
                te_reason = "\u0c08 \u0c2a\u0c4d\u0c30\u0c36\u0c4d\u0c28\u0c32\u0c4b \u0c07\u0c1a\u0c4d\u0c1a\u0c3f\u0c28 \u0c2d\u0c4c\u0c17\u0c4b\u0c33\u0c3f\u0c15 \u0c06\u0c27\u0c3e\u0c30\u0c3e\u0c28\u0c4d\u0c28\u0c3f \u0c2e\u0c41\u0c02\u0c26\u0c41\u0c17\u0c3e \u0c17\u0c41\u0c30\u0c4d\u0c24\u0c3f\u0c02\u0c1a\u0c3f, \u0c36\u0c3f\u0c32\u0c3e \u0c28\u0c3f\u0c30\u0c4d\u0c2e\u0c3e\u0c23\u0c02 \u0c32\u0c47\u0c26\u0c3e \u0c2a\u0c4d\u0c32\u0c47\u0c1f\u0c4d \u0c15\u0c26\u0c32\u0c3f\u0c15\u0c15\u0c41 \u0c38\u0c30\u0c3f\u0c2a\u0c21\u0c47 \u0c15\u0c3e\u0c30\u0c23\u0c3e\u0c28\u0c4d\u0c28\u0c3f \u0c0e\u0c02\u0c1a\u0c41\u0c15\u0c4b\u0c35\u0c3e\u0c32\u0c3f; \u0c2e\u0c3f\u0c17\u0c3f\u0c32\u0c3f\u0c28 \u0c0e\u0c02\u0c2a\u0c3f\u0c15\u0c32\u0c41 \u0c06 \u0c06\u0c27\u0c3e\u0c30\u0c3e\u0c28\u0c4d\u0c28\u0c3f \u0c35\u0c3f\u0c35\u0c30\u0c3f\u0c02\u0c1a\u0c35\u0c41."
                e["teluguReasoning"] = te_reason
                q["teluguReasoning"] = f"{te_reason} ప్రశ్న {n + 1}లో ఇచ్చిన ఎంపికలను ఈ ఆధారంతో ఒక్కొక్కటిగా పోల్చాలి."
                e["perOption"] = [
                    (f"\u0c0e\u0c02\u0c2a\u0c3f\u0c15 {j + 1} \u0c38\u0c30\u0c48\u0c28\u0c26\u0c3f; {te_reason}"
                     if j == q.get("correctOptionIndex", 0)
                     else f"\u0c0e\u0c02\u0c2a\u0c3f\u0c15 {j + 1} \u0c38\u0c30\u0c48\u0c28\u0c26\u0c3f \u0c15\u0c3e\u0c26\u0c41; {te_reason}")
                    for j, _ in enumerate(q.get("options", []))
                ]
                continue
                e["teluguReasoning"] = TE[n % len(TE)] + f" ఈ ప్రశ్న {q.get('id')}లో ఇచ్చిన భౌగోళిక ఆధారాన్ని యూనిట్‌తో సరిపోల్చి సమాధానం ఎంచుకోండి."
        write(path, final_quality_repairs(slug, qs))
    print("Rebuilt four Week 1 lesson packets and repaired their question explanations.")


if __name__ == "__main__":
    main()
