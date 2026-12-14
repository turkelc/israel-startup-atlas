// Growth Signals core: "Report a data issue" submissions (issues.js).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const I = require("../src/core/issues.js");

const COMPANIES = { 12: "Acme Security", 40: "Orca  Labs" };
const NOW = Date.parse("2026-12-21T10:00:00Z");
const H = 3600000;
const good = (extra = {}) => ({ company: "Acme Security", company_id: "12", type: "Wrong funding data", details: "The Series B was $30M, not $40M.",
  source_url: "https://news.example/acme", email: "", ...extra });
const fp = (r) => I.fingerprintText(r);

test("parseResponse reads the form answers by item title", () => {
  const r = I.parseResponse({ [I.FIELDS.company]: " Acme Security ", [I.FIELDS.company_id]: "12", [I.FIELDS.type]: "Wrong sector",
    [I.FIELDS.details]: "It is a fintech company.", [I.FIELDS.email]: "a@b.co" });
  assert.deepEqual(r, { company: "Acme Security", company_id: "12", type: "Wrong sector", details: "It is a fintech company.", source_url: "", email: "a@b.co" });
});

test("validate: known id and matching name, listed type, 10+ characters, http(s) link, well-formed email", () => {
  assert.equal(I.validate(good(), COMPANIES).ok, true);
  assert.equal(I.validate(good({ company: "acme   security" }), COMPANIES).ok, true, "case and spacing do not matter");
  assert.equal(I.validate(good({ company: "Orca Labs", company_id: "40" }), COMPANIES).ok, true);
  const bad = (extra) => I.validate(good(extra), COMPANIES).errors.join("; ");
  assert.match(bad({ company_id: "x1" }), /not a number/);
  assert.match(bad({ company_id: "99" }), /not in Processed Signals/);
  assert.match(bad({ company: "Other Co" }), /does not match/);
  assert.match(bad({ type: "Spam" }), /unknown issue type/);
  assert.match(bad({ details: "wrong" }), /shorter than 10/);
  assert.match(bad({ details: "x".repeat(5001) }), /longer than/);
  assert.match(bad({ source_url: "javascript:alert(1)" }), /not an http/);
  assert.match(bad({ source_url: "ftp://x.example/a" }), /not an http/);
  assert.match(bad({ email: "not-an-email" }), /not well formed/);
  assert.equal(I.validate(good({ source_url: "", email: "" }), COMPANIES).ok, true, "link and email are optional");
});

test("screen: invalid, duplicate, per-email and hourly limits; ignored reports keep a reason", () => {
  const r = good({ email: "Reader@Example.com" });
  assert.deepEqual(I.screen(r, fp(r), [], COMPANIES, NOW), { status: I.STATUS.accepted, reason: "" });
  assert.equal(I.screen(good({ details: "short" }), "x", [], COMPANIES, NOW).status, I.STATUS.invalid);

  const dup = [{ at: NOW - 23 * H, email: "", fingerprint: fp(r), status: I.STATUS.accepted }];
  assert.equal(I.screen(r, fp(r), dup, COMPANIES, NOW).status, I.STATUS.duplicate);
  const oldDup = [{ at: NOW - 25 * H, email: "", fingerprint: fp(r), status: I.STATUS.accepted }];
  assert.equal(I.screen(r, fp(r), oldDup, COMPANIES, NOW).status, I.STATUS.accepted, "a duplicate after 24 hours is accepted");
  const ignoredDup = [{ at: NOW - H, email: "", fingerprint: fp(r), status: I.STATUS.rateGlobal }];
  assert.equal(I.screen(r, fp(r), ignoredDup, COMPANIES, NOW).status, I.STATUS.accepted, "only accepted reports count as the original");

  const three = [1, 2, 3].map((i) => ({ at: NOW - i * H, email: "reader@example.com", fingerprint: "f" + i, status: I.STATUS.accepted }));
  assert.equal(I.screen(r, fp(r), three, COMPANIES, NOW).status, I.STATUS.rateEmail, "a 4th report in 24 hours is ignored");
  assert.equal(I.screen(r, fp(r), three.slice(0, 2), COMPANIES, NOW).status, I.STATUS.accepted, "a 3rd is accepted");
  assert.equal(I.screen(good(), fp(good()), three, COMPANIES, NOW).status, I.STATUS.accepted, "reports without email are not counted per email");

  const busy = Array.from({ length: 20 }, (_, i) => ({ at: NOW - (i + 1) * 60000, email: "", fingerprint: "g" + i, status: I.STATUS.accepted }));
  const s = I.screen(r, fp(r), busy, COMPANIES, NOW);
  assert.equal(s.status, I.STATUS.rateGlobal);
  assert.match(s.reason, /20 accepted reports in the last hour/);
  const calmer = busy.map((h, i) => (i < 2 ? { ...h, at: NOW - 2 * H } : h));
  assert.equal(I.screen(r, fp(r), calmer, COMPANIES, NOW).status, I.STATUS.accepted);
});

