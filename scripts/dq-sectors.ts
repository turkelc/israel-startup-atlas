/**
 * Data quality, issue 3: descriptions and sectors for visible companies in "Other".
 * Reads each company's own homepage (meta description) and sets the sector in three steps:
 *   1. rules (src/lib/sectors.ts): only "high" matches;
 *   2. Gemini, for what the rules leave open: the stored homepage text only, a sector from the taxonomy and a
 *      confidence; only "high" answers are used, the rest stays "Other" for review;
 *   3. manual overrides (SECTOR_OVERRIDES in src/db/overrides.ts) win over both.
 *
 *   npx tsx scripts/dq-sectors.ts                  preview: counts + a random sample of 30 rule results
 *   npx tsx scripts/dq-sectors.ts --gemini         ask Gemini for the low-confidence rows (max --max-calls, default 12;
 *                                                  answers cached in data/cache/sector-gemini.json, never asked twice)
 *                                                  and show a random sample of 30 Gemini results
 *   npx tsx scripts/dq-sectors.ts --sample-gemini  the Gemini sample again, from the cache (no calls)
 *   npx tsx scripts/dq-sectors.ts --apply          write taglines, rule sectors and manual overrides
 *   npx tsx scripts/dq-sectors.ts --apply-gemini   also write the cached high-confidence Gemini sectors
 *   --refresh   re-fetch homepages instead of using data/cache/homepage-descriptions.json
 *   --seed N    seed for the random sample (default 20261213), so a reviewed sample can be reproduced
 *   --ids 1,2,3 only these companies (still only visible ones in "Other")
 *
 * Existing taglines are never overwritten. Low-confidence and textless companies are listed in
 * data/cache/sector-review.csv.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, isRemote } from "@/db";
import { companies } from "@/db/schema";
import { SECTOR_OVERRIDES, WRONG_WEBSITES } from "@/db/overrides";
import { homepageDescription, sectorFromDescription, describesCompany, type HomepageDescription } from "@/lib/describe";
import { SECTORS } from "@/lib/sectors";
import { geminiJson, hasGemini } from "@/lib/gemini";

const CACHE = "data/cache/homepage-descriptions.json";
const GEMINI_CACHE = "data/cache/sector-gemini.json";
const GEMINI_BATCH = 25;

type GeminiAnswer = { sector: string; confidence: "high" | "medium" | "low"; text: string };

const arg = (name: string, fallback: number) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
};

function seededSample<T>(items: T[], n: number, seed: number): T[] {
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pool = [...items];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}

async function askGemini(batch: { id: number; name: string; text: string }[]) {
  const prompt = `Classify each company into exactly one sector of this taxonomy:
${SECTORS.join(" | ")}

Use ONLY the homepage text given for each company. Do not use outside knowledge about the company.
- Pick the industry the product serves (a security product is Cybersecurity even if it uses AI).
- "AI & ML" only when the product itself is AI models, AI infrastructure or tools for building AI.
- HR, commerce, retail, legal and customer-support software count as "SaaS & Productivity".
- Logistics, freight, fleets and transportation count as "Mobility & Automotive".
- "Other" when no sector fits or the text is too vague.
confidence: "high" only when the text states plainly what the product does and it fits one sector clearly;
"medium" when it fits but another sector is plausible; "low" when the text is vague or marketing-only.

Companies (JSON):
${JSON.stringify(batch)}`;
  const schema = {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        id: { type: "INTEGER" },
        sector: { type: "STRING", enum: [...SECTORS] },
        confidence: { type: "STRING", enum: ["high", "medium", "low"] },
      },
      required: ["id", "sector", "confidence"],
    },
  };
  return geminiJson<{ id: number; sector: string; confidence: GeminiAnswer["confidence"] }[]>(prompt, schema);
}

(async () => {
  if (isRemote) throw new Error("Local database only. Production changes go through SQL files in data/.");
  const applyGemini = process.argv.includes("--apply-gemini");
  const apply = process.argv.includes("--apply") || applyGemini;
  const useGemini = process.argv.includes("--gemini");
  const refresh = process.argv.includes("--refresh");
  const seed = arg("--seed", 20261213);
  const maxCalls = arg("--max-calls", 12);
  // --ids 1,2,3 limits the run to these companies (e.g. a backfill list); default: every visible "Other".
  const only = process.argv.includes("--ids") ? new Set(String(process.argv[process.argv.indexOf("--ids") + 1]).split(",").map(Number)) : null;
  const targets = (await db.select().from(companies)).filter((c) => !c.hiddenReason && c.sector === "Other" && (!only || only.has(c.id)));

  const cache: Record<string, HomepageDescription> = !refresh && existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
  // Unreachable sites are retried on every run; many parallel requests fail spuriously, so 4 at a time + 1 retry.
  const todo = targets.filter((c) => c.website && (!cache[c.website] || cache[c.website].status === "unreachable"));
  const fetchOne = async (w: string) => {
    const first = await homepageDescription(w);
    return first.status === "unreachable" ? homepageDescription(w) : first;
  };
  for (let i = 0; i < todo.length; i += 4) {
    const batch = todo.slice(i, i + 4);
    const got = await Promise.all(batch.map((c) => fetchOne(c.website!)));
    batch.forEach((c, k) => (cache[c.website!] = got[k]));
  }
  mkdirSync("data/cache", { recursive: true });
  writeFileSync(CACHE, JSON.stringify(cache, null, 1));

  const rows = targets.map((c) => {
    const cached = c.website ? cache[c.website] : undefined;
    // A homepage that doesn't name the company (e.g. the website points to its acquirer) is not used.
    const d: HomepageDescription | undefined =
      cached?.text && (WRONG_WEBSITES[c.name] || !describesCompany(c.name, c.website!, cached.text))
        ? { ...cached, status: "other_domain", text: null }
        : cached;
    return { c, d, m: d ? sectorFromDescription(d) : null };
  });
  const high = rows.filter((r) => r.m?.confidence === "high");
  const low = rows.filter((r) => r.d?.text && r.m?.confidence !== "high");
  const noText = rows.filter((r) => !r.d?.text);
  const by = (k: string) => rows.filter((r) => (r.d?.status ?? "no_website") === k).length;

  console.log(`Visible companies in "Other": ${targets.length} (local database)`);
  console.log(
    `Homepage: ok ${by("ok")}, title only ${by("title_only")}, empty ${by("empty")}, unreachable ${by("unreachable")}, ` +
      `redirects to / names another company ${by("other_domain")}, no website ${by("no_website")}`
  );
  console.log(`High-confidence sector by rules: ${high.length}`);
  console.log(`Low confidence (Gemini or review): ${low.length} -> ${Math.ceil(low.length / GEMINI_BATCH)} Gemini calls at ${GEMINI_BATCH} per call`);
  console.log(`No usable homepage text (stay "Other", review): ${noText.length}`);
  const tally = (list: string[]) =>
    Object.entries(list.reduce<Record<string, number>>((a, s) => ((a[s] = (a[s] ?? 0) + 1), a), {}))
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${v}`)
      .join(" · ");
  console.log("Rules by sector: " + tally(high.map((r) => r.m!.sector)));

  // ---- Gemini (cached by company id + the exact text it was given) ----
  const gem: Record<string, GeminiAnswer> = existsSync(GEMINI_CACHE) ? JSON.parse(readFileSync(GEMINI_CACHE, "utf8")) : {};
  const answered = (r: (typeof rows)[number]) => gem[r.c.id]?.text === r.d?.text;
  if (useGemini) {
    try {
      (process as unknown as { loadEnvFile: (p: string) => void }).loadEnvFile(".env.local"); // GEMINI_API_KEY only
    } catch {
      // optional
    }
    if (!hasGemini()) throw new Error("GEMINI_API_KEY is not set");
    const ask = low.filter((r) => !answered(r));
    let calls = 0;
    for (let i = 0; i < ask.length && calls < maxCalls; i += GEMINI_BATCH, calls++) {
      const batch = ask.slice(i, i + GEMINI_BATCH);
      const res = await askGemini(batch.map((r) => ({ id: r.c.id, name: r.c.name, text: r.d!.text! })));
      for (const a of res) {
        const r = batch.find((x) => x.c.id === a.id);
        if (r && (SECTORS as readonly string[]).includes(a.sector)) gem[r.c.id] = { sector: a.sector, confidence: a.confidence, text: r.d!.text! };
      }
      writeFileSync(GEMINI_CACHE, JSON.stringify(gem, null, 1));
    }
    console.log(`\nGemini: ${calls} calls made (cap ${maxCalls}); ${low.filter((r) => !answered(r)).length} low-confidence rows still unanswered`);
  }
  const gemRows = low.filter(answered).map((r) => ({ ...r, g: gem[r.c.id] }));
  const gemHigh = gemRows.filter((r) => r.g.confidence === "high" && r.g.sector !== "Other" && !SECTOR_OVERRIDES[r.c.name]);
  if (gemRows.length) {
    const n = (f: (g: GeminiAnswer) => boolean) => gemRows.filter((r) => f(r.g)).length;
    console.log(`Gemini answers: ${gemRows.length} (high ${n((g) => g.confidence === "high")}, medium ${n((g) => g.confidence === "medium")}, low ${n((g) => g.confidence === "low")}; "Other" ${n((g) => g.sector === "Other")})`);
    console.log(`Gemini high, usable: ${gemHigh.length}. By sector: ` + tally(gemHigh.map((r) => r.g.sector)));
  }

  const gemHighIds = new Set(gemHigh.map((r) => r.c.id));
  const csv = ["name,website,homepage_status,description,best_rule_scores,gemini"];
  for (const r of [...low, ...noText]) {
    if (gemHighIds.has(r.c.id) || SECTOR_OVERRIDES[r.c.name]) continue;
    const top = r.m ? Object.entries(r.m.scores).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${k}:${v}`).join(" ") : "";
    const g = answered(r) && r.d?.text ? `${gem[r.c.id].sector} (${gem[r.c.id].confidence})` : "";
    csv.push([r.c.name, r.c.website ?? "", r.d?.status ?? "no_website", r.d?.text ?? "", top, g].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(","));
  }
  writeFileSync("data/cache/sector-review.csv", csv.join("\n") + "\n");
  console.log(`Review list (stays "Other" after rules${gemRows.length ? " and Gemini" : ""}): ${csv.length - 1} rows -> data/cache/sector-review.csv`);

  if (!apply) {
    const showGemini = useGemini || process.argv.includes("--sample-gemini");
    const pool = showGemini
      ? gemHigh.map((r) => ({ name: r.c.name, sector: r.g.sector, text: r.d!.text! }))
      : high.map((r) => ({ name: r.c.name, sector: r.m!.sector, text: r.d!.text! }));
    const sample = seededSample(pool.sort((a, b) => a.name.localeCompare(b.name)), 30, seed);
    console.log(`\nRandom sample of ${sample.length} ${showGemini ? "Gemini" : "rule"} reclassifications (seed ${seed}):`);
    sample.forEach((s, i) => console.log(`${String(i + 1).padStart(2)}. ${s.name} -> ${s.sector}\n    "${s.text}"`));
    console.log(`\nPreview only. --apply writes ${high.length} rule sectors + manual overrides; --apply-gemini adds ${gemHigh.length} Gemini sectors.`);
    process.exit(0);
  }

  const now = new Date().toISOString();
  let taglines = 0, ruleSectors = 0, gemSectors = 0, manual = 0;
  for (const r of rows) {
    const set: Partial<typeof companies.$inferInsert> = {};
    const source = r.d?.finalUrl ?? r.d?.url;
    if (r.d?.text && r.d.status === "ok" && !r.c.tagline) {
      set.tagline = r.d.text;
      set.taglineSource = source;
      taglines++;
    }
    const override = SECTOR_OVERRIDES[r.c.name];
    if (override) {
      set.sector = override;
      set.sectorSource = "manual";
      manual++;
    } else if (r.m?.confidence === "high") {
      set.sector = r.m.sector;
      set.sectorSource = `rules:${source}`;
      ruleSectors++;
    } else if (applyGemini && gemHighIds.has(r.c.id)) {
      set.sector = gem[r.c.id].sector;
      set.sectorSource = `gemini:${source}`;
      gemSectors++;
    }
    if (Object.keys(set).length) await db.update(companies).set({ ...set, updatedAt: now }).where(eq(companies.id, r.c.id));
  }
  console.log(`\nApplied (local database): ${ruleSectors} rule sectors, ${gemSectors} Gemini sectors, ${manual} manual overrides, ${taglines} taglines.`);
  process.exit(0);
})();
