/**
 * Growth Signals release importer: reads an approved release (the sheet's Release tab), re-checks everything
 * deterministically and, only if every check passes, writes it in one transaction. The sheet is never trusted:
 * the checksum, every score (recomputed from the stored inputs with the release's own rules), every tier and
 * every brief (facts rebuilt from the inputs, then the brief validator) are checked here again.
 *
 * Shared logic comes from sheets/src/core (the same files Apps Script runs).
 */
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { eq, isNull } from "drizzle-orm";
import { db, isRemote, libsqlClient, sqlite } from "@/db";
import { companies, companyEvents, meta, signalBatches } from "@/db/schema";

/* eslint-disable @typescript-eslint/no-explicit-any */
const req = createRequire(import.meta.url);
const Scoring: any = req("../../sheets/src/core/scoring.js");
const Briefs: any = req("../../sheets/src/core/briefs.js");
const Release: any = req("../../sheets/src/core/release.js");
const Events: any = req("../../sheets/src/core/events.js");

export const MAX_AGE_DAYS = 3;
export const SUPPORTED_FORMAT = 1;

export type Row = [string, string, number, string];
export type ParsedRelease = { manifest: Record<string, string>; rows: Row[] };

export type CompanyRecord = { company_id: number; slug: string; name: string; inputs: any };
export type ScoreRecord = { company_id: number; score_type: string; data: any };
export type CheckedRelease = {
  manifest: Record<string, string>;
  rules: any;
  companies: CompanyRecord[];
  scores: ScoreRecord[];
  events: any[];
  briefs: any[];
  /** Atlas company events approved in the sheet's Review Queue: marked verified ("review") on import. */
  approvals: number[];
};

export type ValidationResult = { ok: boolean; errors: string[]; warnings: string[]; release: CheckedRelease | null; summary: string };

const sha256 = (s: string) => crypto.createHash("sha256").update(s, "utf8").digest("hex");
const cell = (v: unknown) => (v === undefined || v === null ? "" : String(v));

/** From the Sheets API values (or a file): manifest [[key, value]], rows [[kind, key, company_id, json]]. */
export function parseRelease(manifestValues: unknown[][], rowValues: unknown[][]): ParsedRelease {
  const manifest: Record<string, string> = {};
  for (const r of manifestValues) if (r && cell(r[0])) manifest[cell(r[0])] = cell(r[1]);
  const rows: Row[] = rowValues
    .filter((r) => r && r.some((v) => cell(v) !== ""))
    .map((r) => [cell(r[0]), cell(r[1]), Number(cell(r[2])), cell(r[3])]);
  return { manifest, rows };
}

export type ImportContext = {
  now: Date;
  visibleCompanyIds: Set<number>;
  importedBatchIds: Set<string>;
  liveBatchDate: string | null;
  maxAgeDays?: number;
  /** company_events by id (absent before the company-events migration). */
  companyEvents?: Map<number, { companyId: number; type: string; status: string }>;
};

