#!/usr/bin/env python3
"""FE-002 academy journey checks — navigation + frozen P01 mapping + no legacy content."""
from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PACKET = ROOT / "Context" / "content" / "academy-packet.json"
PRELIMS = [
    "concept.ind.history.harappa",
    "concept.history.vedic",
    "concept.geography.earth",
    "concept.geography.interior",
    "concept.society.family",
    "concept.reasoning.numbers",
    "concept.reasoning.series",
]
MAINS = [
    "concept.ap-history.prehistory",
    "concept.ind.const.framing",
    "concept.polity.nature",
    "concept.economy.income",
    "concept.science.policy",
]


class Fe002AcademyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = (ROOT / "course.html").read_text(encoding="utf-8")
        cls.js = (ROOT / "course.js").read_text(encoding="utf-8")
        cls.academy = (ROOT / "academy.js").read_text(encoding="utf-8")
        cls.login = (ROOT / "login.html").read_text(encoding="utf-8")
        cls.packet = json.loads(PACKET.read_text(encoding="utf-8"))
        cls.data = (ROOT / "course-data.js").read_text(encoding="utf-8")

    def test_shell_destinations_exist(self):
        for href in ("#/home", "#/week", "#/courses", "#/practice-hub", "#/revision-hub", "#/progress"):
            self.assertIn(href, self.html)
        self.assertIn("LEARNING ACADEMY", self.html)
        self.assertIn("function screenHome", self.js)
        self.assertIn("function screenWeek", self.js)
        self.assertIn("function screenCourses", self.js)
        self.assertIn("function screenPracticeResults", self.js)

    def test_frozen_p01_topic_ids(self):
        ids = [t["conceptId"] for t in self.packet["topics"]]
        self.assertEqual(set(ids), set(PRELIMS + MAINS))
        self.assertEqual(self.packet["groups"][0]["conceptIds"], PRELIMS)
        self.assertEqual(self.packet["groups"][1]["conceptIds"], MAINS)
        self.assertEqual(self.packet["packet"]["id"], "P01")
        self.assertEqual(self.packet["packet"]["nextPacketId"], "P02")
        self.assertFalse(self.packet["packet"]["dailyGkGates"])
        nature = next(t for t in self.packet["topics"] if t["conceptId"] == "concept.polity.nature")
        self.assertEqual(nature["prerequisites"], ["concept.ind.const.framing"])
        self.assertEqual(nature["chapterId"], "polity-nature")
        self.assertTrue(nature["playable"])
        framing = next(t for t in self.packet["topics"] if t["conceptId"] == "concept.ind.const.framing")
        self.assertEqual(framing["chapterId"], "const-framing")
        self.assertTrue(framing["playable"])
        income = next(t for t in self.packet["topics"] if t["conceptId"] == "concept.economy.income")
        self.assertEqual(income["chapterId"], "national-income")
        self.assertTrue(income["playable"])
        numbers = next(t for t in self.packet["topics"] if t["conceptId"] == "concept.reasoning.numbers")
        self.assertEqual(numbers["chapterId"], "advanced-number-system")
        self.assertTrue(numbers["playable"])
        harappa = next(t for t in self.packet["topics"] if t["conceptId"] == "concept.ind.history.harappa")
        self.assertTrue(harappa["playable"])
        self.assertEqual(harappa["chapterId"], "harappa")

    def test_no_legacy_academic_fallback(self):
        self.assertNotIn("notes-content.js", self.html)
        self.assertNotIn("notes-data.js", self.html)
        self.assertNotIn("NOTES_CONTENT", self.js)
        self.assertNotIn("NOTES_CONTENT", self.data)
        self.assertIn("never written", self.js)
        self.assertNotIn('localStorage.setItem("si_notes_done_v2"', self.js)
        self.assertNotIn("setDone(", self.js)

    def test_practice_has_finish_and_results(self):
        self.assertIn("Finish practice", self.js)
        self.assertIn("Start again", self.js)
        self.assertIn("practice-results", self.js)
        self.assertIn("Save &amp; exit", self.js)

    def test_student_login_lands_on_academy(self):
        self.assertIn('dest = "course.html#/home"', self.login)
        self.assertIn("mentor.html", self.login)

    def test_courses_not_hardcoded_chapter_cards(self):
        self.assertIn("coursesFromRegistry", self.academy)
        self.assertNotIn("Constitution Making & PreambleNature", self.js)

    def test_content_paths_under_context_content(self):
        self.assertTrue(self.packet["source"].startswith("Context/curriculum-registry/"))
        for t in self.packet["topics"]:
            if t["contentFolder"]:
                self.assertTrue(t["contentFolder"].startswith("Context/content/"), t)


if __name__ == "__main__":
    suite = unittest.defaultTestLoader.loadTestsFromModule(sys.modules[__name__])
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    sys.exit(0 if result.wasSuccessful() else 1)
