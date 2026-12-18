import assert from "node:assert/strict";
import test from "node:test";
import { splitTranscript } from "./transcript-chunks.mjs";

test("splits long transcripts with overlap and retains the end", () => {
  assert.deepEqual(splitTranscript("abcdefghijklmnop", 8, 2), ["abcdefgh", "ghijklmn", "mnop"]);
  assert.deepEqual(splitTranscript("   "), []);
  assert.deepEqual(splitTranscript("a😀bc", 2, 0), ["a😀", "bc"]);
  assert.throws(() => splitTranscript("abc", 2, 2));
});