export function validateRelease(parsed: ParsedRelease, ctx: ImportContext): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const m = parsed.manifest;
  const fail = (summary: string): ValidationResult => ({ ok: false, errors, warnings, release: null, summary });

  // ---- manifest ----
  for (const k of Release.MANIFEST_KEYS as string[]) if (!(k in m)) errors.push(`manifest: missing ${k}`);
  if (errors.length) return fail("incomplete manifest");
  if (Number(m.format_version) !== SUPPORTED_FORMAT) errors.push(`manifest: format_version ${m.format_version} (expected ${SUPPORTED_FORMAT})`);
  if (m.approval_status !== "approved") errors.push(`manifest: approval_status is '${m.approval_status}'`);
  if (m.validation_status !== "passed") errors.push(`manifest: validation_status is '${m.validation_status}'`);
  if (ctx.importedBatchIds.has(m.batch_id)) errors.push(`batch ${m.batch_id} was already imported`);
  const batchMs = Date.parse(m.batch_date);
  if (Number.isNaN(batchMs)) errors.push(`manifest: batch_date '${m.batch_date}' is not a date`);
  if (ctx.liveBatchDate && !(batchMs > Date.parse(ctx.liveBatchDate))) errors.push(`batch_date ${m.batch_date} is not newer than the live batch (${ctx.liveBatchDate})`);
  const dataMs = Date.parse(m.jobs_as_of || m.batch_date);
  const maxAge = ctx.maxAgeDays ?? MAX_AGE_DAYS;
  if (ctx.now.getTime() - dataMs > maxAge * 86400000) errors.push(`data is older than ${maxAge} days (jobs as of ${m.jobs_as_of})`);

  // ---- integrity ----
  if (Number(m.record_count) !== parsed.rows.length) errors.push(`record_count ${m.record_count} but ${parsed.rows.length} rows`);
  const checksum = sha256(Release.releaseText(parsed.rows));
  if (checksum !== m.checksum) errors.push(`checksum mismatch (${checksum.slice(0, 12)} vs ${String(m.checksum).slice(0, 12)})`);
  let rules: any;
  try { rules = JSON.parse(m.rules_json); } catch { errors.push("manifest: rules_json is not JSON"); }
  if (errors.length) return fail("manifest or integrity checks failed");
  if (rules.version !== m.rules_version) errors.push(`rules_json version ${rules.version} vs manifest ${m.rules_version}`);
  const rv = Scoring.validateRules(rules);
  if (!rv.ok) errors.push(...rv.errors.map((e: string) => `rules: ${e}`));

  // ---- rows ----
  const comps = new Map<number, CompanyRecord>();
  const scores: ScoreRecord[] = [];
  const events: any[] = [];
  const briefs: any[] = [];
  parsed.rows.forEach(([kind, key, companyId, json], i) => {
    let data: any;
    try { data = JSON.parse(json); } catch { errors.push(`row ${i + 1}: invalid JSON`); return; }
    if (!Number.isInteger(companyId) || companyId <= 0) { errors.push(`row ${i + 1}: bad company_id`); return; }
    if (kind === "company") {
      if (comps.has(companyId)) errors.push(`company ${companyId} appears twice`);
      if (data.company_id !== companyId) errors.push(`row ${i + 1}: company_id mismatch`);
      comps.set(companyId, data);
    } else if (kind === "score") scores.push({ company_id: companyId, score_type: key, data });
    else if (kind === "event") events.push(data);
    else if (kind === "brief") briefs.push(data);
    else errors.push(`row ${i + 1}: unknown kind '${kind}'`);
  });
  if (errors.length) return fail("row checks failed");

  if (comps.size !== Number(m.population_size)) errors.push(`population_size ${m.population_size} but ${comps.size} companies`);
  const notVisible = [...comps.keys()].filter((id) => !ctx.visibleCompanyIds.has(id));
  if (notVisible.length) errors.push(`${notVisible.length} company id(s) are hidden or unknown in the Atlas: ${notVisible.slice(0, 10).join(", ")}`);

  // ---- scores: recompute from the stored inputs with the release's rules ----
  const ctxScore = Scoring.batchContext(m.batch_date, m.jobs_as_of || m.batch_date);
  const groupKeys = Object.keys(rules.groups);
  const recomputed = new Map<number, any>();
  const stored = new Map<string, any>();
  for (const s of scores) {
    const k = `${s.company_id}|${s.score_type}`;
    if (stored.has(k)) errors.push(`duplicate score ${k}`);
    stored.set(k, s.data);
    if (!comps.has(s.company_id)) errors.push(`score for company ${s.company_id} without a company row`);
  }
  let mismatches = 0;
  for (const c of comps.values()) {
    const r = Scoring.scoreCompany(c.inputs, rules, ctxScore);
    recomputed.set(c.company_id, r);
    for (const key of groupKeys) {
      const s = stored.get(`${c.company_id}|${key}`);
      if (!s) { errors.push(`company ${c.company_id}: missing score ${key}`); continue; }
      const same = s.score === r[key].score && s.tier === r[key].tier && s.coverage === r[key].coverage && s.coverage_label === r[key].coverage_label && s.confidence === r[key].confidence &&
        JSON.stringify(s.contributions) === JSON.stringify(r[key].contributions);
      if (!same && mismatches++ < 10) errors.push(`company ${c.company_id} ${key}: stored ${s.score}/tier ${s.tier} but recomputed ${r[key].score}/tier ${r[key].tier}`);
      if (s.score !== null && (typeof s.score !== "number" || s.score < 0 || s.score > 100)) errors.push(`company ${c.company_id} ${key}: score out of range`);
      if (s.tier !== null && ![1, 2, 3].includes(s.tier)) errors.push(`company ${c.company_id} ${key}: bad tier ${s.tier}`);
      if (s.tier !== null && ["Acquired", "Public"].includes(c.inputs.status)) errors.push(`company ${c.company_id}: ${c.inputs.status} company has a tier`);
    }
  }
  if (mismatches > 10) errors.push(`… ${mismatches - 10} more score mismatches`);
  if (scores.length !== comps.size * groupKeys.length) errors.push(`${scores.length} score rows, expected ${comps.size * groupKeys.length}`);

  // ---- events ----
  const eventIds = new Set<string>();
  for (const e of events) {
    if (!comps.has(e.company_id)) errors.push(`event ${e.event_id}: company ${e.company_id} not in the release`);
    if (!(Events.TYPES as string[]).includes(e.event_type)) errors.push(`event ${e.event_id}: unknown type ${e.event_type}`);
    if (!Array.isArray(e.source_urls)) errors.push(`event ${e.event_id}: source_urls is not a list`);
    if (eventIds.has(e.event_id)) errors.push(`duplicate event ${e.event_id}`);
    eventIds.add(e.event_id);
  }

  // ---- company events in the inputs: each must be in the Atlas, for that company and type, and verified there,
  // or (verified_by "review") approved in the sheet while it waited for review ----
  const approvals: number[] = [];
  for (const c of comps.values()) {
    for (const e of (c.inputs.events ?? []) as { id: number; type: string; verified_by: string | null }[]) {
      const row = ctx.companyEvents?.get(Number(e.id));
      if (!ctx.companyEvents) { errors.push(`company ${c.company_id}: has company events but the Atlas has no company_events table`); break; }
      if (!row) { errors.push(`company ${c.company_id}: event ${e.id} is not in the Atlas`); continue; }
      if (row.companyId !== c.company_id || row.type !== e.type) { errors.push(`event ${e.id}: company or type does not match the Atlas`); continue; }
      if (e.verified_by === "review") {
        if (!["needs_review", "expired", "verified"].includes(row.status)) errors.push(`event ${e.id}: approved in review but ${row.status} in the Atlas`);
        else if (row.status !== "verified") approvals.push(Number(e.id));
      } else if (row.status !== "verified") errors.push(`event ${e.id}: ${row.status} in the Atlas, not verified`);
    }
  }

  // ---- briefs: rebuild the facts from the inputs, then validate ----
  const briefCompanies = new Set<number>();
  for (const b of briefs) {
    const c = comps.get(b.company_id);
    if (!c) { errors.push(`brief for company ${b.company_id} not in the release`); continue; }
    if (briefCompanies.has(b.company_id)) errors.push(`two briefs for company ${b.company_id}`);
    briefCompanies.add(b.company_id);
    const company = { company_id: c.company_id, name: c.name, inputs: c.inputs, scores: recomputed.get(c.company_id) };
    const facts = Briefs.buildFacts(company, { batch_date: m.batch_date, rules_version: m.rules_version }, rules.labels);
    if (JSON.stringify(facts) !== JSON.stringify(b.facts)) { errors.push(`brief for ${c.name}: facts do not match the data`); continue; }
    if (sha256(Briefs.factsKey(facts, m.rules_version)) !== b.facts_hash) errors.push(`brief for ${c.name}: facts_hash mismatch`);
    const v = Briefs.validateBrief(b.brief, facts, company);
    if (!v.ok) errors.push(`brief for ${c.name}: ${v.errors.slice(0, 3).join("; ")}`);
  }

  const tiers = [0, 0, 0, 0];
  for (const s of scores) if (s.data.tier) tiers[s.data.tier]++;
  const summary = `batch ${m.batch_id} (rules ${m.rules_version}, data as of ${m.jobs_as_of}): ${comps.size} companies, ` +
    `${scores.length} scores (Tier 1 ${tiers[1]}, Tier 2 ${tiers[2]}, Tier 3 ${tiers[3]}), ${events.length} events, ${briefs.length} briefs` +
    (approvals.length ? `, ${approvals.length} company events approved in review` : "");
  if (!briefs.length) warnings.push("no approved briefs in this release");
  return {
    ok: errors.length === 0, errors, warnings, summary,
    release: errors.length ? null : { manifest: m, rules, companies: [...comps.values()], scores, events, briefs, approvals },
  };
}

