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
import { newsSignals, companies, fundingRounds, acquisitions, syncLogs } from "@/db/schema";
import { geminiJson, hasGemini } from "./gemini";
import { ingestEvent, type DealEvent } from "./ingest";
import { israeliEvidenceFound, NOT_ISRAELI_IN_SOURCE } from "./company-guards";
import { SECTORS as TAXONOMY } from "./sectors";
import { outletEvidence, trustedIsraeliOutlet } from "./outlets";
import { cleanDetails, EVENT_HINT, EVENT_TYPES, FUNCTIONS, matchCompany, recordNewsEvent, type EventType } from "./company-events";
import { fillSpareSlots, techVerdict } from "./news-visibility";
import { companyIsBuyer, hasHebrew, nonStartupFinancing, sameNameAcrossScripts } from "./origin-text";

const SECTORS = [...TAXONOMY]; // one list for the whole app (src/lib/sectors.ts)

// Cheap pre-filter so obviously unrelated headlines never cost a model call.
const DEAL_HINT = /\b(raise[sd]?|funding|series [a-h]|seed|pre-seed|valuation|valued|unicorn|acquir\w*|buys|bought|merger|takeover|investment|ipo|goes public|went public|debut\w*|listing|nasdaq|nyse|tase)\b|גיוס|רכישה|נרכש|הנפקה/i;

interface Extracted {
  i: number;
  is_deal: boolean;
  is_tech?: boolean | null;
  tech_reason?: string | null;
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
  // company event (Growth Signals Phase 1b): at most one per headline
  event_type?: EventType | "none" | null;
  event_company?: string | null;
  person?: string | null;
  title?: string | null;
  function?: string | null;
  country?: string | null;
  city?: string | null;
  partner?: string | null;
  product?: string | null;
  headcount?: string | null;
  acquired?: string | null;
}

const SCHEMA = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: {
      i: { type: "INTEGER" },
      is_deal: { type: "BOOLEAN" },
      is_tech: { type: "BOOLEAN" },
      tech_reason: { type: "STRING" },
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
      event_type: { type: "STRING", enum: [...EVENT_TYPES, "none"] },
      event_company: { type: "STRING", nullable: true },
      person: { type: "STRING", nullable: true },
      title: { type: "STRING", nullable: true },
      function: { type: "STRING", enum: FUNCTIONS, nullable: true },
      country: { type: "STRING", nullable: true },
      city: { type: "STRING", nullable: true },
      partner: { type: "STRING", nullable: true },
      product: { type: "STRING", nullable: true },
      headcount: { type: "STRING", nullable: true },
      acquired: { type: "STRING", nullable: true },
    },
    required: ["i", "is_deal", "is_tech", "tech_reason", "kind", "company"],
  },
};

export const PROMPT = (list: string) => `You turn news headlines into startup deal records for a database of Israeli tech.
Return exactly one object for EVERY headline, with its index "i". Set is_deal=true only for a headline that reports a COMPLETED funding round, acquisition or IPO where the startup, acquired or listed company is Israeli or Israeli-founded.
"is_tech" (every headline): true when the headline is about technology, tech companies, startups, venture capital or investors, or the Israeli tech economy (tech jobs, exits, tech policy); false for politics, elections, war and security news, diplomacy, general economy and other topics that do not concern tech. "tech_reason": why, in under 10 words.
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

Company events: also return an object (with is_deal=false when it is not a deal) for a headline that reports one of these about a named Israeli tech company, and set event_type; otherwise event_type="none".
- "executive_appointment": a person appointed or hired as an executive (C-level, VP, head of, general manager). person, title (as written), function (the closest of the listed functions).
- "office_opening": the company opens an office or enters a country or city. country and/or city as written.
- "hiring_plan": the company plans to hire a stated number of people. headcount as written (e.g. "200 employees").
- "product_launch": the company launches or unveils a named product. product as written.
- "partnership": the company partners with a named company. partner as written.
- "company_acquisition": the company buys another company. acquired = the bought company as written (the deal itself, if it is one, still goes in the deal fields as usual).
- "layoff": the company lays off or cuts staff. headcount if stated.
"event_company" is that company's name as written in the headline. Copy every value word for word from the headline or summary; null when it is not stated. A rumour, plan to consider, or opinion is not an event.

Headlines:
${list}`;

