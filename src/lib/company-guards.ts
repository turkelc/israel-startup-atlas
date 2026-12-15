/**
 * Rules that keep things that are not Israeli startups out of the visible company list.
 * Pure functions (no database), shared by ingestion, board discovery, the signals export and the data-quality checks.
 */

/**
 * Names a news article uses when it does not name the company: "Stealth Startup", "Unnamed Startup",
 * "3 Israeli startups", "Israeli startup", "Ofer Ben-Noon startup". Such a "company" cannot be verified.
 */
const PLACEHOLDER_PATTERNS: RegExp[] = [
  /\b(unnamed|undisclosed|unidentified|anonymous|stealth|stealth[- ]mode|unknown)\b/i,
  /^\s*(an?\s+)?(new\s+)?(israeli|israel-based|tel aviv-based)\s+(tech\s+)?(startups?|companies|company|firms?)\s*$/i,
  /^\s*(\d+|two|three|four|five|six|several|many|some)\s+.*\b(startups|companies|firms)\s*$/i,
  /^\s*(startup|company|firm|the startup|the company)\s*$/i,
  // "<First Last> startup" / "<First Last>'s startup": a founder's name instead of the company's.
  /^\s*[A-Z][\w.-]*(\s+[A-Z][\w.-]*){1,2}('s)?\s+(startup|new startup|company|venture)\s*$/,
  // A description instead of a name: "U.S. aircraft maintenance business", "a German payments firm".
  /^\s*(an?\s+|the\s+)?([A-Z][\w.&-]*\s+)?([a-z][\w-]*\s+)+(business|company|firm|startup|unit|division|subsidiary|operations|provider|maker|developer|platform)\s*$/,
  // Hebrew only (Globes' Hebrew feed): the company's own Latin-letter name is not in the source, and a
  // transliteration would be a guess that splits the company in two (Irregular / אירגיולר).
  /^[^A-Za-z]*[\u0590-\u05FF][^A-Za-z]*$/,
];

export function isPlaceholderCompanyName(name: string | null | undefined): boolean {
  const n = (name ?? "").trim();
  if (!n) return true;
  return PLACEHOLDER_PATTERNS.some((re) => re.test(n));
}

/** Words that state an Israeli link, as a news headline or summary would. */
const ISRAEL_WORDS =
  /\b(israel|israeli|israeli-founded|tel[- ]aviv|jerusalem|haifa|herzliya|petah tikva|ra'?anana|rehovot|be'?er sheva|beersheba|netanya|ramat gan|yokneam|hod hasharon|kfar saba|caesarea|ness ziona|modiin|rosh ha'?ayin)\b/i;

/**
 * True when the model's evidence really appears in the headline or summary and names an Israeli link.
 * The model's own yes/no is not enough: it guessed "Israeli" for Oolka (Bengaluru) and Terra Industries (Nigeria).
 */
export function israeliEvidenceFound(evidence: string | null | undefined, text: string): boolean {
  const e = (evidence ?? "").trim().toLowerCase();
  if (e.length < 4 || !ISRAEL_WORDS.test(e)) return false;
  return text.toLowerCase().includes(e);
}

export const NOT_ISRAELI_IN_SOURCE = "pending review: Israeli origin not stated in the source";

export function discoveryReviewReason(israeliJobs: number, totalJobs: number): string {
  return `pending review: discovered from a job board (${israeliJobs} of ${totalJobs} jobs in Israel)`;
}

export const PORTFOLIO_NO_EVIDENCE = "pending review: portfolio company without Israel evidence";

/**
 * A new company found in a VC portfolio is visible only with Israel evidence: from its own website
 * (enrich's siteIsraelEvidence) or from a fund that invests only in Israel (investors.israel_only).
 * Otherwise it is created hidden for review instead of being dropped, so the portfolio link is kept.
 */
export function portfolioIsraelEvidence(siteEvidence: string | null | undefined, fund: { name: string; israelOnly: number | boolean }): string | null {
  if (siteEvidence) return siteEvidence;
  return fund.israelOnly ? `Israel-focused fund: ${fund.name} portfolio` : null;
}

export const isPendingReview = (hiddenReason: string | null | undefined) => /^pending review:/i.test(hiddenReason ?? "");
