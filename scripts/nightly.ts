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

/** Runs one step; a failing step never stops the others. A step fails when it throws or returns status "error". */
async function step(id: string, name: string, fn: () => Promise<unknown>) {
  const t = Date.now();
  let ok = true;
  try {
    const r = await fn();
    results[id] = r;
    ok = !(r && typeof r === "object" && (r as { status?: string }).status === "error");
    console.log(`${ok ? "✓" : "✗"} ${name} (${Math.round((Date.now() - t) / 1000)}s)`, r && typeof r === "object" ? JSON.stringify(r).slice(0, 200) : "");
  } catch (e) {
    ok = false;
    console.log(`✗ ${name}: ${(e as Error).message}`);
  }
  if (!ok) console.log(`::warning::Nightly step failed: ${name}`);
  steps.push({ id, name, ok, seconds: Math.round((Date.now() - t) / 1000) });
}

const MODE = process.argv[2] === "quick" || process.env.NIGHTLY_MODE === "quick" ? "quick" : "full";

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
    await step("news", "news feeds", () => syncNewsFeeds());
    await step("extraction", "deals from news", () => extractPendingSignals());
    await step("enrich", "new companies: websites, logos, career boards", () => enrichPending(10));
    await step("verify", "second-source check and investors (15 rounds)", () => verifyPendingRounds(15, () => {}));
  } else {
    await step("origin", "origin checks of new companies", async () => {
      const { verifyNewCompanyOrigins } = await import("../src/lib/origin-verify");
      return verifyNewCompanyOrigins();
    });
    await step("overrides", "website corrections", () => applyWebsiteOverrides());
    await step("logos", "missing logos", () => backfillLogos());
    await step("websites", "unverified websites", () => retryWebsites(15));
    await step("history", "funding history of new companies", () => historyPending(10));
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
  await step("record", "record the run", async () => {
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
