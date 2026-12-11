#!/usr/bin/env python3
"""Contract tests for quarantine-list selection."""

import importlib.util
from pathlib import Path
import tempfile
import unittest
from datetime import date


SCRIPT = Path(__file__).with_name("run-quarantined-tests.py")
SPEC = importlib.util.spec_from_file_location("quarantined_tests", SCRIPT)
RUNNER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(RUNNER)

FIXTURE = '''defmodule Aiur.FixtureTest do
  use ExUnit.Case

  describe "outer" do
    test "inside" do
    end
  end

  test "outside" do
  end

  test "unique exact name" do
  end
end

defmodule Aiur.OtherFixtureTest do
  use ExUnit.Case

  test "outside" do
  end
end
'''


class QuarantinedTestSelectionTest(unittest.TestCase):
    def test_synthetic_entries_resolve_exact_described_and_module_wide_tests(self):
        selected = self.select(
            ("Aiur.FixtureTest", "unique exact name"),
            ("Aiur.FixtureTest", "outer inside"),
            ("Aiur.OtherFixtureTest", "*"),
        )

        self.assertEqual(
            selected,
            ["test/fixture_test.exs:12", "test/fixture_test.exs:19", "test/fixture_test.exs:5"],
        )

    def test_selector_locations_are_unique(self):
        selected = RUNNER.selectors()
        self.assertTrue(selected)
        self.assertEqual(len(selected), len(set(selected)))

    def select(self, *listed):
        with tempfile.TemporaryDirectory() as root:
            tests = Path(root) / "test"
            tests.mkdir()
            (tests / "fixture_test.exs").write_text(FIXTURE)
            quarantine = Path(root) / "quarantine.txt"
            quarantine.write_text("".join(f"{module}\t{name}\t#1\t2026-12-31\n" for module, name in listed))
            return RUNNER.selectors(tests, RUNNER.entries(quarantine, today=date(2026, 12, 20)))

    def test_new_expiry_beyond_14_days_is_rejected_but_exact_baseline_row_is_grandfathered(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / "quarantine.txt"
            row = ("Aiur.FixtureTest", "unique exact name", "#1", "2027-01-10")
            path.write_text("\t".join(row) + "\n")
            with self.assertRaisesRegex(ValueError, "exceeds 14 days"):
                RUNNER.entries(path, today=date(2026, 12, 20))
            self.assertEqual(RUNNER.entries(path, grandfathered={row}, today=date(2026, 12, 20)), [row])

    def test_directory_reads_one_file_per_ticket_and_rejects_a_row_under_another_ticket(self):
        with tempfile.TemporaryDirectory() as root:
            directory = Path(root)
            (directory / "42.txt").write_text("Aiur.FixtureTest\tunique exact name\t#42\t2026-12-31\n")
            (directory / "7.txt").write_text("# comment\nAiur.OtherFixtureTest\t*\t#7\t2026-12-31\n")
            (directory / "README.md").write_text("not a row\n")
            self.assertEqual(
                RUNNER.listed_entries(directory, today=date(2026, 12, 20)),
                [("Aiur.FixtureTest", "unique exact name", "#42", "2026-12-31"), ("Aiur.OtherFixtureTest", "*", "#7", "2026-12-31")],
            )
            (directory / "8.txt").write_text("Aiur.FixtureTest\touter inside\t#9\t2026-12-31\n")
            with self.assertRaisesRegex(ValueError, "must name ticket #8"):
                RUNNER.listed_entries(directory, today=date(2026, 12, 20))

    def test_baseline_reads_the_directory_at_a_ref(self):
        rows = RUNNER.rows_at("HEAD")
        self.assertIsNotNone(rows)
        self.assertTrue(all(len(row) == 4 for row in rows))

    def test_describe_entry_uses_the_full_exunit_name(self):
        self.assertEqual(self.select(("Aiur.FixtureTest", "outer inside")), ["test/fixture_test.exs:5"])

    def test_bare_name_of_a_describe_test_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "Aiur.FixtureTest :: inside matches 0"):
            self.select(("Aiur.FixtureTest", "inside"))

    def test_stale_entry_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "gone matches 0"):
            self.select(("Aiur.FixtureTest", "gone"))
        with self.assertRaisesRegex(ValueError, "matches no test"):
            self.select(("Aiur.MissingTest", "*"))

    def test_name_shared_by_another_module_is_rejected(self):
        # ExUnit excludes by name alone, so this entry would also exclude Aiur.OtherFixtureTest.
        with self.assertRaisesRegex(ValueError, "matches 1 test\\(s\\) in its module and 2 suite-wide"):
            self.select(("Aiur.FixtureTest", "outside"))

    def test_top_level_module_is_accepted_and_non_alias_is_rejected(self):
        with tempfile.TemporaryDirectory() as root:
            tests = Path(root) / "test"
            tests.mkdir()
            (tests / "engine_test.exs").write_text('defmodule AiurEngineTest do\n  test "exports" do\n  end\nend\n')
            path = Path(root) / "quarantine.txt"
            path.write_text("AiurEngineTest\texports\t#1\t2026-12-31\n")
            self.assertEqual(RUNNER.selectors(tests, RUNNER.entries(path, today=date(2026, 12, 20))), ["test/engine_test.exs:2"])
            for module in ("aiur_engine_test", "Aiur.lower", "Aiur..Test"):
                path.write_text(f"{module}\texports\t#1\t2026-12-31\n")
                with self.assertRaisesRegex(ValueError, "invalid quarantine entry"):
                    RUNNER.entries(path, today=date(2026, 12, 20))

    def test_module_wildcard_selects_every_test(self):
        self.assertEqual(self.select(("Aiur.FixtureTest", "*")), ["test/fixture_test.exs:12", "test/fixture_test.exs:5", "test/fixture_test.exs:9"])


if __name__ == "__main__":
    unittest.main()
