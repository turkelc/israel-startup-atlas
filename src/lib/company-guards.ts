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

/* ---------- names that must not become a new company (checked before one is created, whatever the source) ---------- */

/** Every reason below starts with this, so the morning health mail can list them together. */
export const SUSPECT_NAME_PREFIX = "pending review: name ";

/**
 * Large foreign companies that news about Israel mentions (as an acquirer, an IPO, a former employer). Never a new
 * Israeli startup on their own; a real Israeli company with such a name is confirmed by hand.
 */
export const KNOWN_FOREIGN_COMPANIES = [
  "Anthropic", "OpenAI", "Google", "Alphabet", "DeepMind", "Microsoft", "Nvidia", "Apple", "Amazon", "AWS", "Meta", "Facebook",
  "Instagram", "WhatsApp", "Intel", "IBM", "Oracle", "Salesforce", "Cisco", "Adobe", "xAI", "Mistral", "Coinbase", "Stripe",
  "Tesla", "SpaceX", "Palantir", "Snowflake", "Databricks", "ServiceNow", "CrowdStrike", "Palo Alto Networks", "Qualcomm",
  "Broadcom", "AMD", "Samsung", "Sony", "Uber", "Airbnb", "Netflix", "PayPal", "Visa", "Mastercard", "Perplexity",
  "Hugging Face", "Dell", "HP", "Siemens", "Bosch", "Lockheed Martin", "Boeing", "Accenture", "Deloitte",
];

/** Lowercase letters and digits only, legal forms dropped: "Nvidia Corp." and "NVIDIA" compare equal. */
export function nameKey(name: string): string {
  return name.toLowerCase().replace(/[,\s]+(inc|ltd|llc|corp|corporation|co|limited|plc|gmbh|sa|ag)\.?$/i, "").replace(/[^a-z0-9]/g, "");
}

/** An investor's name without its fund words: "R-Squared Ventures" → "rsquared". */
export function investorNameKey(name: string): string {
  return nameKey(name.replace(/\b(ventures?|capital|partners|fund|funds|vc|investments?|management|group|holdings|equity|angels?)\b/gi, " ").trim());
}

const KNOWN_FOREIGN_KEYS = new Set(KNOWN_FOREIGN_COMPANIES.map(nameKey));

/** Words that make a headline phrase, not a name: verbs and the infinitive "to". */
const VERBS = /\b(raises?|raised|raising|secures?|secured|lands?|closes?|closed|acquires?|acquired|buys|bought|launches|launched|announces|announced|opens|builds|makes|develops|stops|helps|brings|tackles|prices|plans|is|are|was|were|has|have|to)\b/i;

/**
 * Why a name reads like a description rather than a company's name, or null. Fixtures: CTech headlines of
 * 2026-11/12 ("Former IDF cyber officers raise $10 million…", "Arrow 3 and Barak MX motor maker raises…").
 */
export function descriptiveNameReason(name: string): string | null {
  const n = name.trim().replace(/\s+/g, " ");
  const words = n.split(" ");
  if (/^former\b/i.test(n)) return "starts with \"former\"";
  if (/\b(researchers|officers|executives|founders|engineers|veterans|alumni|employees|scientists|entrepreneurs)$/i.test(n)) return "ends with a group of people";
  if (/\bmaker$/i.test(n)) return "ends with \"maker\"";
  if (/\boperating system$/i.test(n)) return "ends with \"operating system\"";
  if (words.length >= 4) return `${words.length} words`;
  if (/^[a-z]/.test(n) && words.length > 1) return "starts with a lowercase word"; // one word like "eToro" or "monday.com" is a brand
  if (VERBS.test(n)) return "contains a verb";
  return null;
}

/**
 * The hidden_reason for a new company whose name should not be shown without a check, or null. investorKeys:
 * investorNameKey() of every name in the investors table (a fund's own raise, e.g. "R-Squared raises $50 million").
 */
export function suspectNameReason(name: string, investorKeys: Set<string> = new Set()): string | null {
  const d = descriptiveNameReason(name);
  if (d) return `${SUSPECT_NAME_PREFIX}looks like a description (${d})`;
  const key = nameKey(name);
  if (KNOWN_FOREIGN_KEYS.has(key)) return `${SUSPECT_NAME_PREFIX}of a known foreign company`;
  if (key.length >= 3 && (investorKeys.has(key) || investorKeys.has(investorNameKey(name)))) return `${SUSPECT_NAME_PREFIX}matches an investor`;
  return null;
}