/** What validateRelease needs from the database. */
export async function importContext(now = new Date()): Promise<ImportContext> {
  const visible = await db.select({ id: companies.id }).from(companies).where(isNull(companies.hiddenReason));
  const batches = await db.select({ id: signalBatches.batchId, date: signalBatches.batchDate }).from(signalBatches);
  const [live] = await db.select().from(meta).where(eq(meta.key, "signals_live_batch"));
  const liveDate = live ? batches.find((b) => b.id === live.value)?.date ?? null : null;
  let companyEventsById: ImportContext["companyEvents"];
  try {
    const rows = await db.select({ id: companyEvents.id, companyId: companyEvents.companyId, type: companyEvents.eventType, status: companyEvents.status }).from(companyEvents);
    companyEventsById = new Map(rows.map((r) => [r.id, { companyId: r.companyId, type: r.type, status: r.status }]));
  } catch {
    companyEventsById = undefined; // before the company-events migration
  }
  return {
    now, visibleCompanyIds: new Set(visible.map((v) => v.id)), importedBatchIds: new Set(batches.map((b) => b.id)), liveBatchDate: liveDate,
    companyEvents: companyEventsById,
  };
}

type Stmt = { sql: string; args: (string | number | null)[] };

function inserts(table: string, cols: string[], rows: (string | number | null)[][], chunk = 100): Stmt[] {
  const out: Stmt[] = [];
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    out.push({
      sql: `INSERT INTO ${table} (${cols.join(", ")}) VALUES ${part.map(() => `(${cols.map(() => "?").join(", ")})`).join(", ")}`,
      args: part.flat(),
    });
  }
  return out;
}

