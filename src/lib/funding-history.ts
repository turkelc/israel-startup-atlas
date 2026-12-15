/**
 * Funding history: every earlier round of a company, so total funding and investor lists are complete.
 *
 *   1. Gemini with Google Search lists the company's rounds since founding, each with a source URL
 *   2. each round is checked in its source: the article must name the company, state the amount
 *      (when one is given, ±10%) and the year; if the source can't be read, Google News headlines
 *      around that date are tried
 *   3. investors are kept only if the verifying article names them verbatim
 *   4. verified rounds go through ingestEvent() with the article as their source (dedupe included)
 *
 * Rounds that cannot be verified in a source are dropped, never stored on the model's word alone.
 */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { companies, fundingRounds, syncLogs } from "@/db/schema";
import { geminiSearchJson, hasGemini, searchAvailable, GeminiQuotaError } from "./gemini";
import { fetchArticleText } from "./deal-extractor";
import { ingestEvent, sameRoundKind } from "./ingest";
import { amountsIn, mentions, newsArticles, NewsUnavailable } from "./round-verify";
import { separateTotal, TOTAL_IS_NOT_A_ROUND } from "./total-funding";
import { normalizeName } from "./ingest";

interface ListedRound {
  date?: string;
  round?: string;
  amount_musd?: number | null;
  valuation_musd?: number | null;
  lead_investors?: string[];
  investors?: string[];
  source_url?: string;
}

const normDate = (d?: string) => {
  const m = String(d ?? "").match(/^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/);
  if (!m) return null;
  const y = Number(m[1]);
  if (y < 1995 || y > new Date().getFullYear()) return null;
  return m[2] ? `${m[1]}-${m[2].padStart(2, "0")}${m[3] ? "-" + m[3].padStart(2, "0") : ""}` : null; // month required
};

async function readArticle(url: string): Promise<string | null> {
  try {
    return (await fetchArticleText(url)).text;
  } catch {
    return null;
  }
}

/** Does this text report this round? Company named, amount stated (if known), year present. */
function confirms(text: string, company: string, date: string, amountUsd: number | null) {
  if (!mentions(text, company) && !mentions(text, normalizeName(company))) return false;
  if (amountUsd && !amountsIn(text).some((a) => Math.abs(a - amountUsd) / amountUsd <= 0.1)) return false;
  return text.includes(date.slice(0, 4)) || text.length < 600; // headlines rarely carry the year
}

