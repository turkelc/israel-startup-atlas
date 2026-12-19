/**
 * Event-first ingest.
 *
 * Every fact enters the database as an event (a funding round or an acquisition)
 * that carries its source URL. Companies and investors are created from events;
 * nothing is kept in a hand-maintained company list. Company-level numbers
 * (total funding, latest valuation, last round, status) are always recomputed
 * from events by recomputeCompany(), so a figure is never detached from its source.
 */
export { investorKey, investorDisplayName, INVESTOR_DISPLAY_NAMES, classifyInvestor, aliasKey } from "./investor-key";
import { findSameExit, moreSpecificAcquirer, parseSources } from "./exit-dedupe";
import { isRoundupSource, promoteAnnouncement } from "./roundup";
import { isAggregatorLink } from "./outlets";
import { normalizeRoundType, normRoundType, sameRoundKind, withReportedAs } from "./round-type";
import { combinedStages, roundLabel as reportLabel, sameRound } from "./round-dedupe";
export { normalizeRoundType, normRoundType, sameRoundKind } from "./round-type";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { aliasKey, classifyInvestor, investorDisplayName, investorKey } from "./investor-key";
import {
  companies,
  investors,
  fundingRounds,
  roundInvestors,
  acquisitions,
  investorAliases,
} from "@/db/schema";
import { slugify } from "./format";
import { investorNameKey, isPlaceholderCompanyName, suspectNameReason } from "./company-guards";

export interface DealEvent {
  kind: "funding" | "acquisition" | "ipo";
  companyName: string;
  companyWebsite?: string | null;
  tagline?: string | null;
  sector?: string | null;
  hqCity?: string | null;
  announcedDate: string; // YYYY-MM-DD or YYYY-MM
  roundType?: string | null;
  amountUsd?: number | null;
  postMoneyValuationUsd?: number | null;
  reportedTotalUsd?: number | null; // "has raised $X to date", as the source states it
  leadInvestors?: string[];
  otherInvestors?: string[];
  acquirerName?: string | null; // for an IPO: the exchange and ticker, e.g. "NASDAQ: XYZ"
  notes?: string | null;
  summary?: string | null;
  sourceUrl: string;
  /** Hide the company if this event creates it, e.g. when the source does not say it is Israeli. */
  newCompanyHiddenReason?: string | null;
  /** israel_evidence of the company if this event creates it (e.g. "Reported by CTech: <url>"). */
  newCompanyIsraelEvidence?: string | null;
}

export type IngestResult =
  | { status: "inserted" | "merged"; companySlug: string; companyCreated: boolean }
  | { status: "skipped"; reason: string };

/* ---------- company resolution ---------- */

// Suffixes that often differ between sources ("Upwind" vs "Upwind Security").
const NAME_SUFFIXES = /\b(security|technologies|technology|tech|labs|ai|inc|ltd|io|hq|systems|software|group|networks)\b/g;

export function normalizeName(name: string): string {
  return slugify(name.replace(/\.(com|io|ai|co)$/i, "")).replace(/-/g, " ").replace(NAME_SUFFIXES, "").replace(/\s+/g, "").trim();
}

export function domainOf(url?: string | null): string {
  if (!url) return "";
  return url.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").split(/[/?#]/)[0].toLowerCase();
}

/**
 * Find a company by website domain first (most reliable), then exact slug,
 * then normalized name. Creates the company if nothing matches.
 */
