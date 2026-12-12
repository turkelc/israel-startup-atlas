/**
 * The nightly update, run by GitHub Actions (.github/workflows/nightly.yml) against the Turso database:
 * new deals from the news, new companies, second-source checks, websites, logos, funding history, jobs.
 * Locally:  npm run nightly   (uses data/il-finder.db unless TURSO_DATABASE_URL is set)
 */
try {
  (process as unknown as { loadEnvFile: (p: string) => void }).loadEnvFile(".env.local");
} catch {
  // in GitHub Actions the settings come from repository secrets
}

async function step(name: string, fn: () => Promise<unknown>) {
  const t = Date.now();
  try {
    const r = await fn();
    console.log(`✓ ${name} (${Math.round((Date.now() - t) / 1000)}s)`, r && typeof r === "object" ? JSON.stringify(r).slice(0, 200) : "");
  } catch (e) {
    console.log(`✗ ${name}: ${(e as Error).message}`); // one failing step never stops the others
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

  await step("news feeds", () => syncNewsFeeds());
  await step("deals from news", () => extractPendingSignals());
  await step("new companies: websites, logos, career boards", () => enrichPending(30));
  await step("second-source check and investors (40 rounds)", () => verifyPendingRounds(40, () => {}));
  await step("website corrections", () => applyWebsiteOverrides());
  await step("missing logos", () => backfillLogos());
  await step("unverified websites", () => retryWebsites(15));
  await step("funding history of new companies", () => historyPending(10));
  await step("career boards discovery", () => discoverIsraeliBoards());
  await step("jobs", () => syncAllCompanyJobs());
  process.exit(0);
})();
