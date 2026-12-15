/**
 * Company events from the news (Growth Signals Phase 1b, docs/growth-signals-discovery.md Part C).
 *
 * The extraction call that reads deal headlines (news-extract.ts) also returns at most one company event per
 * headline. An event is recorded only for a company already in the Atlas (visible); a headline never creates a
 * company here. Its key facts (person and title, country or city, partner, product, headcount, acquired company)
 * must appear word for word in a source:
 *   - in the headline or summary: verified at once (verified_by "source");
 *   - otherwise needs_review. The full run fetches the publishers' pages (no model call, no grounded search:
 *     Cem's budget decision of 16 Dec 2026). Still not verified after 14 days: expired.
 * An event approved in the sheet's Review Queue reaches the Atlas with the next release (verified_by "review").
 *
 * The same event from several articles is one event with several sources: same company, same type, same key
 * (dedupeKey) and event dates at most 30 days apart.
 */
import { and, desc, eq, gte, inArray, lt, lte } from "drizzle-orm";
import { db } from "@/db";
import { companies, companyEvents, companyEventSources, syncLogs } from "@/db/schema";
import { normalizeName } from "./ingest";
import { isAggregatorLink } from "./outlets";
import { fetchHtml } from "./logo";
import { pageText } from "./origin-verify";

import DefaultsModule from "../../sheets/src/core/defaults.js";

// Plain JavaScript shared with Apps Script (bundled by Next like signals-custom.ts imports scoring.js).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Defaults: any = DefaultsModule;

export const EVENT_TYPES = [
  "executive_appointment", "office_opening", "hiring_plan", "product_launch", "partnership", "company_acquisition", "layoff",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];
export const FUNCTIONS: string[] = Defaults.FUNCTIONS;

export const SAME_EVENT_DAYS = 30;
export const REVIEW_EXPIRY_DAYS = 14;
/** Publisher pages read per full run (10 s timeout each: at most about 7 minutes, usually seconds). */
export const MAX_EVENT_FETCHES = 40;
const MAX_CHECKS = 2;
const DAY = 86400000;

/** Headlines that may report a company event (cheap filter before the model). */
export const EVENT_HINT =
  /\b(appoint\w*|names?|named|hires?|hired|joins|promot\w*|chief|ceo|cto|cmo|cfo|coo|chro|vp|vice president|head of|opens?|opening|expands?|expansion|enters?|new office|headquarters|hq|plans? to hire|to hire|recruit\w*|launch\w*|unveil\w*|introduc\w*|partner\w*|teams up|collaborat\w*|integrat\w*|alliance|acquir\w*|buys|bought|layoffs?|lays off|laid off|cuts? \d+|job cuts|downsiz\w*)\b/i;

export interface EventDetails {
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

const flat = (t: string) =>
  t.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[‐-―]/g, "-").replace(/\s+/g, " ").trim();
const clean = (v: unknown) => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim().slice(0, 160) : null);

/** The model's fields, trimmed; the function only from the known list. */
export function cleanDetails(e: Record<string, unknown>): EventDetails {
  const fn = clean(e.function);
  return {
    person: clean(e.person), title: clean(e.title), function: fn && FUNCTIONS.includes(fn) ? fn : null,
    country: clean(e.country), city: clean(e.city), partner: clean(e.partner), product: clean(e.product),
    headcount: clean(e.headcount), acquired: clean(e.acquired),
  };
}

/** The facts that must be in the source word for word, per type ("office" = the country or the city). */
export function keyFields(type: EventType, d: EventDetails): { field: string; value: string | null }[] {
  switch (type) {
    case "executive_appointment": return [{ field: "person", value: d.person ?? null }, { field: "title", value: d.title ?? null }];
    case "office_opening": return [{ field: "country or city", value: d.country ?? d.city ?? null }];
    case "hiring_plan": return [{ field: "headcount", value: d.headcount ?? null }];
    case "product_launch": return [{ field: "product", value: d.product ?? null }];
    case "partnership": return [{ field: "partner", value: d.partner ?? null }];
    case "company_acquisition": return [{ field: "acquired", value: d.acquired ?? null }];
    case "layoff": return [];
  }
}

const LAYOFF_WORDS = /\b(layoffs?|lays off|laid off|lay off|job cuts|cuts? (\d[\d,]*|hundreds|dozens) (jobs|employees|workers|staff|positions)|downsiz\w*)\b/i;

/**
 * Which key facts are missing from a text (headline + summary, or a page): the company's name, each key fact,
 * and for a layoff a layoff phrase. Every check is a plain substring match after normalizing case, quotes, dashes
 * and spaces. An empty list means the event is verified by this text.
 */