/**
 * How an event creates a company: visible with the evidence when the headline or summary states an Israeli link
 * (checked word for word) or a trusted Israeli outlet published it; hidden for an origin search otherwise.
 */
export function newCompanyVisibility(
  evidence: string | null | undefined,
  s: { title: string; summary: string | null; url: string; source: string | null },
  kind: "funding" | "acquisition" | "ipo" = "funding",
  acquirer?: string | null
) {
  const text = `${s.title} ${s.summary ?? ""}`;
  if (israeliEvidenceFound(evidence, text) && !evidenceIsNotTheTarget(evidence, text, s.source, kind, acquirer)) {
    return { newCompanyHiddenReason: null, newCompanyIsraelEvidence: `Source says "${String(evidence).trim()}": ${s.url}` };
  }
  // The outlet vouches for a company that raised or listed. An acquired company is often the foreign target of an
  // Israeli buyer ("TAT Technologies to acquire U.S. aircraft maintenance business"), so it needs its own evidence.
  const outlet = kind === "acquisition" ? null : trustedIsraeliOutlet(s.url, s.source);
  if (outlet) return { newCompanyHiddenReason: null, newCompanyIsraelEvidence: outletEvidence(outlet, s.url) };
  return { newCompanyHiddenReason: NOT_ISRAELI_IN_SOURCE, newCompanyIsraelEvidence: null };
}

/**
 * Evidence that says "Israeli" about someone else: the outlet's own name ("... - Israel Defense"), or, for an
 * acquisition, the buyer ("Israeli defence company buys 51% of Cypriot drone maker Swarmly": the buyer is Israeli,
 * the target is not). For an acquisition the evidence is the buyer when it is the buyer's name, contains it or sits
 * right before the verb of buying.
 */
export function evidenceIsNotTheTarget(
  evidence: string | null | undefined,
  text: string,
  outlet: string | null | undefined,
  kind: "funding" | "acquisition" | "ipo",
  acquirer?: string | null
): boolean {
  const flat = (v: string | null | undefined) => (v ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  const e = flat(evidence);
  if (!e) return false;
  if (outlet && flat(outlet) === e) return true;
  if (kind !== "acquisition") return false;
  const a = flat(acquirer);
  if (a && (a === e || e.includes(a) || a.includes(e))) return true;
  const at = flat(text).indexOf(e);
  return at >= 0 && /^[\s,]*(?:\([^)]*\)\s*)?(?:to\s+)?(?:buys?|bought|acquires?|acquired|acquiring|purchases?|purchased|takes over|took over|snaps up|completes (?:the )?(?:acquisition|purchase))\b/.test(flat(text).slice(at + e.length));
}

/** Headlines sent to the model per run: at most 6 calls of 15. */
export const MAX_CANDIDATES = 90;
const BATCH = 15;

type Queued = { id: number; title: string; summary: string | null; publishedAt: string; matchedCompanyId?: number | null };

/** Extra headlines a run sends for company events only (no deal words, an Atlas company named): at most 3 calls, no grounding, counted by the Gemini budget (non-essential). */
export const MAX_EVENT_CANDIDATES = 45;

/**
 * The extraction queue: newest headline first, so a new round is never stuck behind an old backlog.
 * Headlines without deal words are closed without a model call (closed); the rest wait for the model, at most
 * MAX_CANDIDATES a night (candidates), and older ones stay pending for the next night. A headline without deal words
 * that names an Atlas company (matched when it was fetched) and has event words goes to the model for its event,
 * at most MAX_EVENT_CANDIDATES a run, after the deals.
 */
