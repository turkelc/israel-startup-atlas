/**
 * The Gemini spending guard and client, with a mocked fetch (no real Gemini call, no key, no Turso) on a temporary
 * SQLite file: hard daily and monthly counters, skips instead of errors, timeouts, HTTP 402/429 logged with status
 * and a key-free summary, and the second-source check spending grounding only on a new round with an amount.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gemini-budget-test-")), "test.db");
const FAKE_KEY = "AIzaFAKE_TEST_KEY_0000000000000000000";
process.env.GEMINI_API_KEY = FAKE_KEY;

type Reply = { status?: number; body?: unknown; hang?: boolean };
const calls: { url: string; init: RequestInit }[] = [];
let replies: Reply[] = [];
const realFetch = globalThis.fetch;

/** Everything is mocked: Gemini as set per test, Google News with an empty feed, any other page 404. No network. */
globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const url = String(input);
  if (url.includes("news.google.com/rss")) return new Response("<rss><channel></channel></rss>", { status: 200 }); // nothing found
  if (!url.includes("generativelanguage.googleapis.com")) return new Response("not found", { status: 404 });
  calls.push({ url, init });
  const r = replies.shift() ?? { body: answer("{}") };
  if (r.hang) {
    // AbortSignal.timeout's timer does not keep Node alive: a ref'd timer does, until the abort arrives.
    return new Promise((_, reject) => {
      const keepAlive = setTimeout(() => {}, 10_000);
      init.signal?.addEventListener("abort", () => {
        clearTimeout(keepAlive);
        reject(Object.assign(new Error("aborted"), { name: "TimeoutError" }));
      });
    });
  }
  return new Response(typeof r.body === "string" ? r.body : JSON.stringify(r.body), { status: r.status ?? 200 });
}) as typeof fetch;

function answer(text: string, usage = { promptTokenCount: 1000, candidatesTokenCount: 200, thoughtsTokenCount: 50 }, queries?: string[]) {
  return {
    candidates: [{ content: { parts: [{ text }] }, ...(queries ? { groundingMetadata: { webSearchQueries: queries } } : {}) }],
    usageMetadata: usage,
  };
}

beforeEach(async () => {
  const { sqlite } = await import("@/db");
  sqlite.exec("DELETE FROM meta WHERE key LIKE 'gemini:%'; DELETE FROM sync_logs WHERE sync_type = 'gemini_error';");
  const B = await import("./gemini-budget");
  B.resetForTests();
  calls.length = 0;
  replies = [];
  for (const k of Object.keys(process.env)) if (k.startsWith("GEMINI_") && k !== "GEMINI_API_KEY") delete process.env[k];
});

test("the key goes in a header, never in the URL; tokens and search queries are counted", async () => {
  const G = await import("./gemini");
  const B = await import("./gemini-budget");
  replies = [{ body: answer('{"a":1}') }, { body: answer('{"sources":[]}', undefined, ["q1", "q2", "q3"]) }];
  assert.deepEqual(await G.geminiJson("p", { type: "OBJECT" }, { step: "test" }), { a: 1 });
  assert.deepEqual(await G.geminiSearchJson("p", "round_verify"), { sources: [] });
  assert.ok(calls.every((c) => !c.url.includes(FAKE_KEY) && !c.url.includes("key=")), "no key in the URL");
  assert.equal((calls[0].init.headers as Record<string, string>)["x-goog-api-key"], FAKE_KEY);
  const u = await B.monthUsage();
  assert.deepEqual([u.calls, u.in_tokens, u.out_tokens, u.grounded, u.queries], [2, 2000, 500, 1, 3], "thinking counts as output; 3 billed queries");
  assert.equal(u.cost_usd, Math.round((2000 * 0.3 / 1e6 + 500 * 2.5 / 1e6 + 3 * 0.014) * 1000) / 1000);
});

