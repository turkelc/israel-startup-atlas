/**
 * Event-first ingest.
 *
 * Every fact enters the database as an event (a funding round or an acquisition)
 * that carries its source URL. Companies and investors are created from events;
 * nothing is kept in a hand-maintained company list. Company-level numbers
 * (total funding, latest valuation, last round, status) are always recomputed
 * from events by recomputeCompany(), so a figure is never detached from its source.
 */
export { investorKey, investorDisplayName, INVESTOR_DISPLAY_NAMES } from "./investor-key";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { investorDisplayName, investorKey } from "./investor-key";
import {
  companies,
  investors,
  fundingRounds,
  roundInvestors,
  acquisitions,
} from "@/db/schema";
import { slugify } from "./format";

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
      updatedAt: new Date().toISOString(),
    })
    .returning();
  return { company: created, created: true };
}

async function resolveInvestor(name: string, sector: string) {
  const slug = slugify(name);
  if (!slug) return null;
  const [found] = await db.select().from(investors).where(eq(investors.slug, slug));
  if (found) return found;
  const key = investorKey(name);
  const same = (await db.select().from(investors)).find((i) => investorKey(i.name) === key);
  if (same) return same;
  const display = investorDisplayName(name);
  const [created] = await db
    .insert(investors)
    .values({
      slug: slugify(display) || slug,
      name: display,
      type: /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(name.trim()) ? "Angel / Syndicate" : "VC",
      hqCountry: "—",
      focusSectors: JSON.stringify([sector]),
    })
    .onConflictDoNothing()
    .returning();
  return created ?? null;
}

/* ---------- dedupe helpers ---------- */

const month = (d: string) => d.slice(0, 7);
function monthsApart(a: string, b: string) {
  const [ya, ma] = a.split("-").map(Number);
  const [yb, mb] = b.split("-").map(Number);
  return Math.abs((ya * 12 + ma) - (yb * 12 + mb));
}
function sameAmount(a?: number | null, b?: number | null) {
  if (!a || !b) return false;
  return Math.abs(a - b) / Math.max(a, b) <= 0.05;
}

/* ---------- ingest ---------- */

export async function ingestEvent(e: DealEvent): Promise<IngestResult> {
  if (!e.companyName?.trim()) return { status: "skipped", reason: "no company name" };
  if (!e.sourceUrl) return { status: "skipped", reason: "no source URL" };
  if (!/^\d{4}-\d{2}/.test(e.announcedDate || "")) return { status: "skipped", reason: "no date" };
  return e.kind === "acquisition" || e.kind === "ipo" ? ingestExit(e) : ingestRound(e);
}

async function ingestRound(e: DealEvent): Promise<IngestResult> {
  const { company, created } = await resolveCompany({
    name: e.companyName,
    website: e.companyWebsite,
    tagline: e.tagline,
    sector: e.sector,
    hqCity: e.hqCity,
    origin: "event",
  });

  // Same round reported by several outlets: same amount, or same month with no amount.
  const existing = await db.select().from(fundingRounds).where(eq(fundingRounds.companyId, company.id));
  const dup = existing.find(
    (r) =>
      monthsApart(r.announcedDate, e.announcedDate) <= 1 &&
      (sameAmount(r.amountUsd, e.amountUsd) || (!r.amountUsd || !e.amountUsd ? month(r.announcedDate) === month(e.announcedDate) : false))
  );

  let roundId: number;
  let status: "inserted" | "merged";
  if (dup) {
    // Merge: fill missing fields, never overwrite a sourced value.
    await db
      .update(fundingRounds)
      .set({
        amountUsd: dup.amountUsd ?? e.amountUsd ?? null,
        postMoneyValuationUsd: dup.postMoneyValuationUsd ?? e.postMoneyValuationUsd ?? null,
        reportedTotalUsd: dup.reportedTotalUsd ?? e.reportedTotalUsd ?? null,
        roundType: dup.roundType === "Undisclosed" && e.roundType ? normRoundType(e.roundType) : dup.roundType,
        sourceUrl: dup.sourceUrl ?? e.sourceUrl,
        notes: dup.notes ?? e.notes ?? null,
      })
      .where(eq(fundingRounds.id, dup.id));
    roundId = dup.id;
    status = "merged";
  } else {
    const [row] = await db
      .insert(fundingRounds)
      .values({
        companyId: company.id,
        roundType: normRoundType(e.roundType),
        announcedDate: e.announcedDate,
        amountUsd: e.amountUsd ?? null,
        postMoneyValuationUsd: e.postMoneyValuationUsd ?? null,
        reportedTotalUsd: e.reportedTotalUsd ?? null,
        sourceUrl: e.sourceUrl,
        notes: e.notes ?? null,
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
  });

  // An exit's price is the company's value (it feeds valuation and exit totals): for an IPO that is the
  // valuation at the offering price, not the amount raised.
  const price = isIpo ? e.postMoneyValuationUsd ?? null : e.amountUsd ?? null;
  const existing = await db.select().from(acquisitions).where(eq(acquisitions.targetCompanyId, company.id));
  const dup = existing.find((a) => (isIpo ? a.exitType === "IPO" : normalizeName(a.acquirerName) === normalizeName(acquirer)));
  if (dup) {
    await db
      .update(acquisitions)
      .set({ priceUsd: dup.priceUsd ?? price, sourceUrl: dup.sourceUrl ?? e.sourceUrl, summary: dup.summary ?? e.summary ?? null })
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
/** "series a" -> "Series A", "seed" -> "Seed", "Series C Extension" -> "Series C extension" */
export function normRoundType(t?: string | null): string {
  const s = (t ?? "").trim();
  if (!s) return "Undisclosed";
  return s
    .toLowerCase()
    .replace(/\b(series|seed|pre-seed|growth|venture|strategic|undisclosed|two|expanded)\b/g, (w) => (w === "pre-seed" ? "Pre-Seed" : w[0].toUpperCase() + w.slice(1)))
    .replace(/\b(series|Series) ([a-z])(\d?)\b/g, (_, a, l, d) => `Series ${l.toUpperCase()}${d}`)
    .replace(/^./, (c) => c.toUpperCase());
}

/**
 * Could two rounds stored close together be the same round? Not when both name a different stage
 * (a $12M Seed and a $15M Series A announced together are two rounds). Same stage, an undisclosed
 * type or a combined label ("Seed and Series A") count as the same round.
 */
export function sameRoundKind(a?: string | null, b?: string | null): boolean {
  const n = (t?: string | null) => (t ?? "").toLowerCase().trim();
  const x = n(a), y = n(b);
  const loose = (t: string) => !t || t === "undisclosed" || /\band\b|\+|two rounds|expanded|venture|growth|strategic/.test(t);
  if (loose(x) || loose(y)) return true;
  const base = (t: string) =>
    t.replace(/pre-seed/, "seed").replace(/\b(extension|ext\.?|expanded|round|funding)\b/g, "").replace(/(series [a-z])[-\s]?\d+$/, "$1").replace(/(series [a-z])\d$/, "$1").trim();
  return base(x) === base(y);
}

export async function recomputeCompany(companyId: number) {
  const rounds = (await db.select().from(fundingRounds).where(eq(fundingRounds.companyId, companyId))).sort((a, b) =>
    b.announcedDate.localeCompare(a.announcedDate)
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
