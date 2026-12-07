#!/usr/bin/env python3
"""
test_validate_question_bank.py — tests for validate_question_bank.py.
Run: python scripts/test_validate_question_bank.py
"""

import os
import sys
import unittest
import copy
import json
import subprocess
import tempfile
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from validate_question_bank import (  # noqa: E402
    validate_pool, validate_pool_for_publication, detect_answer_key_pattern,
)


def good_question(**overrides):
    q = {
        "id": "g2-co1-001",
        "version": 1,
        "status": "APPROVED",
        "conceptIds": ["G2.CO1.FR_SCOPE"],
        "stem": "Which Article guarantees freedom of speech and expression?",
        "options": ["Article 14", "Article 19(1)(a)", "Article 21", "Article 32"],
        "correctOptionIndex": 1,
        "difficulty": "L1",
        "explanation": {
            "perOption": [
                "Article 14 is equality before law, not speech.",
                "Correct — Article 19(1)(a) is exactly the speech and expression guarantee.",
                "Article 21 is life and personal liberty, a different right.",
                "Article 32 is the right to constitutional remedies, not speech itself.",
            ]
        },
        "provenance": {"sourceType": "ORIGINAL_PRACTICE"},
    }
    q.update(overrides)
    return q


class PositiveCase(unittest.TestCase):
    def test_well_formed_question_has_no_issues(self):
        issues, warnings = validate_pool([good_question()])
        self.assertEqual(issues, [])


