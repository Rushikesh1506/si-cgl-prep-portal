# Week 1 release manifest

This manifest defines the exact Week 1 payload intended for the release commit. Existing unrelated worktree changes are deliberately excluded.

Included: Week 1 question banks and teaching packets, course registry and academy packet, the deterministic repair/review/validator changes, review reports, and the four captured browser screenshots under `Context/reviews/e2e/`.

Excluded: live shell files such as `notes-content.js`, unrelated application changes, credentials, PINs, temporary logs, and any unlisted worktree file.

Release acceptance evidence:

- 12 publication-mode question-bank validations: zero issues and zero warnings.
- Unlock regression: 26 tests passing.
- Scoring regression: 19 tests passing.
- Question-bank regression: 68 tests passing.
- Browser evidence is recorded in `W01_E2E_RESULTS.md`; raw Supabase `study_progress` rows were not captured through the approved visible surface, and the keyboard pass is explicitly marked partial.
