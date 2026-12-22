import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("analyzes missing transcripts in a bounded batch and skips existing analyses", () => {
  const mock = `
    import assert from "node:assert/strict";
    let writes = 0;
    globalThis.fetch = async (input, init = {}) => {
      const url = new URL(String(input));
      if (url.hostname === "database.test" && url.pathname.endsWith("/call_transcripts")) {
        return Response.json([{ id: 1, transcript_text: "existing" }, { id: 2, transcript_text: "synthetic call" }, { id: 3, transcript_text: "next call" }]);
      }
      if (url.hostname === "database.test" && url.pathname.endsWith("/call_transcript_insights")) {
        return Response.json([{ transcript_id: 1 }]);
      }
      if (url.hostname === "generativelanguage.googleapis.com") {
        const request = JSON.parse(init.body);
        assert.equal(request.contents[0].parts[0].text, "synthetic call");
        return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({
          intent: "billing", sentiment: "negative", resolution_status: "unknown",
          product: null, escalation_reason: null, summary: ["one", "two", "three"],
          satisfaction: "unknown", cancellation_intent: "not_expressed", dissatisfaction_reason: null,
          competitors: [], follow_up_requested: "unknown", escalation_requested: "no"
        }) }] } }] });
      }
      if (url.hostname === "database.test" && url.pathname.endsWith("/rpc/save_transcript_insight_v2")) {
        const body = JSON.parse(init.body);
        assert.equal(body.p_transcript_id, 2);
        assert.equal(body.p_source_hash.length, 32);
        assert.equal(body.p_prompt_version, "2");
        assert.equal(body.p_extra.satisfaction, "unknown");
        assert.equal(body.p_summary.length, 3);
        writes++;
        return Response.json(null);
      }
      throw new Error("Unexpected request: " + url);
    };
    process.argv[2] = "1";
    await import("./scripts/analyze-transcripts.mjs");
    assert.equal(writes, 1);
  `;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", mock], {
    cwd: process.cwd(),
    env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "https://database.test", SUPABASE_SERVICE_ROLE_KEY: "test", GEMINI_API_KEY: "test" },
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /analyzed 1, skipped 1/);
});