export function missingKeyFacts(type: EventType, d: EventDetails, companyName: string, text: string): string[] {
  const t = flat(text);
  const missing: string[] = [];
  if (!t.includes(flat(companyName))) missing.push("company name");
  for (const k of keyFields(type, d)) {
    if (!k.value) missing.push(`${k.field} (not given)`);
    else if (!t.includes(flat(k.value))) missing.push(k.field);
  }
  if (type === "layoff" && !LAYOFF_WORDS.test(text)) missing.push("a layoff phrase");
  return missing;
}

const keyPart = (v: string | null | undefined) => flat(v ?? "").replace(/[^a-z0-9֐-׿]+/g, " ").trim();

/** One event per company, type and key: the person, the country (else city), the partner, product or acquired company. */
export function dedupeKey(type: EventType, d: EventDetails): string {
  switch (type) {
    case "executive_appointment": return keyPart(d.person);
    case "office_opening": return keyPart(d.country ?? d.city);
    case "partnership": return normalizeName(d.partner ?? "") || keyPart(d.partner);
    case "company_acquisition": return normalizeName(d.acquired ?? "") || keyPart(d.acquired);
    case "product_launch": return keyPart(d.product);
    case "hiring_plan": return "plan";
    case "layoff": return "layoff";
  }
}

