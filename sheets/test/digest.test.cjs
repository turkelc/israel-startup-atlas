// Growth Signals core: the weekly email digest (digest.js).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const S = require("../src/core/scoring.js");
const E = require("../src/core/events.js");
const R = require("../src/core/release.js");
const P = require("../src/core/report.js");
const G = require("../src/core/digest.js");
const { AS_OF, fixture } = require("./fixture.cjs");

const NOW = Date.parse("2026-12-21T09:00:00Z");
const H = 3600000;
const TOKEN = "3f2b8c1e-9a4d-4c7e-8b21-5d6e7f8a9b0c";
const FORM = "https://docs.google.com/forms/d/e/1FAIpQLSmanage/viewform?usp=pp_url&entry.1={token}&entry.2=Unsubscribe";

function release(batchId, extraRounds = []) {
  const { source, rules } = fixture();
  source.rounds.push(...extraRounds);
  const batch = S.scoreBatch(source, rules, { asOf: AS_OF });
  const rows = R.buildRows(batch, E.buildEvents(source, batch), []);
  const manifest = { batch_id: batchId, rules_version: rules.version, batch_date: batch.batch_date, jobs_as_of: batch.jobs_as_of, rules_json: JSON.stringify(rules) };
  return P.fromRelease(manifest, rows.map((r) => [r[0], r[1], String(r[2]), r[3]]));
}
const round = { id: 99, company_id: 5, round_type: "Series C", category: "Series C", announced_date: "2026-12-17", amount_usd: 6e7,
  source_url: "https://news.example/99", verify_status: "2 sources", verify_sources: [], investors: [] };

test("subscribe: valid email and consent required; double opt-in limits", () => {
  const ok = G.parseSubscribe({ [G.FIELDS.email]: " Reader@Example.com ", [G.FIELDS.consent]: [G.CONSENT] });
  assert.deepEqual(ok, { email: "reader@example.com", consent: true });
  assert.equal(G.parseSubscribe({ [G.FIELDS.email]: "a@b.co" }).consent, false);
  assert.equal(G.screenSubscribe(ok, [], 0, NOW).action, "new");
  assert.equal(G.screenSubscribe({ email: "nope", consent: true }, [], 0, NOW).reason, "invalid email");
  assert.equal(G.screenSubscribe({ email: "a@b.co", consent: false }, [], 0, NOW).reason, "no consent");

  const active = [{ email: "reader@example.com", status: "active", confirm_sent_at: new Date(NOW - 30 * 24 * H) }];
  assert.equal(G.screenSubscribe(ok, active, 0, NOW).reason, "already active", "an active address gets no second email");
  const recent = [{ email: "reader@example.com", status: "pending", confirm_sent_at: new Date(NOW - 2 * H).toISOString() }];
  assert.equal(G.screenSubscribe(ok, recent, 0, NOW).action, "ignore", "one confirmation per address per 24 hours");
  const older = [{ email: "reader@example.com", status: "pending", confirm_sent_at: new Date(NOW - 30 * H).toISOString() }];
  assert.equal(G.screenSubscribe(ok, older, 0, NOW).action, "resend");
  assert.equal(G.screenSubscribe(ok, [], 20, NOW).reason, "daily confirmation limit reached");
  const left = [{ email: "sha256:abc", status: "unsubscribed" }];
  assert.equal(G.screenSubscribe(ok, left, 0, NOW).action, "new", "subscribing again after leaving starts over");
});

test("manage: confirm activates a pending row; unsubscribe keeps only a hash of the address", () => {
  assert.deepEqual(G.parseManage({ [G.FIELDS.token]: TOKEN.toUpperCase(), [G.FIELDS.action]: G.ACTIONS.confirm }), { token: TOKEN, action: "confirm" });
  assert.equal(G.parseManage({ [G.FIELDS.token]: "not-a-token", [G.FIELDS.action]: G.ACTIONS.confirm }), null);
  assert.equal(G.parseManage({ [G.FIELDS.token]: TOKEN, [G.FIELDS.action]: "Delete everything" }), null);

  const pending = { email: "reader@example.com", status: "pending", confirm_sent_at: new Date(NOW - H).toISOString() };
  const c = G.applyManage(pending, "confirm", NOW, "h1");
  assert.equal(c.changes.status, "active");
  assert.equal(c.welcome, true);
  assert.equal(G.applyManage({ ...pending, status: "active" }, "confirm", NOW, "h1").changes, null);
  const late = G.applyManage({ ...pending, confirm_sent_at: new Date(NOW - 8 * 24 * H).toISOString() }, "confirm", NOW, "h1");
  assert.equal(late.changes.status, "expired");
  assert.equal(late.changes.email, "sha256:h1");

  const u = G.applyManage({ ...pending, status: "active" }, "unsubscribe", NOW, "h1");
  assert.equal(u.changes.status, "unsubscribed");
  assert.equal(u.changes.email, "sha256:h1", "the address is replaced by its hash");
  assert.equal(G.applyManage({ status: "unsubscribed" }, "unsubscribe", NOW, "h1").changes, null);
  assert.deepEqual(G.expiredPending([pending, { ...pending, confirm_sent_at: new Date(NOW - 8 * 24 * H).toISOString() }], NOW).length, 1);
});

