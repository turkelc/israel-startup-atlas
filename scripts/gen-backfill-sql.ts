/**
 * Writes the reviewed SQL that brings a local funding-history / sector backfill to Turso. Reads two local database
 * copies (before and after the backfill); never connects to Turso.
 *
 *   npx tsx scripts/gen-backfill-sql.ts --before <copy before> --after <copy after> --slugs a,b,c --out <dir> --name <file stem>
 *
 * Companies are matched by slug, rounds by company + source URL + date, investors by slug: local ids are never used
 * (they differ from production). Every statement only adds what is missing or sets the fields the backfill changed,
 * so running the file twice changes nothing the second time.
 */
import Database from "better-sqlite3";
import { mkdirSync, writeFileSync } from "node:fs";

const arg = (n: string) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null);
const need = (n: string) => { const v = arg(n); if (!v) throw new Error("missing " + n); return v; };
const before = new Database(need("--before"), { readonly: true });
const after = new Database(need("--after"), { readonly: true });
const slugs = need("--slugs").split(",");
const out = need("--out");
const name = need("--name");

type Row = Record<string, any>;
const q = (v: unknown) => (v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const company = (slug: string) => `(SELECT id FROM companies WHERE slug = ${q(slug)})`;
const all = (db: Database.Database, sql: string, ...p: unknown[]) => db.prepare(sql).all(...p) as Row[];

// Fields the backfill may change on a company (derived funding fields, history check, sector and description).
const COMPANY_FIELDS = ["total_funding_usd", "latest_valuation_usd", "valuation_date", "valuation_source", "last_round_type", "last_round_date",
  "is_unicorn", "history_checked_at", "sector", "sector_source", "tagline", "tagline_source"];
const ROUND_FIELDS = ["round_type", "announced_date", "amount_usd", "post_money_valuation_usd", "source_url", "notes", "created_at",
  "reported_total_usd", "verify_status", "verify_sources", "verified_at"];

const apply: string[] = [];
const preview: string[] = [];
const check: string[] = [];
const report: { slug: string; name: string; rounds: Row[]; changes: Record<string, [unknown, unknown]> }[] = [];
const newInvestors = new Map<string, Row>();
const inSlugs = slugs.map(q).join(", ");

preview.push(`SELECT slug, name, sector, total_funding_usd, last_round_type, (SELECT COUNT(*) FROM funding_rounds r WHERE r.company_id = c.id) AS rounds
  FROM companies c WHERE slug IN (${inSlugs}) ORDER BY slug;`);

for (const slug of slugs) {
  const a = all(after, "SELECT * FROM companies WHERE slug = ?", slug)[0];
  const b = all(before, "SELECT * FROM companies WHERE slug = ?", slug)[0];
  if (!a || !b) throw new Error("company not in both copies: " + slug);
  const oldIds = new Set(all(before, "SELECT id FROM funding_rounds WHERE company_id = ?", b.id).map((r) => r.id));
  const rounds = all(after, "SELECT * FROM funding_rounds WHERE company_id = ? ORDER BY announced_date", a.id).filter((r) => !oldIds.has(r.id));
  const changes: Record<string, [unknown, unknown]> = {};
  for (const f of COMPANY_FIELDS) if (a[f] !== b[f]) changes[f] = [b[f], a[f]];
  if (!rounds.length && !Object.keys(changes).length) continue;
  report.push({ slug, name: a.name, rounds, changes });

  apply.push(`-- ${a.name} (${slug})`);
  for (const r of rounds) {
    const where = `company_id = ${company(slug)} AND source_url = ${q(r.source_url)} AND announced_date = ${q(r.announced_date)}`;
    apply.push(`INSERT INTO funding_rounds (company_id, ${ROUND_FIELDS.join(", ")})
  SELECT ${company(slug)}, ${ROUND_FIELDS.map((f) => q(r[f])).join(", ")}
  WHERE ${company(slug)} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM funding_rounds WHERE ${where});`);
    for (const ri of all(after, `SELECT ri.*, i.slug AS inv_slug FROM round_investors ri JOIN investors i ON i.id = ri.investor_id WHERE ri.round_id = ?`, r.id)) {
      const inv = all(after, "SELECT * FROM investors WHERE slug = ?", ri.inv_slug)[0];
      if (!all(before, "SELECT 1 FROM investors WHERE slug = ?", ri.inv_slug).length) newInvestors.set(inv.slug, inv);
      apply.push(`INSERT OR IGNORE INTO round_investors (round_id, investor_id, is_lead, source_count, source_urls)
  SELECT (SELECT id FROM funding_rounds WHERE ${where} ORDER BY id LIMIT 1), (SELECT id FROM investors WHERE slug = ${q(ri.inv_slug)}), ${q(ri.is_lead)}, ${q(ri.source_count)}, ${q(ri.source_urls)}
  WHERE (SELECT id FROM investors WHERE slug = ${q(ri.inv_slug)}) IS NOT NULL;`);
    }
  }
  // Funding fields: only when the company has exactly the rounds added here (it had none), so they match its rounds.
  const fundingSet = Object.entries(changes).filter(([f]) => !/^(sector|tagline)/.test(f)).map(([f, [, v]]) => `${f} = ${q(v)}`);
  if (fundingSet.length) {
    apply.push(`UPDATE companies SET ${fundingSet.join(", ")}, updated_at = ${q(a.updated_at)}
  WHERE slug = ${q(slug)} AND (SELECT COUNT(*) FROM funding_rounds WHERE company_id = ${company(slug)}) = ${rounds.length};`);
  }
  // Sector and description: only while production still has the values the backfill started from.
  const textFields = Object.keys(changes).filter((f) => /^(sector|tagline)/.test(f));
  if (textFields.length) {
    const guard = textFields.map((f) => (b[f] === null ? `${f} IS NULL` : `${f} = ${q(b[f])}`));
    apply.push(`UPDATE companies SET ${textFields.map((f) => `${f} = ${q(changes[f][1])}`).join(", ")}, updated_at = ${q(a.updated_at)}
  WHERE slug = ${q(slug)} AND ${guard.join(" AND ")};`);
  }
  apply.push("");
}

// New investors go first so the links above find them; an investor that already exists in production (same slug) is kept.
const investorCols = ["slug", "name", "type", "hq_country", "website", "focus_sectors", "description", "portfolio_url", "is_israeli_fund", "israel_only"];
const investorSql = [...newInvestors.values()].map((i) =>
  `INSERT OR IGNORE INTO investors (${investorCols.join(", ")}) VALUES (${investorCols.map((c) => q(i[c])).join(", ")});`);

check.push(preview[0]);
check.push(`SELECT COUNT(*) AS backfilled_rounds FROM funding_rounds r JOIN companies c ON c.id = r.company_id WHERE c.slug IN (${inSlugs});`);

mkdirSync(out, { recursive: true });
const file = `${out}/${name}.sql`;
writeFileSync(file, [
  `-- Funding history and sector backfill for visible companies with open jobs but no funding rounds.`,
  `-- Generated by scripts/gen-backfill-sql.ts from local copies before and after the backfill; review README.md first.`,
  `-- No schema change. Safe to run twice. Run:`,
  `--   turso db shell israel-startup-atlas < ${file}`,
  `-- Section 1 only reads; section 2 changes data in one transaction; section 3 reads again.`,
  ``,
  `-- 1. Preview`,
  ...preview,
  ``,
  `-- 2. Apply`,
  `BEGIN;`,
  ...(investorSql.length ? [`-- New investors (${investorSql.length})`, ...investorSql, ``] : []),
  ...apply,
  `COMMIT;`,
  ``,
  `-- 3. Check`,
  ...check,
  ``,
].join("\n"));
writeFileSync(`${out}/${name}.json`, JSON.stringify({ report, newInvestors: [...newInvestors.keys()] }, null, 1));
console.log(`wrote ${file}: ${report.reduce((s, r) => s + r.rounds.length, 0)} rounds for ${report.filter((r) => r.rounds.length).length} companies, ` +
  `${report.filter((r) => Object.keys(r.changes).some((f) => f.startsWith("sector") || f.startsWith("tagline"))).length} sector/description updates, ${newInvestors.size} new investors`);
