/**
 * The Growth Signals importer end to end on a temporary SQLite file (never data/il-finder.db, never Turso):
 * source export → core scoring → release rows (as the sheet writes them) → validation → atomic import.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "signals-import-test-")), "test.db");

/* eslint-disable @typescript-eslint/no-explicit-any */
const req = createRequire(import.meta.url);
const Scoring: any = req("../../sheets/src/core/scoring.js");
const Defaults: any = req("../../sheets/src/core/defaults.js");
const Events: any = req("../../sheets/src/core/events.js");
const Briefs: any = req("../../sheets/src/core/briefs.js");
const Release: any = req("../../sheets/src/core/release.js");
const sha = (s: string) => crypto.createHash("sha256").update(s, "utf8").digest("hex");
const NOW = new Date("2026-12-20T00:00:00Z");

test("the Turso migration file matches the local DDL", async () => {
  const { SIGNALS_DDL } = await import("@/db/signals-ddl");
  const file = fs.readFileSync("data/migrations/2026-12-14-growth-signals/migrate.sql", "utf8");
  const strip = (s: string) => s.split("\n").filter((l) => !l.startsWith("--")).join("\n").replace(/\s+/g, " ").trim();
  assert.equal(strip(file), strip(SIGNALS_DDL));
  const { SIGNAL_INPUTS_DDL } = await import("@/db/signals-ddl");
  const inputsFile = fs.readFileSync("data/migrations/2026-12-14-signal-inputs/migrate.sql", "utf8");
  assert.equal(strip(inputsFile), strip(SIGNAL_INPUTS_DDL));
});

/** What publishRelease in Apps Script writes: manifest and rows as plain text cells. */
function buildRelease(src: any, opts: { batchId?: string; brief?: boolean; mutate?: (rows: any[]) => void; approved?: Record<number, boolean> } = {}) {
  const rules = Defaults.rules();
  const batch = Scoring.scoreBatch(src, rules, { asOf: src.generated_at, approvedEvents: opts.approved });
  const events = Events.buildEvents(src, batch);
  const briefs: any[] = [];
  if (opts.brief) {
    const c = batch.companies.find((x: any) => x.slug === "acme");
    const facts = Briefs.buildFacts(c, batch, rules.labels);
    const jobsFact = facts.find((f: any) => f.text.startsWith("Open jobs on"));
    briefs.push({
      company_id: c.company_id, facts, facts_hash: sha(Briefs.factsKey(facts, rules.version)), prompt_version: Briefs.PROMPT_VERSION,
      model: "test-model", generated_at: "2026-12-20T00:00:00Z",
      brief: { company_id: c.company_id, what_it_does: "Cloud security.", observed_facts: [{ text: "Has open engineering jobs.", fact_ids: [jobsFact.id] }],
        inferred_relevance: [], limitations: ["No headcount data."] },
    });
  }
  const rows = Release.buildRows(batch, events, briefs);
  opts.mutate?.(rows);
  const manifest = Release.manifest({
    format_version: 1, batch_id: opts.batchId ?? "B-1-v1", rules_version: rules.version, prompt_version: Briefs.PROMPT_VERSION,
    processed_at: NOW.toISOString(), batch_date: batch.batch_date, jobs_as_of: batch.jobs_as_of, source_data_as_of: "",
    source_hash: src.hash, population_size: batch.population_size, approval_status: "approved", approved_at: NOW.toISOString(),
    validation_status: "passed", record_count: rows.length, checksum: sha(Release.releaseText(rows)), rules_json: JSON.stringify(rules),
  });
  // The Sheets API returns text cells and drops trailing empty cells.
  return {
    manifest: manifest.map((m: any) => (m[1] === "" ? [m[0]] : [m[0], String(m[1])])),
    rows: rows.map((r: any) => [r[0], r[1], String(r[2]), r[3]]),
  };
}

