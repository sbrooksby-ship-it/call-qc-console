import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("indexes synthetic transcripts and resumes past already indexed rows", () => {
  const mock = `
    import assert from "node:assert/strict";
    let writes = 0;
    globalThis.fetch = async (input, init = {}) => {
      const url = new URL(String(input));
      if (url.hostname === "database.test" && url.pathname === "/rest/v1/call_transcripts") {
        const rows = url.searchParams.has("id") ? [] : [
          { id: 1, transcript_text: "a".repeat(1600) },
          { id: 2, transcript_text: "already indexed" }
        ];
        return Response.json(rows);
      }
      if (url.hostname === "database.test" && url.pathname === "/rest/v1/call_transcript_chunks") {
        const count = url.searchParams.get("transcript_id") === "eq.2" ? 1 : 0;
        return new Response(null, { headers: { "content-range": "0-0/" + count } });
      }
      if (url.hostname === "generativelanguage.googleapis.com") {
        const body = JSON.parse(init.body);
        assert.equal(body.requests.length, 2);
        return Response.json({ embeddings: body.requests.map(() => ({ values: Array(768).fill(0.5) })) });
      }
      if (url.hostname === "database.test" && url.pathname === "/rest/v1/rpc/replace_transcript_chunks") {
        const body = JSON.parse(init.body);
        assert.equal(body.p_transcript_id, 1);
        assert.equal(body.p_chunks.length, 2);
        assert.equal(body.p_source_hash.length, 32);
        writes++;
        return Response.json(null);
      }
      throw new Error("Unexpected request to " + url);
    };
    await import("./scripts/index-transcripts.mjs");
    assert.equal(writes, 1);
  `;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", mock], {
    cwd: process.cwd(),
    env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "https://database.test", SUPABASE_SERVICE_ROLE_KEY: "test", GEMINI_API_KEY: "test" },
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /indexed 1, skipped 1/);
});
