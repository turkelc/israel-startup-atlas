/**
 * Data QA cleanup. Run once after `npm run refresh` (with npm run dev stopped):  npm run cleanup
 *
 *   0. backup       data/backup-before-cleanup-<time>.db (restore by copying it over data/il-finder.db)
 *   1. rounds       the same round stored twice (within 20 days, e.g. "$64M" and "$29M + $35M debt"):
 *                   the first stored one is kept, investors are moved onto it, the copy is removed
 *   2. companies    every name is checked by Gemini: menu text, people, funds, media, places and
 *                   non-Israeli portfolio entries are HIDDEN (never deleted); broken names such as
 *                   "www.beehero.io" or "Innoviz (NASDAQ: INVZ)" are renamed
 *   3. duplicates   companies sharing a website domain are merged into one
 *   4. report       data/cleanup-report.csv lists every change
 * Renamed companies get their funding history re-checked on the next `npm run refresh`.
 */
import fs from "node:fs";
import { sqlite } from "@/db";
import { recomputeCompany, normRoundType, sameRoundKind } from "@/lib/ingest";
import { geminiJson, hasGemini } from "@/lib/gemini";

try {
  (process as unknown as { loadEnvFile: (p: string) => void }).loadEnvFile(".env.local");
} catch {
  // optional
}

type C = { id: number; name: string; slug: string; domain: string | null; origin: string | null; tagline: string | null; israel_evidence: string | null; hidden_reason: string | null };
const report: string[][] = [["step", "company", "action", "detail"]];
const touched = new Set<number>();
const day = (d: string) => new Date(d.length === 7 ? d + "-15" : d).getTime() / 864e5;
const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-");

