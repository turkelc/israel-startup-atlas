import { sqlite, isRemote } from "./index";
import { SEED_EVENTS } from "./seed-events";
import { ingestEvent } from "@/lib/ingest";

const DATA_MODEL = "events-v2"; // bump to reload the sourced seed (v2: full year 2026)

const globalSeed = globalThis as unknown as { __seedPromise?: Promise<{ seeded: boolean }> };

function getMeta(key: string): string | undefined {
  const row = sqlite.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value;
}

/**
 * Moves a database to the event-first model once, then loads the sourced seed events.
 *
 * Legacy data had funding figures with no sources, so it is removed. Companies whose
 * career boards returned real jobs are kept as hiring companies, with their funding
 * fields cleared until a sourced event fills them.
 */
function migrateLegacy() {
  sqlite.exec(`
    DELETE FROM round_investors;
    DELETE FROM funding_rounds;
    DELETE FROM acquisitions;
    DELETE FROM investors;
    UPDATE news_signals SET extracted_at = NULL, matched_company_id = NULL;
    DELETE FROM companies WHERE id NOT IN (SELECT DISTINCT company_id FROM job_postings);
    UPDATE companies SET
      total_funding_usd = 0, latest_valuation_usd = NULL, valuation_date = NULL, valuation_source = NULL,
      last_round_type = NULL, last_round_date = NULL, is_unicorn = 0, status = 'Active',
      founded_year = NULL, employees_range = NULL, founders = NULL,
      origin = 'ats_discovery', enriched_at = COALESCE(enriched_at, datetime('now'));
  `);
}

async function run(): Promise<{ seeded: boolean }> {
  if (getMeta("data_model") === DATA_MODEL) return { seeded: false };
  // Any earlier data model (the unsourced seed, or an older event seed) is rebuilt from sourced events.
  const hasData = (sqlite.prepare("SELECT COUNT(*) AS n FROM companies").get() as { n: number }).n > 0;
  if (hasData) migrateLegacy();
  for (const ev of SEED_EVENTS) await ingestEvent(ev);
  sqlite.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('data_model', ?)").run(DATA_MODEL);
  return { seeded: true };
}

export function ensureSeeded(): Promise<{ seeded: boolean }> {
  // The hosted database is a copy of the finished local one: never seed or migrate it
  if (isRemote) return Promise.resolve({ seeded: false });
  if (getMeta("data_model") === DATA_MODEL) return Promise.resolve({ seeded: false });
  globalSeed.__seedPromise ||= run().finally(() => {
    globalSeed.__seedPromise = undefined;
  });
  return globalSeed.__seedPromise;
}

if (require.main === module) {
  ensureSeeded()
    .then((res) => {
      console.log("Seed result:", res);
      process.exit(0);
    })
    .catch((err) => {
      console.error("Seed error:", err);
      process.exit(1);
    });
}
