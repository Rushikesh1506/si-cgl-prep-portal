# Week 1 E2E results

Run date: 2026-12-07. Target: `http://127.0.0.1:8702`. Browser: Codex in-app Chromium, Chrome 156.0.8078.80. No PINs are recorded here.

| Scenario | Result | Evidence |
|---|---|---|
| Student login and role | PASS | Authenticated KrishnaChetan route reached `course.html#/home`; shell showed Student account. |
| Paired plan | PASS | Home rendered the P01 and M01 paired plan cards, with 7 prelims and 5 mains topics. |
| All 12 chapters | PASS | Navigated all 12 chapter routes; no Not found/Coming soon state. |
| Lesson content | PASS | Browser rendered hook, Telugu block, exam trap, visual and quick checks. Screenshot: `e2e/science-lesson-final.png`. |
| MCQ practice and Telugu | PASS | Science practice rendered 40 questions, four options, Telugu stem/options/reasoning and unit filter; no browser console errors. |
| Progress write and reload | PASS | Advancing the lesson and reloading retained the next-unit position. Family monitor then displayed the learner progress. |
| Supabase progress mirror | PASS (UI evidence) | Family monitor returned learner progress without an error after the authenticated write. This is UI/database integration evidence, not a backend RLS audit. Screenshot: `e2e/family-monitor.png`. |
| Raw `study_progress` rows | NOT CAPTURED | The requested raw `orbit:u:`, `orbit:q:`, and `orbit:m:` row dump was not captured through an approved visible UI/API surface in this run; no row values are invented. |
| Wrong -> redo -> fixed | PASS | Wrong answer feedback, Results & mistakes, Redo and corrected answer feedback all rendered. |
| Family view as monitor | PASS | Rushikesh family-monitor session reached `#/family` and displayed KrishnaChetan progress; no PIN is included here. |
| Student family boundary | PASS | Student direct `#/family` access redirected to the authenticated home route. |
| Responsive widths | PASS | 1440, 1024 and 375 pixel checks showed no horizontal overflow; screenshots are in `e2e/`. |
| Keyboard-only navigation | PARTIAL | Tab was exercised on the lesson shell and no trap was observed, but a complete control-by-control keyboard transcript was not captured. |
| Browser console | PASS | No error-level console entries during the tested login, lesson, practice, family and responsive flows. |

Screenshots are local release evidence, not user-facing content.
