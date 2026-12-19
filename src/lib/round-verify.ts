/**
 * Second-source verification for funding rounds.
 *
 * The first source (e.g. a running list of rounds) often omits investors. For each round this
 * finds independent articles about the same round, extracts investors and missing fields, and
 * keeps only what is literally written in an article that matches the round:
 *
 *   sources:  first without grounding: headlines already in the Atlas (news_signals), Google News search around
 *             the round date, the company's own news/press pages. Only when none matches, and only for a round
 *             added in the last 7 days with a disclosed amount: one grounded search (at most 5 a day, gemini-budget.ts)
 *   match:    the article names the company and, if the amount is known, states the same amount (±10%)
 *   extract:  Gemini (structured output) from the article text; heuristics without a key
 *   guard:    an investor is kept only if its name appears verbatim in that article
 *
 * Results: round_investors.source_count / source_urls per investor, and
 * funding_rounds.verify_status / verify_sources / verified_at per round.
 */
import { isRoundupSource, promoteAnnouncement } from "./roundup";
import { XMLParser } from "fast-xml-parser";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { companies, fundingRounds, newsSignals, roundInvestors, syncLogs } from "@/db/schema";
import { fetchArticleText } from "./deal-extractor";
import { fetchHtml } from "./logo";
import { geminiJson, geminiSearchJson, hasGemini, searchAvailable } from "./gemini";
import { domainOf, normalizeName, recomputeCompany, resolveInvestor } from "./ingest";
import { slugify } from "./format";
import { applyRoundTypeFromArticles, roundTypeFromArticles, roundTypeUnknown, withTypeNote } from "./round-type-text";

interface Article {
  url: string;
  source: string;
  text: string;
}

