/**
 * Enrichment for companies created from events.
 *
 * A new company arrives with only a name. This finds its real website (Gemini with
 * Google Search, then verified by fetching the site), scans its career page for an
 * ATS the way ats-sync.ts already does, and if that finds nothing, probes the
 * registry's ATS boards by name.
 */
import { eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { companies, jobPostings } from "@/db/schema";
import { geminiJson, geminiSearchJson, hasGemini } from "./gemini";
import { probeBoards } from "./ats-registry";
import { syncCompanyJobs } from "./ats-sync";
import { domainOf, normalizeName } from "./ingest";
import { fetchHtml, findLogo } from "./logo";
import { parkedReason } from "./parked-domain";

const STOP = new Set(["platform", "company", "startup", "based", "their", "which", "about", "systems", "technology", "solutions", "enterprise", "companies", "using", "with", "from", "into", "global", "management", "software", "digital", "smart", "online", "services", "solution", "powered", "leading", "world", "teams", "business", "businesses", "products", "product", "modern", "people"]);

/**
 * A site counts as the company's own when its title (or site name) contains the
 * company name AND the page shares at least one meaningful word with what we know
 * the company does, or mentions Israel. This keeps same-named sites abroad out.
 */
// What a company in each sector is likely to say on its homepage.
const SECTOR_WORDS: Record<string, RegExp> = {
  Cybersecurity: /secur|threat|identit|protect/,
  "AI & ML": /\bai\b|agent|\bllm|model/,
  "Cloud & Infra": /cloud|data|infra|observab|devops|kubernetes/,
  FinTech: /financ|payment|bank|lending|insur|credit/,
  "Defense & Autonomy": /defen|drone|military|autonom|mission/,
  "HealthTech & Bio": /health|clinic|medic|patient|therap|drug/,
  "Web3 & Crypto": /crypto|blockchain|wallet|token/,
  "Quantum & DeepTech": /quantum|chip|semiconductor|robot|photon|sensor/,
  "Climate & Energy": /energy|climate|food|sustainab|power/,
  "AdTech & MarTech": /marketing|brand|advertis|sales|campaign/,
  "SaaS & Productivity": /workflow|team|automat|platform/,
  "Real Estate & Travel": /real estate|propert|construction|travel|hotel|hospitality|rental/,
  "Mobility & Automotive": /vehicle|automotive|mobility|fleet|logistic|freight|transport/,
  "Food & AgTech": /food|agri|farm|crop|dairy|protein/,
};

const IL_PATTERNS: [RegExp, string][] = [
  [/tel[\s-]?aviv/, "Tel Aviv"],
  [/herzliya|herzlia/, "Herzliya"],
  [/\bhaifa\b/, "Haifa"],
  [/jerusalem/, "Jerusalem"],
  [/ramat[\s-]?gan/, "Ramat Gan"],
  [/petah[\s-]?tikva|petach[\s-]?tikva/, "Petah Tikva"],
  [/ra'?anana/, "Ra'anana"],
  [/\bisrael\b/, "Israel"],
  [/\+972|\(972\)/, "+972 phone"],
  [/[\u0590-\u05FF]{3,}/, "Hebrew text"],
];

/** First Israel signal found in a page, or null. */
export function israelSignal(html: string, url: string): string | null {
  if (/\.co\.il|\.org\.il/.test(url)) return ".co.il domain";
  const text = html.toLowerCase().replace(/<script[\s\S]*?<\/script>/g, " ");
  for (const [re, label] of IL_PATTERNS) if (re.test(text)) return label;
  return null;
}

/** Israel evidence for a site: homepage first, then contact/about pages, where addresses usually are. */
export async function siteIsraelEvidence(website: string, homeHtml?: string): Promise<string | null> {
  const home = homeHtml ? israelSignal(homeHtml, website) : null;
  if (home) return `${home} on homepage`;
  const pages = ["/contact", "/contact-us", "/about", "/about-us", "/company"];
  const found = await Promise.all(
    pages.map(async (p) => {
      const page = await fetchHtml(website.replace(/\/$/, "") + p, 5000);
      const sig = page ? israelSignal(page.html, page.finalUrl) : null;
      return sig ? `${sig} on ${p}` : null;
    })
  );
  return found.find(Boolean) ?? null;
}

/**
 * israel_evidence after a website is found. Evidence from the news (a trusted outlet, a quote of the source, a
 * confirmed origin) is about the company and is kept; evidence from an earlier website is replaced by the new site's.
 */
export function evidenceAfterSiteCheck(current: string | null | undefined, site: string | null | undefined): string | null {
  if (current && /^(Reported by |Source says |Israeli origin: )/.test(current)) return current;
  return site ?? null;
}

export interface VerifiedSite {
  html: string;
  israel: string | null;
}

/**
 * Is this the company's own site? Double verification: the title (or site name) must contain the
 * company name, and the site must then collect at least 1.5 points from independent signals:
 *   - what the company does (its description) shows on the page: 2+ distinct words = 1, one word = 0.5
 *   - the site shows an Israel signal (homepage, contact or about page)            = 1
 *   - Gemini suggested this domain for this company                                = 1
 *   - the page uses the words of the company's sector                              = 0.5
 * A same-named site abroad, or one that only shares a generic word, stays below 1.5.
 */
async function verifySite(url: string, name: string, tagline: string, sector = "", suggested = false): Promise<VerifiedSite | null> {
  const page = await fetchHtml(url, 7000);
  if (!page) return null;
  // A lapsed domain on a parking/marketplace page still carries the name: never the company's site.
  if (parkedReason(page.finalUrl, page.html)) return null;
  const lower = page.html.toLowerCase();
  const head = (lower.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] ?? "") + " " + (lower.match(/og:site_name"\s+content="([^"]+)"/)?.[1] ?? "");
  const flat = (t: string) => t.replace(/[^a-z0-9]/g, "");
  const key = flat(name.toLowerCase());
  const shortKey = normalizeName(name);
  if (!(flat(head).includes(key) || (shortKey.length >= 4 && flat(head).includes(shortKey)))) return null;

  const words = [...new Set(tagline.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 5 && !STOP.has(w)))];
  const hits = words.map((w) => w.slice(0, 6)).filter((w) => lower.includes(w)).length;
  const israel = await siteIsraelEvidence(page.finalUrl, page.html);
  const score =
    (hits >= 2 ? 1 : hits === 1 ? 0.5 : 0) +
    (israel ? 1 : 0) +
    (suggested ? 1 : 0) +
    (SECTOR_WORDS[sector]?.test(lower) ? 0.5 : 0);
  return score >= 1.5 ? { html: page.html, israel } : null;
}

/** Domains worth trying for a name: "Mint Security" -> mintsecurity.com, mint.security, mintsecurity.io, ... */
export function domainCandidates(name: string): string[] {
  const words = name.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9. ]/g, " ").split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  if (words.length === 1 && /\.[a-z]{2,}$/.test(words[0])) return [words[0]]; // "Tomorrow.io"
  const joined = words.join("").replace(/\./g, "");
  const base = [joined];
  if (words.length > 1) base.push(words.join("-"));
  const short = normalizeName(name);
  const out: string[] = [];
  for (const b of base) for (const tld of [".com", ".ai", ".io", ".co", ".dev", ".co.il"]) out.push(b + tld);
  if (short && short !== joined) {
    for (const tld of [".security", ".com", ".io", ".ai"]) out.push(short + tld);
  }
  for (const pre of ["get", "use", "try"]) out.push(`${pre}${joined}.com`);
  out.push(`${joined}hq.com`);
  return [...new Set(out)];
}