export function daysApart(a: string, b: string): number {
  return Math.abs(Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / DAY;
}

/** The sentence the site and the scores show. */
export function describeEvent(type: string, d: EventDetails): string {
  switch (type) {
    case "executive_appointment": return `Appointed ${d.person} as ${d.title}`;
    case "office_opening": return `Opening an office in ${[d.city, d.country].filter(Boolean).join(", ")}`;
    case "hiring_plan": return `Plans to hire ${d.headcount}`;
    case "product_launch": return `Launched ${d.product}`;
    case "partnership": return `Partnership with ${d.partner}`;
    case "company_acquisition": return `Acquired ${d.acquired}`;
    case "layoff": return "Layoffs reported";
    default: return type;
  }
}

export const EVENT_TYPE_LABELS: Record<EventType, string> = {
  executive_appointment: "Executive appointments",
  office_opening: "New offices and countries",
  hiring_plan: "Hiring plans",
  product_launch: "Product launches",
  partnership: "Partnerships",
  company_acquisition: "Acquisitions by the company",
  layoff: "Layoffs",
};

/**
 * The visible Atlas company an event is about, or null. Matches by slug or normalized name (one match only) and
 * requires the name as stored in the Atlas, or as written by the model, to be in the headline.
 */
export function matchCompany<C extends { id: number; slug: string; name: string; hiddenReason: string | null }>(
  name: string | null | undefined, text: string, all: C[]
): C | null {
  const n = (name ?? "").trim();
  if (!n) return null;
  const visible = all.filter((c) => !c.hiddenReason);
  const slug = n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const norm = normalizeName(n);
  const bySlug = visible.filter((c) => c.slug === slug);
  const byNorm = norm.length >= 3 ? visible.filter((c) => normalizeName(c.name) === norm) : [];
  const match = bySlug.length === 1 ? bySlug[0] : byNorm.length === 1 ? byNorm[0] : null;
  if (!match) return null;
  const t = flat(text);
  if (hasWord(t, match.name)) return match;
  // The model's name is in the text, and differs from the Atlas name by a legal form only ("Wiz" ~ "Wiz Inc").
  // Name-matching drops words like "Security" or "Labs": "AIR" (an eVTOL maker) must not become "AIR Security".
  return hasWord(t, n) && flat(n.replace(LEGAL_FORM, "")) === flat(match.name.replace(LEGAL_FORM, "")) ? match : null;
}

const LEGAL_FORM = /[,\s]+(inc|ltd|llc|corp|corporation|co|limited|plc|gmbh)\.?$/i;
/** The name as a whole word in already-flattened text ("air" is not in "airline"). */
function hasWord(t: string, name: string) {
  const w = flat(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return w.length > 0 && new RegExp(`(^|[^a-z0-9])${w}($|[^a-z0-9])`).test(t);
}

export interface NewsEventInput {
  companyId: number;
  companyName: string;
  type: EventType;
  details: EventDetails;
  eventDate: string; // YYYY-MM-DD
  source: { url: string; title: string; outlet: string | null; publishedAt: string | null; text: string };
}

/**
 * Records one event from a headline: a new event, or one more source of the same event. Idempotent: the same URL is
 * never added twice. A verified event stays verified; a needs_review one becomes verified when this source has the
 * key facts word for word.
 */
export async function recordNewsEvent(e: NewsEventInput): Promise<{ status: "inserted" | "merged" | "skipped"; eventId?: number; verified?: boolean }> {
  if (!EVENT_TYPES.includes(e.type)) return { status: "skipped" };
  const key = dedupeKey(e.type, e.details);
  if (!key && e.type !== "layoff" && e.type !== "hiring_plan") return { status: "skipped" };
  const missing = missingKeyFacts(e.type, e.details, e.companyName, e.source.text);
  const verbatim = missing.length === 0;
  const now = new Date().toISOString();
  // The same article again (a re-run, or the model wording a detail differently: "Florida" vs "US, Florida"):
  // it is already a source of this company's event of this type, so nothing new is recorded.
  const known = await db.select({ id: companyEvents.id, status: companyEvents.status }).from(companyEventSources)
    .innerJoin(companyEvents, eq(companyEvents.id, companyEventSources.eventId))
    .where(and(eq(companyEventSources.url, e.source.url), eq(companyEvents.companyId, e.companyId), eq(companyEvents.eventType, e.type)));
  if (known.length) return { status: "merged", eventId: known[0].id, verified: known[0].status === "verified" };
  const candidates = await db.select().from(companyEvents)
    .where(and(eq(companyEvents.companyId, e.companyId), eq(companyEvents.eventType, e.type), eq(companyEvents.dedupeKey, key)));
  const same = candidates.find((x) => x.status !== "rejected" && daysApart(x.eventDate, e.eventDate) <= SAME_EVENT_DAYS);

  let eventId: number;
  let status: "inserted" | "merged";
  if (same) {
    eventId = same.id;
    status = "merged";
    if (verbatim && same.status !== "verified") {
      await db.update(companyEvents)
        .set({ status: "verified", verifiedBy: "source", verifiedAt: now, reviewReason: null, updatedAt: now })
        .where(eq(companyEvents.id, same.id));
    }
  } else {
    const [row] = await db.insert(companyEvents).values({
      companyId: e.companyId, eventType: e.type, dedupeKey: key, eventDate: e.eventDate, details: JSON.stringify(e.details),
      status: verbatim ? "verified" : "needs_review", verifiedBy: verbatim ? "source" : null, verifiedAt: verbatim ? now : null,
      reviewReason: verbatim ? null : `Not in the headline: ${missing.join(", ")}`, origin: "news", createdAt: now, updatedAt: now,
    }).returning({ id: companyEvents.id });
    eventId = row.id;
    status = "inserted";
  }
  await db.insert(companyEventSources).values({
    eventId, url: e.source.url, title: e.source.title.slice(0, 300), outlet: e.source.outlet, publishedAt: e.source.publishedAt,
    quote: verbatim ? e.source.title.slice(0, 300) : null, verbatim: verbatim ? 1 : 0, foundBy: "news", createdAt: now,
  }).onConflictDoNothing();
  return { status, eventId, verified: verbatim || same?.status === "verified" };
}

/* ---------- full run: verification of needs_review events, expiry ---------- */

/** needs_review for longer than 14 days: expired (kept, never shown or scored). */
export async function expireStaleEvents(now = new Date()) {
  const cutoff = new Date(now.getTime() - REVIEW_EXPIRY_DAYS * DAY).toISOString();
  const stale = await db.select({ id: companyEvents.id }).from(companyEvents)
    .where(and(eq(companyEvents.status, "needs_review"), lt(companyEvents.createdAt, cutoff)));
  if (stale.length) {
    await db.update(companyEvents).set({ status: "expired", updatedAt: now.toISOString() })
      .where(inArray(companyEvents.id, stale.map((s) => s.id)));
  }
  return stale.length;
}

/**
 * The full run's check of needs_review events: the publisher's page of each non-Google source is fetched (no model
 * call, no grounded search), at most two checks per event. Verified only when the page has every key fact word for
 * word. Events with only Google News links wait for another source, the Review Queue, or expiry after 14 days.
 */
export async function verifyPendingEvents(maxFetches = MAX_EVENT_FETCHES) {
  const expired = await expireStaleEvents();
  const pending = await db.select().from(companyEvents).where(eq(companyEvents.status, "needs_review")).orderBy(desc(companyEvents.createdAt));
  let fetched = 0, verified = 0;
  for (const ev of pending) {
    if (ev.checks >= MAX_CHECKS) continue;
    if (fetched >= maxFetches) break;
    const [company] = await db.select({ name: companies.name }).from(companies).where(eq(companies.id, ev.companyId));
    if (!company) continue;
    const d = JSON.parse(ev.details) as EventDetails;
    const type = ev.eventType as EventType;
    const sources = await db.select().from(companyEventSources).where(eq(companyEventSources.eventId, ev.id));
    let found: { url: string; quote: string } | null = null;
    const before = fetched;

    for (const s of sources.filter((x) => !isAggregatorLink(x.url))) {
      if (fetched >= maxFetches) break;
      const page = await fetchHtml(s.url, 10000);
      fetched++;
      if (page && missingKeyFacts(type, d, company.name, pageText(page.html)).length === 0) {
        found = { url: s.url, quote: s.title ?? "" };
        break;
      }
    }
    const now = new Date().toISOString();
    const checked = fetched > before; // only an event that was actually checked uses one of its two checks
    if (found) {
      verified++;
      await db.update(companyEvents)
        .set({ status: "verified", verifiedBy: "source", verifiedAt: now, reviewReason: null, checks: ev.checks + 1, updatedAt: now })
        .where(and(eq(companyEvents.id, ev.id), eq(companyEvents.status, "needs_review")));
      await db.update(companyEventSources).set({ verbatim: 1, quote: found.quote || null })
        .where(and(eq(companyEventSources.eventId, ev.id), eq(companyEventSources.url, found.url)));
    } else if (checked) {
      await db.update(companyEvents).set({ checks: ev.checks + 1, updatedAt: now }).where(eq(companyEvents.id, ev.id));
    }
  }
  const status = "success";
  await db.insert(syncLogs).values({
    syncType: "event_verification",
    status,
    itemsProcessed: verified,
    message: `${pending.length} events waiting: ${verified} verified (${fetched} pages read), ${expired} expired after ${REVIEW_EXPIRY_DAYS} days.`,
    createdAt: new Date().toISOString(),
  });
  return { status, pending: pending.length, verified, fetched, expired };
}

/* ---------- reads: company page, digest, signals export, health ---------- */

export type EventView = {
  id: number; company_id: number; event_type: EventType; event_date: string; text: string; details: EventDetails;
  status: string; verified_by: string | null; verified_at: string | null; review_batch_id: string | null;
  sources: { url: string; outlet: string | null; title: string | null }[];
};

async function withSources(rows: (typeof companyEvents.$inferSelect)[]): Promise<EventView[]> {
  if (!rows.length) return [];
  const src = await db.select().from(companyEventSources).where(inArray(companyEventSources.eventId, rows.map((r) => r.id)));
  return rows.map((r) => {
    const d = JSON.parse(r.details) as EventDetails;
    const mine = src.filter((s) => s.eventId === r.id && /^https?:\/\//.test(s.url))
      // the page that verified it first, then publishers' pages, then Google News links
      .sort((a, b) => b.verbatim - a.verbatim || Number(isAggregatorLink(a.url)) - Number(isAggregatorLink(b.url)) || a.createdAt.localeCompare(b.createdAt));
    return {
      id: r.id, company_id: r.companyId, event_type: r.eventType as EventType, event_date: r.eventDate, text: describeEvent(r.eventType, d), details: d,
      status: r.status, verified_by: r.verifiedBy, verified_at: r.verifiedAt, review_batch_id: r.reviewBatchId,
      sources: mine.map((s) => ({ url: s.url, outlet: s.outlet, title: s.title })),
    };
  });
}

/** Verified events of one company in the last 12 months, newest first (company page). */
export async function recentCompanyEvents(companyId: number, now = new Date()) {
  const since = new Date(now.getTime() - 365 * DAY).toISOString().slice(0, 10);
  const today = now.toISOString().slice(0, 10);
  const rows = await db.select().from(companyEvents)
    .where(and(eq(companyEvents.companyId, companyId), eq(companyEvents.status, "verified"), gte(companyEvents.eventDate, since), lte(companyEvents.eventDate, today)))
    .orderBy(desc(companyEvents.eventDate), desc(companyEvents.id));
  return withSources(rows);
}

/** For the signals export: verified and needs_review events of the last 120 days (needs_review can be approved in the sheet). */
export async function eventsForSignals(now = new Date()) {
  const since = new Date(now.getTime() - 120 * DAY).toISOString().slice(0, 10);
  const rows = await db.select().from(companyEvents)
    .where(and(inArray(companyEvents.status, ["verified", "needs_review"]), gte(companyEvents.eventDate, since)))
    .orderBy(companyEvents.id);
  return withSources(rows);
}

/** Verified this week (verified_at in the window), event date within 30 days of the window end (digest, Slides). */
export async function weeklyCompanyEvents(window: { from: string; to: string }) {
  const rows = await db.select().from(companyEvents)
    .where(and(eq(companyEvents.status, "verified"), gte(companyEvents.verifiedAt, window.from), lt(companyEvents.verifiedAt, window.to)))
    .orderBy(desc(companyEvents.eventDate), companyEvents.id);
  const oldest = new Date(Date.parse(window.to) - 30 * DAY).toISOString().slice(0, 10);
  const last = window.to.slice(0, 10);
  return withSources(rows.filter((r) => r.eventDate >= oldest && r.eventDate <= last));
}

export async function eventStatusCounts() {
  try {
    const rows = await db.select({ status: companyEvents.status }).from(companyEvents);
    const count = (s: string) => rows.filter((r) => r.status === s).length;
    return { verified: count("verified"), needs_review: count("needs_review"), expired: count("expired") };
  } catch {
    return null; // the table exists only after the migration
  }
}
