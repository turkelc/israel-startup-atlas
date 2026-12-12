/**
 * One-off: find websites, logos and career boards for every company not yet enriched.
 * Run with:  npm run enrich            (new companies)
 *            npm run enrich -- --retry (also retry companies with no website yet)
 *            npm run enrich -- --recheck          (mark sites that fail double verification "unverified"; nothing is removed)
 *            npm run enrich -- --retry-websites   (look again for unverified or missing websites)
 */
import { enrichPending, countPendingEnrichment, recheckWebsites, applyWebsiteOverrides, retryWebsites } from "@/lib/enrich";
import { backfillLogos } from "@/lib/logo";
import { sqlite } from "@/db";

(async () => {
  // Load .env.local (GEMINI_API_KEY etc.) the way Next.js does for the app.
  try {
    (process as unknown as { loadEnvFile: (p: string) => void }).loadEnvFile(".env.local");
  } catch {
    // no .env.local: runs without Gemini, using verified domain guesses
  }
  const fixed = await applyWebsiteOverrides();
  if (fixed) console.log(`Applied ${fixed} manual website corrections`);
  if (process.argv.includes("--recheck")) {
    console.log("Rechecking websites found earlier (two independent signals required)…");
    const r = await recheckWebsites((l) => console.log(l));
    console.log(`Recheck: ${r.kept} verified, ${r.suspects} marked "unverified" (kept, listed in ${r.file})`);
  }
  if (process.argv.includes("--retry")) {
    const n = sqlite.prepare("UPDATE companies SET enriched_at = NULL WHERE (domain = '' OR domain IS NULL)").run().changes;
    console.log(`Retrying ${n} companies that still have no website`);
  }
  console.log(`Gemini: ${process.env.GEMINI_API_KEY ? process.env.GEMINI_MODEL || "default model" : "no key, using domain guesses only"}`);
  const logos = await backfillLogos(1000);
  console.log(`Logos stored for ${logos} companies that already had a website`);
  let left = await countPendingEnrichment();
  while (left > 0) {
    const t = Date.now();
    const r = await enrichPending(30, 6);
    left = await countPendingEnrichment();
    console.log(`Enriched ${r.processed} (${r.withJobs} with jobs) in ${Math.round((Date.now() - t) / 1000)}s, ${left} left`);
    if (r.processed === 0) break;
  }
  if (process.argv.includes("--retry-websites")) {
    let total = 0;
    for (;;) {
      const r = await retryWebsites(20);
      total += r.improved;
      console.log(`Retried ${r.tried} unverified/missing websites, ${r.improved} verified or replaced`);
      if (r.tried === 0) break;
    }
    console.log(`Websites improved: ${total}`);
  }
  process.exit(0);
})();