test("sending: ISO week, recipients, quota plan with a reserve, skip a week without a new release", () => {
  assert.equal(G.weekId("2026-12-21"), "2026-W52");
  assert.equal(G.weekId("2027-01-01"), "2026-W53");
  assert.equal(G.weekId("2026-01-05"), "2026-W02");
  const rows = [
    { email: "a@b.co", status: "active", last_sent_week: "" },
    { email: "c@d.co", status: "active", last_sent_week: "2026-W52" },
    { email: "e@f.co", status: "pending", last_sent_week: "" },
    { email: "sha256:x", status: "unsubscribed", last_sent_week: "" },
  ];
  assert.deepEqual(G.recipients(rows, "2026-W52").map((r) => r.email), ["a@b.co"], "active only, once per week");
  assert.equal(G.planSends(50, 100), 50);
  assert.equal(G.planSends(150, 100), 90, "10 kept for alerts to the owner");
  assert.equal(G.planSends(5, 8), 0);
  assert.equal(G.shouldSend({ same_batch: true }), false);
  assert.equal(G.shouldSend({ same_batch: false }), true);
  assert.equal(G.manageUrl(FORM, TOKEN), FORM.replace("{token}", TOKEN));
  assert.equal(G.manageUrl("https://evil.example/forms/d/e/x/viewform?t={token}", TOKEN), null);
  assert.equal(G.manageUrl(FORM, "abc"), null);
});

test("digest content: sourced observed sections, inferred labeled, unsubscribe placeholder, escaped", () => {
  const cur = release("B-2", [round]);
  const base = P.parseSnapshot(P.snapshotCells(P.snapshot(release("B-1"), "2026-12-14")));
  base.events = base.events.filter((id) => !id.startsWith("exec_role:7:"));
  base.companies[7][3].gtm_cloud_infrastructure[1] = 3;
  const d = P.weeklyReportData(cur, base, { reportDate: "2026-12-21", atlasBase: "https://atlas.example" });
  d.observed.new_rounds[0].company.name = "Acme <b>&</b>";
  const c = G.digestContent(d, "https://docs.google.com/presentation/d/abc/edit?usp=sharing");
  assert.equal(c.subject, "GTM Signals digest, Dec 21, 2026");
  assert.equal(c.week, "2026-W52");
  assert.match(c.html, /Funding rounds/);
  assert.match(c.html, /https:\/\/news\.example\/99/, "rounds link their source");
  assert.match(c.html, /Executive roles/);
  assert.match(c.html, /Inferred, not purchase intent/);
  assert.match(c.html, /Acme &lt;b&gt;&amp;&lt;\/b&gt;/, "names are escaped");
  assert.ok(!/<b>&<\/b>/.test(c.html));
  assert.match(c.text, /POSSIBLE FIT \(Inferred, not purchase intent\)/);
  const mine = G.personalize(c, FORM.replace("{token}", TOKEN));
  assert.ok(!/\{\{unsubscribe_url\}\}/.test(mine.html + mine.text));
  assert.ok(mine.text.includes(TOKEN) && mine.html.includes(TOKEN));
});

test("confirmation and welcome emails", () => {
  const conf = G.confirmEmail("https://docs.google.com/forms/d/e/x/viewform?usp=pp_url&entry.1=" + TOKEN, "https://atlas.example");
  assert.match(conf.text, /ignore this email/);
  assert.match(conf.html, new RegExp(TOKEN));
  const w = G.welcomeEmail("https://docs.google.com/forms/d/e/x/viewform?u=1", "https://atlas.example");
  assert.match(w.html, /Unsubscribe/);
  assert.match(w.text, /Unsubscribe anytime/);
});

test("tokens: formatted from a hex HMAC; a pending row without a sent confirmation expires from its request date", () => {
  const hex = "3F2B8C1E9A4D4C7E8B215D6E7F8A9B0C11223344";
  assert.equal(G.formatToken(hex), TOKEN);
  assert.ok(G.isToken(G.formatToken(hex)));
  assert.equal(G.formatToken("abc"), null);
  const unsent = { email: "a@b.co", status: "pending", confirm_sent_at: "", subscribed_at: new Date(NOW - H).toISOString() };
  assert.equal(G.expiredPending([unsent], NOW).length, 0, "the address can still be confirmed after a retry");
  assert.equal(G.expiredPending([{ ...unsent, subscribed_at: new Date(NOW - 8 * 24 * H).toISOString() }], NOW).length, 1);
});
