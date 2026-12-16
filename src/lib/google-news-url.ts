/**
 * Google News article links (news.google.com/rss/articles/CBMi…) → the publisher's own URL, without Gemini.
 *
 * Since mid-2024 the id no longer contains the URL. Google's own news page resolves it with two requests:
 *   1. GET https://news.google.com/rss/articles/<id>?hl=en-US&gl=US&ceid=US:en: the page carries a signature
 *      (data-n-a-sg) and a timestamp (data-n-a-ts) for the article
 *   2. POST https://news.google.com/_/DotsSplashUi/data/batchexecute, rpc "Fbv4je" with a "garturlreq" payload:
 *      the answer is ["garturlres", "<publisher URL>", …]
 * The same method is used by the open-source googlenewsdecoder package (github.com/SSujitX/google-news-url-decoder).
 * It is undocumented: Google can change it at any time, and it rate-limits bursts (HTTP 429). Every failure returns
 * a reason and never throws, so a change only stops the resolving, and the caller keeps the Google link.
 * Older ids still contain the URL in base64; those are decoded locally first.
 */

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36";
const BATCH_URL = "https://news.google.com/_/DotsSplashUi/data/batchexecute";
const TIMEOUT_MS = 10_000;
/** Pause between requests to news.google.com (the decoder package suggests an interval when 429s appear). */
export const GOOGLE_GAP_MS = 1500;

export const isGoogleNewsLink = (url: string | null | undefined) => /^https?:\/\/news\.google\.com\/(rss\/)?(articles|read)\//i.test(url ?? "");

