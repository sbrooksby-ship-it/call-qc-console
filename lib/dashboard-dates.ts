function formatDate(year: number, month: number, day: number): string | null {
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth[month - 1]) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseCallDate(value: unknown): string | null {
  const raw = value == null ? "" : String(value).trim();
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return formatDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const dated = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/);
  if (dated) {
    const year = Number(dated[3]) + (dated[3].length === 2 ? 2000 : 0);
    return formatDate(year, Number(dated[1]), Number(dated[2]));
  }

  const yearless = raw.match(/^(\d{1,2})[/-](\d{1,2})(?:\s*(?:-|–|—|to)\s*\d{1,2}[/-]\d{1,2})?$/i);
  return yearless ? formatDate(2026, Number(yearless[1]), Number(yearless[2])) : null;
}

export function effectiveCallDate(callDate: unknown, dateRange: unknown): string | null {
  const callDateText = callDate == null ? "" : String(callDate).trim();
  return parseCallDate(callDateText || dateRange);
}

export function stripCallTypeSuffix(call: string): string {
  return call.replace(/\s*\((Care|Sales)\)\s*$/i, "");
}

export function callDateKey(date: string | null, agent: string, call: string): string {
  const cleanCallId = stripCallTypeSuffix(call).toLowerCase();
  return JSON.stringify([date, agent.toLowerCase(), cleanCallId]);
}