class NegativeCases(unittest.TestCase):
    def test_known_template_phrase_is_publication_issue(self):
        q = good_question(explanation={"perOption": [
            "Option A is eliminated for this item because it says X.",
            "The keyed option is correct.",
            "This distractor is a different fact.",
            "This option changes the date.",
        ]})
        issues, _ = validate_pool([q])
        self.assertTrue(any("banned template phrase" in i for i in issues))

    def test_mostly_latin_telugu_reasoning_is_rejected(self):
        q = good_question(explanation={
            "perOption": good_question()["explanation"]["perOption"],
            "teluguReasoning": "The correct option is B because it matches the rule.",
        })
        issues, _ = validate_pool([q])
        self.assertTrue(any("mostly Latin script" in i for i in issues))

    def test_repeated_ten_word_explanation_skeleton_is_rejected(self):
        skeleton = "This option fails because the question asks for a different specific criterion in this item."
        q = good_question(explanation={"perOption": [skeleton + " A", skeleton + " B", skeleton + " C", skeleton + " D"]})
        issues, _ = validate_pool([q])
        self.assertTrue(any("repeated 10-word skeleton" in i for i in issues))

    def test_repeated_skeleton_across_bank_is_rejected(self):
        pool = []
        for i in range(4):
            q = good_question(id=f"bank-{i}")
            q["explanation"] = {"perOption": [
                f"This option fails because the question asks for a different specific criterion in this item {i}.",
                f"A separate fact is tested here, so this option does not satisfy the requested condition {i}.",
                f"This distractor uses a different rule, which changes the required conclusion in this case {i}.",
                f"The option is unsupported because the taught boundary excludes it from this question {i}.",
            ]}
            pool.append(q)
        issues, _ = validate_pool(pool)
        self.assertTrue(any("across the bank" in i for i in issues))

    def test_repeated_skeleton_in_other_explanation_fields_is_rejected(self):
        pool = []
        for i in range(4):
            q = good_question(id=f"field-{i}")
            q["explanation"] = {
                "perOption": [f"Specific reason A{i}", f"Specific reason B{i}", f"Specific reason C{i}", f"Specific reason D{i}"],
                "approach": "Apply the same generic method to every question and then choose the answer that matches the requested condition.",
            }
            pool.append(q)
        issues, _ = validate_pool(pool)
        self.assertTrue(any("across the bank" in i for i in issues))

    def test_missing_required_field_flagged(self):
        q = good_question()
        del q["stem"]
        issues, _ = validate_pool([q])
        self.assertTrue(any("missing required field 'stem'" in i for i in issues))

    def test_duplicate_id_flagged(self):
        issues, _ = validate_pool([good_question(id="dup"), good_question(id="dup")])
        self.assertTrue(any("Duplicate question id" in i for i in issues))

    def test_wrong_option_count_flagged(self):
        q = good_question(options=["A", "B", "C"])
        issues, _ = validate_pool([q])
        self.assertTrue(any("expected exactly 4 options" in i for i in issues))

    def test_null_correct_index_is_invalid(self):
        q = good_question(correctOptionIndex=None)
        issues, _ = validate_pool([q])
        self.assertTrue(any("INVALID for publication" in i for i in issues))

    def test_out_of_range_correct_index_flagged(self):
        q = good_question(correctOptionIndex=7)
        issues, _ = validate_pool([q])
        self.assertTrue(any("not a valid integer index" in i for i in issues))

    def test_missing_per_option_explanation_flagged(self):
        q = good_question(explanation={"perOption": ["only one"]})
        issues, _ = validate_pool([q])
        self.assertTrue(any("one entry per option" in i for i in issues))

    def test_empty_per_option_entry_flagged(self):
        q = good_question(explanation={"perOption": ["ok", "", "ok", "ok"]})
        issues, _ = validate_pool([q])
        self.assertTrue(any("empty entry" in i for i in issues))

    def test_unofficial_pyq_without_evidence_fields_flagged(self):
        q = good_question(provenance={"sourceType": "OFFICIAL_PYQ"})
        issues, _ = validate_pool([q])
        self.assertTrue(any("missing required evidence fields" in i for i in issues))

    def test_official_pyq_with_full_evidence_passes(self):
        q = good_question(provenance={
            "sourceType": "OFFICIAL_PYQ",
            "examName": "APPSC Group 2 Mains", "year": 2025, "paper": "I",
            "questionNumber": 12, "keySource": "official final key",
        })
        issues, _ = validate_pool([q])
        self.assertEqual(issues, [])

    def test_unknown_provenance_type_flagged(self):
        q = good_question(provenance={"sourceType": "MADE_UP_TYPE"})
        issues, _ = validate_pool([q])
        self.assertTrue(any("unknown provenance.sourceType" in i for i in issues))

    def test_published_without_provenance_flagged(self):
        q = good_question(status="PUBLISHED", provenance={})
        issues, _ = validate_pool([q])
        self.assertTrue(any("no provenance.sourceType recorded" in i for i in issues))

    def test_missing_concept_ids_flagged(self):
        q = good_question(conceptIds=[])
        issues, _ = validate_pool([q])
        self.assertTrue(any("no conceptIds recorded" in i for i in issues))

    def test_unknown_difficulty_flagged(self):
        q = good_question(difficulty="L99")
        issues, _ = validate_pool([q])
        self.assertTrue(any("unknown difficulty" in i for i in issues))

    def test_near_duplicate_stem_after_normalization_flagged(self):
        q1 = good_question(id="a", stem="Which Article guarantees freedom of speech?")
        q2 = good_question(id="b", stem="which article guarantees freedom of speech???")
        issues, warnings = validate_pool([q1, q2])
        self.assertEqual(issues, [])
        self.assertTrue(any("near-duplicate stem" in i for i in warnings))

    def test_quarantined_item_warns_not_errors(self):
        q = good_question(status="QUARANTINED")
        issues, warnings = validate_pool([q])
        self.assertTrue(any("QUARANTINED" in w for w in warnings))

    def test_tautology_explanation_warns(self):
        q = good_question(explanation={"perOption": ["as above", "correct as stated", "n/a", "ok, real reason"]})
        issues, warnings = validate_pool([q])
        self.assertTrue(any("placeholder/tautology" in w for w in warnings))

    def test_none_item_fails_cleanly_not_a_crash(self):
        issues, _ = validate_pool([None])
        self.assertTrue(any("must be a JSON object" in i for i in issues))

    def test_non_dict_string_item_fails_cleanly_not_a_crash(self):
        issues, _ = validate_pool(["just a string"])
        self.assertTrue(any("must be a JSON object" in i for i in issues))

    def test_boolean_correct_index_rejected(self):
        q = good_question(correctOptionIndex=True)
        issues, _ = validate_pool([q])
        self.assertTrue(any("not a valid integer index" in i for i in issues))

    def test_boolean_false_correct_index_rejected(self):
        q = good_question(correctOptionIndex=False)
        issues, _ = validate_pool([q])
        self.assertTrue(any("not a valid integer index" in i for i in issues))


