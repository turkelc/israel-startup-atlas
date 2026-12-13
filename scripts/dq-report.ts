/**
 * Prints the data quality checks (read-only).
 *   npx tsx scripts/dq-report.ts [--json out.json]
 */
import { writeFileSync } from "node:fs";
import { isRemote } from "@/db";
import { runDataQualityChecks } from "@/lib/data-quality";

(async () => {
  const checks = await runDataQualityChecks();
  console.log(`Data quality (${isRemote ? "Turso" : "local database"})`);
  for (const c of checks) {
    const flag = c.kind === "hard" ? (c.value === 0 ? "PASS" : "FAIL") : "TREND";
    console.log(`${flag.padEnd(5)} ${c.label.padEnd(56)} ${String(c.value).padStart(5)}${c.examples.length ? "  e.g. " + c.examples.join("; ").slice(0, 110) : ""}`);
  }
  const i = process.argv.indexOf("--json");
  if (i > 0) writeFileSync(process.argv[i + 1], JSON.stringify(checks, null, 1));
  process.exit(0);
})();
