/**
 * Two grounded checks on new companies from the news, sharing one budget of searches per full run:
 * 1. Origin search, only for companies first reported outside the trusted Israeli outlets whose article did not say
 *    they are Israeli (hidden as NOT_ISRAELI_IN_SOURCE): Gemini with Google Search names a page and quotes it. The
 *    quote counts only after the page is fetched here and really contains it, next to the company's name, and states
 *    an Israeli origin (Israeli, Israeli-founded, based or headquartered in Israel), not just an office there. Then
 *    the company becomes visible with the quote and URL in israel_evidence; otherwise it stays hidden.
 * 2. Foreign check, for companies created visible because a trusted Israeli outlet reported them: hidden for review
 *    (FOREIGN_PER_SOURCE) only when a fetched page states a base outside Israel next to the name, with no Israeli link
 *    around it, and the model finds no Israeli founders and no R&D in Israel. Otherwise they stay visible.
 * Each company is searched at most twice (origin, a week apart) or once (foreign), within 45 days of its creation.
 * Before any search, the text the Atlas already holds is read for free (confirmOriginsFromStoredText): headlines and
 * summaries of news_signals that name the company, and the article that created it.
 */
import { and, asc, eq, isNotNull, isNull, like } from "drizzle-orm";
import { db } from "@/db";
import { acquisitions, companies, fundingRounds, meta, newsSignals, syncLogs } from "@/db/schema";
import { geminiSearchJson, hasGemini, searchAvailable, GeminiQuotaError } from "./gemini";
import { NOT_ISRAELI_IN_SOURCE, SUSPECT_NAME_PREFIX } from "./company-guards";
import { OUTLET_EVIDENCE_PREFIX } from "./outlets";
import { fetchHtml } from "./logo";
import { normalizeName } from "./ingest";
import { mentionsCompanyName } from "./news-visibility";
import { companyIsBuyer, originSentence, plainText } from "./origin-text";
import { decodeGoogleNewsUrl, GOOGLE_GAP_MS, isGoogleNewsLink } from "./google-news-url";

export const MAX_SEARCHES_PER_RUN = 10;
export const FOREIGN_PER_SOURCE = "pending review: foreign company per a source";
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

