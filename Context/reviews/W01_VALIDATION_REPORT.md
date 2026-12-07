# Week 1 redo validation report

Date: 2026-12-07. Scope: P01 + M01, all 12 Week 1 chapters.

## Evidence

- [Teacher review](W01_TEACHER_REVIEW.md) contains the 11 scored dimensions, per-chapter sample questions and the before/after unit ledgers for the four rebuilt courses.
- [Student review](W01_STUDENT_REVIEW.md) contains the learner-facing findings and executed 15-question audits (key range, lesson anchor and four rationale checks) for const-framing, national-income and polity-nature.
- [E2E results](W01_E2E_RESULTS.md) and screenshots in [e2e](e2e/) record the local browser run.
- [Release manifest](W01_RELEASE_MANIFEST.md) records the exact staged payload and exclusions.

## Mechanical results

| Gate | Result |
|---|---|
| Week 1 registry | PASS - 12 chapters, 12 playable, 0 incomplete |
| Academy packet | PASS - 12 topics, 7 Prelims, 5 Mains |
| Question publication validation | PASS - 785 questions across all 12 banks; 0 issues and 0 warnings |
| MCQ sample | PASS - 15 executed item checks each from const-framing, national-income and polity-nature |
| Unlock regression | PASS - 26 tests |
| Scoring regression | PASS - 19 tests |
| Question-bank regression | PASS - 68 tests, including placeholder, banned-template, Telugu-script and repeated-skeleton regressions |
| Science explanation repair | PASS - all 40 questions have item-specific option explanations and unique question-level Telugu reasoning |
| Advanced-series repair | PASS - no `seq.*` placeholder fields remain; validator rejects the requested placeholder forms |
| Spacing repair | PASS - number/letter, comma and sentence-punctuation spacing normalized in advanced-number-system and harappa |
| Repeated Telugu repair | PASS - solar-earth, vedic-age and interior-rocks-tectonics now use item-specific Telugu reasoning |
| Browser E2E | PASS for the tested UI flows; raw Supabase rows and a complete keyboard transcript remain disclosed limitations in the E2E report |

## Honest rescore

Science-policy-premium and advanced-series were rescored at 9.0/10 in the teacher ledger after the content repairs. The score is a content-quality review score, not official exam-key certification. The other Week 1 chapters were reviewed against the same ledger dimensions.

## Release limitation

The local browser run proved login, lesson/practice rendering, progress/reload, family-monitor display, boundary behavior, responsive widths and the wrong-answer redo loop. It did not produce a direct raw `study_progress` dump of `orbit:u:`, `orbit:q:` and `orbit:m:` rows through an approved visible UI/API surface, and the keyboard evidence is a smoke pass rather than a control-by-control transcript. These are explicitly recorded in [W01_E2E_RESULTS.md](W01_E2E_RESULTS.md); no backend-row values are inferred.

## Commit and main proof

Release payload commit: `6d4852a472c7741816335d31ce12038ca2ecbcc6`

Captured after fast-forward merge and push:

```text
git rev-parse main
6d4852a472c7741816335d31ce12038ca2ecbcc6

git ls-remote origin main
6d4852a472c7741816335d31ce12038ca2ecbcc6	refs/heads/main
```

The local and remote main hashes matched at capture time. This report-only proof is being finalized in the follow-up commit immediately after the payload push.

FINAL STATUS: PASS WITH DISCLOSED LIMITATIONS
