import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLatestReport } from "./signals-report";
import { issueFormTemplate, issueFormUrl } from "./issue-form";

const DECK = "https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz_0123456789/edit?usp=sharing";

test("parseLatestReport accepts only a Google Slides share link with a date and batch id", () => {
  assert.deepEqual(parseLatestReport({ ok: true, url: DECK, date: "2026-12-21", batch_id: "B-20261221-070000-v2" }),
    { url: DECK, date: "2026-12-21", batchId: "B-20261221-070000-v2" });
  assert.equal(parseLatestReport({ ok: false }), null);
  assert.equal(parseLatestReport(null), null);
  assert.equal(parseLatestReport("x"), null);
  assert.equal(parseLatestReport({ ok: true, url: "https://evil.example/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit?usp=sharing", date: "2026-12-21", batch_id: "B" }), null);
  assert.equal(parseLatestReport({ ok: true, url: "javascript:alert(1)", date: "2026-12-21", batch_id: "B" }), null);
  assert.equal(parseLatestReport({ ok: true, url: DECK + "&x=1", date: "2026-12-21", batch_id: "B" }), null);
  assert.equal(parseLatestReport({ ok: true, url: DECK, date: "21.12.2026", batch_id: "B" }), null);
  assert.equal(parseLatestReport({ ok: true, url: DECK, date: "2026-12-21", batch_id: "<b>" }), null);
});

const FORM = "https://docs.google.com/forms/d/e/1FAIpQLSabc_DEF-123/viewform?usp=pp_url&entry.111={name}&entry.222={id}";

test("issueFormTemplate accepts only a Google Form prefill link with {id} and {name} once each", () => {
  assert.equal(issueFormTemplate(FORM), FORM);
  assert.equal(issueFormTemplate(`  ${FORM}\n`), FORM);
  assert.equal(issueFormTemplate(undefined), null);
  assert.equal(issueFormTemplate(""), null);
  assert.equal(issueFormTemplate(FORM.replace("docs.google.com", "evil.example")), null);
  assert.equal(issueFormTemplate(FORM.replace("&entry.222={id}", "")), null, "both placeholders");
  assert.equal(issueFormTemplate(FORM + "&entry.3={id}"), null, "each once");
  assert.equal(issueFormTemplate(FORM + "&entry.3={email}"), null, "no other placeholder");
  assert.equal(issueFormTemplate(FORM + "&x=<script>"), null);
});

test("issueFormUrl fills the id and the encoded name", () => {
  assert.equal(issueFormUrl(FORM, 12, "Acme & Co"),
    "https://docs.google.com/forms/d/e/1FAIpQLSabc_DEF-123/viewform?usp=pp_url&entry.111=Acme%20%26%20Co&entry.222=12");
  assert.equal(issueFormUrl(null, 12, "Acme"), null);
  assert.equal(issueFormUrl(FORM, 0, "Acme"), null);
  assert.equal(issueFormUrl(FORM, 1.5, "Acme"), null);
});