export function extractionQueue<T extends Queued>(pending: T[], max = MAX_CANDIDATES, maxEvents = MAX_EVENT_CANDIDATES) {
  const sorted = [...pending].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || b.id - a.id);
  const text = (s: T) => `${s.title} ${s.summary ?? ""}`;
  const deals = sorted.filter((s) => DEAL_HINT.test(text(s)));
  const events = sorted.filter((s) => !DEAL_HINT.test(text(s)) && s.matchedCompanyId && EVENT_HINT.test(text(s)));
  const closed = sorted.filter((s) => !deals.includes(s) && !events.includes(s));
  const waiting = Math.max(0, deals.length - max) + Math.max(0, events.length - maxEvents);
  return { closed, candidates: [...deals.slice(0, max), ...events.slice(0, maxEvents)], waiting };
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
  const atlas = await db.select({ id: companies.id, slug: companies.slug, name: companies.name, hiddenReason: companies.hiddenReason }).from(companies);

  // Headlines with no deal words are closed without a model call; the rest go newest first.
  // Headlines without deal words fill the empty places of the calls made anyway, for their tech verdict (no extra call).
  const queue = extractionQueue(pending, max);
  const { closed, candidates } = fillSpareSlots(queue.candidates, queue.closed, BATCH);
  const waiting = queue.waiting;
  for (const s of closed) await db.update(newsSignals).set({ extractedAt: now, signalType: "Ecosystem" }).where(eq(newsSignals.id, s.id));

  let events = 0, created = 0, errors = 0, batches = 0, companyEvents = 0;
  for (let i = 0; i < candidates.length; i += BATCH) {
    const batch = candidates.slice(i, i + BATCH);
    batches++;
    let out: Extracted[];
    try {
      out = await geminiJson<Extracted[]>(
        PROMPT(batch.map((s, k) => headlineLine(s, k)).join("\n")),
        SCHEMA,
        // Deals keep the budget's reserved share; a batch of company events only does not (it stops at 75%).
        { step: "extraction", essential: batch.some((s) => DEAL_HINT.test(`${s.title} ${s.summary ?? ""}`)) }
      );
    } catch {
      errors++;
      continue; // stays pending, retried next run
    }
    // Not a deal of this company: the headline makes it the buyer ("Cellebrite acquires Vetric"), or the money is a
    // bond, debt or a public/secondary offering, not a startup round (origin-text.ts).
    const notItsDeal = (d: Extracted) => {
      const s = batch[d.i];
      if (!s || !d.company) return true;
      if (d.kind !== "ipo" && companyIsBuyer(d.company, s.title)) return true;
      return d.kind === "funding" && nonStartupFinancing(`${s.title} ${s.summary ?? ""}`) !== null;
    };
    const byIndex = new Map(out.filter((d) => d.is_deal && d.company && !notItsDeal(d)).map((d) => [d.i, d]));
    const eventByIndex = new Map(out.filter((d) => d.event_type && d.event_type !== "none" && d.event_company).map((d) => [d.i, d]));
    const answerByIndex = new Map(out.map((d) => [d.i, d]));
    for (let k = 0; k < batch.length; k++) {
      const s = batch[k];
      const d = byIndex.get(k);
      let matched: number | null = s.matchedCompanyId;
      // A company event, only for a company already in the Atlas (never creates one).
      const e = eventByIndex.get(k);
      let eventRecorded = false;
      if (e) {
        const text = `${s.title} ${s.summary ?? ""}`;
        const c = matchCompany(e.event_company, text, atlas);
        if (c) {
          const r = await recordNewsEvent({
            companyId: c.id, companyName: c.name, type: e.event_type as EventType, details: cleanDetails(e as unknown as Record<string, unknown>),
            eventDate: s.publishedAt.slice(0, 10),
            source: { url: s.url, title: s.title, outlet: s.source, publishedAt: s.publishedAt, text },
          });
          if (r.status !== "skipped") {
            companyEvents++;
            eventRecorded = true;
            matched = matched ?? c.id;
          }
        }
      }
      if (d) {
        // A total stored as the round's amount is replaced by the round the same text names inside it.
        const fig = separateTotal(
          { roundType: d.round ?? null, amountUsd: M(d.amount_musd), reportedTotalUsd: M(d.total_raised_musd), notes: null },
          `${s.title} ${s.summary ?? ""}`
        );
        const ev: DealEvent = {
          kind: d.kind,
          // A Hebrew name of a company already in the Atlas (same round or exit) is stored under that company.
          companyName: (hasHebrew(d.company!) && (await latinNameFor(d.company!, d.kind, M(d.amount_musd), d.acquirer ?? null, s.publishedAt))) || d.company,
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
          ...newCompanyVisibility(d.israeli_evidence, s, d.kind, d.acquirer),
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
          signalType: d ? (d.kind === "acquisition" ? "Acquisition" : d.kind === "ipo" ? "IPO" : "Funding") : eventRecorded ? "Company event" : "Ecosystem",
          matchedCompanyId: matched,
          detectedAmountUsd: d ? M(d.amount_musd) : null,
          // Non-tech headlines (no deal, no company event) are hidden from the news list, never deleted.
          ...techVerdict(answerByIndex.get(k), { deal: Boolean(d), event: eventRecorded }),
        })
        .where(eq(newsSignals.id, s.id));
    }
  }

  await db.insert(syncLogs).values({
    syncType: "deal_extraction",
    status: errors ? "partial" : "success",
    itemsProcessed: events,
    message: `Extracted ${events} deal events and ${companyEvents} company events from ${candidates.length} candidate headlines (${created} new companies` +
      `${errors ? `, ${errors} of ${batches} model calls failed` : ""}${waiting ? `, ${waiting} left for the next run` : ""}).`,
    createdAt: now,
  });
  // Every model call failed: the step failed (the headlines stay pending). Some failed: partial.
  const status = batches > 0 && errors === batches ? "error" : errors ? "partial" : "success";
  return { status, events, companyEvents, created, candidates: candidates.length, waiting, failedCalls: errors };
}

