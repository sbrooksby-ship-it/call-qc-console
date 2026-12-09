type CategoryRow = {
  callKey: string;
  call: string;
  category: string;
};

const CALL_TYPE_SUFFIX = /\s*\((?:Sales|Care)\)\s*$/i;

export function deduplicateCallCategories<T extends CategoryRow>(rows: T[]): T[] {
  const preferredIds = new Map<string, Map<string, string>>();

  for (const row of rows) {
    const categories = preferredIds.get(row.callKey) ?? new Map<string, string>();
    const callId = row.call.toLowerCase();
    const preferred = categories.get(row.category);
    if (preferred === undefined
      || (CALL_TYPE_SUFFIX.test(preferred) && !CALL_TYPE_SUFFIX.test(callId))
      || (CALL_TYPE_SUFFIX.test(preferred) && CALL_TYPE_SUFFIX.test(callId) && callId < preferred)) {
      categories.set(row.category, callId);
    }
    preferredIds.set(row.callKey, categories);
  }

  return rows.filter((row) => preferredIds.get(row.callKey)?.get(row.category) === row.call.toLowerCase());
}
