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

test("subscribe: single opt-in; valid email and consent required; welcome limits per address and per day", () => {
  const ok = G.parseSubscribe({ [G.FIELDS.email]: " Reader@Example.com ", [G.FIELDS.consent]: [G.CONSENT] });
  assert.deepEqual(ok, { email: "reader@example.com", consent: true });
  assert.equal(G.parseSubscribe({ [G.FIELDS.email]: "a@b.co" }).consent, false);
  assert.equal(G.screenSubscribe(ok, [], 0, NOW, "h1").action, "new", "a new address is active at once");
  assert.equal(G.screenSubscribe({ email: "nope", consent: true }, [], 0, NOW).reason, "invalid email");
  assert.equal(G.screenSubscribe({ email: "a@b.co", consent: false }, [], 0, NOW).reason, "no consent");

  const active = [{ email: "reader@example.com", status: "active", confirm_sent_at: new Date(NOW - 30 * 24 * H) }];
  assert.equal(G.screenSubscribe(ok, active, 0, NOW, "h1").reason, "already active", "an active address gets no second email");
  const pending = [{ email: "reader@example.com", status: "pending", confirm_sent_at: new Date(NOW - 30 * H).toISOString() }];
  const p = G.screenSubscribe(ok, pending, 0, NOW, "h1");
  assert.equal(p.action, "activate", "a row pending from the double opt-in becomes active");
  assert.equal(p.row, pending[0]);
  const left = [{ email: "sha256:h1", status: "unsubscribed", confirm_sent_at: new Date(NOW - 2 * H).toISOString() }];
  assert.equal(G.screenSubscribe(ok, left, 0, NOW, "h1").action, "ignore", "one welcome per address per 24 hours, also after leaving");
  const leftLongAgo = [{ email: "sha256:h1", status: "unsubscribed", confirm_sent_at: new Date(NOW - 30 * H).toISOString() }];
  assert.equal(G.screenSubscribe(ok, leftLongAgo, 0, NOW, "h1").action, "new", "subscribing again after leaving starts over");
  assert.equal(G.screenSubscribe(ok, [], 20, NOW, "h1").reason, "daily welcome limit reached");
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
  assert.equal(G.manageUrl(FORM, TOKEN), FORM.replace("{token}", TOKEN));
  assert.equal(G.manageUrl("https://evil.example/forms/d/e/x/viewform?t={token}", TOKEN), null);
  assert.equal(G.manageUrl(FORM, "abc"), null);
});

const WEEKLY = {
  schema_version: 1,
  window: { from: "2026-12-14T07:00:00.000Z", to: "2026-12-21T07:00:00.000Z" },
  rounds: [
    { company: { name: "Acme <b>&</b>", slug: "acme", path: "/companies/acme", tagline: "Cloud security for banks.", logo_url: "https://acme.example/logo.png" }, round_type: "Series B", amount_usd: 40000000, announced_date: "2026-12-15",
      investors: [{ name: "VC A", is_lead: true }, { name: "VC B", is_lead: false }], source_url: "https://news.example/a" },
    { company: { name: "NewCo", slug: "newco", path: "/companies/newco" }, round_type: "Seed", amount_usd: null, announced_date: "2026-12-14", investors: [], source_url: "https://news.example/n" },
    { company: { name: "NoSource", slug: "nos", path: "/companies/nos" }, round_type: "Seed", amount_usd: 1, announced_date: "2026-12-14", investors: [], source_url: "javascript:alert(1)" },
    { company: { name: "Evil", slug: "x", path: "https://evil.example" }, round_type: "Seed", amount_usd: 1, announced_date: "2026-12-14", investors: [], source_url: "https://news.example/e" },
  ],
  new_companies: [{ company: { name: "NewCo", slug: "newco", path: "/companies/newco", tagline: "Retail AI for grocers.", logo_url: "https://newco.example/logo.svg" }, sector: "AI & ML", tagline: "Retail AI", source_url: "https://news.example/n" }],
  exits: [
    { company: { name: "BuyMe", slug: "buyme", path: "/companies/buyme" }, exit_type: "Acquisition", acquirer: "BigCo", price_usd: 300000000, announced_date: "2026-12-18", source_url: "https://news.example/x" },
    { company: { name: "ListCo", slug: "listco", path: "/companies/listco" }, exit_type: "IPO", acquirer: "NASDAQ: LST", price_usd: null, announced_date: "2026-12-17", source_url: "https://news.example/i" },
  ],
  hiring: [{ company: { name: "Hirer", slug: "hirer", path: "/companies/hirer" }, open_before: 1, open_now: 5, growth: 4, job_source: "greenhouse" }],
};
const GTM = [{ label: "Cloud infrastructure", items: [{ company: { name: "Acme", url: "https://atlas.example/companies/acme" }, to: "Tier 1" }] }];
const OPTS = { atlasBase: "https://atlas.example", weekOf: "2026-12-14", week: "2026-W52" };

