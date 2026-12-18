/**
 * The Atlas update, run by GitHub Actions (.github/workflows/nightly.yml) against the Turso database, in two modes:
 *   quick (07:00, 13:00, 19:00 Israel time): news feeds, deals from news, new companies, second-source check;
 *   full  (03:00): origin checks, websites, logos, funding history, career boards, jobs, data quality.
 * Locally:  npm run nightly -- quick | full   (default full; uses data/il-finder.db, or DATABASE_PATH,
 * unless TURSO_DATABASE_URL is set)
 */
try {
  (process as unknown as { loadEnvFile: (p: string) => void }).loadEnvFile(".env.local");
} catch {
  // in GitHub Actions the settings come from repository secrets
}

type StepRecord = { id: string; name: string; ok: boolean; seconds: number };
const steps: StepRecord[] = [];
const results: Record<string, unknown> = {};

// The run never outlives the workflow's timeout: NIGHTLY_DEADLINE_MIN (set by nightly.yml a little below the job's
// timeout-minutes) is the time after which no step starts, and every step is cut at the deadline, so the run's
// record (GET /api/health) is always written. A cut step is a failed step; the next run picks up its work.
const START = Date.now();
const RUN_STARTED_AT = new Date(START).toISOString();
const DEADLINE = process.env.NIGHTLY_DEADLINE_MIN ? START + Number(process.env.NIGHTLY_DEADLINE_MIN) * 60_000 : null;
const RECORD_RESERVE_MS = 30_000;

class StepTimeout extends Error {}

/**
 * Runs one step; a failing step never stops the others. A step fails when it throws, returns status "error",
 * or runs past its time (maxSeconds, and the run's deadline).
 */
async function step(id: string, name: string, fn: () => Promise<unknown>, maxSeconds?: number) {
  const t = Date.now();
  let ok = true;
  const left = DEADLINE ? DEADLINE - RECORD_RESERVE_MS - t : Infinity;
  const allowed = Math.min(maxSeconds ? maxSeconds * 1000 : Infinity, left);
  if (allowed <= 0) {
    console.log(`::warning::Nightly step skipped (no time left): ${name}`);
    results[id] = { status: "timeout" };
    steps.push({ id, name, ok: false, seconds: 0 });
    return;
  }
  let timer: NodeJS.Timeout | undefined;
  try {
    const work = fn();
    work.catch(() => {}); // a step cut at its time may still fail later: never an unhandled rejection
    const r = await (Number.isFinite(allowed)
      ? Promise.race([work, new Promise((_, reject) => { timer = setTimeout(() => reject(new StepTimeout(`stopped after ${Math.round(allowed / 1000)}s`)), allowed); })])
      : work);
    results[id] = r;
    ok = !(r && typeof r === "object" && (r as { status?: string }).status === "error");
    console.log(`${ok ? "✓" : "✗"} ${name} (${Math.round((Date.now() - t) / 1000)}s)`, r && typeof r === "object" ? JSON.stringify(r).slice(0, 200) : "");
  } catch (e) {
    ok = false;
    if (e instanceof StepTimeout) results[id] = { status: "timeout" };
    console.log(`✗ ${name}: ${(e as Error).message}`);
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!ok) console.log(`::warning::Nightly step failed: ${name}`);
  steps.push({ id, name, ok, seconds: Math.round((Date.now() - t) / 1000) });
}

const MODE = process.argv[2] === "quick" || process.env.NIGHTLY_MODE === "quick" ? "quick" : "full";

/** The run's record: never skipped for time. */
async function recordStep(id: string, name: string, fn: () => Promise<unknown>) {
  const t = Date.now();
  try {
    results[id] = await fn();
    steps.push({ id, name, ok: true, seconds: Math.round((Date.now() - t) / 1000) });
  } catch (e) {
    console.log(`✗ ${name}: ${(e as Error).message}`);
  }
}