export async function historyForCompany(companyId: number) {
  const [c] = await db.select().from(companies).where(eq(companies.id, companyId));
  if (!c) return null;
  const now = new Date().toISOString();
  if (!hasGemini() || !searchAvailable()) return { company: c.name, status: "skipped: Google Search not available", added: 0 };

  let listed: ListedRound[] = [];
  try {
    const ans = await geminiSearchJson<{ rounds?: ListedRound[] }>(
      `List every funding round (equity rounds: pre-seed, seed, series A-H, growth, strategic; not acquisitions, IPOs or debt) of the Israeli company "${c.name}"${
        c.domain ? ` (website ${c.domain})` : ""
      }${c.tagline ? `, ${c.tagline}` : ""}, from its founding until today.
Return {"rounds": [{"date": "YYYY-MM-DD or YYYY-MM", "round": "...", "amount_musd": number or null, "valuation_musd": number or null, "lead_investors": [...], "investors": [...], "source_url": "URL of a news article or press release reporting this round"}]}.
Amounts in millions of USD. Only rounds you found in sources; empty list if none.
${TOTAL_IS_NOT_A_ROUND}`,
      "funding_history"
    );
    listed = ans?.rounds ?? [];
  } catch (e) {
    // A budget limit, 402 or 429: not checked (history_checked_at unchanged), tried again on a later run.
    if (e instanceof GeminiQuotaError) return { company: c.name, status: `skipped: ${e.message}`, added: 0, quota: true };
    listed = [];
  }

  let added = 0, merged = 0, dropped = 0;
  for (const r of listed.slice(0, 15)) {
    const date = normDate(r.date);
    if (!date) {
      dropped++;
      continue;
    }
    // A round of this company already stored within 60 days is the same round (amounts are often reported
    // differently, e.g. "$64M" vs "$29M equity + $35M debt"): never add it twice. A different stage
    // announced together (Seed and Series A) is a separate round.
    const near = (await db.select().from(fundingRounds).where(eq(fundingRounds.companyId, c.id))).some(
      (x) => sameRoundKind(x.roundType, r.round) && Math.abs(new Date(x.announcedDate.length === 7 ? x.announcedDate + "-15" : x.announcedDate).getTime() - new Date(date.length === 7 ? date + "-15" : date).getTime()) <= 60 * 864e5
    );
    if (near) {
      merged++;
      continue;
    }
    const amountUsd = typeof r.amount_musd === "number" && r.amount_musd > 0 ? Math.round(r.amount_musd * 1e6) : null;

    // Verify in the listed source, else in Google News headlines around the date
    let sourceUrl: string | null = null;
    let text: string | null = null;
    if (r.source_url && /^https?:\/\//.test(r.source_url)) {
      const t = await readArticle(r.source_url);
      if (t && confirms(t, c.name, date, amountUsd)) {
        sourceUrl = r.source_url;
        text = t;
      }
    }
    if (!sourceUrl) {
      try {
        for (const a of await newsArticles(c.name, date.length === 7 ? `${date}-15` : date, amountUsd)) {
          const t = (!/news\.google\.com/.test(a.url) && (await readArticle(a.url))) || a.text || "";
          if (t && confirms(t, c.name, date, amountUsd)) {
            sourceUrl = a.url;
            text = t;
            break;
          }
        }
      } catch (e) {
        if (!(e instanceof NewsUnavailable)) throw e;
      }
    }
    if (!sourceUrl || !text) {
      dropped++;
      continue;
    }

    // The listed amount may be the company's total as the article states it; keep only the round named inside it.
    const fig = separateTotal({ roundType: r.round || null, amountUsd, reportedTotalUsd: null, notes: null }, text);

    const verbatim = (names?: string[]) => (names ?? []).map((n) => n.trim()).filter((n) => n && mentions(text!, n) && n.toLowerCase() !== c.name.toLowerCase());
    const leads = verbatim(r.lead_investors);
    const result = await ingestEvent({
      kind: "funding",
      companyName: c.name,
      companyWebsite: c.website || null,
      sector: c.sector,
      announcedDate: date,
      roundType: fig.roundType,
      amountUsd: fig.amountUsd,
      reportedTotalUsd: fig.reportedTotalUsd,
      postMoneyValuationUsd:
        typeof r.valuation_musd === "number" && r.valuation_musd > 0 && /valu/i.test(text) ? Math.round(r.valuation_musd * 1e6) : null,
      leadInvestors: leads,
      otherInvestors: verbatim(r.investors).filter((n) => !leads.includes(n)),
      notes: fig.notes,
      sourceUrl,
    });
    if (result.status === "inserted") added++;
    else if (result.status === "merged") merged++;

    // A new round was confirmed in its own article: no need for the second-source step to look again.
    // (A merged round keeps its own sources: the article may now be its main source, with a roundup beside it.)
    const rows = await db.select().from(fundingRounds).where(eq(fundingRounds.companyId, c.id));
    const row = result.status === "inserted" ? rows.find((x) => x.sourceUrl === sourceUrl) : undefined;
    if (row && !row.verifiedAt) {
      await db.update(fundingRounds).set({ verifiedAt: now, verifyStatus: "confirmed in source", verifySources: JSON.stringify([sourceUrl]) }).where(eq(fundingRounds.id, row.id));
    }
  }

  await db.update(companies).set({ historyCheckedAt: now }).where(eq(companies.id, c.id));
  return { company: c.name, status: `${listed.length} listed, ${added} added, ${merged} merged, ${dropped} not verifiable`, added };
}

/** Grounding budget (16 Dec 2026): only companies added in the last 30 days, never re-checked. */
export const HISTORY_NEW_DAYS = 30;

/** New companies whose history was never checked, funded and larger companies first (at most 3 a day: gemini-budget.ts). */
export async function historyPending(limit = 3, log: (s: string) => void = () => {}) {
  const since = new Date(Date.now() - HISTORY_NEW_DAYS * 24 * 3600 * 1000).toISOString();
  const rows = (await db.select().from(companies))
    .filter((c) => !c.hiddenReason && !c.historyCheckedAt && Boolean(c.createdAt) && c.createdAt! >= since)
    .sort((a, b) => (b.totalFundingUsd ?? 0) - (a.totalFundingUsd ?? 0));
  const batch = rows.slice(0, limit);
  let added = 0;
  for (let i = 0; i < batch.length; i += 3) {
    const results = await Promise.all(batch.slice(i, i + 3).map((c) => historyForCompany(c.id).catch(() => null)));
    for (const r of results) {
      if (!r) continue;
      added += r.added;
      log(`  ${r.company}: ${r.status}`);
      if ((r as { quota?: boolean }).quota) return { processed: i, added, left: rows.length - i, stopped: r.status };
    }
  }
  await db.insert(syncLogs).values({
    syncType: "funding_history",
    status: "success",
    itemsProcessed: added,
    message: `Funding history for ${batch.length} companies: ${added} earlier rounds added.`,
    createdAt: new Date().toISOString(),
  });
  return { processed: batch.length, added, left: Math.max(0, rows.length - batch.length) };
}
