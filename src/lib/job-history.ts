/**
 * Job archive: the pure rules (no database). src/lib/job-history-db.ts applies them after each company's sync.
 *
 * - Stable key per job, so a reordered career page is not read as jobs closing and opening.
 * - Sync outcome per company and run: ok | empty (an ATS API confirmed zero jobs) | failed | no_source.
 * - History changes only after a successful refresh (ok / empty), and only for jobs of the refresh's own source.
 * - Closure guard: a refresh that sees fewer than half of the open jobs (with at least 10 open) closes nothing
 *   until the same smaller set has been seen in N consecutive successful refreshes.
 * - Closures are never read as hires; history only records what the boards listed and when.
 */
import { createHash } from "node:crypto";
import { stripTrackingParams } from "./url-clean";

export type SyncOutcome = "ok" | "empty" | "failed" | "no_source";

/** External ids made from a list position (web pages, JSON-LD, Comeet links): their key comes from the URL. */
const URL_KEYED_PREFIXES = ["web-", "jsonld-", "comeet-link-"];

export const DROP_MIN_OPEN = 10; // the closure guard applies from this many open jobs
export const DROP_RATIO = 0.5; // "a drop" = fewer than this share of the open jobs seen
export const DEFAULT_DROP_CONFIRMATIONS = 2;

const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");

/**
 * The apply URL as used in a key: tracking parameters removed (stripTrackingParams), scheme and host lowercased,
 * fragment and trailing slash dropped. Path and query keep their case: they can be case-sensitive.
 */
export function normalizeJobUrl(url: string): string {
  const stripped = stripTrackingParams(url.trim());
  const hashAt = stripped.indexOf("#");
  const noHash = hashAt === -1 ? stripped : stripped.slice(0, hashAt);
  const m = noHash.match(/^([a-z][a-z0-9+.-]*:\/\/)([^/?]*)([^?]*)(\?.*)?$/i);
  if (!m) return noHash;
  const [, scheme, host, rawPath, query = ""] = m;
  const path = rawPath.replace(/\/+$/, "");
  return scheme.toLowerCase() + host.toLowerCase() + path + query;
}

export function isUrlKeyed(externalId: string): boolean {
  return URL_KEYED_PREFIXES.some((p) => externalId.startsWith(p));
}

/** "id:<provider job id>" for ATS APIs; "u:<sha1>" of the normalized URL + title for scraped jobs. */
export function jobKey(job: { externalId: string; applyUrl: string; title: string }): string {
  if (!isUrlKeyed(job.externalId)) return `id:${job.externalId}`;
  const title = job.title.trim().replace(/\s+/g, " ").toLowerCase();
  return `u:${sha1(`${normalizeJobUrl(job.applyUrl)}|${title}`)}`;
}

/** Misses before a job counts as closed: ATS ids are reliable (1); scraped jobs need 2. */
export function closeThreshold(key: string): number {
  return key.startsWith("u:") ? 2 : 1;
}

export interface SeenJob {
  source: string;
  jobKey: string;
  externalId: string;
  title: string;
  department: string | null;
  location: string;
  country: string | null;
  isIsrael: number;
  applyUrl: string;
  postedAt: string | null;
  firstSeenAt: string; // carried over from job_postings when the job was already listed, else the run time
}

export interface HistoryRow {
  id: number;
  source: string;
  jobKey: string;
  externalId: string;
  title: string;
  department: string | null;
  location: string;
  country: string | null;
  isIsrael: number;
  applyUrl: string;
  postedAt: string | null;
  missedSyncs: number;
  closedAt: string | null;
}

export interface HoldState {
  source: string | null;
  keysHash: string | null;
  confirmations: number;
}

export const NO_HOLD: HoldState = { source: null, keysHash: null, confirmations: 0 };

export interface PlanInput {
  outcome: SyncOutcome;
  source: string | null; // the source of this refresh (for "empty": the ATS that answered)
  seen: SeenJob[];
  history: HistoryRow[]; // all of the company's history rows, every source
  hold: HoldState;
  confirmationsNeeded: number;
}

type Changed = Partial<Pick<HistoryRow, "externalId" | "title" | "department" | "location" | "country" | "isIsrael" | "applyUrl" | "postedAt">>;

