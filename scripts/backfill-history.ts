/**
 * Funding history (src/lib/funding-history.ts) for a fixed list of companies, e.g. companies with open jobs but no
 * funding rounds. Each company costs exactly one Gemini call (search-grounded listing); every round is then confirmed
 * in its own article before it is stored, as in the nightly step.
 *
 *   DATABASE_PATH=<scratch copy> npx tsx scripts/backfill-history.ts --ids 12,34,56 [--max-calls 70] [--out result.json]
 *
 * Local database only: refuses to run when TURSO_DATABASE_URL is set. Production changes go through reviewed SQL.
 * Only GEMINI_API_KEY and GEMINI_MODEL are read from .env.local (never DATABASE_PATH or anything else).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const arg = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);

function loadGeminiEnv() {
  if (!existsSync(".env.local")) return;
  for (const line of readFileSync(".env.local", "utf8").split("\n")) {
    const m = /^(GEMINI_API_KEY|GEMINI_MODEL)=(.*)$/.exec(line.trim());
    if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

(async () => {
  if (process.env.TURSO_DATABASE_URL) throw new Error("Local database only. Production changes go through SQL files in data/.");
  if (!process.env.DATABASE_PATH) throw new Error("Set DATABASE_PATH to the database copy to work on.");
  const ids = String(arg("--ids") ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) throw new Error("Pass --ids 1,2,3");
  const maxCalls = Number(arg("--max-calls") ?? ids.length);
  loadGeminiEnv();
  const { historyForCompany } = await import("@/lib/funding-history");

  const todo = ids.slice(0, maxCalls);
  console.log(`Funding history for ${todo.length} companies (${todo.length} Gemini calls at most; cap ${maxCalls}) on ${process.env.DATABASE_PATH}`);
  const results: { id: number; company: string | null; status: string; added: number }[] = [];
  for (let i = 0; i < todo.length; i += 3) {
    const batch = todo.slice(i, i + 3);
    const got = await Promise.all(batch.map((id) => historyForCompany(id).catch((e) => ({ company: null, status: "error: " + String(e?.message ?? e), added: 0 }))));
    got.forEach((r, k) => {
      const row = { id: batch[k], company: r?.company ?? null, status: r?.status ?? "not found", added: r?.added ?? 0 };
      results.push(row);
      console.log(`${String(results.length).padStart(3)}. ${row.company ?? batch[k]}: ${row.status}`);
    });
    if (got.some((r) => r && "quota" in r && r.quota)) { console.log("Gemini quota reached: stopping."); break; }
  }
  const out = arg("--out");
  if (out) writeFileSync(out, JSON.stringify(results, null, 1));
  console.log(`Done: ${results.reduce((s, r) => s + r.added, 0)} rounds added for ${results.filter((r) => r.added).length} companies.`);
  process.exit(0);
})();