test("weekly data: only sourced records with a company page; send when there is a round or an exit", () => {
  const w = G.parseWeekly(WEEKLY);
  assert.deepEqual(w.rounds.map((r) => r.company.name), ["Acme <b>&</b>", "NewCo"], "no source or a foreign page: dropped");
  assert.equal(w.rounds[1].amount_usd, null);
  assert.equal(G.parseWeekly({ ...WEEKLY, schema_version: 2 }), null);
  assert.equal(G.parseWeekly({ rounds: [] }), null);
  assert.equal(G.shouldSend(w), true);
  assert.equal(G.shouldSend({ ...w, rounds: [] }), true, "an exit alone is enough");
  assert.equal(G.shouldSend({ ...w, rounds: [], exits: [] }), false, "no round and no exit: skip the week");
  assert.equal(G.shouldSend(null), false);
});

test("digest content: sections in order, sourced, announced dates, GTM labeled inferred, escaped", () => {
  const c = G.digestContent(G.parseWeekly(WEEKLY), GTM, OPTS);
  assert.equal(c.subject, "Israel Startup Digest: week of Dec 14, 2026");
  assert.equal(c.week, "2026-W52");
  const order = ["Funding rounds this week", "New on the Atlas", "Exits", "Biggest growth in open jobs", "GTM signals: companies that entered Tier 1–2"].map((t) => c.html.indexOf(t));
  assert.ok(order.every((i) => i > 0) && order.every((i, k) => k === 0 || i > order[k - 1]), "the five sections, in order");
  assert.match(c.html, /\$40M Series B/);
  assert.match(c.html, /announced Dec 15, 2026\. Investors: VC A \(lead\), VC B/);
  assert.match(c.html, /announced Dec 14, 2026, amount undisclosed\. Investors not named in the sources/, "nothing invented");
  assert.match(c.html, /href="https:\/\/news\.example\/a"/);
  assert.match(c.html, /href="https:\/\/atlas\.example\/companies\/acme"/, "links to the Atlas company page");
  assert.match(c.html, /BuyMe: acquired by BigCo for \$300M/);
  assert.match(c.html, /ListCo: IPO \(NASDAQ: LST\)/);
  assert.match(c.html, /Hirer: 1 → 5 open jobs \(\+4\)/);
  assert.match(c.html, /Inferred, not purchase intent/);
  assert.match(c.html, /href="https:\/\/atlas\.example\/signals"/);
  assert.match(c.html, /Acme &lt;b&gt;&amp;&lt;\/b&gt;/, "names are escaped");
  assert.ok(!/<b>&<\/b>/.test(c.html) && !/javascript:|evil\.example/.test(c.html + c.text));
  assert.ok(!/docs\.google\.com\/presentation/.test(c.html + c.text), "the Slides report stays the owner's");
  assert.match(c.text, /GTM SIGNALS: COMPANIES THAT ENTERED TIER 1–2 \(Inferred, not purchase intent\)/);
  const footer = c.html.slice(c.html.lastIndexOf('<div style="font-size:11px'));
  assert.deepEqual([...footer.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map((m) => m[1]), ["Unsubscribe"], "the footer holds only the Unsubscribe link");
  assert.ok(!/confirmed|You get this email/.test(c.html + c.text));
  const mine = G.personalize(c, FORM.replace("{token}", TOKEN));
  assert.ok(!/\{\{unsubscribe_url\}\}/.test(mine.html + mine.text));
  assert.ok(mine.text.includes(TOKEN) && mine.html.includes(TOKEN));

  // The GTM section takes the weekly report's inferred list as it is.
  const cur = release("B-2", [round]);
  const base = P.parseSnapshot(P.snapshotCells(P.snapshot(release("B-1"), "2026-12-14")));
  base.companies[7][3].gtm_cloud_infrastructure[1] = 3;
  const d = P.weeklyReportData(cur, base, { reportDate: "2026-12-21", atlasBase: "https://atlas.example" });
  assert.ok(d.inferred.some((g) => g.items.length), "the fixture has a company entering Tier 1–2");
  const real = G.digestContent(G.parseWeekly(WEEKLY), d.inferred, OPTS);
  const first = d.inferred.find((g) => g.items.length);
  assert.ok(real.html.includes(G.esc(first.items[0].company.name + ": " + first.label)));

  // Logos, one-sentence summaries, no internal notes.
  assert.match(c.html, /<img src="https:\/\/acme\.example\/logo\.png"/, "the company's logo");
  assert.ok(!/logo\.svg/.test(c.html), "an SVG logo is not used (most email clients can't show it)");
  assert.match(c.html, />NE<\/div>/, "no usable logo: the initials badge");
  assert.match(c.html, /Cloud security for banks\./);
  assert.match(c.html, /Retail AI for grocers\./, "the Atlas one-sentence summary");
  assert.match(c.text, /\n  Cloud security for banks\./);
  assert.ok(!/applicant tracking system|Observed|release|scoring rules/i.test(c.html + c.text), "no internal notes");

  const noGtm = G.digestContent(G.parseWeekly({ ...WEEKLY, hiring: [], new_companies: [] }), null, OPTS);
  assert.ok(!/GTM signals|New on the Atlas|Biggest growth/.test(noGtm.html), "empty sections are left out");
});

test("welcome email: its only link is Unsubscribe", () => {
  const url = "https://docs.google.com/forms/d/e/x/viewform?usp=pp_url&entry.1=" + TOKEN + "&entry.2=Unsubscribe";
  const w = G.welcomeEmail(url);
  assert.deepEqual([...w.html.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((m) => m[2]), ["Unsubscribe"], "one link");
  assert.match(w.text, /Unsubscribe: https:\/\/docs\.google\.com/);
  assert.equal((w.text.match(/https?:\/\//g) || []).length, 1, "no other link in the text version");
  assert.equal(typeof G.confirmEmail, "undefined", "no confirmation email any more");
});

test("tokens: formatted from a hex HMAC", () => {
  const hex = "3F2B8C1E9A4D4C7E8B215D6E7F8A9B0C11223344";
  assert.equal(G.formatToken(hex), TOKEN);
  assert.ok(G.isToken(G.formatToken(hex)));
  assert.equal(G.formatToken("abc"), null);
});

test("digest: this week's company events, grouped by type, each with its source; none from an older Atlas", () => {
  const co = (n) => ({ name: "Co " + n, slug: "c" + n, path: "/companies/c" + n, tagline: "", logo_url: null });
  const w = G.parseWeekly({ ...WEEKLY, company_events: [
    { company: co(1), event_type: "hiring_plan", event_date: "2026-12-15", text: "Plans to hire 200 employees", verified_by: "source", source_url: "https://news.example/h" },
    { company: co(2), event_type: "executive_appointment", event_date: "2026-12-16", text: "Appointed Dana Levi as CTO", verified_by: "review", source_url: "https://news.example/a" },
  ] });
  const c = G.digestContent(w, null, OPTS);
  assert.ok(c.html.indexOf(G.esc("This week's company events")) > c.html.indexOf("Exits"));
  assert.ok(c.html.indexOf("Co 2: Appointed Dana Levi as CTO") < c.html.indexOf("Co 1: Plans to hire 200 employees"), "type order");
  assert.match(c.html, /Executive appointments · approved in review/);
  assert.match(c.html, /href="https:\/\/news\.example\/h"/);
  assert.deepEqual(G.parseWeekly(WEEKLY).company_events, [], "field absent: no events");
  assert.ok(!/company events/.test(G.digestContent(G.parseWeekly(WEEKLY), null, OPTS).html), "no events: no section");
});
