import unittest
from datetime import date

from call_dates import parse_call_date


class ParseCallDateTests(unittest.TestCase):
    def test_explicit_years(self):
        for value, expected in [
            ("2025-12-31", date(2025, 12, 31)),
            ("12/31/2024", date(2024, 12, 31)),
            ("12/31/99", date(2099, 12, 31)),
        ]:
            with self.subTest(value=value):
                self.assertEqual(parse_call_date(value), expected)

    def test_yearless_dates(self):
        for value in (" 1/2 ", "1/2-1/8", "1-2 - 1-8"):
            with self.subTest(value=value):
                self.assertEqual(parse_call_date(value), date(2026, 1, 2))

    def test_invalid_dates_are_not_reinterpreted(self):
        for value in ("", "2025-02-29", "13/2/2024", "1/2/123", "nonsense"):
            with self.subTest(value=value):
                self.assertIsNone(parse_call_date(value))


if __name__ == "__main__":
    unittest.main()
