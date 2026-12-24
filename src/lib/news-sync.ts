import { XMLParser } from "fast-xml-parser";
import { db } from "@/db";
import { companies, newsSignals, syncLogs } from "@/db/schema";
import { ensureSeeded } from "@/db/seed";
import { parseUsdFromText } from "./format";
import { bestNewsMatch } from "./news-visibility";

interface FeedConfig {
  name: string;
  url: string;
}

const FEEDS: FeedConfig[] = [
  {
    name: "Google News (IL Funding & Exits)",
    url: "https://news.google.com/rss/search?q=Israel+startup+funding+OR+acquisition+OR+valuation+when:30d&hl=en-US&gl=US&ceid=US:en",
  },
  {
    name: "CTech by Calcalist (Search RSS)",
    url: "https://news.google.com/rss/search?q=site:calcalistech.com+raises+OR+funding+OR+acquired+when:45d&hl=en-US&gl=US&ceid=US:en",
  },
  {
    // CTech publishes no RSS of its own (checked 2026-12-15: /rss, /feed and the sitemaps are 404 or 403), so a
    // second query takes everything CTech published in the last 3 days, whatever the headline's wording.
    name: "CTech by Calcalist (last 3 days)",
    url: "https://news.google.com/rss/search?q=site:calcalistech.com+when:3d&hl=en-US&gl=US&ceid=US:en",
  },
  {
    name: "Times of Israel Tech (Search RSS)",
    url: "https://news.google.com/rss/search?q=site:timesofisrael.com+%22Israeli+startup%22+OR+%22Tel+Aviv%22+raises+OR+acquired+when:45d&hl=en-US&gl=US&ceid=US:en",
  },
  {
    name: "Google News (Israeli startup raises)",
    url: "https://news.google.com/rss/search?q=%22Israeli+startup%22+raises+when:14d&hl=en-US&gl=US&ceid=US:en",
  },
  {
    name: "Google News (acquires Israeli)",
    url: "https://news.google.com/rss/search?q=acquires+Israeli+startup+OR+company+when:14d&hl=en-US&gl=US&ceid=US:en",
  },
  {
    name: "Google News (Israeli Seed / Series)",
    url: "https://news.google.com/rss/search?q=Israeli+%22Series+A%22+OR+%22Series+B%22+OR+%22Seed+round%22+when:14d&hl=en-US&gl=US&ceid=US:en",
  },
  // Company events (Growth Signals Phase 1b): appointments, offices, hiring plans, launches, partnerships, the
  // company's own acquisitions and layoffs. Only events of companies already in the Atlas are kept (company-events.ts).
  {
    name: "Google News (events: appointments)",
    url: "https://news.google.com/rss/search?q=Israeli+%28appoints+OR+names+OR+hires%29+%28CEO+OR+CTO+OR+CMO+OR+CFO+OR+CHRO+OR+%22VP%22+OR+chief%29+when%3A7d&hl=en-US&gl=US&ceid=US:en",
  },
  {
    name: "Google News (events: offices)",
    url: "https://news.google.com/rss/search?q=Israeli+%28%22opens+office%22+OR+%22new+office%22+OR+%22expands+to%22+OR+%22expansion+into%22+OR+headquarters%29+when%3A7d&hl=en-US&gl=US&ceid=US:en",
  },
  {
    name: "Google News (events: hiring plans)",
    url: "https://news.google.com/rss/search?q=Israeli+%28%22plans+to+hire%22+OR+%22will+hire%22+OR+%22to+recruit%22+OR+%22double+its+workforce%22%29+when%3A7d&hl=en-US&gl=US&ceid=US:en",
  },
  {
    name: "Google News (events: launches)",
    url: "https://news.google.com/rss/search?q=Israeli+startup+%28launches+OR+unveils+OR+introduces%29+when%3A7d&hl=en-US&gl=US&ceid=US:en",
  },
  {
    name: "Google News (events: partnerships)",
    url: "https://news.google.com/rss/search?q=Israeli+%28%22partners+with%22+OR+partnership+OR+%22teams+up%22+OR+integration%29+%28AWS+OR+Google+OR+Microsoft+OR+Nvidia+OR+Meta+OR+startup%29+when%3A7d&hl=en-US&gl=US&ceid=US:en",
  },
  {
    name: "Google News (events: acquisitions by Israeli companies)",
    url: "https://news.google.com/rss/search?q=Israeli+company+acquires+when%3A7d&hl=en-US&gl=US&ceid=US:en",
  },
  {
    name: "Google News (events: layoffs)",
    url: "https://news.google.com/rss/search?q=Israeli+%28layoffs+OR+%22lays+off%22+OR+%22job+cuts%22%29+tech+when%3A7d&hl=en-US&gl=US&ceid=US:en",
  },
  {
    name: "Google News (events: Geektime)",
    url: "https://news.google.com/rss/search?q=site%3Ageektime.com+when%3A7d&hl=en-US&gl=US&ceid=US:en",
  },
  {
    name: "Globes Tech RSS",
    url: "https://www.globes.co.il/webservice/rss/rssfeeder.asmx/FeederNode?iID=594",
  },
];