/** No API key needed: try likely domains in parallel, keep the highest-priority one that verifies. */
export async function guessWebsite(name: string, tagline: string, sector = ""): Promise<{ website: string; html: string; israel: string | null } | null> {
  const cands = domainCandidates(name);
  for (let i = 0; i < cands.length; i += 3) {
    const batch = cands.slice(i, i + 3);
    const results = await Promise.all(batch.map((d) => verifySite(`https://${d}`, name, tagline, sector)));
    const hit = results.findIndex(Boolean);
    if (hit >= 0) return { website: `https://${batch[hit]}`, html: results[hit]!.html, israel: results[hit]!.israel };
  }
  return null;
}

const SKIP_DOMAINS = /linkedin|crunchbase|calcalist|globes|wikipedia|google|facebook|x\.com|twitter|techcrunch|ctech/;

/**
 * Website lookup with Gemini. Uses Google Search grounding when the key has quota for it,
 * otherwise asks the model (no search) for its best domain guesses. Either way every
 * suggestion is verified by opening the site, so a wrong guess is simply dropped.
 */
export async function findWebsite(
  name: string, tagline: string, sector = "", opts: { search?: boolean } = { search: true }
): Promise<{ website: string; hqCity?: string; html?: string; israel?: string | null } | null> {
  if (!hasGemini()) return null;
  const desc = tagline ? ` (${tagline})` : "";
  let candidates: string[] = [];
  let hqCity: string | undefined;

  try {
    // Grounding only for a new company (at most 3 a day, gemini-budget.ts); a retry goes straight to the model.
    if (opts.search === false) throw new Error("no grounding for retries");
    const ans = await geminiSearchJson<{ website?: string; hqCity?: string }>(
      `Find the official website of the Israeli technology company "${name}"${desc}.
Return {"website": "https://...", "hqCity": "city in Israel or empty"}. Use {"website": ""} if you are not sure it is the same company.`,
      "website"
    );
    if (ans?.website) candidates.push(ans.website);
    hqCity = ans?.hqCity || undefined;
  } catch {
    // no search quota: fall back to the model's own knowledge
    try {
      const ans = await geminiJson<{ domains: string[] }>(
        `Israeli technology company: "${name}"${desc}. What are the most likely domains of its official website?
List up to 3 domains, most likely first (e.g. "example.com"). Return an empty list if you do not know this company.`,
        { type: "OBJECT", properties: { domains: { type: "ARRAY", items: { type: "STRING" } } }, required: ["domains"] },
        { step: "website" }
      );
      candidates = ans.domains ?? [];
    } catch {
      return null;
    }
  }

  for (const cand of candidates) {
    const domain = domainOf(cand.includes("://") ? cand : `https://${cand}`);
    if (!domain || SKIP_DOMAINS.test(domain)) continue;
    const website = `https://${domain}`;
    const v = await verifySite(website, name, tagline, sector, true);
    if (v) return { website, hqCity, html: v.html, israel: v.israel };
  }
  return null;
}