test("hard daily caps: per step and per day; a reached cap is a skip, not an HTTP call", async () => {
  const G = await import("./gemini");
  replies = Array.from({ length: 20 }, () => ({ body: answer("{}", undefined, ["q"]) }));
  for (let i = 0; i < 5; i++) await G.geminiSearchJson("p", "round_verify");
  await assert.rejects(G.geminiSearchJson("p", "round_verify"), (e: unknown) => e instanceof G.GeminiQuotaError && e.status === "budget" && /round_verify: 5 grounded/.test(e.message));
  assert.equal(calls.length, 5, "the sixth search was never sent");
  await assert.rejects(G.geminiSearchJson("p", "discovery"), /grounding is off for discovery/);
  for (let i = 0; i < 3; i++) await G.geminiSearchJson("p", "funding_history");
  await assert.rejects(G.geminiSearchJson("p", "funding_history"), /funding_history: 3 grounded/);
  process.env.GEMINI_GROUNDED_PER_DAY = "9";
  await G.geminiSearchJson("p", "origin");
  await assert.rejects(G.geminiSearchJson("p", "origin"), /9 grounded searches a day/);
});

test("monthly limits: search queries and the USD budget (news extraction may use the last quarter)", async () => {
  const G = await import("./gemini");
  const { sqlite } = await import("@/db");
  const m = new Date().toISOString().slice(0, 7);
  sqlite.prepare("INSERT INTO meta (key, value) VALUES (?, '150')").run(`gemini:${m}:queries`);
  await assert.rejects(G.geminiSearchJson("p", "origin"), /150 grounded search queries this month/);
  sqlite.prepare("DELETE FROM meta WHERE key = ?").run(`gemini:${m}:queries`);
  // $3.20 of $4.00 spent in output tokens: 80%, above the 75% for ordinary steps, below 100% for extraction.
  sqlite.prepare("INSERT INTO meta (key, value) VALUES (?, '1280000')").run(`gemini:${m}:out_tokens`);
  await assert.rejects(G.geminiJson("p", {}, { step: "round_verify" }), /monthly Gemini budget reached .*75% for this step/);
  replies = [{ body: answer("[]") }];
  assert.deepEqual(await G.geminiJson("p", {}, { step: "extraction", essential: true }), []);
  sqlite.prepare("UPDATE meta SET value = '1700000' WHERE key = ?").run(`gemini:${m}:out_tokens`);
  await assert.rejects(G.geminiJson("p", {}, { step: "extraction", essential: true }), /monthly Gemini budget reached/);
  const H = await (await import("./gemini-budget")).geminiHealth();
  assert.equal(H!.budget_reached, true);
  assert.ok(H!.month.skipped >= 3);
});

test("HTTP 402: logged with status and a key-free summary, and no further call in this run", async () => {
  const G = await import("./gemini");
  const B = await import("./gemini-budget");
  const { sqlite } = await import("@/db");
  replies = [{ status: 402, body: { error: { code: 402, status: "PAYMENT_REQUIRED", message: `Your prepaid credits are depleted. key=${FAKE_KEY}` } } }];
  await assert.rejects(G.geminiJson("p", {}, { step: "extraction", essential: true }), (e: unknown) => e instanceof G.GeminiQuotaError && e.status === "402");
  await assert.rejects(G.geminiJson("p", {}, { step: "extraction", essential: true }), /credits are used up/);
  assert.equal(calls.length, 1, "after a 402 nothing else is sent");
  const h = await B.geminiHealth();
  assert.equal(h!.today.errors["402"], 1);
  assert.equal(h!.last_error!.status, "402");
  assert.equal(h!.last_error!.step, "extraction");
  assert.match(h!.last_error!.summary, /PAYMENT_REQUIRED Your prepaid credits are depleted/);
  const log = sqlite.prepare("SELECT message FROM sync_logs WHERE sync_type = 'gemini_error'").all() as { message: string }[];
  assert.equal(log.length, 1);
  assert.match(log[0].message, /^Gemini HTTP 402 \(extraction\)/);
  const all = JSON.stringify({ h, log });
  assert.ok(!all.includes(FAKE_KEY) && !all.includes("AIza"), "the key never reaches the log or /api/health");
});