interface Extracted {
  about_this_round: boolean;
  amount_musd?: number | null;
  round?: string | null;
  valuation_musd?: number | null;
  lead_investors?: string[];
  investors?: string[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const addDays = (d: string, n: number) => {
  const t = new Date(d.length === 7 ? `${d}-15` : d);
  t.setDate(t.getDate() + n);
  return t.toISOString().slice(0, 10);
};

/* ---------- finding articles ---------- */

/** Google News stopped answering (rate limit): the round is left for later, not marked "no article". */
export class NewsUnavailable extends Error {}

// Google News throttles bursts: one request at a time, with a pause between requests.
let lastNewsRequest = 0;
async function newsFetch(url: string) {
  const wait = lastNewsRequest + 2500 - Date.now();
  if (wait > 0) await sleep(wait);
  lastNewsRequest = Date.now();
  const res = await fetch(url, {
    cache: "no-store", signal: AbortSignal.timeout(10_000),
    headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36" },
  }).catch(() => null);
  if (!res || res.status === 429 || res.status === 503 || res.status === 403) throw new NewsUnavailable(`Google News HTTP ${res?.status ?? "error"}`);
  const text = await res.text().catch(() => "");
  if (!/<rss|<channel/i.test(text)) throw new NewsUnavailable("Google News returned no feed");
  return text;
}

/** Google News article links redirect to the publisher; resolve them, or decode older-format ids. */
async function resolveGoogleNews(link: string): Promise<string | null> {
  try {
    const res = await fetch(link, { redirect: "follow", cache: "no-store", headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(8_000) });
    if (res.url && !/news\.google\.com/.test(res.url)) return res.url;
    const html = await res.text();
    const m = html.match(/data-n-au="([^"]+)"/) || html.match(/<a[^>]+href="(https?:\/\/(?!news\.google)[^"]+)"/);
    if (m) return m[1];
  } catch {
    // fall through
  }
  try {
    const id = link.split("/articles/")[1]?.split("?")[0];
    if (!id) return null;
    const raw = Buffer.from(id.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("latin1");
    const m = raw.match(/https?:\/\/[\x21-\x7e]+/);
    return m ? m[0] : null;
  } catch {
    return null;
  }
}

export async function newsArticles(company: string, date: string, amountUsd: number | null): Promise<{ url: string; source: string; text?: string }[]> {
  const window = `after:${addDays(date, -20)} before:${addDays(date, 30)}`;
  const queries = [`"${company}" raises OR funding OR investment ${window}`];
  if (amountUsd) queries.push(`"${company}" ${Math.round(amountUsd / 1e6)} million ${window}`);
  const out: { url: string; source: string; text?: string }[] = [];
  const seenTitles = new Set<string>();
  for (const q of queries) {
    const xml = await newsFetch(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`);
    const parsed = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_" }).parse(xml);
    const raw = parsed?.rss?.channel?.item ?? [];
    for (const it of (Array.isArray(raw) ? raw : [raw]).slice(0, 6)) {
      const title = String(it?.title ?? "").replace(/\s+-\s+[^-]+$/, "").trim();
      if (!title || seenTitles.has(title.toLowerCase())) continue;
      seenTitles.add(title.toLowerCase());
      const link = String(it?.link ?? "");
      const source = typeof it?.source === "object" ? String(it.source["#text"] ?? "") : String(it?.source ?? "");
      const desc = String(it?.description ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&amp;/g, " ");
      const resolved = link ? await resolveGoogleNews(link) : null;
      // Headline and summary are a source too (publishers usually name the lead investor in the headline)
      out.push(resolved ? { url: resolved, source: source || domainOf(resolved), text: `${title}. ${desc}` } : { url: link, source, text: `${title}. ${desc}` });
      if (out.length >= 6) return out;
    }
  }
  return out;
}

/** Funding announcements on the company's own site (news, press, blog pages). */
async function companyPressArticles(website: string): Promise<{ url: string; source: string }[]> {
  if (!website) return [];
  const base = website.replace(/\/$/, "");
  const own = domainOf(base);
  const out: { url: string; source: string }[] = [];
  for (const path of ["/news", "/press", "/newsroom", "/blog", "/company/news"]) {
    const page = await fetchHtml(base + path, 6000);
    if (!page) continue;
    for (const m of page.html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      const text = m[2].replace(/<[^>]+>/g, " ");
      if (!/raise|funding|series [a-h]|seed round|investment/i.test(text + m[1])) continue;
      try {
        const abs = new URL(m[1], page.finalUrl).toString();
        if (domainOf(abs) === own && !out.some((o) => o.url === abs)) out.push({ url: abs, source: own });
      } catch {
        // bad href
      }
      if (out.length >= 2) return out;
    }
  }
  return out;
}

/* ---------- reading an article ---------- */

const EXTRACT_SCHEMA = {
  type: "OBJECT",
  properties: {
    about_this_round: { type: "BOOLEAN" },
    amount_musd: { type: "NUMBER", nullable: true },
    round: { type: "STRING", nullable: true },
    valuation_musd: { type: "NUMBER", nullable: true },
    lead_investors: { type: "ARRAY", items: { type: "STRING" } },
    investors: { type: "ARRAY", items: { type: "STRING" } },
  },
  required: ["about_this_round"],
};

/** Words that show an article names investors: only then is a model call worth its tokens. */
export const INVESTOR_WORDS = /\b(led by|co-led|participation|participated|investors?|backed by|joined by|venture|capital|partners)\b/i;

async function extract(article: Article, company: string, amountUsd: number | null, date: string): Promise<Extracted | null> {
  if (hasGemini() && INVESTOR_WORDS.test(article.text)) {
    const prompt = `Article text below. Question: does it report the funding round of "${company}" announced around ${date}${
      amountUsd ? ` (about $${Math.round(amountUsd / 1e6)}M)` : ""
    }? If yes, extract that round only: amount and valuation in millions of USD, round type, lead investors, and other participating investors.
Only list names that are written in the text. Do not include the company itself, acquirers, customers, or investors in earlier rounds.

ARTICLE:
${article.text.slice(0, 10000)}`;
    // One attempt, no waiting: a quota, credit, budget or timeout error falls back to the heuristics below.
    try {
      return await geminiJson<Extracted>(prompt, EXTRACT_SCHEMA, { step: "round_verify" });
    } catch {
      // fall through
    }
  }
  return heuristicExtract(article.text);
}

/**
 * Without a model: "led by X" (a description before the name is dropped: "led by Israeli venture capital firm
 * Cyberstarts" → Cyberstarts), "participation from A, B and C", "other investors include A, B and C".
 */
export function heuristicExtract(t: string): Extracted {
  const rawLead = t.match(/led by ([A-Z][\w&.\- ]{2,80}?)(?:,| with| and |\.|;)/)?.[1];
  const lead = rawLead ? rawLead.replace(/^.*\b(?:firm|fund|investor|giant|company|group|arm)\s+(?=[A-Z])/, "").trim() : undefined;
  const lists = [
    t.match(/participation (?:from|of) ([^.]{3,240})\./)?.[1],
    t.match(/\b(?:other |new |additional )?investors (?:include|including) ([^.]{3,240})\./i)?.[1],
  ];
  const others = lists
    .flatMap((part) => (part ? part.replace(/,?\s+(?:alongside|as well as|along with)\s+(?:all |the )?(?:of )?(?:the )?(?:company's |its )?existing investors.*$/i, "").split(/,| and /) : []))
    .map((s) => s.replace(/^(existing investors?|new investors?)\s*/i, "").trim())
    .filter((s) => /^[A-Z]/.test(s) && s.length < 60);
  return { about_this_round: Boolean(lead || others.length), lead_investors: lead ? [lead] : [], investors: [...new Set(others)] };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The article says in so many words that this investor led the round: "led by [a description of] Name",
 * "co-led by A and Name", "Name led / co-led / is leading the round", "Name, the lead investor". Same sentence.
 */
export function leadWrittenIn(text: string, name: string): boolean {
  const n = `(?<![\\w])${escapeRe(name.trim()).replace(/\s+/g, "\\s+")}(?![\\w])`;
  const re = [
    new RegExp(`\\b(?:co-)?led by\\b(?:(?!\\.\\s)[^;]){0,90}?${n}`, "i"), // within the sentence; "J.P. Morgan" keeps its dots
    new RegExp(`${n}[^.;]{0,40}?\\b(?:led|co-led|leads|is leading|was leading)\\b(?! by)`, "i"),
    new RegExp(`\\blead investors?\\b[^.;]{0,40}?${n}|${n}[^.;]{0,40}?\\blead investors?\\b`, "i"),
  ];
  return re.some((r) => r.test(text));
}

/* ---------- verifying a round ---------- */

export const mentions = (text: string, name: string) => {
  const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const n = flat(name);
  return n.length >= 3 && flat(text).includes(n);
};

export function amountsIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/\$\s?(\d+(?:\.\d+)?)\s*(million|billion|m\b|bn\b|b\b)/gi)) {
    const v = parseFloat(m[1]) * (/^b/i.test(m[2]) ? 1e9 : 1e6);
    out.push(v);
  }
  return out;
}

/**
 * With Google Search grounding: ask for the round's investors and the articles that report them,
 * then open those articles ourselves. Names only count if an opened article contains them.
 */
async function searchArticles(company: string, date: string, amountUsd: number | null): Promise<{ url: string; source: string; text?: string }[]> {
  if (!hasGemini() || !searchAvailable()) return [];
  try {
    const ans = await geminiSearchJson<{ sources?: string[] }>(
      `Find news articles or press releases reporting the funding round of the Israeli company "${company}" announced around ${date}${
        amountUsd ? ` (about $${Math.round(amountUsd / 1e6)} million)` : ""
      }. Return {"sources": ["article URL", ...]} with up to 4 URLs of articles that name the investors.`,
      "round_verify"
    );
    return (ans?.sources ?? []).filter((u) => /^https?:\/\//.test(u)).slice(0, 4).map((u) => ({ url: u, source: domainOf(u) }));
  } catch {
    return []; // a budget limit, quota or timeout: the grounding-free sources stand alone
  }
}

/** Grounding is spent only on a round added in the last 7 days with a disclosed amount. */
export const GROUNDING_ROUND_DAYS = 7;
export function groundingEligible(r: { createdAt: string | null; amountUsd: number | null }, now = new Date()) {
  return Boolean(r.amountUsd && r.createdAt && now.getTime() - Date.parse(r.createdAt) <= GROUNDING_ROUND_DAYS * 86400000);
}

/**
 * Headlines the Atlas already collected (news_signals) about the same round: another outlet's headline that names
 * the company within the round's window. No request, no model call.
 */
export async function atlasNewsArticles(company: string, date: string, excludeUrl: string | null): Promise<{ url: string; source: string; text: string }[]> {
  const from = addDays(date, -20), to = addDays(date, 30);
  const rows = await db.select({ url: newsSignals.url, title: newsSignals.title, summary: newsSignals.summary, source: newsSignals.source, publishedAt: newsSignals.publishedAt }).from(newsSignals);
  return rows
    .filter((r) => r.url !== excludeUrl && r.publishedAt.slice(0, 10) >= from && r.publishedAt.slice(0, 10) <= to && mentions(`${r.title} ${r.summary ?? ""}`, company))
    .slice(0, 6)
    .map((r) => ({ url: r.url, source: r.source ?? domainOf(r.url), text: `${r.title}. ${r.summary ?? ""}` }));
}

type Tally = Map<string, { name: string; lead: boolean; urls: Set<string> }>;
type RoundRow = typeof fundingRounds.$inferSelect;
type CompanyRow = typeof companies.$inferSelect;

/**
 * Adds the investors the model named, only those written verbatim in the article (and never the company itself).
 * A lead only when the article says so in words (leadWrittenIn), not on the model's say alone.
 */
function addVerbatim(tally: Tally, x: Extracted, a: Article, companyName: string) {
  const add = (names: string[] | undefined, lead: boolean) => {
    for (const raw of names ?? []) {
      const name = raw.trim();
      if (!name || !mentions(a.text, name) || slugify(name) === slugify(companyName)) continue; // verbatim only
      const k = slugify(name);
      const e = tally.get(k) ?? { name, lead: false, urls: new Set<string>() };
      e.lead ||= lead && leadWrittenIn(a.text, name);
      e.urls.add(a.url);
      tally.set(k, e);
    }
  };
  add(x.lead_investors, true);
  add(x.investors, false);
}

/** Write investors with their source counts (existing links from the first source count as one source). */
async function writeInvestors(round: RoundRow, company: CompanyRow, tally: Tally) {
  // Same lookup as the news events (ingest.resolveInvestor): slug, investor_aliases, then the investor key, so
  // "Goldman" and "Goldman Sachs", or "Sequoia" and "Sequoia Capital", are one investor.
  const existing = await db.select().from(roundInvestors).where(eq(roundInvestors.roundId, round.id));
  for (const e of tally.values()) {
    const inv = await resolveInvestor(e.name, company.sector);
    if (!inv) continue;
    const link = existing.find((l) => l.investorId === inv.id);
    const urls = [...e.urls];
    if (link) {
      const prev: string[] = link.sourceUrls ? JSON.parse(link.sourceUrls) : round.sourceUrl ? [round.sourceUrl] : [];
      const all = [...new Set([...prev, ...urls])];
      const isLead = link.isLead || e.lead ? 1 : 0;
      await db.update(roundInvestors).set({ isLead, sourceUrls: JSON.stringify(all), sourceCount: all.length }).where(eq(roundInvestors.id, link.id));
      Object.assign(link, { isLead, sourceUrls: JSON.stringify(all), sourceCount: all.length });
    } else {
      const [row] = await db
        .insert(roundInvestors)
        .values({ roundId: round.id, investorId: inv.id, isLead: e.lead ? 1 : 0, sourceUrls: JSON.stringify(urls), sourceCount: urls.length })
        .returning();
      existing.push(row);
    }
  }
}

/**
 * The investors of a round from one article (its own source, e.g. once a Google News link is resolved): the same
 * extraction and verbatim rule as the second-source check. Returns how many investors the article names.
 */
export async function investorsFromArticle(roundId: number, article: Article): Promise<number> {
  const [round] = await db.select().from(fundingRounds).where(eq(fundingRounds.id, roundId));
  if (!round) return 0;
  const [company] = await db.select().from(companies).where(eq(companies.id, round.companyId));
  if (!company) return 0;
  await applyRoundTypeFromArticles(round.id, [article]); // a round recorded as "Undisclosed": the stage written here
  const x = await extract(article, company.name, round.amountUsd, round.announcedDate);
  if (!x?.about_this_round) return 0;
  const tally: Tally = new Map();
  addVerbatim(tally, x, article, company.name);
  await writeInvestors(round, company, tally);
  return tally.size;
}

export async function verifyRound(roundId: number) {
  const [round] = await db.select().from(fundingRounds).where(eq(fundingRounds.id, roundId));
  if (!round) return null;
  const [company] = await db.select().from(companies).where(eq(companies.id, round.companyId));
  if (!company) return null;
  const now = new Date().toISOString();

  // Grounding-free sources first; one grounded search only when none of them matches (see groundingEligible).
  const found: { url: string; source: string; text?: string }[] = [
    ...(await atlasNewsArticles(company.name, round.announcedDate, round.sourceUrl)),
    ...(await newsArticles(company.name, round.announcedDate, round.amountUsd)),
    ...(await companyPressArticles(company.website)),
  ];
  const seen = new Set<string>([round.sourceUrl ?? ""]);
  const articles: Article[] = [];
  await matchArticles(found);
  if (articles.length === 0 && groundingEligible(round)) {
    const more = await searchArticles(company.name, round.announcedDate, round.amountUsd);
    found.push(...more);
    await matchArticles(more);
  }
  async function matchArticles(list: { url: string; source: string; text?: string }[]) {
  for (const f of list) {
    if (seen.has(f.url)) continue;
    seen.add(f.url);
    // Full article when the link resolves to the publisher, otherwise the headline and summary
    let text = "";
    if (!/news\.google\.com/.test(f.url)) {
      try {
        text = (await fetchArticleText(f.url)).text;
      } catch {
        // unreadable article: fall back to the headline below
      }
    }
    const headline = f.text ?? "";
    const sameAmount = (t: string) => amountsIn(t).some((a) => Math.abs(a - round.amountUsd!) / round.amountUsd! <= 0.1);
    const namesCompany = (t: string) => mentions(t, company.name) || mentions(t, normalizeName(company.name));
    // Prefer the full article; if it is partly unreadable (cookie wall, script-rendered), the headline decides
    let ok = Boolean(text) && namesCompany(text) && (!round.amountUsd || sameAmount(text));
    if (!ok && headline && namesCompany(headline) && (!round.amountUsd || sameAmount(headline) || amountsIn(headline).length === 0)) {
      ok = true;
      text = text && namesCompany(text) ? `${headline}\n\n${text}` : headline;
    }
    if (!ok) continue;
    articles.push({ url: f.url, source: f.source, text });
    if (articles.length >= 4) break;
  }
  }

  // Investor name -> { lead?, urls }
  const tally: Tally = new Map();
  let amount = round.amountUsd, valuation = round.postMoneyValuationUsd, roundType = round.roundType;
  const used: string[] = [];
  for (const a of articles) {
    const x = await extract(a, company.name, round.amountUsd, round.announcedDate);
    if (!x?.about_this_round) continue;
    used.push(a.url);
    addVerbatim(tally, x, a, company.name);
    if (!amount && x.amount_musd && amountsIn(a.text).length) amount = Math.round(x.amount_musd * 1e6);
    if (!valuation && x.valuation_musd && /valu/i.test(a.text)) valuation = Math.round(x.valuation_musd * 1e6);
  }
  // The type of a round recorded as "Undisclosed": only a stage written in the matched articles, in the sentence
  // with this round's amount (round-type-text.ts), never the model's say alone or a guess from earlier rounds.
  let notes = round.notes;
  const typed = roundTypeUnknown(roundType) ? roundTypeFromArticles(articles, amount, round.postMoneyValuationUsd) : null;
  if (typed) {
    roundType = typed.type;
    notes = withTypeNote(round.notes, typed);
  }

  await writeInvestors(round, company, tally);

  const status = used.length === 0 ? (found.length ? "no matching article" : "no article found") : `${used.length + 1} sources`;
  // A roundup (list article) as main source gives way to the announcement article found here; it stays a source.
  const sharing = round.sourceUrl ? new Set((await db.select({ c: fundingRounds.companyId }).from(fundingRounds).where(eq(fundingRounds.sourceUrl, round.sourceUrl))).map((x) => x.c)).size : 0;
  const primary = promoteAnnouncement(round.sourceUrl, used, (u) => (u === round.sourceUrl ? isRoundupSource(u, sharing) : isRoundupSource(u)));
  await db
    .update(fundingRounds)
    .set({
      amountUsd: amount,
      postMoneyValuationUsd: valuation,
      roundType,
      notes,
      verifyStatus: status,
      sourceUrl: primary.sourceUrl,
      verifySources: JSON.stringify(primary.others),
      verifiedAt: now,
    })
    .where(eq(fundingRounds.id, round.id));
  if (amount !== round.amountUsd || valuation !== round.postMoneyValuationUsd || roundType !== round.roundType) await recomputeCompany(company.id);
  return { company: company.name, status, investors: tally.size };
}

/** Verify rounds that were never verified; rounds without investors first. */
/**
 * opts.pauses: wait 90 s when Google News throttles (long local runs); the scheduled runs pass false and leave the
 * rest for the next run. opts.deadline: no new round is started after this time (ms since epoch).
 */
export async function verifyPendingRounds(limit = 40, log: (s: string) => void = () => {}, opts: { pauses?: boolean; deadline?: number } = {}) {
  const maxPauses = opts.pauses === false ? 0 : 5;
  const retryBefore = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
  const pending = (await db.select().from(fundingRounds)).filter(
    (r) => !r.verifiedAt || (/no (matching )?article/.test(r.verifyStatus ?? "") && r.verifiedAt < retryBefore)
  );
  const links = await db.select().from(roundInvestors);
  const withInv = new Set(links.map((l) => l.roundId));
  pending.sort((a, b) => Number(withInv.has(a.id)) - Number(withInv.has(b.id)) || b.announcedDate.localeCompare(a.announcedDate));
  let added = 0, verified = 0, pauses = 0;
  const emptyRun: number[] = [];
  const batch = pending.slice(0, limit);
  let stopped: string | null = null;
  for (let i = 0; i < batch.length; i++) {
    if (opts.deadline && Date.now() > opts.deadline) {
      stopped = "time limit";
      log("  time limit reached: the rest waits for the next run");
      break;
    }
    let r: Awaited<ReturnType<typeof verifyRound>> = null;
    try {
      r = await verifyRound(batch[i].id);
    } catch (e) {
      if (e instanceof NewsUnavailable && pauses < maxPauses) {
        pauses++;
        log(`  Google News is throttling requests: pausing 90s (${e.message})`);
        await sleep(90000);
        i--; // retry the same round
        continue;
      }
      if (e instanceof NewsUnavailable) {
        stopped = `Google News unavailable (${e.message})`;
        log("  Google News still unavailable: stopping this batch, unverified rounds stay pending");
        break;
      }
      r = null;
    }
    if (!r) continue;
    // Google News sometimes answers a throttled client with an empty feed instead of an error.
    // Several "no article found" in a row is that pattern: undo them, pause, and try again.
    if (r.status === "no article found") emptyRun.push(batch[i].id);
    else emptyRun.length = 0;
    if (emptyRun.length >= 4 && pauses < maxPauses) {
      for (const id of emptyRun) await db.update(fundingRounds).set({ verifiedAt: null, verifyStatus: null }).where(eq(fundingRounds.id, id));
      pauses++;
      log(`  ${emptyRun.length} rounds in a row found nothing: probably throttled, pausing 90s and retrying them`);
      i -= emptyRun.length;
      emptyRun.length = 0;
      await sleep(90000);
      continue;
    }
    if (r.status.endsWith("sources")) verified++;
    added += r.investors;
    log(`  ${r.company}: ${r.status}${r.investors ? `, ${r.investors} investors` : ""}`);
  }
  await db.insert(syncLogs).values({
    syncType: "round_verification",
    status: "success",
    itemsProcessed: verified,
    message: `Verified ${verified}/${batch.length} rounds with a second source (${added} investor mentions).${stopped ? ` Stopped: ${stopped}.` : ""}`,
    createdAt: new Date().toISOString(),
  });
  return { processed: batch.length, verified, left: Math.max(0, pending.length - batch.length), stopped };
}

export async function resetVerification(onlyWithoutInvestors = true) {
  const links = await db.select().from(roundInvestors);
  const withInv = new Set(links.map((l) => l.roundId));
  for (const r of await db.select().from(fundingRounds)) {
    if (onlyWithoutInvestors && withInv.has(r.id)) continue;
    await db.update(fundingRounds).set({ verifiedAt: null }).where(and(eq(fundingRounds.id, r.id)));
  }
}
