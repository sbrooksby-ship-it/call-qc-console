// Add this function to the spreadsheet's existing Apps Script project.
function sbExportScoreBackfill() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    throw new Error("Another sync or export holds the script lock.");
  }
  try {
    const baseline = sbLoadBaseline();
    const scan = sbReadAgentTabs();
    const records = scan.records.filter(record =>
      !baseline.has(sbCallIdentity(record.date_range, record.agent_name, record.call_id)) &&
      !sbIsBlockedAgent(record.agent_name)
    );
    const payload = JSON.stringify({
      version: 1,
      source: "sbExportScoreBackfill",
      created_at: new Date().toISOString(),
      records
    });
    const blob = Utilities.newBlob(payload, "application/json", "score-backfill-private.json");
    DriveApp.createFile(blob);
    console.log(`Created private score-backfill-private.json with ${records.length} eligible score rows.`);
    console.log(`Invalid score cells skipped: ${scan.invalidScores}.`);
  } finally {
    lock.releaseLock();
  }
}