class TopLevelShapeCases(unittest.TestCase):
    def test_non_list_top_level_rejected(self):
        issues, _ = validate_pool({"not": "a list"})
        self.assertTrue(any("must be a list" in i for i in issues))

    def test_empty_pool_has_no_issues(self):
        issues, _ = validate_pool([])
        self.assertEqual(issues, [])


class PublicationModeCases(unittest.TestCase):
    def test_empty_pool_rejected_for_publication(self):
        issues, _ = validate_pool_for_publication([])
        self.assertTrue(any("empty" in i.lower() for i in issues))

    def test_quarantined_item_rejected_for_publication(self):
        q = good_question(status="QUARANTINED")
        issues, _ = validate_pool_for_publication([q])
        self.assertTrue(any("not publication-ready" in i for i in issues))

    def test_draft_item_rejected_for_publication(self):
        q = good_question(status="DRAFT")
        issues, _ = validate_pool_for_publication([q])
        self.assertTrue(any("not publication-ready" in i for i in issues))

    def test_approved_pool_accepted_for_publication(self):
        q = good_question(status="APPROVED")
        issues, _ = validate_pool_for_publication([q])
        self.assertEqual(issues, [])

    def test_published_pool_accepted_for_publication(self):
        q = good_question(status="PUBLISHED")
        issues, _ = validate_pool_for_publication([q])
        self.assertEqual(issues, [])

    def test_mixed_pool_with_one_quarantined_item_rejected(self):
        q1 = good_question(id="a", status="APPROVED")
        q2 = good_question(id="b", status="QUARANTINED")
        issues, _ = validate_pool_for_publication([q1, q2])
        self.assertTrue(any("b: status" in i for i in issues))

    def test_non_dict_item_does_not_crash_publication_check(self):
        issues, _ = validate_pool_for_publication([None])
        self.assertTrue(any("must be a JSON object" in i for i in issues))


class Task002RegressionCases(unittest.TestCase):
    def test_f04_counterexamples_rejected_in_both_modes(self):
        overrides = [
            {"options": None, "correctOptionIndex": None},
            {"options": None, "correctOptionIndex": 99},
            {"id": "", "stem": "", "version": None, "difficulty": None},
            {"options": [None] * 4},
            {"explanation": {"perOption": "abcd"}},
            {"explanation": {"perOption": [None] * 4}},
            {"conceptIds": "not-a-list"},
        ]
        for mode in (validate_pool, validate_pool_for_publication):
            for patch in overrides:
                with self.subTest(mode=mode.__name__, patch=patch):
                    issues, _ = mode([good_question(**patch)])
                    self.assertTrue(issues)

    def test_f05_nested_types_report_issues_not_exceptions(self):
        for mode in (validate_pool, validate_pool_for_publication):
            for patch in ({"id": []}, {"stem": 123}, {"options": 42},
                          {"explanation": "bad"}, {"provenance": ["bad"]}, {"status": []}):
                with self.subTest(mode=mode.__name__, patch=patch):
                    self.assertTrue(mode([good_question(**patch)])[0])

    def test_f06_empty_official_evidence_rejected(self):
        prov = dict(sourceType="OFFICIAL_PYQ", examName="", year=None, paper="",
                    questionNumber=None, keySource="")
        for mode in (validate_pool, validate_pool_for_publication):
            self.assertTrue(mode([good_question(provenance=prov)])[0])

    def test_recognised_filler_blocks_publication_but_warns_in_draft(self):
        for text in ("as above", "See above.", "correct as stated", "n/a", "TODO", "TBD", "[placeholder]"):
            with self.subTest(text=text):
                q = good_question(explanation={"perOption": [text] * 4})
                self.assertFalse(validate_pool([q])[0])
                self.assertTrue(validate_pool([q])[1])
                self.assertTrue(validate_pool_for_publication([q])[0])

    def test_modes_and_each_status_independently(self):
        for status in ("DRAFT", "AUTO_VALIDATED", "FACT_REVIEWED", "TEACHING_REVIEWED",
                       "APPROVED", "PUBLISHED", "QUARANTINED"):
            with self.subTest(status=status):
                q = good_question(status=status)
                self.assertEqual(validate_pool([q])[0], [])
                self.assertEqual(bool(validate_pool_for_publication([q])[0]), status not in ("APPROVED", "PUBLISHED"))

    def test_deterministic_result_and_no_input_mutation(self):
        pool = [good_question(id=[]), good_question(id="b", status=[], provenance={"sourceType": {}})]
        original = copy.deepcopy(pool)
        for mode in (validate_pool, validate_pool_for_publication):
            a = mode(pool)
            self.assertEqual(a, mode(pool))
            self.assertIsInstance(a, tuple)
            self.assertTrue(all(isinstance(items, list) for items in a))
            self.assertTrue(all(isinstance(item, str) for items in a for item in items))
        self.assertEqual(pool, original)

    def test_identifier_text_and_zero_based_answer_boundaries(self):
        for answer in range(4):
            self.assertFalse(validate_pool_for_publication([good_question(correctOptionIndex=answer)])[0])
        for field in ("id", "stem"):
            for text in ("", "  \t\n", "\u200b", "\x00"):
                self.assertTrue(validate_pool_for_publication([good_question(**{field: text})])[0])
        for concepts in ([""], [None], ["two words"], ["x\u200by"], [{"id": "x"}], []):
            self.assertTrue(validate_pool_for_publication([good_question(conceptIds=concepts)])[0])

    def test_valid_multilingual_math_and_legacy_identifiers(self):
        q = good_question(id="topic:section/1", stem="ఏది సరైనది?",
                          conceptIds=["G2.CO1.FR_SCOPE", "polity.fr.scope"],
                          options=["0", "∞", "−", "None of the above"])
        self.assertEqual(validate_pool_for_publication([q]), ([], []))


