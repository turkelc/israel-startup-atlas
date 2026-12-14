import { test } from "node:test";
import assert from "node:assert/strict";
import { scoringEmbedUrl } from "./signals-embed";

test("scoringEmbedUrl accepts only an Apps Script /exec URL", () => {
  const ok = "https://script.google.com/macros/s/AKfycbx_abc-123/exec";
  assert.equal(scoringEmbedUrl(ok), ok);
  assert.equal(scoringEmbedUrl(`  ${ok}\n`), ok);
  assert.equal(scoringEmbedUrl(undefined), null);
  assert.equal(scoringEmbedUrl(""), null);
  assert.equal(scoringEmbedUrl("https://script.google.com/macros/s/AKfycbx/dev"), null);
  assert.equal(scoringEmbedUrl("http://script.google.com/macros/s/AKfycbx/exec"), null);
  assert.equal(scoringEmbedUrl("https://evil.example/macros/s/AKfycbx/exec"), null);
  assert.equal(scoringEmbedUrl("https://script.google.com/macros/s/AKfycbx/exec?page=rules"), null);
  assert.equal(scoringEmbedUrl("javascript:alert(1)//https://script.google.com/macros/s/x/exec"), null);
});
