/**
 * News signals -> structured deal events, automatically.
 *
 * Headlines collected by news-sync.ts are sent to Gemini in batches with a strict
 * response schema. Each real, completed Israeli deal becomes a DealEvent with the
 * article as its source and goes through ingestEvent(), which creates the company
 * if it is new. Signals are re-labelled with Gemini's verdict, replacing the old
 * keyword classifier's guesses.
 */
import { eq, isNull } from "drizzle-orm";
import { separateTotal, TOTAL_IS_NOT_A_ROUND } from "./total-funding";
import { db } from "@/db";
import { newsSignals, companies, syncLogs } from "@/db/schema";
import { geminiJson, hasGemini } from "./gemini";
import { ingestEvent, type DealEvent } from "./ingest";
import { israeliEvidenceFound, NOT_ISRAELI_IN_SOURCE } from "./company-guards";
import { SECTORS as TAXONOMY } from "./sectors";
import { outletEvidence, trustedIsraeliOutlet } from "./outlets";

const SECTORS = [...TAXONOMY]; // one list for the whole app (src/lib/sectors.ts)

// Cheap pre-filter so obviously unrelated headlines never cost a model call.
const DEAL_HINT = /\b(raise[sd]?|funding|series [a-h]|seed|pre-seed|valuation|valued|unicorn|acquir\w*|buys|bought|merger|takeover|investment|ipo|goes public|went public|debut\w*|listing|nasdaq|nyse|tase)\b|גיוס|רכישה|נרכש|הנפקה/i;

interface Extracted {
  i: number;
  is_deal: boolean;
  kind: "funding" | "acquisition" | "ipo";
  company: string;
  acquirer?: string | null;
  amount_musd?: number | null;
  round?: string | null;
  valuation_musd?: number | null;
  total_raised_musd?: number | null;
  lead_investors?: string[];
  investors?: string[];
  description?: string;
  sector?: string;
  israeli_evidence?: string | null;
}

const SCHEMA = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: {
      i: { type: "INTEGER" },
      is_deal: { type: "BOOLEAN" },
      kind: { type: "STRING", enum: ["funding", "acquisition", "ipo"] },
      company: { type: "STRING" },
      acquirer: { type: "STRING", nullable: true },
      amount_musd: { type: "NUMBER", nullable: true },
      round: { type: "STRING", nullable: true },
      valuation_musd: { type: "NUMBER", nullable: true },
      total_raised_musd: { type: "NUMBER", nullable: true },
      lead_investors: { type: "ARRAY", items: { type: "STRING" } },
      investors: { type: "ARRAY", items: { type: "STRING" } },
      description: { type: "STRING" },
      sector: { type: "STRING", enum: SECTORS },
      israeli_evidence: { type: "STRING", nullable: true },
    },
    required: ["i", "is_deal", "kind", "company"],
  },
};

export const PROMPT = (list: string) => `You turn news headlines into startup deal records for a database of Israeli tech.
Return one object per headline that reports a COMPLETED funding round, acquisition or IPO where the startup, acquired or listed company is Israeli or Israeli-founded.
Each headline starts with its date and its outlet in brackets. Israeli outlets (CTech, Calcalist, Globes, Geektime, Times of Israel, Haaretz, Ynet) mostly cover Israeli companies without saying so in the headline: from these outlets, return a completed deal (is_deal=true) unless the text says the company is not Israeli, and set israeli_evidence to null when the text does not state it.
kind: "funding" for a round, "acquisition" for a purchase, "ipo" only when the shares have actually started trading (priced and listed, first trading day). An IPO filing, plan, "considering", "preparing" or confidential submission is not a deal.
Set is_deal=false (or omit) for: fund launches by VCs, grants, government programs, rumours or "in talks", IPO plans, layoffs, product news, market reports, opinion.
"company" is the startup that raised money, was acquired or listed, never the investor or buyer. It must be the company's own name as written in the headline. If the headline does not name it ("stealth startup", "an Israeli startup", "3 Israeli startups", "<founder>'s startup"), set is_deal=false.
"israeli_evidence": copy, word for word, the shortest part of the headline or summary that says the company is Israeli or Israeli-founded (e.g. "Israeli cyber startup", "Tel Aviv-based"). null if the text does not say so; do not infer it from the outlet, the investors or the name. A foreign company with an Israeli office or unit is not Israeli.
"acquirer": for an acquisition, the buyer. For an IPO, the exchange and ticker as "EXCHANGE: TICKER" (e.g. "NASDAQ: XYZ", "TASE: ABC"); use only the exchange if the ticker is not stated. "amount_musd" for an IPO is the money raised in the offering; "valuation_musd" is the company's market value at the IPO price.
Amounts, valuations and totals are in millions of USD as numbers (1.2 billion -> 1200); null if the headline does not state them. Do not guess.
"round": Pre-Seed, Seed, Series A..H, Growth, Extension, or null. Put lead investors in lead_investors and the rest in investors.
${TOTAL_IS_NOT_A_ROUND} Put the total in total_raised_musd. If the text states only a total and names no round, set amount_musd and round to null and put the total in total_raised_musd.
"description": what the company does, under 12 words. "i" is the headline index "sector": HR and commerce software count as "SaaS & Productivity"; use "Other" only when no sector fits.

Headlines:
${list}`;