function stripHtml(input: string): string {
  return input
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function classifySignal(title: string, summary: string): string {
  const combined = `${title} ${summary}`.toLowerCase();
  if (
    /\b(acquir|acquisition|buys|bought|merger|exit|deal to buy)\b/.test(combined) ||
    combined.includes("רכישה") ||
    combined.includes("נרכשת")
  ) {
    return "Acquisition";
  }
  if (/\b(ipo|nasdaq|nyse|spac|public offering|goes public)\b/.test(combined)) {
    return "IPO / Public";
  }
  if (
    /\b(raises|raised|funding|series [a-g]|seed round|valuation|unicorn|investment|secures \$)\b/.test(
      combined
    ) ||
    combined.includes("גיוס") ||
    combined.includes("מגייסת")
  ) {
    return "Funding";
  }
  if (/\b(ai|llm|agent|model|cyber|chip|quantum)\b/.test(combined)) {
    return "Product / AI";
  }
  return "Ecosystem";
}

function normalizeDate(raw: unknown): string {
  if (!raw) return new Date().toISOString();
  const d = new Date(String(raw));
  if (Number.isNaN(d.getTime())) return new Date().toISOString();
  return d.toISOString();
}

/** Items read from each feed. Google News answers a search in relevance order, so items are sorted by date first. */
export const ITEMS_PER_FEED = 100;

type FeedItem = { pubDate?: unknown; published?: unknown; updated?: unknown } | null | undefined;

/** Newest first by pubDate (RSS) or published/updated (Atom); items without a readable date go last. */
export function newestFirst<T extends FeedItem>(items: T[]): T[] {
  const time = (it: T) => {
    const t = new Date(String(it?.pubDate ?? it?.published ?? it?.updated ?? "")).getTime();
    return Number.isNaN(t) ? -Infinity : t;
  };
  return items.map((it, i) => ({ it, i, t: time(it) })).sort((a, b) => b.t - a.t || a.i - b.i).map((x) => x.it);
}

export interface FeedSyncReport {
  feed: string;
  status: "ok" | "error";
  fetched: number;
  inserted: number;
  error?: string;
}

export const GOOGLE_NEWS_GAP_MS = 1500;
export const FEED_RETRY_MS = 5000;

/** One feed: 9 s timeout; an HTTP error, a timeout or an answer without a feed is an error with that reason. */
export async function fetchFeed(url: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url, {
      signal: AbortSignal.timeout(9000),
      headers: { "User-Agent": "IL-Tech-Finder/1.0 (RSS Reader)", Accept: "application/rss+xml, application/xml, text/xml" },
      cache: "no-store",
    });
  } catch (e) {
    const name = (e as Error)?.name;
    throw new Error(name === "TimeoutError" || name === "AbortError" ? "timeout after 9 s" : `network error (${(e as Error)?.message ?? e})`);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (!/<rss|<feed|<channel/i.test(text)) throw new Error("no feed in the answer");
  return text;
}

