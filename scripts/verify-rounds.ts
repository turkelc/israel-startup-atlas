/**
 * Second-source verification for funding rounds (investors, missing amounts and valuations).
 * Run with:  npm run verify            (rounds never verified, rounds without investors first)
 *            npm run verify -- --redo  (re-verify rounds that still have no investors)
 */
import { verifyPendingRounds, resetVerification } from "@/lib/round-verify";

(async () => {
  try {
    (process as unknown as { loadEnvFile: (p: string) => void }).loadEnvFile(".env.local");
  } catch {
    // optional
  }
  if (process.argv.includes("--redo")) await resetVerification(true);
  const t = Date.now();
  let left = 1;
  while (left > 0) {
    const r = await verifyPendingRounds(20, (l) => console.log(l));
    left = r.left;
    console.log(`-> ${r.verified}/${r.processed} verified with a second source, ${left} left\n`);
    if (r.processed === 0) break;
  }
  console.log(`Done in ${Math.round((Date.now() - t) / 60000)} min`);
  process.exit(0);
})();