export interface HistoryPlan {
  touchesHistory: boolean;
  inserts: SeenJob[];
  seenIds: number[]; // open rows seen again: last_seen_at = now, missed_syncs = 0
  changed: { id: number; fields: Changed }[]; // seen rows whose details changed
  reopenIds: number[];
  missedIds: number[]; // missed_syncs + 1, still open
  closeIds: number[]; // missed_syncs + 1 and closed now
  hold: HoldState;
  closeDetail: string | null;
  note: string | null;
}

function keysHash(keys: string[]): string {
  return sha1([...keys].sort().join("\n"));
}

function changedFields(row: HistoryRow, job: SeenJob): Changed {
  const out: Changed = {};
  for (const f of ["externalId", "title", "department", "location", "country", "isIsrael", "applyUrl", "postedAt"] as const) {
    if (row[f] !== job[f]) (out as Record<string, unknown>)[f] = job[f];
  }
  return out;
}

export function planHistoryUpdate(input: PlanInput): HistoryPlan {
  const plan: HistoryPlan = {
    touchesHistory: false, inserts: [], seenIds: [], changed: [], reopenIds: [], missedIds: [], closeIds: [],
    hold: input.hold, closeDetail: null, note: null,
  };
  if (input.outcome !== "ok" && input.outcome !== "empty") return plan; // failed / no_source: history untouched
  plan.touchesHistory = true;

  const sources = new Set(input.seen.map((j) => j.source));
  if (input.source) sources.add(input.source);
  const notes: string[] = [];

  for (const source of sources) {
    const rows = input.history.filter((r) => r.source === source);
    const byKey = new Map(rows.map((r) => [r.jobKey, r]));
    const seen = new Map<string, SeenJob>();
    for (const j of input.seen) if (j.source === source && !seen.has(j.jobKey)) seen.set(j.jobKey, j);

    for (const [key, job] of seen) {
      const row = byKey.get(key);
      if (!row) plan.inserts.push(job);
      else {
        if (row.closedAt) plan.reopenIds.push(row.id);
        else plan.seenIds.push(row.id);
        const fields = changedFields(row, job);
        if (Object.keys(fields).length) plan.changed.push({ id: row.id, fields });
      }
    }

    const open = rows.filter((r) => !r.closedAt);
    const missing = open.filter((r) => !seen.has(r.jobKey));
    const isDrop = open.length >= DROP_MIN_OPEN && seen.size < open.length * DROP_RATIO;

    let closingAllowed = true;
    if (isDrop) {
      const hash = keysHash([...seen.keys()]);
      const same = input.hold.source === source && input.hold.keysHash === hash;
      const confirmations = same ? input.hold.confirmations + 1 : 1;
      if (confirmations >= input.confirmationsNeeded) {
        plan.hold = NO_HOLD;
        plan.closeDetail = `drop confirmed after ${confirmations} refreshes`;
        notes.push(`${source}: drop to ${seen.size} of ${open.length} open jobs confirmed`);
      } else {
        closingAllowed = false;
        plan.hold = { source, keysHash: hash, confirmations };
        notes.push(`${source}: drop to ${seen.size} of ${open.length} open jobs held (${confirmations}/${input.confirmationsNeeded}), nothing closed`);
      }
    } else if (input.hold.source === source) {
      plan.hold = NO_HOLD; // back to normal: the hold is cleared
    }

    for (const r of missing) {
      const misses = r.missedSyncs + 1;
      if (closingAllowed && misses >= closeThreshold(r.jobKey)) plan.closeIds.push(r.id);
      else plan.missedIds.push(r.id);
    }
  }

  plan.note = notes.length ? notes.join("; ") : null;
  return plan;
}

/** The outcome of one company's sync, from what the fetchers did. */
export function syncOutcome(s: { jobsFound: number; apiCalled: boolean; apiFailed: boolean }): SyncOutcome {
  if (s.jobsFound > 0) return "ok";
  if (s.apiCalled && !s.apiFailed) return "empty"; // the ATS answered: zero open jobs is confirmed
  if (s.apiFailed) return "failed";
  return "no_source"; // a career page without jobs is not proof of zero
}

export function newRunId(now = new Date()): string {
  return `${now.toISOString()}-${Math.random().toString(16).slice(2, 8)}`;
}