const NAV = /\b(login|log in|sign in|portal|opens in a new tab|icon|cookie|privacy|terms|complaints|subscribe|newsletter|join our|contact us|read more|learn more|press release|our team|careers|openings at|founder center|lp center)\b|^(us|uk|eu|japan|china|india|europe|asia|israel|sea & india|growth|healthcare|business|discover|home(-\d+)?|portfolio|news|about|team|blog|events?)$/i;
const BROKEN = /_logo|-logo|\d{3}x\d{3}|^www\.|\.(com|io|ai|co|net|org|dev|app|security|bio|us|il)$|\(|\*|:|&#|&amp;|_/i;

async function main() {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  const backup = `data/backup-before-cleanup-${stamp}.db`;
  await sqlite.backup(backup);
  console.log(`0. backup -> ${backup}`);

  // ---------- 1. duplicate rounds ----------
  const rounds = sqlite.prepare("SELECT id, company_id, announced_date, amount_usd, round_type FROM funding_rounds ORDER BY company_id, id").all() as {
    id: number; company_id: number; announced_date: string; amount_usd: number | null; round_type: string;
  }[];
  const byCompany = new Map<number, typeof rounds>();
  for (const r of rounds) byCompany.set(r.company_id, [...(byCompany.get(r.company_id) ?? []), r]);
  const names = new Map((sqlite.prepare("SELECT id, name FROM companies").all() as { id: number; name: string }[]).map((c) => [c.id, c.name]));
  const moveInv = sqlite.prepare("UPDATE OR IGNORE round_investors SET round_id = ? WHERE round_id = ?");
  const dropInv = sqlite.prepare("DELETE FROM round_investors WHERE round_id = ?");
  const dropRound = sqlite.prepare("DELETE FROM funding_rounds WHERE id = ?");
  const fillType = sqlite.prepare("UPDATE funding_rounds SET round_type = ? WHERE id = ? AND (round_type IS NULL OR round_type = 'Undisclosed')");
  let merged = 0;
  sqlite.transaction(() => {
    for (const [cid, list] of byCompany) {
      const kept: typeof rounds = [];
      for (const r of list) {
        const keep = kept.find((k) => Math.abs(day(k.announced_date) - day(r.announced_date)) <= 20 && sameRoundKind(k.round_type, r.round_type));
        if (!keep) {
          kept.push(r);
          continue;
        }
        moveInv.run(keep.id, r.id);
        dropInv.run(r.id);
        if (r.round_type && r.round_type !== "Undisclosed") fillType.run(r.round_type, keep.id);
        dropRound.run(r.id);
        merged++;
        touched.add(cid);
        report.push(["rounds", names.get(cid) ?? String(cid), "merged duplicate round", `${r.announced_date} ${r.round_type} $${r.amount_usd ?? "?"} into ${keep.announced_date} $${keep.amount_usd ?? "?"}`]);
      }
    }
  })();
  const setType = sqlite.prepare("UPDATE funding_rounds SET round_type = ? WHERE id = ?");
  let retyped = 0;
  for (const r of sqlite.prepare("SELECT id, round_type FROM funding_rounds").all() as { id: number; round_type: string }[]) {
    const t = normRoundType(r.round_type);
    if (t !== r.round_type) {
      setType.run(t, r.id);
      retyped++;
    }
  }
  console.log(`1. rounds: ${merged} duplicate rounds merged, ${retyped} round names tidied (e.g. "series a" -> "Series A")`);

  // ---------- 2. names ----------
  const all = sqlite.prepare("SELECT id, name, slug, domain, origin, tagline, israel_evidence, hidden_reason FROM companies").all() as C[];
  const roundCount = new Map((sqlite.prepare("SELECT company_id id, COUNT(*) n, SUM(announced_date >= '2026') y FROM funding_rounds GROUP BY 1").all() as { id: number; n: number; y: number }[]).map((r) => [r.id, r]));
  const hide = sqlite.prepare("UPDATE companies SET hidden_reason = ? WHERE id = ?");
  const rename = sqlite.prepare("UPDATE companies SET name = ?, slug = ?, history_checked_at = NULL WHERE id = ?");
  const slugTaken = sqlite.prepare("SELECT 1 FROM companies WHERE slug = ? AND id <> ?");
  let hidden = 0, renamed = 0;

  const verdicts = new Map<number, { kind: string; israeli: string; clean_name: string }>();
  if (hasGemini()) {
    const todo = all.filter((c) => !c.hidden_reason);
    for (let i = 0; i < todo.length; i += 60) {
      const batch = todo.slice(i, i + 60);
      try {
        const res = await geminiJson<{ items: { id: number; kind: string; israeli: string; clean_name: string }[] }>(
          `These entries were scraped into a database of Israeli startups, partly from venture fund websites, so some are not companies at all.
For each entry decide:
- kind: "company" (a real company or startup), "person", "fund" (VC/investment firm), "media" (news site, publisher, blog), "nav_text" (website menu/button/label text, a slogan or a product description instead of a name), "place_or_category" (country, region, sector, generic word)
- israeli: "yes" if the company is Israeli or Israeli-founded with R&D in Israel, "no" if it clearly is not (e.g. a US/European company with no Israeli roots), "unknown" if unsure
- clean_name: the company's proper name as it brands itself, without "www.", domain endings, stock tickers, asterisks, slogans or HTML entities (e.g. "www.beehero.io" -> "BeeHero", "Innoviz (NASDAQ: INVZ)" -> "Innoviz", "Remilk: Real Dairy. No Cows." -> "Remilk"). Keep the name unchanged if it is already clean.
Entries: ${JSON.stringify(batch.map((c) => ({ id: c.id, name: c.name, website: c.domain, description: (c.tagline ?? "").slice(0, 80) })))}`,
          {
            type: "object",
            properties: {
              items: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "integer" },
                    kind: { type: "string", enum: ["company", "person", "fund", "media", "nav_text", "place_or_category"] },
                    israeli: { type: "string", enum: ["yes", "no", "unknown"] },
                    clean_name: { type: "string" },
                  },
                  required: ["id", "kind", "israeli", "clean_name"],
                },
              },
            },
            required: ["items"],
          }
        );
        for (const v of res.items ?? []) verdicts.set(v.id, v);
      } catch (e) {
        console.log(`   Gemini batch ${i / 60 + 1} failed (${(e as Error).message.slice(0, 80)}); rule-based checks only for it`);
      }
      process.stdout.write(`   checked ${Math.min(i + 60, todo.length)}/${todo.length} names\r`);
    }
    console.log();
  } else console.log("   no Gemini key: rule-based checks only");

  sqlite.transaction(() => {
    for (const c of all) {
      if (c.hidden_reason) continue;
      const v = verdicts.get(c.id);
      const rc = roundCount.get(c.id);
      const has2026 = (rc?.y ?? 0) > 0;
      let reason: string | null = null;
      if (NAV.test(c.name) && !has2026) reason = "menu or label text";
      else if (v && v.kind !== "company" && !has2026) reason = v.kind.replace("_", " ");
      else if (v?.israeli === "no" && c.origin === "portfolio" && !c.israel_evidence && !has2026) reason = "not an Israeli company";
      if (reason) {
        hide.run(reason, c.id);
        hidden++;
        report.push(["companies", c.name, "hidden", reason]);
        continue;
      }
      const clean = v?.clean_name?.trim();
      if (clean && clean !== c.name && (BROKEN.test(c.name) || c.name.length > 40 || c.name === c.name.toLowerCase())) {
        let slug = slugify(clean) || c.slug;
        if (slugTaken.get(slug, c.id)) slug = c.slug;
        rename.run(clean, slug, c.id);
        renamed++;
        report.push(["companies", c.name, "renamed", clean]);
      }
    }
  })();
  console.log(`2. companies: ${hidden} hidden, ${renamed} renamed`);

  // ---------- 3. same domain ----------
  const groups = sqlite
    .prepare("SELECT domain FROM companies WHERE domain IS NOT NULL AND domain <> '' AND hidden_reason IS NULL GROUP BY domain HAVING COUNT(*) > 1")
    .all() as { domain: string }[];
  const members = sqlite.prepare("SELECT c.id, c.name, c.origin, (SELECT COUNT(*) FROM funding_rounds r WHERE r.company_id = c.id) n FROM companies c WHERE domain = ? AND hidden_reason IS NULL ORDER BY n DESC, (origin = 'event') DESC, id");
  const moves = [
    "UPDATE OR IGNORE funding_rounds SET company_id = @to WHERE company_id = @from",
    "UPDATE OR IGNORE job_postings SET company_id = @to WHERE company_id = @from",
    "UPDATE OR IGNORE investor_portfolio SET company_id = @to WHERE company_id = @from",
    "UPDATE acquisitions SET target_company_id = @to WHERE target_company_id = @from",
    "UPDATE news_signals SET matched_company_id = @to WHERE matched_company_id = @from",
  ].map((s) => sqlite.prepare(s));
  let dupes = 0;
  sqlite.transaction(() => {
    for (const g of groups) {
      const [keep, ...rest] = members.all(g.domain) as { id: number; name: string }[];
      for (const r of rest) {
        for (const m of moves) m.run({ to: keep.id, from: r.id });
        hide.run(`duplicate of ${keep.name}`, r.id);
        touched.add(keep.id);
        dupes++;
        report.push(["duplicates", r.name, "merged into", keep.name]);
      }
    }
  })();
  console.log(`3. duplicates: ${dupes} companies merged`);

  for (const id of touched) await recomputeCompany(id);
  fs.writeFileSync("data/cleanup-report.csv", report.map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(",")).join("\n"));
  console.log(`4. report -> data/cleanup-report.csv (${report.length - 1} changes)`);
  process.exit(0);
}
main();
