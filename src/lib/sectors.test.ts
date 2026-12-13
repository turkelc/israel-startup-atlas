import { test } from "node:test";
import assert from "node:assert/strict";
import { classifySector } from "./sectors";

test("clear single-field descriptions are high confidence", () => {
  const c = classifySector("Cloud security platform that finds and fixes vulnerabilities and secures identities across your attack surface");
  assert.equal(c.sector, "Cybersecurity");
  assert.equal(c.confidence, "high");
});

test("AI & ML is never set by the rules", () => {
  const c = classifySector("AI-powered generative AI platform with large language models and machine learning agents");
  assert.notEqual(c.sector, "AI & ML");
  assert.equal(c.confidence, "low");
});

test("title-only text is always low confidence", () => {
  assert.equal(classifySector("Acme | Cybersecurity", { titleOnly: true }).confidence, "low");
});

test("empty text is low confidence Other", () => {
  const c = classifySector("");
  assert.equal(c.confidence, "low");
});
