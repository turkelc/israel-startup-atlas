/**
 * Rounds whose own source is a Google News link: the link is resolved to the publisher's article (google-news-url.ts,
 * no Gemini), which becomes the round's source, and the article's investors are added when their names are written
 * in it (round-verify's rule). Full run, a limited number a night: rounds without investors first, then the largest.
 *
 * The Google link is kept in meta (gnews:<round id>, with the date and the method), so the change can be traced.
 * A link that does not resolve is tried again after 7 days, at most 3 times; the round keeps the Google link.
 */
import { eq, like } from "drizzle-orm";
import { db } from "@/db";
import { companies, fundingRounds, meta, newsSignals, roundInvestors, syncLogs } from "@/db/schema";
import { fetchArticleText } from "./deal-extractor";
import { decodeGoogleNewsUrl, findInPublisherFeed, isGoogleNewsLink } from "./google-news-url";
import { investorsFromArticle, mentions } from "./round-verify";
import { domainOf, normalizeName } from "./ingest";

export const SOURCES_PER_NIGHT = 40;
export const RETRY_DAYS = 7;
export const MAX_ATTEMPTS = 3;

type State =
  | { status: "resolved"; from: string; to: string; via: string; at: string; investors: number }
  | { status: "failed"; from: string; reason: string; at: string; attempts: number };

const metaKey = (roundId: number) => `gnews:${roundId}`;

async function readStates(): Promise<Map<number, State>> {
  const rows = await db.select().from(meta).where(like(meta.key, "gnews:%"));
  const out = new Map<number, State>();
  for (const r of rows) {
    try {
      out.set(Number(r.key.slice(6)), JSON.parse(r.value));
    } catch {
      // ignore a broken row
    }
  }
  return out;
}

async function writeState(roundId: number, s: State) {
  const v = JSON.stringify(s);
  await db.insert(meta).values({ key: metaKey(roundId), value: v }).onConflictDoUpdate({ target: meta.key, set: { value: v } });
}

/** The queue: rounds of visible companies with a Google News source, not given up and not tried in the last 7 days. */
export function sourceQueue<R extends { id: number; sourceUrl: string | null; amountUsd: number | null; announcedDate: string; companyId: number }>(
  rounds: R[], visibleCompanyIds: Set<number>, withInvestors: Set<number>, states: Map<number, State>, now = new Date()
): R[] {
  const retryBefore = now.getTime() - RETRY_DAYS * 86400000;
  return rounds
    .filter((r) => isGoogleNewsLink(r.sourceUrl) && visibleCompanyIds.has(r.companyId))
    .filter((r) => {
      const s = states.get(r.id);
      return !s || (s.status === "failed" && s.attempts < MAX_ATTEMPTS && Date.parse(s.at) < retryBefore);
    })
    .sort((a, b) =>
      Number(withInvestors.has(a.id)) - Number(withInvestors.has(b.id)) ||
      (b.amountUsd ?? -1) - (a.amountUsd ?? -1) ||
      b.announcedDate.localeCompare(a.announcedDate));
}

export async function resolveGoogleNewsSources(limit = SOURCES_PER_NIGHT, opts: { deadline?: number } = {}) {
  const states = await readStates();
  const visible = new Set((await db.select({ id: companies.id, hidden: companies.hiddenReason }).from(companies)).filter((c) => !c.hidden).map((c) => c.id));
  const withInvestors = new Set((await db.select({ r: roundInvestors.roundId }).from(roundInvestors)).map((x) => x.r));
  const queue = sourceQueue(await db.select().from(fundingRounds), visible, withInvestors, states);
  const batch = queue.slice(0, limit);
  const decoded = new Map<string, Awaited<ReturnType<typeof decodeGoogleNewsUrl>>>(); // a roundup link shared by several rounds
  let resolved = 0, failed = 0, investorsAdded = 0, rateLimited = false;
  let stopped: string | null = null;

  for (const round of batch) {
    if (opts.deadline && Date.now() > opts.deadline) {
      stopped = "time limit";
      break;
    }
    const from = round.sourceUrl!;
    const at = new Date().toISOString();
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
      await writeState(round.id, { status: "failed", from, reason, at, attempts: (prev?.status === "failed" ? prev.attempts : 0) + 1 });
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
      const [company] = await db.select({ name: companies.name }).from(companies).where(eq(companies.id, round.companyId));
      const text = await fetchArticleText(to).then((a) => a.text).catch(() => "");
      if (company && text && (mentions(text, company.name) || mentions(text, normalizeName(company.name)))) {
        added = await investorsFromArticle(round.id, { url: to, source: domainOf(to), text });
      }
    }
    investorsAdded += added;
    resolved++;
    await writeState(round.id, { status: "resolved", from, to, via, at, investors: added });
  }

  const message = `Google News sources: ${resolved} of ${batch.length} resolved to the publisher's article (${investorsAdded} investors named in them), ` +
    `${failed} not resolved; ${Math.max(0, queue.length - batch.length)} waiting.${stopped ? ` Stopped: ${stopped}.` : ""}`;
  await db.insert(syncLogs).values({
    syncType: "source_resolve",
    status: batch.length && resolved === 0 && failed > 0 ? "error" : failed ? "partial" : "success",
    itemsProcessed: resolved,
    message,
    createdAt: new Date().toISOString(),
  });
  return { status: rateLimited ? "partial" : "success", processed: batch.length, resolved, failed, investors: investorsAdded, left: Math.max(0, queue.length - batch.length), stopped };
}