export function articleId(link: string): string | null {
  try {
    const id = new URL(link).pathname.split("/").pop() ?? "";
    return /^[A-Za-z0-9_-]{20,}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** Older ids: the URL itself is in the base64 payload. */
export function urlFromOldId(id: string): string | null {
  try {
    const raw = Buffer.from(id.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("latin1");
    if (/^\x08\x13".AU_yqL/.test(raw) || raw.includes("AU_yqL")) return null; // the new format: no URL inside
    const m = raw.match(/https?:\/\/[\x21-\x7e]+/);
    return m ? m[0].replace(/[\x00-\x1f\xd2].*$/, "") : null;
  } catch {
    return null;
  }
}

export function signatureFrom(html: string): { sg: string; ts: number } | null {
  const sg = html.match(/data-n-a-sg="([^"]+)"/)?.[1];
  const ts = Number(html.match(/data-n-a-ts="(\d+)"/)?.[1]);
  return sg && ts ? { sg, ts } : null;
}

export function batchBody(id: string, ts: number, sg: string): string {
  const inner = JSON.stringify([
    "garturlreq",
    [["X", "X", ["X", "X"], null, null, 1, 1, "US:en", null, 1, null, null, null, null, null, 0, 1], "X", "X", 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0],
    id, ts, sg,
  ]);
  return "f.req=" + encodeURIComponent(JSON.stringify([[["Fbv4je", inner, null, "generic"]]]));
}

/** The publisher URL from a batchexecute answer, or null. */
export function urlFromBatchResponse(text: string): string | null {
  try {
    const rows = JSON.parse(text.split("\n\n")[1] ?? "");
    for (const row of rows) {
      if (row?.[0] !== "wrb.fr" || typeof row?.[2] !== "string") continue;
      const payload = JSON.parse(row[2]);
      if (payload?.[0] === "garturlres" && /^https?:\/\//.test(payload?.[1]) && !isGoogleNewsLink(payload[1])) return payload[1];
    }
  } catch {
    // not the expected shape
  }
  return null;
}

let lastRequest = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function paced<T>(fn: () => Promise<T>): Promise<T> {
  const wait = lastRequest + GOOGLE_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequest = Date.now();
  return fn();
}

export type DecodeResult = { url: string; via: "old id" | "batchexecute" } | { url: null; reason: string };

export async function decodeGoogleNewsUrl(link: string): Promise<DecodeResult> {
  const id = articleId(link);
  if (!id) return { url: null, reason: "not a Google News article link" };
  const old = urlFromOldId(id);
  if (old) return { url: old, via: "old id" };
  try {
    let sig: { sg: string; ts: number } | null = null;
    let status = 0;
    for (const page of [`https://news.google.com/rss/articles/${id}?hl=en-US&gl=US&ceid=US:en`, `https://news.google.com/articles/${id}`]) {
      const res = await paced(() => fetch(page, { headers: { "User-Agent": UA }, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) }));
      status = res.status;
      if (res.status === 429) return { url: null, reason: "Google News HTTP 429" };
      sig = res.ok ? signatureFrom(await res.text()) : null;
      if (sig) break;
    }
    if (!sig) return { url: null, reason: `no signature on the article page (HTTP ${status})` };
    const res = await paced(() => fetch(BATCH_URL, {
      method: "POST", body: batchBody(id, sig!.ts, sig!.sg), cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", "User-Agent": UA },
    }));
    if (!res.ok) return { url: null, reason: `batchexecute HTTP ${res.status}` };
    const url = urlFromBatchResponse(await res.text());
    return url ? { url, via: "batchexecute" } : { url: null, reason: "batchexecute answer without a URL" };
  } catch (e) {
    const timedOut = (e as Error)?.name === "TimeoutError" || (e as Error)?.name === "AbortError";
    return { url: null, reason: timedOut ? "timeout" : `network error: ${String((e as Error)?.message ?? e).slice(0, 80)}` };
  }
}

/* ---------- fallback: the publisher's own RSS feed, matched by headline and date ---------- */

/** Feeds that answered with RSS on 2026-12-16. CTech, TechCrunch and Geektime have no working feed. */
export const PUBLISHER_FEEDS: { outlet: RegExp; feeds: string[] }[] = [
  { outlet: /times of israel/i, feeds: ["https://www.timesofisrael.com/feed/"] },
  { outlet: /jerusalem post|jpost/i, feeds: ["https://www.jpost.com/rss/rssfeedsheadlines.aspx"] },
  { outlet: /ynet/i, feeds: ["https://www.ynetnews.com/Integration/StoryRss3089.xml"] },
  { outlet: /israel hayom/i, feeds: ["https://www.israelhayom.com/feed/"] },
  { outlet: /globes/i, feeds: ["https://www.globes.co.il/WebService/Rss/RssFeeder.asmx/FeederNode?iID=1725"] },
];

/** Headline words for matching: lowercase, no outlet suffix (" - CTech"), no punctuation. */
export function headlineKey(title: string): string {
  return title.replace(/\s+[-–|]\s+[^-–|]{2,40}$/, "").toLowerCase().replace(/&amp;/g, "&").replace(/[^a-z0-9$֐-׿]+/g, " ").trim();
}

/** Items of an RSS feed: link, title and date. */
export function feedItems(xml: string): { link: string; title: string; date: string | null }[] {
  const out: { link: string; title: string; date: string | null }[] = [];
  for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)) {
    const item = m[0];
    const pick = (tag: string) => item.match(new RegExp(`<${tag}[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${tag}>`))?.[1]?.trim() ?? "";
    const link = pick("link"), title = pick("title"), pub = pick("pubDate");
    if (!/^https?:\/\//.test(link) || !title) continue;
    const d = pub ? new Date(pub) : null;
    out.push({ link, title, date: d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null });
  }
  return out;
}

/** The publisher's article with the same headline, published within 3 days of the given date. */
export async function findInPublisherFeed(title: string, outlet: string | null, date: string): Promise<string | null> {
  const feeds = PUBLISHER_FEEDS.find((p) => p.outlet.test(outlet ?? ""))?.feeds ?? [];
  const want = headlineKey(title);
  if (!feeds.length || want.length < 12) return null;
  for (const feed of feeds) {
    try {
      const res = await fetch(feed, { headers: { "User-Agent": UA }, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) continue;
      for (const it of feedItems(await res.text())) {
        const near = !it.date || Math.abs(Date.parse(it.date) - Date.parse(date.slice(0, 10))) <= 3 * 86400000;
        if (near && headlineKey(it.title) === want) return it.link;
      }
    } catch {
      // try the next feed
    }
  }
  return null;
}