test("import: a valid release is checked and written atomically; tampering is rejected", async () => {
  const { sqlite } = await import("@/db");
  const { buildSignalsSource } = await import("./signals-source");
  const I = await import("./signals-import");
  assert.equal(sqlite.name, process.env.DATABASE_PATH);
  sqlite.exec(`
    INSERT INTO companies (id, slug, name, tagline, description, website, domain, sector, hq_city, last_round_type, last_round_date, updated_at, hidden_reason)
    VALUES (1, 'acme', 'Acme', 'Cloud security', 'd', 'https://acme.com', 'acme.com', 'Cybersecurity', 'Tel Aviv', 'Series B', '2026-10', '2026-12-13', NULL),
           (2, 'quiet', 'Quiet', 't', 'd', 'https://quiet.com', 'quiet.com', 'FinTech', 'Haifa', NULL, NULL, '2026-12-13', NULL);
    INSERT INTO funding_rounds (id, company_id, round_type, announced_date, amount_usd, source_url, verify_status, created_at)
    VALUES (10, 1, 'Series B', '2026-10', 40000000, 'https://news/a', '2 sources', '2026-11-01T00:00:00Z');
    INSERT INTO job_postings (company_id, external_id, title, location, is_israel, ats_provider, apply_url, synced_at, first_seen_at)
    VALUES (1, '101', 'Senior Backend Engineer', 'Tel Aviv, Israel', 1, 'greenhouse', 'https://boards/acme/101', '2026-12-19T01:00:00Z', '2026-12-14T01:00:00Z'),
           (1, '102', 'VP Marketing', 'Tel Aviv, Israel', 1, 'greenhouse', 'https://boards/acme/102', '2026-12-19T01:00:00Z', '2026-12-14T01:00:00Z');
    INSERT INTO job_sync_status (company_id, last_run_id, source, outcome, jobs_found, last_attempt_at, last_success_at)
    VALUES (1, 'r', 'greenhouse', 'ok', 2, '2026-12-19T01:00:00Z', '2026-12-19T01:00:00Z'),
           (2, 'r', 'lever', 'empty', 0, '2026-12-19T01:00:00Z', '2026-12-19T01:00:00Z');
  `);
  const src = await buildSignalsSource(NOW);
  const ctx = await I.importContext(NOW);
  const check = (rel: any, c = ctx) => I.validateRelease(I.parseRelease(rel.manifest, rel.rows), c);
  const rejects = (rel: any, re: RegExp, c = ctx) => {
    const v = check(rel, c);
    assert.equal(v.ok, false, "should be rejected");
    assert.ok(v.errors.some((e) => re.test(e)), v.errors.join(" | "));
  };

  // Tampering after approval: checksum no longer matches.
  const tampered = buildRelease(src, { brief: true });
  tampered.rows[1][3] = tampered.rows[1][3].replace(/"score":[0-9.]+/, '"score":99');
  rejects(tampered, /checksum mismatch/);
  // A wrong score with a matching checksum: recomputation catches it.
  rejects(buildRelease(src, { mutate: (rows) => {
    const i = rows.findIndex((r: any) => r[0] === "score" && r[1] === "growth");
    const d = JSON.parse(rows[i][3]); d.score = 99; rows[i][3] = JSON.stringify(d);
  } }), /recomputed/);
  // A brief whose facts were edited.
  rejects(buildRelease(src, { brief: true, mutate: (rows) => {
    const i = rows.findIndex((r: any) => r[0] === "brief");
    const d = JSON.parse(rows[i][3]); d.facts[0].text = "Company: Someone else"; rows[i][3] = JSON.stringify(d);
  } }), /facts do not match/);
  // Not approved; stale data; hidden company.
  const unapproved = buildRelease(src);
  unapproved.manifest = unapproved.manifest.map((m: any) => (m[0] === "approval_status" ? [m[0], "pending"] : m));
  rejects(unapproved, /approval_status/);
  rejects(buildRelease(src), /older than 3 days/, { ...ctx, now: new Date("2026-12-24T00:00:00Z") });
  rejects(buildRelease(src), /hidden or unknown/, { ...ctx, visibleCompanyIds: new Set([1]) });

  // The valid release.
  const good = buildRelease(src, { brief: true });
  const v = check(good);
  assert.deepEqual(v.errors, []);
  assert.ok(v.ok && v.release);
  assert.match(v.summary, /2 companies, 8 scores/);
  const n = await I.applyRelease(v.release!, NOW.toISOString());
  assert.ok(n >= 6);
  const one = (q: string) => sqlite.prepare(q).get() as any;
  assert.equal(one("SELECT value FROM meta WHERE key = 'signals_live_batch'").value, "B-1-v1");
  assert.equal(one("SELECT COUNT(*) n FROM company_scores WHERE batch_id = 'B-1-v1'").n, 8);
  assert.equal(one("SELECT COUNT(*) n FROM account_briefs").n, 1);
  assert.ok(one("SELECT COUNT(*) n FROM signal_events WHERE event_type = 'executive_role_open'").n === 1);
  const row = one("SELECT rules_version, population_size, batch_date FROM company_scores WHERE company_id = 1 AND score_type = 'growth'");
  assert.deepEqual({ ...row }, { rules_version: "v1", population_size: 2, batch_date: src.generated_at });
  assert.equal(one("SELECT sync_type FROM sync_logs ORDER BY id DESC LIMIT 1").sync_type, "signals_import");

  // Inputs are stored with the batch, and rescoring them in the browser (published weights) gives the stored scores.
  assert.equal(one("SELECT COUNT(*) n FROM signal_inputs WHERE batch_id = 'B-1-v1'").n, 2);
  const Q = await import("./signals-queries");
  const page = await Q.getSignalsPage();
  assert.equal(page.customAvailable, true);
  const stored = await Q.getSignalsInputs("B-1-v1");
  assert.ok(stored && Object.keys(stored.inputs).length === 2);
  assert.equal(await Q.getSignalsInputs("B-0-v1"), null, "only the live batch");
  const C = await import("./signals-custom");
  for (const key of C.SCORE_KEYS) {
    const custom = C.rescore(stored!.inputs, page.rules, { batchDate: page.batch!.batchDate, jobsAsOf: page.batch!.jobsAsOf }, key, C.publishedWeights(page.rules, key));
    for (const r of sqlite.prepare("SELECT company_id, score, tier, coverage, coverage_label, confidence FROM company_scores WHERE batch_id = 'B-1-v1' AND score_type = ?").all(key) as any[]) {
      const got = custom.get(r.company_id)!;
      assert.deepEqual([got.score, got.tier, got.coverage, got.coverageLabel, got.confidence], [r.score, r.tier, r.coverage, r.coverage_label, r.confidence], `${key} ${r.company_id}`);
    }
  }
  // A batch imported before signal_inputs existed (no rows): still shown, custom weights off.
  sqlite.exec("DELETE FROM signal_inputs WHERE batch_id = 'B-1-v1'");
  assert.equal((await Q.getSignalsPage()).customAvailable, false);
  assert.ok((await Q.getSignalsPage()).batch);
  assert.equal(await Q.getSignalsInputs("B-1-v1"), null);

  // Importing the same batch again, or an older one, is refused.
  const after = await I.importContext(NOW);
  rejects(good, /already imported/, after);
  rejects(buildRelease(src, { batchId: "B-0-v1" }), /not newer/, after);

  // A failing statement rolls back everything (atomic).
  const bad = check(buildRelease(src, { batchId: "B-2-v1" }), { ...after, liveBatchDate: null });
  assert.ok(bad.ok && bad.release);
  bad.release!.events.push({ ...bad.release!.events[0] }); // duplicate event id → unique index fails mid-import
  await assert.rejects(I.applyRelease(bad.release!, NOW.toISOString()));
  assert.equal(one("SELECT COUNT(*) n FROM signal_batches WHERE batch_id = 'B-2-v1'").n, 0);
  assert.equal(one("SELECT value FROM meta WHERE key = 'signals_live_batch'").value, "B-1-v1");
});