/**
 * How an event creates a company: visible with the evidence when the headline or summary states an Israeli link
 * (checked word for word) or a trusted Israeli outlet published it; hidden for an origin search otherwise.
 */
export function newCompanyVisibility(
  evidence: string | null | undefined,
  s: { title: string; summary: string | null; url: string; source: string | null },
  kind: "funding" | "acquisition" | "ipo" = "funding"
) {
  const text = `${s.title} ${s.summary ?? ""}`;
  if (israeliEvidenceFound(evidence, text)) {
    return { newCompanyHiddenReason: null, newCompanyIsraelEvidence: `Source says "${String(evidence).trim()}": ${s.url}` };
  }
  // The outlet vouches for a company that raised or listed. An acquired company is often the foreign target of an
  // Israeli buyer ("TAT Technologies to acquire U.S. aircraft maintenance business"), so it needs its own evidence.
  const outlet = kind === "acquisition" ? null : trustedIsraeliOutlet(s.url, s.source);
  if (outlet) return { newCompanyHiddenReason: null, newCompanyIsraelEvidence: outletEvidence(outlet, s.url) };
  return { newCompanyHiddenReason: NOT_ISRAELI_IN_SOURCE, newCompanyIsraelEvidence: null };
}

/** Headlines sent to the model per run: at most 6 calls of 15. */
export const MAX_CANDIDATES = 90;
const BATCH = 15;

type Queued = { id: number; title: string; summary: string | null; publishedAt: string };

/**
 * The extraction queue: newest headline first, so a new round is never stuck behind an old backlog.
 * Headlines without deal words are closed without a model call (closed); the rest wait for the model, at most
 * MAX_CANDIDATES a night (candidates), and older ones stay pending for the next night.
 */
export function extractionQueue<T extends Queued>(pending: T[], max = MAX_CANDIDATES) {
  const sorted = [...pending].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || b.id - a.id);
  const closed = sorted.filter((s) => !DEAL_HINT.test(`${s.title} ${s.summary ?? ""}`));
  const deals = sorted.filter((s) => DEAL_HINT.test(`${s.title} ${s.summary ?? ""}`));
  return { closed, candidates: deals.slice(0, max), waiting: deals.length - Math.min(deals.length, max) };
}

/** One headline as the model sees it: index, date, outlet, title and the start of the summary. */
export function headlineLine(s: { title: string; summary: string | null; publishedAt: string; source: string | null }, k: number) {
  return `${k}. [${s.publishedAt.slice(0, 10)}] [${s.source ?? "unknown outlet"}] ${s.title}${s.summary ? ` — ${s.summary.slice(0, 200)}` : ""}`;
}

const M = (x?: number | null) => (typeof x === "number" && x > 0 ? Math.round(x * 1_000_000) : null);