test("reviewRow: a Pending user_report without the reporter's email", () => {
  const r = good({ email: "reader@example.com" });
  const row = I.reviewRow(r, "resp-1", "2026-12-21T10:00:00.000Z");
  assert.equal(row.length, 11, "item_id … ref plus decided_at, decision, reply_text");
  assert.deepEqual(row.slice(0, 4), ["user_report:resp-1", "2026-12-21T10:00:00.000Z", "user_report", "Acme Security (id 12)"]);
  assert.equal(row[5], "Pending");
  assert.equal(row[7], "resp-1");
  assert.match(row[4], /^Wrong funding data: The Series B/);
  assert.match(row[4], /Source: https:\/\/news\.example\/acme/);
  assert.ok(!row.join(" ").includes("reader@example.com"));
  assert.equal(I.reviewRow(good({ details: "y".repeat(3000) }), "r", "t")[4].length < 1600, true, "long details are cut");
});

test("decisionFor: date and decision for every review; a reply text only for a resolved report with email", () => {
  const at = "2026-12-22T08:00:00.000Z";
  assert.equal(I.decisionFor({ type: "user_report", status: "Pending" }, at), null);
  assert.equal(I.decisionFor({ type: "user_report", status: "" }, at), null);
  assert.deepEqual(I.decisionFor({ type: "brief", status: "Approved" }, at), { decided_at: at, decision: "approved", reply_text: "" });
  const fixed = I.decisionFor({ type: "user_report", status: "Resolved – fixed", has_email: true, company: "Acme Security" }, at);
  assert.equal(fixed.decision, "fixed");
  assert.match(fixed.reply_text, /Acme Security/);
  assert.match(fixed.reply_text, /corrected the data/);
  const kept = I.decisionFor({ type: "user_report", status: "Resolved – no change", has_email: true, company: "Acme Security" }, at);
  assert.equal(kept.decision, "no change");
  assert.match(kept.reply_text, /kept the data as it is/);
  assert.equal(I.decisionFor({ type: "user_report", status: "Resolved – fixed", has_email: false, company: "Acme" }, at).reply_text, "");
  assert.equal(I.companyFromSubject("Acme Security (id 12)"), "Acme Security");
});

test("ownerSummary never contains the reporter's email", () => {
  const r = good({ email: "reader@example.com" });
  const m = I.ownerSummary(r, { pending: 3 });
  assert.ok(!(m.subject + m.body).includes("reader@example.com"));
  assert.match(m.body, /Reply possible: yes/);
  assert.match(m.body, /Nothing in the Atlas changes until you review it/);
  assert.match(I.ownerSummary(good(), { pending: 1 }).body, /Reply possible: no email given/);
});

test("prefillTemplate turns the form's prefilled link into the Atlas template", () => {
  const url = "https://docs.google.com/forms/d/e/1FAIpQLSabc_DEF-123/viewform?usp=pp_url&entry.111=%7Bname%7D&entry.222=%7Bid%7D";
  assert.equal(I.prefillTemplate(url), "https://docs.google.com/forms/d/e/1FAIpQLSabc_DEF-123/viewform?usp=pp_url&entry.111={name}&entry.222={id}");
  assert.equal(I.prefillTemplate("https://evil.example/forms/d/e/x/viewform?a={id}&b={name}"), null);
  assert.equal(I.prefillTemplate("https://docs.google.com/forms/d/e/x/viewform?entry.1=%7Bname%7D"), null, "both placeholders are required");
});
