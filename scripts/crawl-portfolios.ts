/**
 * Crawl Israeli VC portfolio pages and add their companies (with website and logo).
 * Run with:  npm run portfolios              (all funds)
 *            npm run portfolios -- --failed  (only funds whose last crawl found little or nothing)
 * Then run   npm run enrich   to scan the new companies' career pages.
 */
import { crawlAllPortfolios } from "@/lib/portfolio";

(async () => {
  try {
    (process as unknown as { loadEnvFile: (p: string) => void }).loadEnvFile(".env.local");
  } catch {
    // optional
  }
  const t = Date.now();
  const onlyFailed = process.argv.includes("--failed");
  if (onlyFailed) console.log("Only funds whose last crawl found little or nothing");
  const r = await crawlAllPortfolios((line) => console.log(line), { onlyFailed });
  console.log(`\nDone in ${Math.round((Date.now() - t) / 1000)}s: ${r.funds} funds, ${r.linked} portfolio links, ${r.added} new companies`);
  process.exit(0);
})();