test("HTTP 429 on a grounded call pauses grounding for this run", async () => {
  const G = await import("./gemini");
  const B = await import("./gemini-budget");
  replies = [{ status: 429, body: { error: { status: "RESOURCE_EXHAUSTED", message: "Quota exceeded" } } }];
  await assert.rejects(G.geminiSearchJson("p", "origin"), (e: unknown) => e instanceof G.GeminiQuotaError && e.status === "429");
  assert.equal(G.searchAvailable(), false, "grounding paused after a 429");
  const h = await B.geminiHealth();
  assert.equal(h!.today.errors["429"], 1);
});

test("a Gemini call that never answers is cut by its timeout and logged as 'timeout'", async () => {
  const G = await import("./gemini");
  const B = await import("./gemini-budget");
  replies = [{ hang: true }];
  const t = Date.now();
  // geminiJson uses MODEL_TIMEOUT_MS; the test shortens it through the call's own signal by aborting quickly.
  const realTimeout = AbortSignal.timeout;
  AbortSignal.timeout = ((ms: number) => realTimeout.call(AbortSignal, Math.min(ms, 50))) as typeof AbortSignal.timeout;
  try {
    await assert.rejects(G.geminiJson("p", {}, { step: "round_verify" }), /Gemini timeout/);
  } finally {
    AbortSignal.timeout = realTimeout;
  }
  assert.ok(Date.now() - t < 2000);
  assert.equal((await B.geminiHealth())!.today.errors.timeout, 1);
});

test("the morning mail: 402 and 429 under their own headings, with this month's spend", async () => {
  const { createRequire } = await import("node:module");
  const A = createRequire(import.meta.url)("../../sheets/src/core/health.js");
  const now = Date.parse("2026-12-16T07:00:00Z");
  const health = {
    schema_version: 1,
    runs: { quick: { last_run_at: "2026-12-16T05:00:00Z", last_success_at: "2026-12-16T05:00:00Z", failed_steps: [] }, full: { last_run_at: "2026-12-16T01:00:00Z", last_success_at: "2026-12-16T01:00:00Z", failed_steps: [] } },
    hidden_review: { pending_count: 0 },
    gemini: {
      today: { date: "2026-12-16", grounded: 2, by_step: {}, errors: { "402": 3 } },
      month: { cost_usd: 1.2, cost_nis: 4.3, queries: 40, skipped: 7 },
      limits: { monthly_usd: 4, grounded_per_day: 10, grounded_queries_per_month: 150 },
      budget_reached: false,
      last_error: { at: "2026-12-15T17:05:00Z", status: "429", step: "round_verify", summary: "RESOURCE_EXHAUSTED Quota exceeded" },
    },
  };
  const ctx = { handlers: ["dispatchFull", "dispatchQuick", "dispatchQuick", "dispatchQuick", "morningHealthCheck", "dailyRefresh", "weeklyReportTrigger"], tokenSet: true };
  const problems = A.problems(health, now, ctx);
  assert.equal(problems.length, 2);
  assert.ok(A.shouldMail(problems, []));
  const mail = A.mailText(problems, health, [], now);
  assert.equal(mail.subject, "Atlas health: Gemini credits used up (HTTP 402); Gemini quota (HTTP 429)");
  assert.match(mail.body, /^GEMINI CREDITS USED UP \(HTTP 402\)\nGemini answered HTTP 402/);
  assert.match(mail.body, /\nGEMINI QUOTA \(HTTP 429\)\n.*Last: 2026-12-15T17:05:00Z in round_verify: RESOURCE_EXHAUSTED Quota exceeded/);
  assert.ok(!/Something needs a look/.test(mail.body), "the Gemini alerts are not repeated in the general list");
  assert.match(mail.body, /Gemini this month: \$1\.2 \(about 4\.3 NIS\) of \$4; grounded searches today 2 of 10/);
  const old = { ...health, gemini: { ...health.gemini, today: { ...health.gemini.today, errors: {} }, last_error: { ...health.gemini.last_error, at: "2026-12-14T01:00:00Z" } } };
  assert.deepEqual(A.problems(old, now, ctx), [], "an old 429 and no error today: nothing to report");
});