class GeneratedJSONTypeMatrix(unittest.TestCase):
    # Each container includes a representative JSON object/array, not Python-only types.
    VALUES = (None, False, True, -1, 0, 1, 1.5, "", " ", "bad value", [], [None], {}, {"bad": None})
    PATHS = (
        ("id",), ("version",), ("stem",), ("status",), ("difficulty",),
        ("options",), ("options", 0), ("correctOptionIndex",),
        ("explanation",), ("explanation", "perOption"), ("explanation", "perOption", 0),
        ("conceptIds",), ("conceptIds", 0), ("provenance",), ("provenance", "sourceType"),
        ("provenance", "examName"), ("provenance", "year"), ("provenance", "paper"),
        ("provenance", "questionNumber"), ("provenance", "keySource"),
    )

    @staticmethod
    def official():
        return dict(sourceType="OFFICIAL_PYQ", examName="APPSC Group 2", year=2025,
                    paper="I", questionNumber=12, keySource="archived final key")

    def test_every_field_type_in_both_modes(self):
        # Expected field types are specified independently of implementation helpers.
        def valid_value(path, value):
            if path == ("version",) or path == ("provenance", "questionNumber"):
                return type(value) is int and value > 0
            if path == ("correctOptionIndex",):
                return type(value) is int and 0 <= value <= 3
            if path == ("provenance", "paper"):
                return (type(value) is int and value > 0) or (isinstance(value, str) and bool(value.strip()))
            if path == ("provenance", "year"):
                return type(value) is int and 1000 <= value <= 9999
            if path in (("stem",), ("options", 0), ("explanation", "perOption", 0),
                        ("provenance", "examName"), ("provenance", "keySource")):
                return isinstance(value, str) and bool(value.strip())
            return False  # All remaining representatives are deliberately invalid for that field.

        for mode in (validate_pool, validate_pool_for_publication):
            for path in self.PATHS:
                for value in self.VALUES:
                    q = good_question(provenance=self.official())
                    target = q
                    for part in path[:-1]:
                        target = target[part]
                    target[path[-1]] = copy.deepcopy(value)
                    with self.subTest(mode=mode.__name__, path=path, value=value):
                        issues, _ = mode([q])
                        self.assertEqual(bool(issues), not valid_value(path, value))

    def test_huge_integers_and_deep_containers_do_not_crash_diagnostics(self):
        nested = [None]
        for _ in range(1500):
            nested = [nested]
        for mode in (validate_pool, validate_pool_for_publication):
            for field in ("status", "difficulty", "correctOptionIndex"):
                for value in (10 ** 5000, nested):
                    with self.subTest(mode=mode.__name__, field=field, kind=type(value).__name__):
                        self.assertTrue(mode([good_question(**{field: value})])[0])
            self.assertTrue(mode([good_question(provenance={"sourceType": 10 ** 5000})])[0])

    def test_duplicate_options_without_erasing_math_or_case(self):
        for options in (["Article 14"] * 4,
                        ["Article 14", " Article\t14 ", "Article 21", "Article 32"]):
            for mode in (validate_pool, validate_pool_for_publication):
                self.assertTrue(mode([good_question(options=options)])[0])
        # Case-only is a manual-review warning: A/a, m/M and SI units can differ.
        for options in (["A", "a", "B", "b"], ["1/2", "12", "+1", "−1"]):
            self.assertFalse(validate_pool_for_publication([good_question(options=options)])[0])
        issues, warnings = validate_pool_for_publication([good_question(options=["Article 14", " article 14 ", "Article 21", "Article 32"])])
        self.assertFalse(issues)
        self.assertTrue(any("differs only in case" in w for w in warnings))

    def test_nonrendering_characters_cannot_hide_recognised_filler(self):
        for text in ("TODO\u200b", "T\u200dODO", "TODO\ufe0f", "see\n above", "TODO\x00"):
            q = good_question(explanation={"perOption": [text] * 4})
            self.assertFalse(validate_pool([q])[0])
            self.assertTrue(validate_pool([q])[1])
            self.assertTrue(validate_pool_for_publication([q])[0])

    def test_invisible_only_text_rejected_at_every_text_field(self):
        for invisible in ("\ufe0f", "\U000e0100", "\u034f", "\u3164", "\u115f", "\u1160", "\uffa0", "\u2800"):
            patches = ({"id": invisible}, {"stem": invisible}, {"conceptIds": [invisible]},
                       {"options": [invisible, "B", "C", "D"]},
                       {"explanation": {"perOption": [invisible] * 4}},
                       {"provenance": dict(sourceType="OFFICIAL_PYQ", examName=invisible,
                                           year=2025, paper=invisible, questionNumber=1, keySource=invisible)})
            for patch in patches:
                for mode in (validate_pool, validate_pool_for_publication):
                    with self.subTest(mode=mode.__name__, field=next(iter(patch)), invisible=ascii(invisible)):
                        self.assertTrue(mode([good_question(**patch)])[0])

    def test_filler_punctuation_variants_without_false_positive_prose(self):
        q = good_question(explanation={"perOption": ["TODO!", "TODO...", "[TODO]", "TBD:"]})
        self.assertFalse(validate_pool([q])[0])
        self.assertTrue(validate_pool([q])[1])
        self.assertTrue(validate_pool_for_publication([q])[0])
        q = good_question(explanation={"perOption": [
            "TODO is the label in the question, not a completed task.",
            "See above for the diagram; the equal sides imply equal angles.",
            "The value is not applicable because the domain excludes zero.",
            "This option confuses a placeholder with the variable's value.",
        ]})
        self.assertEqual(validate_pool_for_publication([q]), ([], []))

    def test_stem_screen_preserves_distinct_math_and_multilingual_questions(self):
        for stems in (("Compute 2 + 3", "Compute 2 - 3"), ("కల", "కాల"),
                      ("What does m mean?", "What does M mean?"), ("+", "−")):
            pool = [good_question(id=f"q{i}", stem=stem) for i, stem in enumerate(stems)]
            for mode in (validate_pool, validate_pool_for_publication):
                self.assertFalse(mode(pool)[0], stems)
        pool = [good_question(id="a"), good_question(id="b")]
        self.assertTrue(validate_pool_for_publication(pool)[0])
        pool = [good_question(id="a", stem="Equal   text"), good_question(id="b", stem="Equal text")]
        self.assertTrue(validate_pool_for_publication(pool)[0])

    def test_top_level_and_question_entry_types(self):
        for mode in (validate_pool, validate_pool_for_publication):
            for value in self.VALUES:
                with self.subTest(mode=mode.__name__, value=value):
                    if not isinstance(value, list):
                        self.assertTrue(mode(value)[0])
                    self.assertTrue(mode([value])[0])

    def test_missing_required_fields(self):
        for field in ("id", "version", "status", "stem", "options", "correctOptionIndex",
                      "difficulty", "explanation", "conceptIds", "provenance"):
            for mode in (validate_pool, validate_pool_for_publication):
                q = good_question()
                del q[field]
                with self.subTest(mode=mode.__name__, field=field):
                    self.assertTrue(mode([q])[0])

    def test_official_evidence_ranges_and_types(self):
        for field, invalid in (("year", (999, 10000, True, 2025.0, "2025")),
                               ("questionNumber", (0, -1, True, 1.0, "12")),
                               ("paper", (0, -1, True, 1.0, ""))):
            for value in invalid:
                prov = self.official()
                prov[field] = value
                self.assertTrue(validate_pool_for_publication([good_question(provenance=prov)])[0])
        for field, valid in (("year", (1000, 9999)), ("questionNumber", (1, 10000)), ("paper", (1, "Paper IV"))):
            for value in valid:
                prov = self.official()
                prov[field] = value
                self.assertFalse(validate_pool_for_publication([good_question(provenance=prov)])[0])