export async function enrichCompany(companyId: number) {
  const [c] = await db.select().from(companies).where(eq(companies.id, companyId));
  if (!c) return;
  const now = new Date().toISOString();

  if (!c.domain) {
    try {
      // Verified domain guesses first (no Gemini); then Gemini, with grounding only within the daily cap
      // (gemini-budget.ts: 3 a day), otherwise the model's own domain guesses.
      const found = (await guessWebsite(c.name, c.tagline, c.sector).then((w) => (w ? { website: w.website, hqCity: undefined, html: w.html, israel: w.israel } : null))) ??
        (await findWebsite(c.name, c.tagline, c.sector).catch(() => null));
      if (found) {
        await db
          .update(companies)
          .set({
            website: found.website,
            domain: domainOf(found.website),
            logoUrl: await findLogo(found.website, found.html),
            israelEvidence: evidenceAfterSiteCheck(c.israelEvidence, found.israel),
            websiteStatus: "verified",
            websiteCheckedAt: now,
            hqCity: c.hqCity === "Israel" && found.hqCity ? found.hqCity : c.hqCity,
            updatedAt: now,
          })
          .where(eq(companies.id, c.id));
      }
    } catch {
      // try again on the next run
    }
  }

  // Career page scan (existing logic) when a website is known.
  const [fresh] = await db.select().from(companies).where(eq(companies.id, c.id));
  let report = fresh.website || fresh.atsProvider ? await syncCompanyJobs(fresh.slug) : null;

  // No board found: guess tokens on the registry's ATS list.
  if (!report || (report.fetchedCount === 0 && !fresh.atsProvider)) {
    const probe = await probeBoards(fresh.name);
    if (probe) {
      await db
        .update(companies)
        .set({ atsProvider: probe.provider, atsBoardToken: probe.token, updatedAt: now })
        .where(eq(companies.id, c.id));
      report = await syncCompanyJobs(fresh.slug);
    }
  }

  // Open roles located in Israel are evidence too.
  const [after] = await db.select().from(companies).where(eq(companies.id, c.id));
  if (!after.israelEvidence && report && report.israelCount > 0) {
    await db.update(companies).set({ israelEvidence: `${report.israelCount} open jobs in Israel` }).where(eq(companies.id, c.id));
  }

  await db.update(companies).set({ enrichedAt: now }).where(eq(companies.id, c.id));
  return report;
}

/**
 * Re-checks websites found earlier with the current rules. Nothing is deleted: sites that would
 * not pass today are written to data/suspect-websites.csv for a person to review. Confirmed
 * wrong ones go into src/db/overrides.ts.
 */
export async function recheckWebsites(log: (s: string) => void = () => {}) {
  const rows = (await db.select().from(companies)).filter((c) => c.domain && c.origin === "event" && c.websiteStatus !== "manual");
  const suspects: string[] = [];
  let kept = 0;
  const now = new Date().toISOString();
  for (let i = 0; i < rows.length; i += 4) {
    if (i > 0 && i % 40 === 0) log(`  rechecked ${i}/${rows.length} (${suspects.length} unverified so far)`);
    await Promise.all(
      rows.slice(i, i + 4).map(async (c) => {
        const v = await verifySite(c.website || `https://${c.domain}`, c.name, c.tagline, c.sector);
        // Nothing is removed: a site that does not pass today stays, marked "unverified"
        await db.update(companies).set({ websiteStatus: v ? "verified" : "unverified", websiteCheckedAt: now, israelEvidence: c.israelEvidence ?? v?.israel ?? null }).where(eq(companies.id, c.id));
        if (v) kept++;
        else suspects.push([c.name, c.website, c.tagline, c.sector].map((x) => `"${String(x ?? "").replace(/"/g, '""')}"`).join(","));
      })
    );
  }
  const fs = await import("node:fs");
  fs.writeFileSync("data/suspect-websites.csv", ["name,website,description,sector", ...suspects].join("\n"));
  return { kept, suspects: suspects.length, file: "data/suspect-websites.csv" };
}