test("import: a company event approved in the Review Queue becomes verified (review) in the Atlas; unknown events are refused", async () => {
  const { sqlite } = await import("@/db");
  const { buildSignalsSource } = await import("./signals-source");
  const I = await import("./signals-import");
  // Continues the database of the test above (live batch B-1-v1).
  sqlite.exec(`
    INSERT INTO company_events (id, company_id, event_type, dedupe_key, event_date, details, status, review_reason, origin, created_at, updated_at)
    VALUES (500, 1, 'hiring_plan', 'plan', '2026-12-15', '{"headcount":"200 people"}', 'needs_review', 'Not in the headline: headcount', 'news', '2026-12-15T08:00:00Z', '2026-12-15T08:00:00Z'),
           (501, 1, 'product_launch', 'acme shield', '2026-12-16', '{"product":"Acme Shield"}', 'verified', NULL, 'news', '2026-12-16T08:00:00Z', '2026-12-16T08:00:00Z');
    UPDATE company_events SET verified_by = 'source', verified_at = '2026-12-16T08:00:00Z' WHERE id = 501;
    INSERT INTO company_event_sources (event_id, url, title, outlet, published_at, quote, verbatim, found_by, created_at)
    VALUES (500, 'https://news.google.com/rss/articles/h', 'Acme to grow its team', 'Globes', '2026-12-15T08:00:00Z', NULL, 0, 'news', '2026-12-15T08:00:00Z'),
           (501, 'https://www.calcalistech.com/ctechnews/article/s', 'Acme launches Acme Shield', 'CTech', '2026-12-16T08:00:00Z', 'Acme launches Acme Shield', 1, 'news', '2026-12-16T08:00:00Z');
  `);
  const now = new Date("2026-12-21T00:00:00Z");
  const src = await buildSignalsSource(now);
  assert.equal(src.counts.company_events, 2, "verified and needs_review events are exported");
  assert.deepEqual(src.company_events.map((e: any) => [e.id, e.status]), [[500, "needs_review"], [501, "verified"]]);
  const ctx = await I.importContext(now);

  // Without approval: only the verified event is an input.
  const plain = I.validateRelease(I.parseRelease(...Object.values(buildRelease(src, { batchId: "B-3-v1" })) as [any, any]), ctx);
  assert.deepEqual(plain.errors, []);
  assert.deepEqual(plain.release!.approvals, []);
  const acme = plain.release!.companies.find((c: any) => c.company_id === 1)!;
  assert.deepEqual(acme.inputs.events.map((e: any) => e.id), [501]);

  // Approved in the sheet: an input marked "review", and the import verifies it in the Atlas.
  const approved = buildRelease(src, { batchId: "B-3-v1", approved: { 500: true } });
  const v = I.validateRelease(I.parseRelease(approved.manifest, approved.rows), ctx);
  assert.deepEqual(v.errors, []);
  assert.deepEqual(v.release!.approvals, [500]);
  assert.match(v.summary, /1 company events approved in review/);
  const recruit = v.release!.scores.find((s) => s.company_id === 1 && s.score_type === "gtm_recruitment")!;
  assert.ok(recruit.data.contributions.some((c: any) => c.group === "ev_hiring_plan" && c.value > 0 && /approved in review/.test(c.evidence[0].text)));

  // An event the Atlas does not have, or one moved to another company, is refused.
  const forged = buildRelease(src, { batchId: "B-3-v1", approved: { 500: true } });
  const ctxMissing = { ...ctx, companyEvents: new Map([...ctx.companyEvents!].filter(([id]) => id !== 500)) };
  const bad = I.validateRelease(I.parseRelease(forged.manifest, forged.rows), ctxMissing);
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => /event 500 is not in the Atlas/.test(e)), bad.errors.join(" | "));
  const ctxRejected = { ...ctx, companyEvents: new Map([...ctx.companyEvents!].map(([id, r]) => [id, id === 500 ? { ...r, status: "rejected" } : r])) };
  assert.ok(I.validateRelease(I.parseRelease(forged.manifest, forged.rows), ctxRejected).errors.some((e) => /approved in review but rejected/.test(e)));

  await I.applyRelease(v.release!, now.toISOString());
  const row = sqlite.prepare("SELECT status, verified_by, review_batch_id FROM company_events WHERE id = 500").get() as any;
  assert.deepEqual({ ...row }, { status: "verified", verified_by: "review", review_batch_id: "B-3-v1" });
  // The company page shows it, marked as approved in review.
  const E = await import("./company-events");
  const page = await E.recentCompanyEvents(1, now);
  assert.deepEqual(page.map((e) => [e.id, e.verified_by]), [[501, "source"], [500, "review"]]);
  // The next export carries it as verified (review): the next batch scores it the same way without the sheet's list.
  const next = await buildSignalsSource(now);
  const ev = next.company_events.find((e: any) => e.id === 500)!;
  assert.deepEqual([ev.status, ev.verified_by], ["verified", "review"]);
  const signalEvent = sqlite.prepare("SELECT event_type, facts FROM signal_events WHERE batch_id = 'B-3-v1' AND event_id = 'company_event:500'").get() as any;
  assert.equal(signalEvent.event_type, "hiring_plan");
  assert.equal(JSON.parse(signalEvent.facts).verified_by, "review");
});