async function readState(id: number, kind = "origin_check"): Promise<(CheckState & { quote?: string; url?: string; result?: string }) | null> {
  const [m] = await db.select().from(meta).where(eq(meta.key, `${kind}:${id}`));
  try {
    return m ? JSON.parse(m.value) : null;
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

async function writeState(id: number, kind: string, value: object) {
  const v = JSON.stringify(value);
  await db.insert(meta).values({ key: `${kind}:${id}`, value: v }).onConflictDoUpdate({ target: meta.key, set: { value: v } });
}

/** Words that state a base outside Israel: "New York-based", "headquartered in London", "a Berlin company". */
const FOREIGN_BASE = /\b(based in|headquartered in|founded in|[a-z][a-z .]+-based)\b/i;
const ISRAEL_LINK = /\b(israel|israeli|tel[- ]aviv|jerusalem|haifa|herzliya|ramat gan|petah tikva|ra'?anana|netanya|rehovot|yokneam|be'?er sheva)\b/i;

/**
 * The checks on a foreign-origin answer, against the page we fetched: a direct http(s) page; the quote word for word,
 * the company's name within 300 characters, the quote naming a base, and no Israeli link within 600 characters of it.
 * Returns the reason it fails, or null when the page shows a foreign company.
 */
export function foreignEvidenceProblem(name: string, quote: string, url: string, text: string): string | null {
  if (!/^https?:\/\//i.test(url) || /(news\.google|vertexaisearch|google\.com\/(url|search))/i.test(url)) return "no direct source URL";
  if (!FOREIGN_BASE.test(quote) || ISRAEL_LINK.test(quote)) return "the quote does not state a base outside Israel";
  const q = flat(quote);
  const at = text.indexOf(q);
  if (at < 0) return "the quote is not on the page";
  if (!text.slice(Math.max(0, at - 300), at + q.length + 300).includes(flat(name))) return "the company's name is not next to the quote";
  if (ISRAEL_LINK.test(text.slice(Math.max(0, at - 600), at + q.length + 600))) return "the page links the company to Israel";
  return null;
}

interface ForeignAnswer {
  foreign?: boolean | null;
  israeli_founders?: boolean | null;
  israel_rnd?: boolean | null;
  quote?: string | null;
  url?: string | null;
}

const FOREIGN_PROMPT = (name: string, what: string, article: string) => `An Israeli news outlet reported a deal of the company "${name}" (${what || "no description"}): ${article}
Search the web. Is it a foreign company with no Israeli link? Answer only from pages that state it.
Return {"foreign": true|false|null, "israeli_founders": true|false|null, "israel_rnd": true|false|null, "quote": "<the shortest sentence part from one page, word for word, that names the company and says where it is based or headquartered>", "url": "<that page's own URL>"}.
foreign=true only if the company is based outside Israel AND you found no Israeli founder AND no R&D center or team in Israel. If unsure, return {"foreign": null}. Do not guess.`;

async function searchOrigin(c: typeof companies.$inferSelect, now: number) {
  const state = await readState(c.id);
  let problem: string | null = "no answer";
  let found: { quote: string; url: string } | null = null;
  let failed = false;
  try {
    const a = await geminiSearchJson<Answer>(PROMPT(c.name, c.tagline, (await creatingSource(c.id)) ?? "unknown"), "origin");
    if (a?.israeli && a.quote && a.url) {
      const page = await fetchHtml(a.url, 10000);
      problem = page ? originEvidenceProblem(c.name, a.quote, a.url, pageText(page.html)) : "the page could not be fetched";
      if (!problem) found = { quote: a.quote.trim(), url: page!.finalUrl || a.url };
    } else problem = "no page states it";
  } catch (e) {
    // A budget limit, 402 or 429: nothing was checked; the company keeps its state for a later run.
    if (e instanceof GeminiQuotaError) return { failed: false, changed: false, skipped: e.message };
    failed = true;
    problem = "search failed";
  }
  const iso = new Date(now).toISOString();
  await writeState(c.id, "origin_check", { checks: (state?.checks ?? 0) + 1, last: iso, result: problem ?? "confirmed" });
  if (found) {
    await db.update(companies)
      .set({ hiddenReason: null, israelEvidence: `Israeli origin: "${found.quote}" (${found.url})`, updatedAt: iso })
      .where(and(eq(companies.id, c.id), eq(companies.hiddenReason, NOT_ISRAELI_IN_SOURCE)));
  }
  return { failed, changed: !!found };
}

async function searchForeign(c: typeof companies.$inferSelect, now: number) {
  let problem: string | null = "no answer";
  let found: { quote: string; url: string } | null = null;
  let failed = false;
  try {
    const a = await geminiSearchJson<ForeignAnswer>(FOREIGN_PROMPT(c.name, c.tagline, (await creatingSource(c.id)) ?? "unknown"), "origin");
    if (a?.foreign === true && a.israeli_founders === false && a.israel_rnd === false && a.quote && a.url) {
      const page = await fetchHtml(a.url, 10000);
      problem = page ? foreignEvidenceProblem(c.name, a.quote, a.url, pageText(page.html)) : "the page could not be fetched";
      if (!problem) found = { quote: a.quote.trim(), url: page!.finalUrl || a.url };
    } else problem = "not shown to be foreign";
  } catch (e) {
    // A budget limit, 402 or 429: nothing was checked; the company keeps its state for a later run.
    if (e instanceof GeminiQuotaError) return { failed: false, changed: false, skipped: e.message };
    failed = true;
    problem = "search failed";
  }
  const iso = new Date(now).toISOString();
  // A failed search may be tried again next run; an answer is final.
  if (!failed) await writeState(c.id, "foreign_check", { checks: 1, last: iso, result: problem ?? "foreign", quote: found?.quote, url: found?.url });
  if (found) {
    await db.update(companies).set({ hiddenReason: FOREIGN_PER_SOURCE, updatedAt: iso })
      .where(and(eq(companies.id, c.id), isNull(companies.hiddenReason)));
  }
  return { failed, changed: !!found };
}

/** Hidden, not pending: the only deals stored for the company are its own purchases of other companies. */
export const BUYER_NOT_TARGET = "not a startup event: the company is the buyer in its only deal";
export const ARTICLE_READS_PER_RUN = 15;

/** A publisher URL for a stored Google News link (no model; the link itself when it cannot be decoded). */
async function publisherUrl(url: string): Promise<string> {
  if (!isGoogleNewsLink(url)) return url;
  const d = await decodeGoogleNewsUrl(url);
  await new Promise((r) => setTimeout(r, GOOGLE_GAP_MS));
  return d.url ?? url;
}

/**
 * Free origin check for companies hidden as NOT_ISRAELI_IN_SOURCE, before any grounded search:
 * 1. A company whose only stored deals are headlines that make it the buyer ("Cellebrite acquires Vetric") gets
 *    BUYER_NOT_TARGET: it stays hidden and leaves the origin list.
 * 2. Headlines and summaries already in news_signals that name the company (matched to it, or naming it as a whole
 *    word), then the article that created it (read once): the first sentence that states its Israeli origin next to
 *    its name (origin-text.ts) makes it visible, with that sentence and URL in israel_evidence.
 */
export async function confirmOriginsFromStoredText(log: (s: string) => void = () => {}) {
  const hidden = await db.select().from(companies).where(eq(companies.hiddenReason, NOT_ISRAELI_IN_SOURCE));
  if (!hidden.length) return { checked: 0, confirmed: 0, buyers: 0, articlesRead: 0 };
  const signals = await db.select({ id: newsSignals.id, title: newsSignals.title, summary: newsSignals.summary, url: newsSignals.url, matched: newsSignals.matchedCompanyId })
    .from(newsSignals);
  const now = new Date().toISOString();
  let confirmed = 0, buyers = 0, articlesRead = 0;
  for (const c of hidden) {
    const short = normalizeName(c.name);
    const rounds = await db.select({ id: fundingRounds.id }).from(fundingRounds).where(eq(fundingRounds.companyId, c.id));
    const exits = await db.select().from(acquisitions).where(eq(acquisitions.targetCompanyId, c.id));
    if (!rounds.length && exits.length && exits.every((a) => a.summary && companyIsBuyer(c.name, a.summary, short))) {
      await db.update(companies).set({ hiddenReason: BUYER_NOT_TARGET, updatedAt: now })
        .where(and(eq(companies.id, c.id), eq(companies.hiddenReason, NOT_ISRAELI_IN_SOURCE)));
      buyers++;
      log(`  ${c.name}: the buyer in its only deal ("${exits[0].summary}"), stays hidden`);
      continue;
    }
    const names = (t: string) => mentionsCompanyName(t, c.name) || (short.length >= 4 && mentionsCompanyName(t, short));
    let found: { quote: string; url: string } | null = null;
    for (const sg of signals) {
      const text = `${sg.title}. ${sg.summary ?? ""}`;
      if (sg.matched !== c.id && !names(text)) continue;
      const quote = originSentence(c.name, text, short);
      if (quote) { found = { quote, url: sg.url }; break; }
    }
    const state = await readState(c.id, "origin_text");
    if (!found && !state && articlesRead < ARTICLE_READS_PER_RUN) {
      const source = await creatingSource(c.id);
      if (source) {
        articlesRead++;
        const url = await publisherUrl(source);
        const page = isGoogleNewsLink(url) ? null : await fetchHtml(url, 12000);
        const quote = page ? originSentence(c.name, plainText(page.html), short) : null;
        if (quote) found = { quote, url: page!.finalUrl || url };
        await writeState(c.id, "origin_text", { checks: 1, last: now, result: quote ? "confirmed" : page ? "not stated next to the name" : "article not read", url });
      }
    }
    if (found) {
      const url = await publisherUrl(found.url);
      await db.update(companies)
        .set({ hiddenReason: null, israelEvidence: `Israeli origin: "${found.quote}" (${url})`, updatedAt: now })
        .where(and(eq(companies.id, c.id), eq(companies.hiddenReason, NOT_ISRAELI_IN_SOURCE)));
      confirmed++;
      log(`  ${c.name}: Israeli origin from stored text: "${found.quote}" (${url})`);
    }
  }
  return { checked: hidden.length, confirmed, buyers, articlesRead };
}

export async function verifyNewCompanyOrigins(max = MAX_SEARCHES_PER_RUN) {
  // Free first: text already stored. Only companies still hidden after it are searched.
  const fromText = await confirmOriginsFromStoredText();
  if (!hasGemini()) return { status: "skipped", reason: "GEMINI_API_KEY not set", searched: 0, fromText };
  const now = Date.now();
  const newest = (a: { createdAt: string | null }, b: { createdAt: string | null }) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "");
  const hidden = (await db.select().from(companies).where(eq(companies.hiddenReason, NOT_ISRAELI_IN_SOURCE))).sort(newest);
  const fromOutlets = (await db.select().from(companies)
    .where(and(isNull(companies.hiddenReason), like(companies.israelEvidence, `${OUTLET_EVIDENCE_PREFIX}%`)))).sort(newest);
  let searched = 0, failed = 0, confirmed = 0, foreign = 0;
  let skipped: string | null = null;
  for (const c of hidden) {
    if (searched >= max || !searchAvailable()) break;
    if (!dueForCheck(c.createdAt, await readState(c.id), now)) continue;
    searched++;
    const r = await searchOrigin(c, now);
    if ("skipped" in r && r.skipped) { searched--; skipped = r.skipped; break; }
    if (r.failed) failed++;
    if (r.changed) confirmed++;
  }
  for (const c of fromOutlets) {
    if (skipped || searched >= max || !searchAvailable()) break;
    if (!dueForCheck(c.createdAt, null, now) || (await readState(c.id, "foreign_check"))) continue;
    searched++;
    const r = await searchForeign(c, now);
    if ("skipped" in r && r.skipped) { searched--; skipped = r.skipped; break; }
    if (r.failed) failed++;
    if (r.changed) foreign++;
  }
  const status = searched > 0 && failed === searched ? "error" : failed ? "partial" : "success";
  await db.insert(syncLogs).values({
    syncType: "origin_check",
    status,
    itemsProcessed: confirmed + foreign,
    message: `Stored text: ${fromText.confirmed} confirmed Israeli, ${fromText.buyers} only the buyer in their deal (${fromText.articlesRead} articles read). ` +
      `${searched} searches: ${confirmed} hidden companies confirmed Israeli and made visible, ${foreign} outlet-reported companies shown to be foreign and hidden for review.${skipped ? ` Stopped: ${skipped}.` : ""}`,
    createdAt: new Date().toISOString(),
  });
  return { status: status === "partial" ? "success" : status, searched, confirmed, foreign, failed, skipped, fromText };
}

/** For the health report: hidden new companies, newest first, with the article that created them. */
export async function hiddenNewCompanies(limit = 25) {
  const list = async (reason: string, kind: string) => {
    const rows = await db.select({ id: companies.id, name: companies.name, slug: companies.slug, createdAt: companies.createdAt })
      .from(companies).where(eq(companies.hiddenReason, reason));
    rows.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
    const items = [];
    for (const r of rows.slice(0, limit)) {
      const st = await readState(r.id, kind);
      items.push({
        name: r.name, slug: r.slug, added_at: r.createdAt, source_url: await creatingSource(r.id), searched_at: st?.last ?? null,
        ...(kind === "foreign_check" ? { foreign_quote: st?.quote ?? null, foreign_url: st?.url ?? null } : {}),
      });
    }
    return { count: rows.length, items };
  };
  // Names that read like a description, a known foreign company or an investor (company-guards suspectNameReason).
  const suspectRows = await db.select({ id: companies.id, name: companies.name, slug: companies.slug, createdAt: companies.createdAt, reason: companies.hiddenReason })
    .from(companies).where(like(companies.hiddenReason, `${SUSPECT_NAME_PREFIX}%`));
  suspectRows.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  const suspectItems = [];
  for (const r of suspectRows.slice(0, limit)) {
    suspectItems.push({ name: r.name, slug: r.slug, added_at: r.createdAt, source_url: await creatingSource(r.id), reason: (r.reason ?? "").replace(/^pending review: /, "") });
  }
  return {
    origin_not_confirmed: await list(NOT_ISRAELI_IN_SOURCE, "origin_check"),
    foreign_per_source: await list(FOREIGN_PER_SOURCE, "foreign_check"),
    suspect_name: { count: suspectRows.length, items: suspectItems },
  };
}
