/**
 * New companies hidden because their article did not say they are Israeli (NOT_ISRAELI_IN_SOURCE) get one search
 * for their origin: Gemini with Google Search names a page and quotes it. The quote counts only after the page is
 * fetched here and really contains it, next to the company's name, and the quote states an Israeli origin (Israeli,
 * Israeli-founded, based or headquartered in Israel), not just an office there. Then the company becomes visible
 * and the quote and its URL are kept in israel_evidence. Otherwise it stays hidden, unchanged, on the review list.
 * Each company is searched at most twice, a week apart, within 45 days of its creation; at most 8 searches a night.
 */
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { acquisitions, companies, fundingRounds, meta, syncLogs } from "@/db/schema";
import { geminiSearchJson, hasGemini, searchAvailable } from "./gemini";
import { NOT_ISRAELI_IN_SOURCE } from "./company-guards";
import { fetchHtml } from "./logo";

export const MAX_SEARCHES_PER_RUN = 8;
const RECHECK_DAYS = 7;
const MAX_CHECKS = 2;
const WINDOW_DAYS = 45;
const DAY = 24 * 3600 * 1000;

/** Words that state where a company comes from. An office, R&D center or team in Israel is not an origin. */
const ORIGIN =
  /\b(israeli|israel-based|israeli-founded|founded in israel|headquartered in (israel|tel aviv|jerusalem|haifa|herzliya)|based in (israel|tel aviv|jerusalem|haifa|herzliya|ramat gan|petah tikva|ra'?anana|netanya|rehovot|yokneam)|(tel aviv|jerusalem|haifa|herzliya|ramat gan|petah tikva|ra'?anana|netanya|rehovot|yokneam)[- ]based)\b/i;
const NOT_ORIGIN = /\b(office|offices|r&d|development cent(er|re)|subsidiary|branch|unit|team|lab)\b/i;

export function statesIsraeliOrigin(quote: string): boolean {
  const q = quote.trim();
  if (q.length < 8 || !ORIGIN.test(q)) return false;
  // "an R&D center in Tel Aviv" or "its Israeli office" describes a foreign company's presence, not its origin.
  return !NOT_ORIGIN.test(q) || /\b(israeli[- ](startup|company|founded)|founded in israel|israel-based)\b/i.test(q);
}

const flat = (t: string) => t.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();

/** Visible text of a page, for matching a quote: no scripts, styles or tags; entities decoded. */
export function pageText(html: string): string {
  return flat(
    html
      .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&#x27;|&rsquo;|&lsquo;/g, "'")
  );
}

/**
 * The checks on what the model said, against the page we fetched ourselves: an http(s) page that is not a search or
 * redirect link; the quote word for word in its text; the company's name within 300 characters of the quote; and the
 * quote stating an Israeli origin. Returns the reason it fails, or null when the evidence holds.
 */