/**
 * The Atlas company a Hebrew company name stands for (אירגיולר = Irregular): its Latin name shares the Hebrew name's
 * consonant skeleton, and it has the same deal within 30 days: a round of the same amount (±10%) or an exit.
 * Null when no single company fits; the Hebrew name is then kept.
 */
export async function latinNameFor(hebrewName: string, kind: string, amountUsd: number | null, acquirer: string | null, publishedAt: string): Promise<string | null> {
  const day = Date.parse(publishedAt.slice(0, 10));
  if (Number.isNaN(day)) return null;
  const near = (d: string | null) => Boolean(d) && Math.abs(Date.parse(d!.length === 7 ? `${d}-01` : d!.slice(0, 10)) - day) <= 30 * 24 * 3600 * 1000;
  const named = (await db.select({ id: companies.id, name: companies.name }).from(companies)).filter((c) => !hasHebrew(c.name) && sameNameAcrossScripts(hebrewName, c.name));
  const fits: string[] = [];
  for (const c of named) {
    if (kind === "funding") {
      if (!amountUsd) continue;
      const rounds = await db.select().from(fundingRounds).where(eq(fundingRounds.companyId, c.id));
      if (rounds.some((r) => near(r.announcedDate) && r.amountUsd && Math.abs(r.amountUsd - amountUsd) <= 0.1 * amountUsd)) fits.push(c.name);
    } else {
      const exits = await db.select().from(acquisitions).where(eq(acquisitions.targetCompanyId, c.id));
      if (exits.some((a) => near(a.announcedDate) && (kind === "ipo" ? a.exitType === "IPO" : !acquirer || a.exitType !== "IPO"))) fits.push(c.name);
    }
  }
  return fits.length === 1 ? fits[0] : null;
}