class CLIContractCases(unittest.TestCase):
    def run_cli(self, pool, *args):
        with tempfile.TemporaryDirectory(prefix="question-validator-test-") as tmp:
            path = Path(tmp) / "pool.json"
            path.write_text(json.dumps(pool, ensure_ascii=False), encoding="utf-8")
            return subprocess.run([sys.executable, "-I", "-B", "-X", "utf8",
                                   str(Path(__file__).with_name("validate_question_bank.py")), *args, str(path)],
                                  capture_output=True, text=True, encoding="utf-8", timeout=20)

    def test_cli_explicit_modes_valid_and_invalid_pools(self):
        cases = (([], (), 0, "draft"), ([], ("--publication",), 1, "publication"),
                 ([good_question()], ("--publication",), 0, "publication"),
                 ([good_question(options=None)], ("--publication",), 1, "publication"),
                 ([good_question(status="QUARANTINED")], (), 0, "draft"),
                 ([good_question(status="QUARANTINED")], ("--publication",), 1, "publication"))
        for pool, args, code, mode in cases:
            with self.subTest(args=args, pool=pool):
                result = self.run_cli(pool, *args)
                self.assertEqual(result.returncode, code, result.stderr + result.stdout)
                self.assertIn(mode, result.stdout.lower())
                self.assertNotIn("Traceback", result.stderr)

    def test_cli_usage_and_unreadable_input(self):
        command = [sys.executable, "-I", "-B", "-X", "utf8", str(Path(__file__).with_name("validate_question_bank.py"))]
        usage = subprocess.run(command, capture_output=True, text=True, encoding="utf-8", timeout=20)
        self.assertEqual(usage.returncode, 2)
        missing = subprocess.run(command + ["--publication", "missing-task002-pool.json"], capture_output=True, text=True, encoding="utf-8", timeout=20)
        self.assertEqual(missing.returncode, 1)
        self.assertNotIn("Traceback", missing.stderr)

    def test_cli_malformed_json_and_invalid_utf8(self):
        with tempfile.TemporaryDirectory(prefix="question-validator-test-") as tmp:
            path = Path(tmp) / "pool.json"
            for data in (b'{"unfinished":', b'\xff\xfeinvalid'):
                path.write_bytes(data)
                result = subprocess.run([sys.executable, "-I", "-B", "-X", "utf8",
                                         str(Path(__file__).with_name("validate_question_bank.py")),
                                         "--publication", str(path)], capture_output=True,
                                        text=True, encoding="utf-8", timeout=20)
                self.assertEqual(result.returncode, 1)
                self.assertNotIn("Traceback", result.stderr)

    def test_cli_blocks_invisible_and_punctuated_placeholder_fixtures(self):
        for pool in ([good_question(stem="\ufe0f", explanation={"perOption": ["\ufe0f"] * 4})],
                     [good_question(stem="\u3164", explanation={"perOption": ["\u2800"] * 4})],
                     [good_question(explanation={"perOption": ["TODO!", "TODO...", "[TODO]", "TBD:"]})]):
            result = self.run_cli(pool, "--publication")
            self.assertEqual(result.returncode, 1)
            self.assertNotIn("Traceback", result.stderr)

    def test_cli_accepts_distinct_math_and_multilingual_pool(self):
        pool = [good_question(id=f"q{i}", stem=stem) for i, stem in enumerate(
            ("Compute 2 + 3", "Compute 2 - 3", "కల", "కాల"))]
        result = self.run_cli(pool, "--publication")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