export async function extractPendingSignals(max = MAX_CANDIDATES) {
  if (!hasGemini()) return { status: "skipped", reason: "GEMINI_API_KEY not set", events: 0 };
  const pending = await db.select().from(newsSignals).where(isNull(newsSignals.extractedAt));
  const now = new Date().toISOString();

  // Headlines with no deal words are closed without a model call; the rest go newest first.
  const { closed, candidates, waiting } = extractionQueue(pending, max);
  for (const s of closed) await db.update(newsSignals).set({ extractedAt: now, signalType: "Ecosystem" }).where(eq(newsSignals.id, s.id));

  let events = 0, created = 0, errors = 0, batches = 0;
  for (let i = 0; i < candidates.length; i += BATCH) {
    const batch = candidates.slice(i, i + BATCH);
    batches++;
    let out: Extracted[];
    try {
      out = await geminiJson<Extracted[]>(
        PROMPT(batch.map((s, k) => headlineLine(s, k)).join("\n")),
        SCHEMA,
        { step: "extraction", essential: true }
      );
    } catch {
      errors++;
      continue; // stays pending, retried next run
    }
    const byIndex = new Map(out.filter((d) => d.is_deal && d.company).map((d) => [d.i, d]));
    for (let k = 0; k < batch.length; k++) {
      const s = batch[k];
      const d = byIndex.get(k);
      let matched: number | null = s.matchedCompanyId;
      if (d) {
        // A total stored as the round's amount is replaced by the round the same text names inside it.
        const fig = separateTotal(
          { roundType: d.round ?? null, amountUsd: M(d.amount_musd), reportedTotalUsd: M(d.total_raised_musd), notes: null },
          `${s.title} ${s.summary ?? ""}`
        );
        const ev: DealEvent = {
          kind: d.kind,
          companyName: d.company,
          tagline: d.description ?? null,
          sector: d.sector ?? null,
          announcedDate: s.publishedAt.slice(0, 10),
          roundType: d.kind === "funding" ? fig.roundType : d.round ?? null,
          amountUsd: d.kind === "funding" ? fig.amountUsd : M(d.amount_musd),
          postMoneyValuationUsd: M(d.valuation_musd),
          reportedTotalUsd: d.kind === "funding" ? fig.reportedTotalUsd : M(d.total_raised_musd),
          notes: d.kind === "funding" ? fig.notes : null,
          leadInvestors: d.lead_investors ?? [],
          otherInvestors: (d.investors ?? []).filter((n) => !(d.lead_investors ?? []).includes(n)),
          acquirerName: d.acquirer ?? null,
          summary: s.title,
          sourceUrl: s.url,
          // An existing company is unaffected. A new one is visible when the text says it is Israeli or a trusted
          // Israeli outlet reported it; otherwise it is created hidden and its origin is searched (origin-verify.ts).
          ...newCompanyVisibility(d.israeli_evidence, s, d.kind),
        };
        const r = await ingestEvent(ev);
        if (r.status !== "skipped") {
          events++;
          if (r.companyCreated) created++;
          const [c] = await db.select().from(companies).where(eq(companies.slug, r.companySlug));
          matched = c?.id ?? matched;
        }
      }
      await db
        .update(newsSignals)
        .set({
          extractedAt: now,
          signalType: d ? (d.kind === "acquisition" ? "Acquisition" : d.kind === "ipo" ? "IPO" : "Funding") : "Ecosystem",
          matchedCompanyId: matched,
          detectedAmountUsd: d ? M(d.amount_musd) : null,
        })
        .where(eq(newsSignals.id, s.id));
    }
  }

  await db.insert(syncLogs).values({
    syncType: "deal_extraction",
    status: errors ? "partial" : "success",
    itemsProcessed: events,
    message: `Extracted ${events} deal events from ${candidates.length} candidate headlines (${created} new companies` +
      `${errors ? `, ${errors} of ${batches} model calls failed` : ""}${waiting ? `, ${waiting} left for the next run` : ""}).`,
    createdAt: now,
  });
  // Every model call failed: the step failed (the headlines stay pending). Some failed: partial.
  const status = batches > 0 && errors === batches ? "error" : errors ? "partial" : "success";
  return { status, events, created, candidates: candidates.length, waiting, failedCalls: errors };
}
