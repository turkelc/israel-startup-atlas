/**
 * A round's own source, read for its investors. Two kinds of rounds share one queue and one nightly limit (full run),
 * rounds without investors first, then the largest:
 *
 *  - Google News source: the link is resolved to the publisher's article (google-news-url.ts, no Gemini), which
 *    becomes the round's source. The Google link is kept in meta (gnews:<round id>, with the date and the method).
 *    A link that does not resolve is tried again after 7 days, at most 3 times; the round keeps the Google link.
 *  - Publisher article as source, round without investors: the article is read (primary:<round id> in meta). An
 *    article that cannot be fetched is tried again after 7 days, at most 3 times. Roundups (CTech's 2026 lists, or
 *    any article that is the source of 3+ companies) are left out: they name no investors per round.
 *
 * Either way the investors are added with round-verify's rule: only names written in the article, at most one model
 * call per round, no grounding; a lead only when the article says so. The quick run reads the articles of the rounds
 * it has just added (readNewRoundSources), without waiting for the full run.
 */
import { eq, like } from "drizzle-orm";
import { db } from "@/db";
import { companies, fundingRounds, meta, newsSignals, roundInvestors, syncLogs } from "@/db/schema";
import { fetchArticleText } from "./deal-extractor";
import { decodeGoogleNewsUrl, findInPublisherFeed, isGoogleNewsLink } from "./google-news-url";
import { investorsFromArticle, mentions } from "./round-verify";
import { domainOf, normalizeName } from "./ingest";
import { isAggregatorLink } from "./outlets";
import { isRoundupSource } from "./roundup";

export const SOURCES_PER_NIGHT = 40;
export const NEW_ROUNDS_PER_QUICK_RUN = 10;
export const RETRY_DAYS = 7;
export const MAX_ATTEMPTS = 3;

type GoogleState =
  | { status: "resolved"; from: string; to: string; via: string; at: string; investors: number }
  | { status: "failed"; from: string; reason: string; at: string; attempts: number };
type ArticleState =
  | { status: "read"; url: string; at: string; investors: number; note?: string }
  | { status: "failed"; url: string; reason: string; at: string; attempts: number };

type RoundLike = { id: number; sourceUrl: string | null; amountUsd: number | null; announcedDate: string; companyId: number };
export type QueueItem<R> = { kind: "google" | "article"; round: R };

async function readStates<S>(prefix: string): Promise<Map<number, S>> {
  const rows = await db.select().from(meta).where(like(meta.key, `${prefix}:%`));
  const out = new Map<number, S>();
  for (const r of rows) {
    try {
      out.set(Number(r.key.slice(prefix.length + 1)), JSON.parse(r.value));
    } catch {
      // ignore a broken row
    }
  }
  return out;
}

async function writeState(key: string, s: GoogleState | ArticleState) {
  const v = JSON.stringify(s);
  await db.insert(meta).values({ key, value: v }).onConflictDoUpdate({ target: meta.key, set: { value: v } });
}

const due = (s: { status: string; at: string; attempts?: number } | undefined, retryBefore: number) =>
  !s || (s.status === "failed" && (s.attempts ?? 0) < MAX_ATTEMPTS && Date.parse(s.at) < retryBefore);

