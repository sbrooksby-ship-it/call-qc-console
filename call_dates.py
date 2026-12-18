import re
from datetime import date


def parse_call_date(value):
    value = str(value).strip()
    iso = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", value)
    if iso:
        year, month, day = map(int, iso.groups())
    else:
        dated = re.fullmatch(r"(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})", value)
        if dated:
            month, day, year = map(int, dated.groups())
            if len(dated.group(3)) == 2:
                year += 2000
        else:
            undated = re.fullmatch(
                r"(\d{1,2})[/-](\d{1,2})(?:\s*-\s*\d{1,2}[/-]\d{1,2})?",
                value,
            )
            if not undated:
                return None
            month, day = map(int, undated.groups())
            year = 2026

    try:
        return date(year, month, day)
    except ValueError:
        return None
