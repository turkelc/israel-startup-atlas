/**
 * One command for a full refresh, in the order that makes each step better:
 *   1. Websites  - manual corrections, missing/unverified websites (Google Search + double verification),
 *                  logos, career boards and jobs for companies not yet enriched
 *   2. History   - every earlier funding round per company, each confirmed in its source article
 *   3. Investors - second-source verification of rounds that still have no investors
 *
 * Run with:  npm run refresh                 (all three steps)
 *            npm run refresh -- --portfolios (also re-crawl funds whose portfolio gave little or nothing)
 * Stop `npm run dev` first. Safe to stop with Ctrl+C: every step resumes where it left off.
 */
import { crawlAllPortfolios } from "@/lib/portfolio";
import { enrichPending, countPendingEnrichment, applyWebsiteOverrides, retryWebsites } from "@/lib/enrich";
import { backfillLogos } from "@/lib/logo";
import { historyPending } from "@/lib/funding-history";
import { verifyPendingRounds, resetVerification } from "@/lib/round-verify";
import { searchAvailable, hasGemini } from "@/lib/gemini";

const log = (s: string) => console.log(s);

(async () => {
  try {
    (process as unknown as { loadEnvFile: (p: string) => void }).loadEnvFile(".env.local");
  } catch {
    // optional
  }
  const t = Date.now();
  const mins = () => `${Math.round((Date.now() - t) / 60000)} min`;
  log(`Gemini: ${hasGemini() ? process.env.GEMINI_MODEL : "no key"} · Google Search: ${hasGemini() && searchAvailable() ? "on" : "off"}\n`);

  if (process.argv.includes("--portfolios")) {
    log("Step 0: fund portfolios (funds that found little or nothing last time)");
    const p = await crawlAllPortfolios(log, { onlyFailed: true });
    log(`  -> ${p.linked} portfolio links, ${p.added} new companies\n`);
  }

  log("Step 1/3: websites, logos, career boards");
  const fixed = await applyWebsiteOverrides();
  if (fixed) log(`  applied ${fixed} manual corrections`);
  for (;;) {
    const r = await retryWebsites(20);
    if (r.tried === 0) break;
    log(`  websites: tried ${r.tried}, ${r.improved} verified or replaced`);
  }
  await backfillLogos(1000);
  for (let left = await countPendingEnrichment(); left > 0; ) {
    const r = await enrichPending(30, 6);
    left = await countPendingEnrichment();
    log(`  career boards: ${r.processed} companies (${r.withJobs} with jobs), ${left} left`);
    if (r.processed === 0) break;
  }
  log(`  step 1 done (${mins()})\n`);

  log("Step 2/3: funding history (earlier rounds, each confirmed in its source)");
  for (;;) {
    const r = await historyPending(30, log);
    log(`  -> ${r.added} rounds added in this batch, ${r.left} companies left`);
    if (r.processed === 0 || r.left === 0 || (r as { stopped?: string }).stopped) break;
  }
  log(`  step 2 done (${mins()})\n`);

  log("Step 3/3: investors for rounds that still have none (second source)");
  await resetVerification(true);
  for (;;) {
    const v = await verifyPendingRounds(20, log);
    log(`  -> ${v.verified}/${v.processed} verified, ${v.left} left`);
    if (v.processed === 0 || v.left === 0) break;
  }
  log(`\nDone in ${mins()}`);
  process.exit(0);
})();