class AnswerKeyPatternCases(unittest.TestCase):
    """Regression coverage for the Task 008B1 finding: both pilot pools had
    correctOptionIndex cycling A,B,C,D,A,B,C,D,... across all 20 questions."""

    def _pool(self, indices):
        return [good_question(id=f"k{i}", stem=f"Distinct stem number {i}?", correctOptionIndex=idx)
                for i, idx in enumerate(indices)]

    def test_abcd_cycle_detected(self):
        pool = self._pool([0, 1, 2, 3] * 5)
        findings = detect_answer_key_pattern(pool)
        self.assertTrue(any("period 4" in f for f in findings))

    def test_two_cycle_detected(self):
        pool = self._pool([0, 1] * 5)
        findings = detect_answer_key_pattern(pool)
        self.assertTrue(any("period" in f for f in findings))

    def test_all_same_answer_detected(self):
        pool = self._pool([2] * 8)
        findings = detect_answer_key_pattern(pool)
        self.assertTrue(any("period 1" in f for f in findings))

    def test_long_run_detected_without_full_periodicity(self):
        # Five A's in a row, then a non-repeating tail — not periodic overall,
        # but the run itself is still a red flag worth a human look.
        pool = self._pool([0, 0, 0, 0, 0, 1, 2, 3, 1, 2])
        findings = detect_answer_key_pattern(pool)
        self.assertTrue(any("consecutive questions" in f for f in findings))

    def test_short_pool_not_flagged(self):
        # Below the minimum sample size, a short coincidental run must not
        # be flagged — avoids false positives on small/early-draft pools.
        pool = self._pool([0, 1, 2, 3])
        self.assertEqual(detect_answer_key_pattern(pool), [])

    def test_varied_sequence_not_flagged(self):
        # A genuinely mixed, non-periodic, no-long-run sequence must pass clean.
        pool = self._pool([0, 2, 1, 3, 0, 3, 1, 2, 2, 0, 1, 3])
        self.assertEqual(detect_answer_key_pattern(pool), [])

    def test_equal_distribution_alone_is_not_flagged(self):
        # Explicitly required by the task: an equal A/B/C/D split must not,
        # by itself, be treated as suspicious — only mechanical cycling/runs are.
        pool = self._pool([3, 0, 2, 1, 1, 3, 0, 2, 2, 1, 3, 0, 0, 2, 1, 3])
        self.assertEqual(detect_answer_key_pattern(pool), [])

    def test_draft_mode_reports_pattern_as_warning_not_issue(self):
        pool = self._pool([0, 1, 2, 3] * 5)
        issues, warnings = validate_pool(pool)
        self.assertFalse(any("correctOptionIndex sequence repeats" in i for i in issues))
        self.assertTrue(any("correctOptionIndex sequence repeats" in w for w in warnings))

    def test_publication_mode_blocks_on_pattern(self):
        pool = self._pool([0, 1, 2, 3] * 5)
        for q in pool:
            q["status"] = "APPROVED"
        issues, _ = validate_pool_for_publication(pool)
        self.assertTrue(any("correctOptionIndex sequence repeats" in i and "not publication-ready" in i
                             for i in issues))

    def test_publication_mode_passes_varied_pool(self):
        pool = self._pool([0, 2, 1, 3, 0, 3, 1, 2, 2, 0, 1, 3])
        for q in pool:
            q["status"] = "APPROVED"
        issues, _ = validate_pool_for_publication(pool)
        self.assertEqual(issues, [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