export async function resolveCompany(input: {
  name: string;
  website?: string | null;
  tagline?: string | null;
  sector?: string | null;
  hqCity?: string | null;
  origin: "event" | "ats_discovery" | "portfolio" | "manual";
  /** Set only on a company this call creates (e.g. "pending review: ..."); an existing company is never hidden here. */
  hiddenReason?: string | null;
  /** Set only on a company this call creates. */
  israelEvidence?: string | null;
}): Promise<{ company: typeof companies.$inferSelect; created: boolean }> {
  const name = input.name.trim();
  const domain = domainOf(input.website);
  const all = await db.select().from(companies);

  const byDomain = domain ? all.find((c) => c.domain && c.domain === domain) : undefined;
  const bySlug = all.find((c) => c.slug === slugify(name));
  const norm = normalizeName(name);
  const byNorm = norm.length >= 3 ? all.filter((c) => normalizeName(c.name) === norm) : [];
  const match = byDomain || bySlug || (byNorm.length === 1 ? byNorm[0] : undefined);

  if (match) {
    // Fill gaps without overwriting what is already known.
    const updates: Partial<typeof companies.$inferInsert> = {};
    if (!match.domain && domain) {
      updates.domain = domain;
      updates.website = `https://${domain}`;
    }
    if ((!match.tagline || match.tagline === match.name) && input.tagline) updates.tagline = input.tagline;
    if ((!match.sector || match.sector === "Other") && input.sector) updates.sector = input.sector;
    if (Object.keys(updates).length) {
      updates.updatedAt = new Date().toISOString();
      await db.update(companies).set(updates).where(eq(companies.id, match.id));
      return { company: { ...match, ...updates } as typeof match, created: false };
    }
    return { company: match, created: false };
  }

  // A new company whose name reads like a description ("Former IDF cyber officers"), is a known foreign company
  // (Anthropic) or an investor (R-Squared Ventures) is created hidden, whatever the source, and listed in the morning
  // health mail. Nothing unhides it automatically.
  const investorKeys = new Set((await db.select({ name: investors.name }).from(investors)).map((i) => investorNameKey(i.name)));
  const suspect = suspectNameReason(name, investorKeys);

  let slug = slugify(name) || `company-${Date.now()}`;
  if (all.some((c) => c.slug === slug)) slug = `${slug}-${all.length}`;
  const [created] = await db
    .insert(companies)
    .values({
      slug,
      name,
      tagline: input.tagline || "",
      description: input.tagline || "",
      website: domain ? `https://${domain}` : "",
      domain,
      sector: input.sector || "Other",
      hqCity: input.hqCity || "Israel",
      status: "Active",
      totalFundingUsd: 0,
      isUnicorn: 0,
      origin: input.origin,
      hiddenReason: suspect ?? input.hiddenReason ?? null,
      israelEvidence: input.israelEvidence ?? null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    .returning();
  return { company: created, created: true };
}

export async function resolveInvestor(name: string, sector: string) {
  const slug = slugify(name);
  if (!slug) return null;
  const [found] = await db.select().from(investors).where(eq(investors.slug, slug));
  if (found) return found;
  // A name merged into another investor (or an approved company -> venture arm link) resolves to that investor.
  const [alias] = await db.select().from(investorAliases).where(eq(investorAliases.aliasKey, aliasKey(name)));
  if (alias) {
    const [aliased] = await db.select().from(investors).where(eq(investors.id, alias.investorId));
    if (aliased) return aliased;
  }
  const key = investorKey(name);
  const same = (await db.select().from(investors)).find((i) => investorKey(i.name) === key);
  if (same) return same;
  const display = investorDisplayName(name);
  const [created] = await db
    .insert(investors)
    .values({
      slug: slugify(display) || slug,
      name: display,
      type: classifyInvestor(display),
      hqCountry: "—",
      focusSectors: JSON.stringify([sector]),
    })
    .onConflictDoNothing()
    .returning();
  return created ?? null;
}

/* ---------- dedupe helpers ---------- */

function safeSources(json: string | null): string[] {
  try {
    const v = JSON.parse(json ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function addNote(notes: string | null, note: string | null): string | null {
  if (!note) return notes;
  return notes ? (notes.includes(note) ? notes : `${notes} · ${note}`) : note;
}

/** The round's main source: the publisher's page rather than an aggregator link, the other kept as a source. */
export function preferPublisher(p: { sourceUrl: string | null; others: string[] }): { sourceUrl: string | null; others: string[] } {
  if (!p.sourceUrl || !isAggregatorLink(p.sourceUrl)) return p;
  const publisher = p.others.find((u) => /^https?:\/\//.test(u) && !isAggregatorLink(u));
  if (!publisher) return p;
  return { sourceUrl: publisher, others: [...p.others.filter((u) => u !== publisher), p.sourceUrl] };
}

/* ---------- ingest ---------- */

export async function ingestEvent(e: DealEvent): Promise<IngestResult> {
  if (!e.companyName?.trim()) return { status: "skipped", reason: "no company name" };
  if (isPlaceholderCompanyName(e.companyName)) return { status: "skipped", reason: "company not named in the source" };
  if (!e.sourceUrl) return { status: "skipped", reason: "no source URL" };
  if (!/^\d{4}-\d{2}/.test(e.announcedDate || "")) return { status: "skipped", reason: "no date" };
  return e.kind === "acquisition" || e.kind === "ipo" ? ingestExit(e) : ingestRound(e);
}

/** How many different companies have a round with this source (a roundup covers many). */
async function companiesCiting(url: string): Promise<number> {
  const rows = await db.select({ c: fundingRounds.companyId }).from(fundingRounds).where(eq(fundingRounds.sourceUrl, url));
  return new Set(rows.map((r) => r.c)).size;
}

async function ingestRound(e: DealEvent): Promise<IngestResult> {
  const { company, created } = await resolveCompany({
    name: e.companyName,
    website: e.companyWebsite,
    tagline: e.tagline,
    sector: e.sector,
    hqCity: e.hqCity,
    origin: "event",
    hiddenReason: e.newCompanyHiddenReason ?? null,
    israelEvidence: e.newCompanyIsraelEvidence ?? null,
  });

  // Same round reported by several outlets (or a part of a combined round reported on its own): see round-dedupe.ts.
  const existing = await db.select().from(fundingRounds).where(eq(fundingRounds.companyId, company.id));
  const incoming = { roundType: e.roundType ?? null, announcedDate: e.announcedDate, amountUsd: e.amountUsd ?? null };
  const dup = existing.find((r) => sameRound(r, incoming));

  let roundId: number;
  let status: "inserted" | "merged";
  if (dup) {
    // Merge: fill missing fields, never overwrite a sourced value. The article becomes one more source of the round.
    // When the incoming report is the combined round that the stored one is part of, the round takes its type and
    // total; the stored figures stay in the notes.
    const wholeIncoming = !!combinedStages(e.roundType) && !combinedStages(dup.roundType);
    const sources = safeSources(dup.verifySources);
    if (e.sourceUrl && e.sourceUrl !== dup.sourceUrl && !sources.includes(e.sourceUrl)) sources.push(e.sourceUrl);
    // A roundup (list article) is not the round's main source once an announcement article reports it: see roundup.ts.
    const mainIsRoundup = !!dup.sourceUrl && isRoundupSource(dup.sourceUrl, await companiesCiting(dup.sourceUrl));
    // A Google News link gives way to the publisher's own page when the same round arrives from both.
    const primary = preferPublisher(promoteAnnouncement(dup.sourceUrl ?? e.sourceUrl, sources, (u) => (u === dup.sourceUrl ? mainIsRoundup : isRoundupSource(u))));
    const differs = reportLabel(dup) !== reportLabel(incoming);
    const note = differs ? `Also reported as ${reportLabel(wholeIncoming ? dup : incoming)} (${wholeIncoming ? dup.sourceUrl ?? "" : e.sourceUrl})` : null;
    await db
      .update(fundingRounds)
      .set({
        amountUsd: wholeIncoming ? e.amountUsd ?? dup.amountUsd ?? null : dup.amountUsd ?? e.amountUsd ?? null,
        postMoneyValuationUsd: dup.postMoneyValuationUsd ?? e.postMoneyValuationUsd ?? null,
        reportedTotalUsd: dup.reportedTotalUsd ?? e.reportedTotalUsd ?? null,
        roundType: wholeIncoming || (dup.roundType === "Undisclosed" && e.roundType) ? normRoundType(e.roundType) : dup.roundType,
        sourceUrl: primary.sourceUrl,
        verifySources: JSON.stringify(primary.others),
        notes: addNote(dup.notes ?? e.notes ?? null, note),
      })
      .where(eq(fundingRounds.id, dup.id));
    roundId = dup.id;
    status = "merged";
  } else {
    const [row] = await db
      .insert(fundingRounds)
      .values({
        companyId: company.id,
        roundType: normalizeRoundType(e.roundType).type,
        announcedDate: e.announcedDate,
        amountUsd: e.amountUsd ?? null,
        postMoneyValuationUsd: e.postMoneyValuationUsd ?? null,
        reportedTotalUsd: e.reportedTotalUsd ?? null,
        sourceUrl: e.sourceUrl,
        notes: withReportedAs(e.notes, normalizeRoundType(e.roundType).original),
        createdAt: new Date().toISOString(),
      })
      .returning({ id: fundingRounds.id });
    roundId = row.id;
    status = "inserted";
  }

  const link = async (names: string[] | undefined, isLead: boolean) => {
    for (const n of names ?? []) {
      const inv = await resolveInvestor(n, company.sector);
      if (!inv) continue;
      const [has] = await db
        .select()
        .from(roundInvestors)
        .where(and(eq(roundInvestors.roundId, roundId), eq(roundInvestors.investorId, inv.id)));
      if (!has) await db.insert(roundInvestors).values({ roundId, investorId: inv.id, isLead: isLead ? 1 : 0 });
      else if (isLead && !has.isLead) await db.update(roundInvestors).set({ isLead: 1 }).where(eq(roundInvestors.id, has.id));
    }
  };
  await link(e.leadInvestors, true);
  await link(e.otherInvestors, false);

  await recomputeCompany(company.id);
  return { status, companySlug: company.slug, companyCreated: created };
}

async function ingestExit(e: DealEvent): Promise<IngestResult> {
  const isIpo = e.kind === "ipo";
  const acquirer = (e.acquirerName || "").trim() || (isIpo ? "Public listing" : "");
  if (!acquirer) return { status: "skipped", reason: "no acquirer" };
  const { company, created } = await resolveCompany({
    name: e.companyName,
    website: e.companyWebsite,
    tagline: e.tagline,
    sector: e.sector,
    hqCity: e.hqCity,
    origin: "event",
    hiddenReason: e.newCompanyHiddenReason ?? null,
    israelEvidence: e.newCompanyIsraelEvidence ?? null,
  });

  // An exit's price is the company's value (it feeds valuation and exit totals): for an IPO that is the
  // valuation at the offering price, not the amount raised.
  const price = isIpo ? e.postMoneyValuationUsd ?? null : e.amountUsd ?? null;
  const existing = await db.select().from(acquisitions).where(eq(acquisitions.targetCompanyId, company.id));
  // Same exit: for an IPO any stored IPO; for an acquisition the same buyer, or a report within 30 days whose buyer is
  // a description or written in Hebrew (exit-dedupe.ts). The report becomes one more source of that exit.
  const dup = isIpo ? existing.find((a) => a.exitType === "IPO") : findSameExit(existing, { acquirerName: acquirer, announcedDate: e.announcedDate });
  if (dup) {
    const sources = parseSources(dup.otherSources);
    const main = !dup.sourceUrl || (isAggregatorLink(dup.sourceUrl) && !isAggregatorLink(e.sourceUrl)) ? e.sourceUrl : dup.sourceUrl;
    for (const u of [dup.sourceUrl, e.sourceUrl]) if (u && u !== main && !sources.includes(u)) sources.push(u);
    await db
      .update(acquisitions)
      .set({
        acquirerName: isIpo ? dup.acquirerName : moreSpecificAcquirer(dup.acquirerName, acquirer),
        priceUsd: dup.priceUsd ?? price,
        sourceUrl: main,
        otherSources: sources.length ? JSON.stringify(sources) : dup.otherSources ?? null,
        summary: dup.summary ?? e.summary ?? null,
      })
      .where(eq(acquisitions.id, dup.id));
  } else {
    await db.insert(acquisitions).values({
      targetCompanyId: company.id,
      targetName: company.name,
      acquirerName: acquirer,
      announcedDate: e.announcedDate,
      priceUsd: price,
      dealStatus: isIpo ? "Closed" : "Announced", // only completed IPOs are recorded
      exitType: isIpo ? "IPO" : "Acquisition",
      summary: e.summary ?? null,
      sourceUrl: e.sourceUrl,
      createdAt: new Date().toISOString(),
    });
  }
  await recomputeCompany(company.id);
  return { status: dup ? "merged" : "inserted", companySlug: company.slug, companyCreated: created };
}

/* ---------- derived company fields ---------- */

function roundLabel(t: string) {
  if (!t || t === "Undisclosed") return "Funding round";
  return /round$/i.test(t) ? t : `${t} round`;
}

/** Recompute every company-level number from its events. */
export async function recomputeCompany(companyId: number) {
  // Newest first; rounds announced the same day (Seed and Series A together) put the later-recorded one first.
  const rounds = (await db.select().from(fundingRounds).where(eq(fundingRounds.companyId, companyId))).sort(
    (a, b) => b.announcedDate.localeCompare(a.announcedDate) || b.id - a.id
  );
  const exits = (await db.select().from(acquisitions).where(eq(acquisitions.targetCompanyId, companyId))).sort((a, b) =>
    b.announcedDate.localeCompare(a.announcedDate)
  );

  const sumOfRounds = rounds.reduce((s, r) => s + (r.amountUsd ?? 0), 0);
  const reported = rounds.find((r) => r.reportedTotalUsd)?.reportedTotalUsd ?? 0;
  const totalFundingUsd = Math.max(sumOfRounds, reported);

  const valRound = rounds.find((r) => r.postMoneyValuationUsd);
  const exit = exits[0];
  const useExit = exit?.priceUsd && (!valRound || exit.announcedDate >= valRound.announcedDate);

  const latestValuationUsd = useExit ? exit.priceUsd : valRound?.postMoneyValuationUsd ?? null;
  await db
    .update(companies)
    .set({
      totalFundingUsd,
      latestValuationUsd,
      valuationDate: useExit ? exit.announcedDate : valRound?.announcedDate ?? null,
      valuationSource: useExit
        ? exit.exitType === "IPO"
          ? `IPO (${exit.acquirerName})`
          : `Acquisition by ${exit.acquirerName}`
        : valRound
          ? roundLabel(valRound.roundType)
          : null,
      lastRoundType: rounds[0]?.roundType ?? null,
      lastRoundDate: rounds[0]?.announcedDate ?? null,
      isUnicorn: !exit && latestValuationUsd && latestValuationUsd >= 1_000_000_000 ? 1 : 0,
      status: exit ? (exit.exitType === "IPO" ? "Public" : "Acquired") : "Active",
      updatedAt: new Date().toISOString(),
    })
    .where(eq(companies.id, companyId));
}