/**
 * Keep trying for companies whose website is unverified or missing (weekly per company):
 * a verified candidate replaces an unverified site (and the jobs that came from it);
 * if the current site verifies now, it is simply marked verified.
 */
export async function retryWebsites(limit = 20) {
  const weekAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const now = new Date().toISOString();
  const rows = (await db.select().from(companies))
    .filter((c) => (c.websiteStatus === "unverified" || !c.domain) && c.websiteStatus !== "manual" && c.origin !== "portfolio")
    .filter((c) => !c.websiteCheckedAt || c.websiteCheckedAt < weekAgo)
    .slice(0, limit);
  let improved = 0;
  for (const c of rows) {
    const found =
      // Domain guesses first (no Gemini), then the model without grounding.
      (await guessWebsite(c.name, c.tagline, c.sector).then((w) => (w ? { website: w.website, html: w.html, israel: w.israel } : null))) ??
      (await findWebsite(c.name, c.tagline, c.sector, { search: false }).catch(() => null));
    if (!found) {
      await db.update(companies).set({ websiteCheckedAt: now }).where(eq(companies.id, c.id));
      continue;
    }
    const domain = domainOf(found.website);
    if (domain === c.domain) {
      await db.update(companies).set({ websiteStatus: "verified", websiteCheckedAt: now, israelEvidence: c.israelEvidence ?? found.israel ?? null }).where(eq(companies.id, c.id));
    } else {
      await db
        .update(companies)
        .set({
          website: found.website,
          domain,
          logoUrl: await findLogo(found.website, found.html),
          israelEvidence: evidenceAfterSiteCheck(c.israelEvidence, found.israel),
          websiteStatus: "verified",
          websiteCheckedAt: now,
          atsProvider: null,
          atsBoardToken: null,
          atsComeetUid: null,
          atsComeetToken: null,
          careersUrl: null,
          enrichedAt: null, // career page scanned again from the new site
        })
        .where(eq(companies.id, c.id));
      if (c.domain) await db.delete(jobPostings).where(eq(jobPostings.companyId, c.id));
    }
    improved++;
  }
  return { tried: rows.length, improved };
}

/** Enrich companies that have never been enriched, a few at a time. */
export async function enrichPending(limit = 40, concurrency = 6) {
  const pending = await db.select().from(companies).where(isNull(companies.enrichedAt)).limit(limit);
  let withJobs = 0;
  // A few companies at a time: each one fetches several websites and boards.
  for (let i = 0; i < pending.length; i += concurrency) {
    const results = await Promise.all(pending.slice(i, i + concurrency).map((c) => enrichCompany(c.id).catch(() => null)));
    withJobs += results.filter((r) => r && r.fetchedCount > 0).length;
  }
  return { processed: pending.length, withJobs };
}

export async function countPendingEnrichment() {
  return (await db.select({ id: companies.id }).from(companies).where(isNull(companies.enrichedAt))).length;
}

/** Apply manual website corrections (src/db/overrides.ts). */
export async function applyWebsiteOverrides() {
  const { WEBSITE_OVERRIDES } = await import("@/db/overrides");
  let changed = 0;
  for (const [name, website] of Object.entries(WEBSITE_OVERRIDES)) {
    const domain = domainOf(website);
    const [c] = (await db.select().from(companies)).filter((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!c || c.domain === domain) continue;
    const page = await fetchHtml(website, 10000);
    await db
      .update(companies)
      .set({
        website: `https://${domain}`,
        domain,
        logoUrl: page ? await findLogo(page.finalUrl, page.html) : null,
        israelEvidence: "manual correction",
        websiteStatus: "manual",
        atsProvider: null,
        atsBoardToken: null,
        atsComeetUid: null,
        atsComeetToken: null,
        careersUrl: null,
        enrichedAt: null, // career page is scanned again from the right site
        updatedAt: new Date().toISOString(),
      })
      .where(eq(companies.id, c.id));
    await db.delete(jobPostings).where(eq(jobPostings.companyId, c.id)); // jobs came from the wrong site
    changed++;
  }
  return changed;
}