test("second-source check: grounding-free sources first; grounding only for a round added in the last 7 days with an amount", async () => {
  const R = await import("./round-verify");
  const now = new Date("2026-12-16T12:00:00Z");
  assert.equal(R.groundingEligible({ createdAt: "2026-12-12T08:00:00Z", amountUsd: 10e6 }, now), true);
  assert.equal(R.groundingEligible({ createdAt: "2026-12-01T08:00:00Z", amountUsd: 10e6 }, now), false, "older than 7 days");
  assert.equal(R.groundingEligible({ createdAt: "2026-12-15T08:00:00Z", amountUsd: null }, now), false, "no amount");
  assert.equal(R.groundingEligible({ createdAt: null, amountUsd: 10e6 }, now), false);

  const { sqlite } = await import("@/db");
  sqlite.exec(`
    INSERT INTO companies (id, slug, name, tagline, description, website, domain, sector, hq_city, updated_at)
    VALUES (1, 'acme', 'Acme', 'Cloud security', 'd', '', 'acme.com', 'Cybersecurity', 'Tel Aviv', '2026-12-10');
    INSERT INTO funding_rounds (id, company_id, round_type, announced_date, amount_usd, source_url, created_at)
    VALUES (10, 1, 'Seed', '2026-12-10', 12000000, 'https://www.calcalistech.com/a', '2026-12-10T08:00:00Z');
    INSERT INTO news_signals (title, url, source, published_at, summary, fetched_at, signal_type)
    VALUES ('Acme raises $12 million seed round led by Fund Z', 'https://www.globes.co.il/acme', 'Globes', '2026-12-10T09:00:00Z', NULL, '2026-12-10T09:00:00Z', 'Funding'),
           ('Unrelated news', 'https://x.example/1', 'X', '2026-12-10T09:00:00Z', NULL, '2026-12-10T09:00:00Z', 'Ecosystem');
  `);
  const found = await R.atlasNewsArticles("Acme", "2026-12-10", "https://www.calcalistech.com/a");
  assert.deepEqual(found.map((f) => f.url), ["https://www.globes.co.il/acme"], "another outlet's headline already in the Atlas");

  // The Atlas headline matches, so no grounded search is made (Google News and the company site answer 404 here).
  replies = [{ body: answer('{"about_this_round":true,"lead_investors":["Fund Z"],"investors":[]}') }];
  const r = await R.verifyRound(10);
  assert.equal(r!.status, "2 sources");
  assert.ok(calls.every((c) => !String(c.init.body).includes("google_search")), "no grounding when a free source matches");
  const link = sqlite.prepare("SELECT i.name FROM round_investors ri JOIN investors i ON i.id = ri.investor_id WHERE ri.round_id = 10").get() as { name: string };
  assert.equal(link.name, "Fund Z");
});

test("the scheduled second-source run never sleeps 90 s and stops at its deadline", async () => {
  const R = await import("./round-verify");
  const { sqlite } = await import("@/db");
  sqlite.exec("INSERT INTO funding_rounds (id, company_id, round_type, announced_date, amount_usd, source_url, created_at) VALUES (11, 1, 'Series A', '2026-12-11', 30000000, 'https://news.example/11', '2026-12-11T08:00:00Z')");
  const t = Date.now();
  const res = await R.verifyPendingRounds(10, () => {}, { pauses: false, deadline: Date.now() - 1 });
  assert.equal(res.stopped, "time limit");
  assert.ok(Date.now() - t < 2000);
});

test.after(() => {
  globalThis.fetch = realFetch;
});