(async () => {
  const { syncNewsFeeds } = await import("../src/lib/news-sync");
  const { extractPendingSignals } = await import("../src/lib/news-extract");
  const { enrichPending, applyWebsiteOverrides, retryWebsites } = await import("../src/lib/enrich");
  const { backfillLogos } = await import("../src/lib/logo");
  const { verifyPendingRounds } = await import("../src/lib/round-verify");
  const { historyPending } = await import("../src/lib/funding-history");
  const { syncAllCompanyJobs } = await import("../src/lib/ats-sync");
  const { discoverIsraeliBoards } = await import("../src/lib/discovery");
  const { isRemote } = await import("../src/db");
  console.log(`Database: ${isRemote ? "Turso" : "local file"}`);

  console.log(`Mode: ${MODE}`);
  if (MODE === "quick") {
    await step("news", "news feeds", () => syncNewsFeeds(), 180);
    await step("extraction", "deals and company events from news", () => extractPendingSignals(), 180);
    // The rounds this run added: their own publisher article, read now for investors (not waiting for the full run).
    await step("primary", "investors from the new rounds' own articles (at most 10)", async () => {
      const { readNewRoundSources } = await import("../src/lib/source-resolve");
      return readNewRoundSources(RUN_STARTED_AT, { deadline: Date.now() + 75_000 });
    }, 90);
    await step("enrich", "new companies: websites, logos, career boards", () => enrichPending(10), 120);
    // No 90 s pauses here: when Google News throttles, the rest waits for the next run.
    const verifyEnd = Math.min(Date.now() + 150_000, DEADLINE ? DEADLINE - RECORD_RESERVE_MS - 20_000 : Infinity);
    await step("verify", "second-source check and investors (10 rounds)", () => verifyPendingRounds(10, () => {}, { pauses: false, deadline: verifyEnd }), 170);
  } else {
    await step("origin", "origin checks of new companies", async () => {
      const { verifyNewCompanyOrigins } = await import("../src/lib/origin-verify");
      return verifyNewCompanyOrigins();
    });
    await step("events", "verification of company events (publisher pages, no Gemini; 14-day expiry)", async () => {
      const { verifyPendingEvents } = await import("../src/lib/company-events");
      return verifyPendingEvents();
    }, 300);
    // Google News links → the publisher's article, and publisher articles of rounds without investors → investors
    // (no Gemini to resolve; one model call per article for investors, no grounding).
    await step("sources", "round sources: Google News links, publisher articles and Undisclosed round types (40 rounds, largest without investors first)", async () => {
      const { resolveRoundSources } = await import("../src/lib/source-resolve");
      return resolveRoundSources(40, { deadline: Date.now() + 330_000 });
    }, 360);
    await step("overrides", "website corrections", () => applyWebsiteOverrides());
    await step("logos", "missing logos", () => backfillLogos());
    await step("websites", "unverified websites", () => retryWebsites(15));
    await step("history", "funding history of new companies (at most 3)", () => historyPending(3));
    await step("boards", "career boards discovery", () => discoverIsraeliBoards());
    await step("jobs", "jobs", () => syncAllCompanyJobs());
    // Read-only. Reports failing checks as warnings in the Actions log and one sync_logs row; never fails the run.
    await step("quality", "data quality checks", async () => {
      const { runDataQualityChecks } = await import("../src/lib/data-quality");
      const { db } = await import("../src/db");
      const { syncLogs } = await import("../src/db/schema");
      const checks = await runDataQualityChecks();
      const failing = checks.filter((c) => c.kind === "hard" && c.value > 0);
      for (const c of failing) console.log(`::warning::Data quality: ${c.label}: ${c.value}${c.examples.length ? ` (e.g. ${c.examples.join("; ")})` : ""}`);
      await db.insert(syncLogs).values({
        syncType: "data_quality",
        status: failing.length ? "partial" : "success",
        itemsProcessed: checks.length,
        message: failing.length ? `${failing.length} failing: ${failing.map((c) => `${c.id}=${c.value}`).join(", ")}` : `All ${checks.length} checks pass.`,
        createdAt: new Date().toISOString(),
      });
      return { failing: failing.map((c) => c.id) };
    });
  }
  // One row per run for GET /api/health and the morning check: every step's outcome and the news counts.
  // Runs after the deadline too (it is the reason for the reserve).
  await recordStep("record", "record the run", async () => {
    const { db } = await import("../src/db");
    const { syncLogs } = await import("../src/db/schema");
    const { nightlyRecord } = await import("../src/lib/health");
    const record = nightlyRecord(steps, results);
    await db.insert(syncLogs).values({
      syncType: `nightly_${MODE}`,
      status: record.failed.length ? "partial" : "success",
      itemsProcessed: steps.filter((x) => x.ok).length,
      message: JSON.stringify(record),
      createdAt: new Date().toISOString(),
    });
    return { failed: record.failed };
  });
  process.exit(0);
})();