export async function syncNewsFeeds() {
  await ensureSeeded();

  const allCompanies = await db.select().from(companies);
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
  });

  const reports: FeedSyncReport[] = [];
  let totalInserted = 0;

  for (const feed of FEEDS) {
    try {
      // Google News answers bursts from one address (a GitHub runner) with 429/503 or not at all: a short pause
      // between its feeds, and one retry after 5 s for a feed that failed (timeout, HTTP error, no feed in the answer).
      if (/news\.google\.com/.test(feed.url)) await new Promise((r) => setTimeout(r, GOOGLE_NEWS_GAP_MS));
      let xmlText = "";
      try {
        xmlText = await fetchFeed(feed.url);
      } catch (first) {
        await new Promise((r) => setTimeout(r, FEED_RETRY_MS));
        try {
          xmlText = await fetchFeed(feed.url);
        } catch (second) {
          throw new Error(`${(first as Error).message}; retry: ${(second as Error).message}`);
        }
      }

      const parsed = parser.parse(xmlText);
      const channel = parsed?.rss?.channel ?? parsed?.feed;
      const rawItems = channel?.item ?? channel?.entry ?? [];
      const items = newestFirst(Array.isArray(rawItems) ? rawItems : [rawItems]).slice(0, ITEMS_PER_FEED);

      let inserted = 0;
      const now = new Date().toISOString();

      for (const item of items) {
        if (!item || !item.title) continue;
        const title = stripHtml(
          typeof item.title === "object" ? String(item.title["#text"] ?? "") : String(item.title)
        );
        const rawLink =
          typeof item.link === "object"
            ? String(item.link["@_href"] ?? item.link["#text"] ?? "")
            : String(item.link ?? "");
        const url = rawLink.trim();
        if (!title || !url) continue;

        const summaryRaw = String(item.description ?? item.summary ?? "");
        const summary = stripHtml(summaryRaw).slice(0, 320);
        const sourceTag =
          typeof item.source === "object"
            ? String(item.source["#text"] ?? feed.name)
            : feed.name;
        const publishedAt = normalizeDate(item.pubDate ?? item.published ?? item.updated);

        // The name as a whole word: "Al-Monitor" does not name the company "Onit", nor "support" the company "Port".
        // Several names: the visible company, then the one the headline does not make the buyer (bestNewsMatch).
        const matchedCompany = bestNewsMatch(`${title} ${summary}`, allCompanies, title);

        const detectedAmountUsd = parseUsdFromText(`${title} ${summary}`);
        const signalType = classifySignal(title, summary);

        const res = await db
          .insert(newsSignals)
          .values({
            title,
            url,
            source: sourceTag,
            publishedAt,
            summary: summary || null,
            signalType,
            matchedCompanyId: matchedCompany?.id ?? null,
            detectedAmountUsd,
            fetchedAt: now,
          })
          .onConflictDoNothing()
          .returning({ id: newsSignals.id });

        if (res.length > 0) {
          inserted += 1;
          totalInserted += 1;
        }
      }

      reports.push({
        feed: feed.name,
        status: "ok",
        fetched: items.length,
        inserted,
      });
    } catch (err) {
      reports.push({
        feed: feed.name,
        status: "error",
        fetched: 0,
        inserted: 0,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const succeeded = reports.filter((r) => r.status === "ok");
  const status =
    succeeded.length === reports.length
      ? "success"
      : succeeded.length > 0
      ? "partial"
      : "error";

  await db.insert(syncLogs).values({
    syncType: "news_rss",
    status,
    itemsProcessed: totalInserted,
    message: `Fetched ${succeeded.length}/${reports.length} feeds (${totalInserted} new headlines).` +
      reports.filter((r) => r.status === "error").map((r) => ` ${r.feed}: ${r.error}.`).join(""),
    createdAt: new Date().toISOString(),
  });

  return {
    status,
    totalInserted,
    reports,
  };
}