/** A publisher's own article: not a Google News or other aggregator link, not a roundup list. */
export function isPublisherArticle(url: string | null, companiesSharingIt = 0): boolean {
  return Boolean(url && /^https?:\/\//.test(url) && !isAggregatorLink(url) && !isGoogleNewsLink(url) && !isRoundupSource(url, companiesSharingIt));
}

/**
 * The queue: rounds of visible companies with a Google News source (not resolved yet), and rounds without investors
 * whose source is a publisher's article (not read yet for this URL). Failed ones wait 7 days, at most 3 tries.
 * Order: without investors first, then the amount (largest first, unknown last), then the newest.
 */
export function sourceQueue<R extends RoundLike>(
  rounds: R[], visibleCompanyIds: Set<number>, withInvestors: Set<number>,
  states: Map<number, GoogleState>, now = new Date(), articleStates: Map<number, ArticleState> = new Map()
): QueueItem<R>[] {
  const retryBefore = now.getTime() - RETRY_DAYS * 86400000;
  const sharing = new Map<string, Set<number>>();
  for (const r of rounds) if (r.sourceUrl) sharing.set(r.sourceUrl, (sharing.get(r.sourceUrl) ?? new Set<number>()).add(r.companyId));
  const out: QueueItem<R>[] = [];
  for (const r of rounds) {
    if (!visibleCompanyIds.has(r.companyId)) continue;
    if (isGoogleNewsLink(r.sourceUrl)) {
      if (due(states.get(r.id), retryBefore)) out.push({ kind: "google", round: r });
    } else if (!withInvestors.has(r.id) && isPublisherArticle(r.sourceUrl, sharing.get(r.sourceUrl ?? "")?.size ?? 0)) {
      const s = articleStates.get(r.id);
      if (due(s && s.url === r.sourceUrl ? s : undefined, retryBefore)) out.push({ kind: "article", round: r });
    }
  }
  return out.sort((a, b) =>
    Number(withInvestors.has(a.round.id)) - Number(withInvestors.has(b.round.id)) ||
    (b.round.amountUsd ?? -1) - (a.round.amountUsd ?? -1) ||
    b.round.announcedDate.localeCompare(a.round.announcedDate));
}

/** Reads one article for a round without investors: the investors it names, if it names the company. */
async function investorsFromOwnArticle(round: RoundLike, url: string): Promise<{ ok: boolean; investors: number; note?: string; reason?: string }> {
  const [company] = await db.select({ name: companies.name }).from(companies).where(eq(companies.id, round.companyId));
  let text = "";
  try {
    text = (await fetchArticleText(url)).text;
  } catch (e) {
    return { ok: false, investors: 0, reason: (e as Error).message.slice(0, 120) || "fetch failed" };
  }
  if (!company || !text) return { ok: false, investors: 0, reason: "empty page" };
  if (!mentions(text, company.name) && !mentions(text, normalizeName(company.name))) return { ok: true, investors: 0, note: "the article does not name the company" };
  return { ok: true, investors: await investorsFromArticle(round.id, { url, source: domainOf(url), text }) };
}

/**
 * The full run's step: up to `limit` rounds from the queue. opts.createdSince: only rounds added since then, and only
 * publisher articles (the quick run's check of its own new rounds).
 */
export async function resolveRoundSources(limit = SOURCES_PER_NIGHT, opts: { deadline?: number; createdSince?: string } = {}) {
  const states = await readStates<GoogleState>("gnews");
  const articleStates = await readStates<ArticleState>("primary");
  const visible = new Set((await db.select({ id: companies.id, hidden: companies.hiddenReason }).from(companies)).filter((c) => !c.hidden).map((c) => c.id));
  const withInvestors = new Set((await db.select({ r: roundInvestors.roundId }).from(roundInvestors)).map((x) => x.r));
  let queue = sourceQueue(await db.select().from(fundingRounds), visible, withInvestors, states, new Date(), articleStates);
  if (opts.createdSince) queue = queue.filter((q) => q.kind === "article" && (q.round.createdAt ?? "") >= opts.createdSince!);
  const batch = queue.slice(0, limit);
  const decoded = new Map<string, Awaited<ReturnType<typeof decodeGoogleNewsUrl>>>(); // a roundup link shared by several rounds
  let resolved = 0, failed = 0, read = 0, readFailed = 0, investorsAdded = 0, rateLimited = false;
  let stopped: string | null = null;

  for (const { kind, round } of batch) {
    if (opts.deadline && Date.now() > opts.deadline) {
      stopped = "time limit";
      break;
    }
    const at = new Date().toISOString();

    if (kind === "article") {
      const url = round.sourceUrl!;
      const r = await investorsFromOwnArticle(round, url);
      const prev = articleStates.get(round.id);
      if (!r.ok) {
        readFailed++;
        await writeState(`primary:${round.id}`, { status: "failed", url, reason: r.reason ?? "", at, attempts: (prev?.status === "failed" && prev.url === url ? prev.attempts : 0) + 1 });
        continue;
      }
      read++;
      investorsAdded += r.investors;
      await writeState(`primary:${round.id}`, { status: "read", url, at, investors: r.investors, ...(r.note ? { note: r.note } : {}) });
      continue;
    }

    const from = round.sourceUrl!;
    let result = decoded.get(from);
    if (!result) {
      result = await decodeGoogleNewsUrl(from);
      decoded.set(from, result);
    }
    let to = result.url;
    let via: string = result.url ? result.via : "";
    if (!to) {
      // Fallback: the publisher's own RSS feed, by the headline the Atlas stored for this link.
      const [headline] = await db.select({ title: newsSignals.title, source: newsSignals.source }).from(newsSignals).where(eq(newsSignals.url, from)).limit(1);
      if (headline) {
        to = await findInPublisherFeed(headline.title, headline.source, round.announcedDate);
        if (to) via = "publisher feed";
      }
    }
    if (!to) {
      failed++;
      const prev = states.get(round.id);
      const reason = "reason" in result ? result.reason : "";
      await writeState(`gnews:${round.id}`, { status: "failed", from, reason, at, attempts: (prev?.status === "failed" ? prev.attempts : 0) + 1 });
      if (/429/.test(reason)) {
        rateLimited = true;
        stopped = "Google News HTTP 429";
        break; // the rest waits for the next night
      }
      continue;
    }

    // The resolved article becomes the round's source; the investor links that cited the Google link cite it too.
    await db.update(fundingRounds).set({ sourceUrl: to }).where(eq(fundingRounds.id, round.id));
    for (const l of await db.select().from(roundInvestors).where(eq(roundInvestors.roundId, round.id))) {
      if (!l.sourceUrls?.includes(from)) continue;
      const urls = [...new Set((JSON.parse(l.sourceUrls) as string[]).map((u) => (u === from ? to! : u)))];
      await db.update(roundInvestors).set({ sourceUrls: JSON.stringify(urls), sourceCount: urls.length }).where(eq(roundInvestors.id, l.id));
    }

    // Investors from the article's text, only for a round that has none yet (one model call at most, no grounding).
    let added = 0;
    if (!withInvestors.has(round.id)) {
      const r = await investorsFromOwnArticle(round, to);
      added = r.investors;
      // Recorded as read, so the article branch does not read the same page again.
      await writeState(`primary:${round.id}`, r.ok
        ? { status: "read", url: to, at, investors: added, ...(r.note ? { note: r.note } : {}) }
        : { status: "failed", url: to, reason: r.reason ?? "", at, attempts: 1 });
    }
    investorsAdded += added;
    resolved++;
    await writeState(`gnews:${round.id}`, { status: "resolved", from, to, via, at, investors: added });
  }

  const googleCount = batch.filter((b) => b.kind === "google").length;
  const articleCount = batch.length - googleCount;
  const message = `${opts.createdSince ? "New rounds. " : ""}Google News sources: ${resolved} of ${googleCount} resolved to the publisher's article, ${failed} not resolved. ` +
    `Publisher articles: ${read} of ${articleCount} read${readFailed ? `, ${readFailed} could not be fetched` : ""}. ` +
    `${investorsAdded} investors named in them; ${Math.max(0, queue.length - batch.length)} waiting.${stopped ? ` Stopped: ${stopped}.` : ""}`;
  const done = resolved + read, notDone = failed + readFailed;
  await db.insert(syncLogs).values({
    syncType: "source_resolve",
    status: batch.length && done === 0 && notDone > 0 ? "error" : notDone ? "partial" : "success",
    itemsProcessed: done,
    message,
    createdAt: new Date().toISOString(),
  });
  return { status: rateLimited ? "partial" : "success", processed: batch.length, resolved, failed, read, readFailed, investors: investorsAdded, left: Math.max(0, queue.length - batch.length), stopped };
}

/** The earlier name of the step (Google News links only), kept for existing callers. */
export const resolveGoogleNewsSources = resolveRoundSources;

/** The quick run: read the articles of the rounds it has just added (no Google News decoding). */
export function readNewRoundSources(createdSince: string, opts: { deadline?: number } = {}) {
  return resolveRoundSources(NEW_ROUNDS_PER_QUICK_RUN, { ...opts, createdSince });
}
