/**
 * Investor identity and type, rule-based (no model calls).
 *
 * investorKey(): one key per investor firm. "Bessemer", "Bessemer Venture Partners LP" and "Bessemer Ventures"
 * share a key; so do spacing variants ("83North" / "83 North") and bracketed abbreviations
 * ("GreatPoint Ventures (GPV)"). Two kinds of names never share a key automatically:
 *  - firms that would collide but are different (INVESTOR_KEEP_APART): they merge only across legal suffixes;
 *  - a company and its venture arm ("Salesforce" / "Salesforce Ventures", "Dell" / "Dell Technologies Capital"):
 *    for known corporates only legal suffixes are dropped. Such pairs are joined only by an explicit, approved
 *    row in investor_aliases.
 */
const INVESTOR_SUFFIX =
  /\b(the|lp|l p|llc|ltd|inc|co|corp|corporation|company|limited|plc|gmbh|ag|nv|bv|sa|pte|management|ventures?|venture partners|venture capital|partners|capital|fund|funds|vc|group|holdings|investments?|advisors|equity|technology|technologies)\b/g;
const LEGAL_SUFFIX = /\b(lp|l p|llc|ltd|inc|co|corp|corporation|company|limited|plc|gmbh|ag|nv|bv|sa|pte)\b/g;

// Keys shared by different firms (ION Crossover vs ION Group, Bain Capital vs Bain Capital Ventures ...).
const INVESTOR_KEEP_APART = new Set([
  "fusion", "corner", "joule", "advent", "phoenix",
  "ion", "bain", "sorenson", "maverick", "valor", "garage", "union", "valley", "kingfisher", "more",
  "emerge", "e merge",
  "vertex", // Vertex Ventures Israel / SEA / US and Vertex Holdings are separate funds
]);

// Companies that also invest directly or through a venture arm. Matched on whole leading words.
const CORPORATES = [
  "nvidia", "intel", "microsoft", "google", "alphabet", "amazon", "meta", "apple", "salesforce", "paypal",
  "samsung", "citi", "at and t", "qualcomm", "cisco", "oracle", "sap", "dell", "ibm", "okta", "amd", "hitachi",
  "coinbase", "snowflake", "xerox", "crowdstrike", "check point", "palo alto networks", "mitsubishi",
  "schneider electric", "rockwell automation", "getty images", "publicis", "cox enterprises", "delek motors",
  "israel post", "harel insurance", "phoenix insurance", "micron", "carrier", "siemens", "bosch", "toyota",
  "hyundai", "porsche", "bmw", "volvo", "honda", "sony", "mastercard", "visa", "jetblue", "nokia", "ericsson",
  "verizon", "comcast", "adobe", "servicenow", "workday", "atlassian", "twilio", "mongodb", "datadog",
  "cloudflare", "intuit", "panasonic", "fujitsu", "axa", "allianz", "munich re", "swiss re", "banca generali",
  "bnp paribas", "hsbc", "barclays", "ubs", "j p morgan", "jp morgan", "goldman sachs", "morgan stanley",
  "wells fargo", "bank of america", "discount", "poalim", "hapoalim", "mizrahi", "elbit", "rafael", "teva",
  "strauss", "nestle", "unilever", "pepsico", "walmart", "ikea", "airbus", "boeing", "lockheed martin",
  "honeywell", "philips", "medtronic", "pfizer", "novartis", "roche", "bayer", "basf", "shell", "enel", "edf",
  "engie", "iberdrola", "dupont", "schreiber foods", "nike", "adidas", "lvmh", "svb",
];

/**
 * Short names that articles use for a known firm, matched on the whole name only ("Goldman" alone is Goldman Sachs;
 * "Goldman Sachs Growth" stays a fund of its own). Extend by hand only.
 */
export const INVESTOR_SHORT_NAMES: Record<string, string> = {
  goldman: "goldman sachs",
};

function plainName(name: string): string {
  const p = plainText(name);
  return INVESTOR_SHORT_NAMES[p] ?? p;
}

function plainText(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\([^)]*\)/g, " ") // bracketed abbreviations: "(GPV)", "(1011vc)"
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

export function corporateOf(name: string): string | null {
  const p = plainName(name);
  return CORPORATES.find((c) => p === c || p.startsWith(c + " ")) ?? null;
}

export function investorKey(name: string): string {
  const p = plainName(name);
  if (corporateOf(name)) return `corp:${squash(p.replace(LEGAL_SUFFIX, " "))}`;
  const k = squash(p.replace(INVESTOR_SUFFIX, " "));
  if (k.length < 3 || INVESTOR_KEEP_APART.has(k) || INVESTOR_KEEP_APART.has(k.replace(/ /g, ""))) {
    return `apart:${squash(p.replace(LEGAL_SUFFIX, " "))}`;
  }
  return k.replace(/ /g, "");
}

/** Lookup key for investor_aliases: the name itself, lowercased and normalized (no suffix stripping). */
export function aliasKey(name: string): string {
  return plainName(name);
}

/** Proper spelling for firms known under several spellings. Keyed by investorKey. */
export const INVESTOR_DISPLAY_NAMES: Record<string, string> = {
  nfx: "NFX",
  janvest: "Janvest Capital Partners",
  lamaison: "La Maison Partners",
  clearvision: "Clearvision Ventures",
};

export function investorDisplayName(name: string): string {
  return INVESTOR_DISPLAY_NAMES[investorKey(name)] ?? name.trim();
}

/* ---------- type ---------- */

export type InvestorType = "VC" | "Corporate VC" | "Angel / Syndicate" | "Unclassified";

const ANGEL_WORDS = /\b(angels?|syndicate)\b/i;
const FIRM_WORDS =
  /\b(partners|capital|ventures?|vc|fund|funds|investments?|invest|equity|management|advisors|associates|holdings)\b/i;
// Venture and growth firms whose names carry no firm word. Extend by hand only.
const KNOWN_VC = new Set([
  "andreessen horowitz", "general catalyst", "general atlantic", "highland europe", "fifth wall", "atlantic bridge",
  "tiger global", "innovation endeavors", "operator collective", "camber creek", "illuminate financial",
  "one peak", "whale rock", "sixth street", "penny jar", "alta park", "iron nation", "ocean azul", "regal four",
  "the dock", "new form", "deep insight", "arc impact", "leap forward", "galaxy digital", "insight",
  "accel", "sequoia", "index", "battery", "greylock", "kleiner perkins", "lightspeed", "redpoint", "benchmark",
  "khosla", "coatue", "thrive", "ribbit", "bessemer", "pitango", "viola", "qumra", "glilot", "team8", "cyberstarts",
  "aleph", "nfx", "hetz", "tlv", "vertex", "magma", "entree", "jerusalem venture", "ourcrowd", "grove",
]);

/**
 * Type from the name alone. "Angel / Syndicate" only when the name says so; a person is never inferred from
 * capitalization. Anything the rules can't settle is "Unclassified" (for manual review), never a guess.
 */
export function classifyInvestor(name: string, opts: { trackedFund?: boolean } = {}): InvestorType {
  const p = plainName(name);
  if (ANGEL_WORDS.test(p)) return "Angel / Syndicate";
  if (corporateOf(name)) return "Corporate VC";
  if (opts.trackedFund || FIRM_WORDS.test(p)) return "VC";
  const stripped = squash(p.replace(INVESTOR_SUFFIX, " "));
  for (const k of KNOWN_VC) if (p === k || stripped === k || stripped.startsWith(k + " ")) return "VC";
  return "Unclassified";
}
