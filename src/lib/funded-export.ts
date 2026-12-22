/**
 * Read-only export for the daily-job-scan sheet: active, visible companies with a careers page or a known ATS whose last round,
 * past seed stage, was announced within the last N days (GET /api/export/funded-companies?days=90).
 */
export interface FundedCompanyRow {
  name: string;
  domain: string;
  website: string;
  status: string;
  hiddenReason: string | null;
  lastRoundType: string | null;
  lastRoundDate: string | null;
  careersUrl: string | null;
  atsProvider: string | null;
  atsBoardToken: string | null;
  atsComeetUid: string | null;
  atsComeetToken: string | null;
}

export interface FundedCompany {
  name: string;
  domain: string;
  website: string;
  last_round_type: string;
  last_round_date: string;
  careers_url: string;
  job_source: string;
}

export const DEFAULT_DAYS = 90;

/** A careers URL that is not empty, or a known ATS (any provider except empty or "web"). */
export function hasJobSource(c: Pick<FundedCompanyRow, "careersUrl" | "atsProvider">): boolean {
  const ats = c.atsProvider?.trim() ?? "";
  return Boolean(c.careersUrl?.trim()) || (ats !== "" && ats !== "web");
}
export const MAX_DAYS = 3650;

/** The days query parameter: a whole number from 1 to MAX_DAYS, DEFAULT_DAYS when absent; null when invalid. */
export function parseDays(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return DEFAULT_DAYS;
  if (!/^\d+$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return n >= 1 && n <= MAX_DAYS ? n : null;
}

/** Seed-stage only: "Seed", "Pre-Seed", "Seed extension", "Pre-Seed + Seed". "Seed + Series A" is not. */
export function isSeedStage(roundType: string): boolean {
  const part = /^(pre-?seed|seed)( extension)?$/i;
  return roundType.split(/\s*\+\s*/).every((p) => part.test(p.trim()));
}

/** The sheet's "type: url" job source for the company's ATS; "" when the ATS is unknown or a generic web page. */
export function jobSource(c: Pick<FundedCompanyRow, "atsProvider" | "atsBoardToken" | "atsComeetUid" | "atsComeetToken">): string {
  const token = c.atsBoardToken?.trim();
  switch (c.atsProvider) {
    case "greenhouse":
      return token ? `greenhouse: https://boards-api.greenhouse.io/v1/boards/${token}/jobs` : "";
    case "lever":
      return token ? `lever: https://api.lever.co/v0/postings/${token}` : "";
    case "ashby":
      return token ? `ashby: https://api.ashbyhq.com/posting-api/job-board/${token}` : "";
    case "workable":
      return token ? `workable: https://apply.workable.com/${token}/` : "";
    case "smartrecruiters":
      return token ? `smartrecruiters: https://careers.smartrecruiters.com/${token}` : "";
    case "comeet": {
      const uid = c.atsComeetUid?.trim();
      const t = c.atsComeetToken?.trim();
      return uid && t ? `comeet-api: https://www.comeet.co/careers-api/2.0/company/${uid}/positions?token=${t}` : "";
    }
    default:
      return "";
  }
}

/** YYYY-MM-DD of `now` minus `days` (UTC). */
export function cutoffDate(days: number, now = new Date()): string {
  return new Date(now.getTime() - days * 24 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * The export: filter and shape, newest round first. A month-only date ("2026-10") counts as the first of that month.
 * Rounds dated after today are left out.
 */
export function fundedCompanies(rows: FundedCompanyRow[], days: number, now = new Date()): FundedCompany[] {
  const from = cutoffDate(days, now);
  const today = now.toISOString().slice(0, 10);
  const day = (d: string) => (/^\d{4}-\d{2}$/.test(d) ? `${d}-01` : d.slice(0, 10));
  return rows
    .filter(
      (c) =>
        c.status === "Active" &&
        c.hiddenReason === null &&
        hasJobSource(c) &&
        c.lastRoundType !== null &&
        !isSeedStage(c.lastRoundType) &&
        c.lastRoundDate !== null &&
        day(c.lastRoundDate) >= from &&
        day(c.lastRoundDate) <= today
    )
    .sort((a, b) => day(b.lastRoundDate!).localeCompare(day(a.lastRoundDate!)) || a.name.localeCompare(b.name))
    .map((c) => ({
      name: c.name,
      domain: c.domain,
      website: c.website,
      last_round_type: c.lastRoundType!,
      last_round_date: c.lastRoundDate!,
      careers_url: c.careersUrl?.trim() ?? "", // "" when only the ATS is known
      job_source: jobSource(c),
    }));
}
