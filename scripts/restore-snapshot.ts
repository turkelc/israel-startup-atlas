/**
 * Undo the website recheck: restore websites, logos, ATS boards and jobs from the snapshot taken
 * before it (data/snapshot-before-recheck.db) for companies that currently have no website.
 * Companies whose site was found again since, and manual corrections (src/db/overrides.ts), are kept.
 * Run with:  npx tsx scripts/restore-snapshot.ts   (with npm run dev / enrich stopped)
 */
import Database from "better-sqlite3";
import path from "node:path";
import { WEBSITE_OVERRIDES } from "../src/db/overrides";

const live = new Database(path.join(process.cwd(), "data/il-finder.db"));
const snap = new Database(path.join(process.cwd(), "data/snapshot-before-recheck.db"), { readonly: true });
live.pragma("busy_timeout = 60000");

const overrides = new Set(Object.keys(WEBSITE_OVERRIDES).map((n) => n.toLowerCase()));
const GENERIC =
  /^(view|see|read|learn|apply|more|show|explore|send|details|find out|click|go to|check)\b|^open\s+(positions?|roles?|jobs?)\b|\bpositions?$|^\d+\s+(open\s+)?(positions?|roles?|jobs?)$|→|שלחו|לפרטים|הגש/i;
const F = ["website", "domain", "logo_url", "israel_evidence", "ats_provider", "ats_board_token", "ats_comeet_uid", "ats_comeet_token", "careers_url", "enriched_at"];
const J = ["company_id", "external_id", "title", "department", "location", "is_israel", "ats_provider", "apply_url", "posted_at", "synced_at"];

const snapRows = snap.prepare(`SELECT id, ${F.join(",")} FROM companies WHERE domain <> ''`).all() as Record<string, unknown>[];
const liveById = new Map((live.prepare("SELECT id, name, domain FROM companies").all() as { id: number; name: string; domain: string }[]).map((r) => [r.id, r]));
const update = live.prepare(`UPDATE companies SET ${F.map((f) => `${f} = @${f}`).join(", ")} WHERE id = @id`);
const countJobs = live.prepare("SELECT COUNT(*) AS n FROM job_postings WHERE company_id = ?");
const snapJobs = snap.prepare(`SELECT ${J.join(",")} FROM job_postings WHERE company_id = ?`);
const insertJob = live.prepare(`INSERT OR IGNORE INTO job_postings (${J.join(",")}) VALUES (${J.map((c) => "@" + c).join(",")})`);

let companies = 0, jobs = 0;
live.transaction(() => {
  for (const row of snapRows) {
    const cur = liveById.get(row.id as number);
    if (!cur || cur.domain || overrides.has(cur.name.toLowerCase())) continue;
    update.run(row);
    companies++;
    if ((countJobs.get(row.id) as { n: number }).n > 0) continue;
    for (const j of snapJobs.all(row.id) as Record<string, unknown>[]) {
      if (j.ats_provider === "web" && (GENERIC.test(String(j.title)) || String(j.title).length < 5)) continue;
      insertJob.run(j);
      jobs++;
    }
  }
})();

const after = live.prepare("SELECT COUNT(*) AS c, SUM(domain <> '') AS d FROM companies").get() as { c: number; d: number };
const j = live.prepare("SELECT COUNT(*) AS n FROM job_postings").get() as { n: number };
console.log(`Restored ${companies} websites and ${jobs} jobs. Now: ${after.d}/${after.c} companies with a website, ${j.n} jobs.`);