/** Every statement of one import, in order. Exported for tests. */
export function importStatements(r: CheckedRelease, importedAt: string): Stmt[] {
  const m = r.manifest;
  const stmts: Stmt[] = [];
  stmts.push(...inserts("signal_batches",
    ["batch_id", "format_version", "rules_version", "prompt_version", "batch_date", "jobs_as_of", "source_data_as_of", "source_hash",
      "population_size", "record_count", "checksum", "approved_at", "imported_at", "rules_json"],
    [[m.batch_id, Number(m.format_version), m.rules_version, m.prompt_version || null, m.batch_date, m.jobs_as_of || null, m.source_data_as_of || null,
      m.source_hash, Number(m.population_size), Number(m.record_count), m.checksum, m.approved_at, importedAt, m.rules_json]]));
  stmts.push(...inserts("company_scores",
    ["batch_id", "company_id", "score_type", "score", "tier", "tier_reason", "coverage", "coverage_label", "confidence", "display_percentile", "contributions",
      "rules_version", "population_size", "batch_date"],
    r.scores.map((s) => [m.batch_id, s.company_id, s.score_type, s.data.score, s.data.tier, s.data.tier_reason ?? null, s.data.coverage,
      s.data.coverage_label, s.data.confidence, s.data.display_percentile ?? null, JSON.stringify(s.data.contributions), m.rules_version, Number(m.population_size), m.batch_date])));
  stmts.push(...inserts("signal_inputs", ["batch_id", "company_id", "inputs"],
    r.companies.map((c) => [m.batch_id, c.company_id, JSON.stringify(c.inputs)])));
  stmts.push(...inserts("signal_events",
    ["batch_id", "event_id", "company_id", "event_type", "event_date", "facts", "source_urls", "confidence"],
    r.events.map((e) => [m.batch_id, e.event_id, e.company_id, e.event_type, e.event_date ?? null, JSON.stringify(e.facts), JSON.stringify(e.source_urls), e.confidence])));
  stmts.push(...inserts("account_briefs",
    ["batch_id", "company_id", "facts_hash", "prompt_version", "model", "generated_at", "brief", "facts"],
    r.briefs.map((b) => [m.batch_id, b.company_id, b.facts_hash, b.prompt_version, b.model, b.generated_at, JSON.stringify(b.brief), JSON.stringify(b.facts)])));
  // An event approved in the Review Queue is verified in the Atlas from this release on (the site marks it as approved in review).
  for (const id of r.approvals ?? []) {
    stmts.push({
      sql: "UPDATE company_events SET status = 'verified', verified_by = 'review', review_batch_id = ?, verified_at = ?, review_reason = NULL, updated_at = ? WHERE id = ? AND status IN ('needs_review', 'expired')",
      args: [m.batch_id, importedAt, importedAt, id],
    });
  }
  stmts.push({ sql: "INSERT INTO meta (key, value) VALUES ('signals_live_batch', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", args: [m.batch_id] });
  stmts.push({
    sql: "INSERT INTO sync_logs (sync_type, status, items_processed, message, created_at) VALUES ('signals_import', 'success', ?, ?, ?)",
    args: [r.companies.length, `Growth Signals ${m.batch_id} (rules ${m.rules_version}): ${r.scores.length} scores, ${r.events.length} events, ${r.briefs.length} briefs` +
      ((r.approvals ?? []).length ? `, ${r.approvals.length} company events approved in review` : ""), importedAt],
  });
  return stmts;
}

/** All or nothing: one libsql write batch on Turso, one transaction locally. */
export async function applyRelease(r: CheckedRelease, importedAt = new Date().toISOString()): Promise<number> {
  const stmts = importStatements(r, importedAt);
  if (isRemote) {
    await libsqlClient!.batch(stmts, "write");
  } else {
    sqlite.transaction(() => { for (const s of stmts) sqlite.prepare(s.sql).run(...s.args); })();
  }
  return stmts.length;
}