export function originEvidenceProblem(name: string, quote: string, url: string, text: string): string | null {
  if (!/^https?:\/\//i.test(url) || /(news\.google|vertexaisearch|google\.com\/(url|search))/i.test(url)) return "no direct source URL";
  if (!statesIsraeliOrigin(quote)) return "the quote does not state an Israeli origin";
  const q = flat(quote);
  const at = text.indexOf(q);
  if (at < 0) return "the quote is not on the page";
  const around = text.slice(Math.max(0, at - 300), at + q.length + 300);
  if (!around.includes(flat(name))) return "the company's name is not next to the quote";
  return null;
}

interface Answer {
  israeli?: boolean | null;
  quote?: string | null;
  url?: string | null;
}

const PROMPT = (name: string, what: string, article: string) => `Is the company "${name}" (${what || "no description"}) an Israeli or Israeli-founded company?
It was named in this news article: ${article}
Search the web. Answer only from a page that states it: a news article, a press release or the company's own site.
Return {"israeli": true|false|null, "quote": "<the shortest sentence part from that page, word for word, that names the company and says it is Israeli, Israeli-founded, or based in an Israeli city>", "url": "<that page's own URL>"}.
An office, R&D center or team in Israel is not enough. If no page states it, return {"israeli": null, "quote": null, "url": null}. Do not guess.`;

type CheckState = { checks: number; last: string };

async function readState(id: number): Promise<CheckState | null> {
  const [m] = await db.select().from(meta).where(eq(meta.key, `origin_check:${id}`));
  try {
    return m ? (JSON.parse(m.value) as CheckState) : null;
  } catch {
    return null;
  }
}

/** Due for a search: created in the last 45 days, searched fewer than twice, the last time over a week ago. */
export function dueForCheck(createdAt: string | null, state: CheckState | null, now: number): boolean {
  if (!createdAt || now - new Date(createdAt).getTime() > WINDOW_DAYS * DAY) return false;
  if (!state) return true;
  return state.checks < MAX_CHECKS && now - new Date(state.last).getTime() >= RECHECK_DAYS * DAY;
}

/** The article that created the company: its earliest round or exit with a source. */
export async function creatingSource(companyId: number): Promise<string | null> {
  const [r] = await db.select({ url: fundingRounds.sourceUrl }).from(fundingRounds)
    .where(and(eq(fundingRounds.companyId, companyId), isNotNull(fundingRounds.sourceUrl))).orderBy(asc(fundingRounds.id)).limit(1);
  if (r?.url) return r.url;
  const [a] = await db.select({ url: acquisitions.sourceUrl }).from(acquisitions)
    .where(and(eq(acquisitions.targetCompanyId, companyId), isNotNull(acquisitions.sourceUrl))).orderBy(asc(acquisitions.id)).limit(1);
  return a?.url ?? null;
}

export async function verifyHiddenOrigins(max = MAX_SEARCHES_PER_RUN) {
  if (!hasGemini()) return { status: "skipped", reason: "GEMINI_API_KEY not set", searched: 0 };
  const now = Date.now();
  const hidden = await db.select().from(companies).where(eq(companies.hiddenReason, NOT_ISRAELI_IN_SOURCE));
  let searched = 0, confirmed = 0, failed = 0;
  const unconfirmed: string[] = [];
  for (const c of hidden.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))) {
    if (searched >= max || !searchAvailable()) break;
    const state = await readState(c.id);
    if (!dueForCheck(c.createdAt, state, now)) continue;
    searched++;
    let problem: string | null = "no answer";
    let found: { quote: string; url: string } | null = null;
    try {
      const article = (await creatingSource(c.id)) ?? "unknown";
      const a = await geminiSearchJson<Answer>(PROMPT(c.name, c.tagline, article));
      if (a?.israeli && a.quote && a.url) {
        const page = await fetchHtml(a.url, 10000);
        problem = page ? originEvidenceProblem(c.name, a.quote, a.url, pageText(page.html)) : "the page could not be fetched";
        if (!problem) found = { quote: a.quote.trim(), url: page!.finalUrl || a.url };
      } else {
        problem = "no page states it";
      }
    } catch {
      failed++;
      problem = "search failed";
    }
    const iso = new Date(now).toISOString();
    await db.insert(meta).values({ key: `origin_check:${c.id}`, value: JSON.stringify({ checks: (state?.checks ?? 0) + 1, last: iso, result: problem ?? "confirmed" }) })
      .onConflictDoUpdate({ target: meta.key, set: { value: JSON.stringify({ checks: (state?.checks ?? 0) + 1, last: iso, result: problem ?? "confirmed" }) } });
    if (found) {
      confirmed++;
      await db.update(companies)
        .set({ hiddenReason: null, israelEvidence: `Israeli origin: "${found.quote}" (${found.url})`, updatedAt: iso })
        .where(and(eq(companies.id, c.id), eq(companies.hiddenReason, NOT_ISRAELI_IN_SOURCE)));
    } else {
      unconfirmed.push(c.name);
    }
  }
  await db.insert(syncLogs).values({
    syncType: "origin_check",
    status: searched > 0 && failed === searched ? "error" : failed ? "partial" : "success",
    itemsProcessed: confirmed,
    message: `Searched ${searched} hidden new companies: ${confirmed} confirmed Israeli and made visible, ${searched - confirmed} still hidden.`,
    createdAt: new Date().toISOString(),
  });
  return { status: searched > 0 && failed === searched ? "error" : "success", searched, confirmed, stillHidden: unconfirmed.length };
}

/** For the health report: companies still hidden for this reason, newest first, with the article that created them. */
export async function hiddenOriginList(limit = 25) {
  const rows = await db.select({ id: companies.id, name: companies.name, slug: companies.slug, createdAt: companies.createdAt })
    .from(companies).where(eq(companies.hiddenReason, NOT_ISRAELI_IN_SOURCE));
  rows.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  const out = [];
  for (const r of rows.slice(0, limit)) {
    const state = await readState(r.id);
    out.push({ name: r.name, slug: r.slug, added_at: r.createdAt, source_url: await creatingSource(r.id), searched_at: state?.last ?? null });
  }
  return { count: rows.length, items: out };
}
