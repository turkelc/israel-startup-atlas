/**
 * One key per investor firm: "Bessemer", "Bessemer Venture Partners LP" and "Bessemer Ventures" are the same
 * firm. Legal and generic suffixes are dropped. A few different firms that would collide are kept apart.
 */
const INVESTOR_SUFFIX =
  /\b(the|lp|l p|llc|ltd|inc|management|ventures?|venture partners|venture capital|partners|capital|fund|funds|vc|group|holdings|investments?|advisors|equity)\b/g;
// Keys shared by different firms (ION Crossover vs ION Group, Bain Capital vs Bain Capital Ventures ...).
// Names with these keys only merge when they match apart from legal suffixes (LLC, Ltd ...).
const INVESTOR_KEEP_APART = new Set([
  "fusion", "corner", "joule", "advent", "phoenix",
  "ion", "bain", "sorenson", "maverick", "valor", "garage", "union", "valley", "kingfisher", "more",
]);
const LEGAL_SUFFIX = /\b(lp|l p|llc|ltd|inc|co)\b/g;

function plainName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]/g, " ");
}

export function investorKey(name: string): string {
  const k = plainName(name).replace(INVESTOR_SUFFIX, " ").replace(/\s+/g, " ").trim();
  if (k.length < 3 || INVESTOR_KEEP_APART.has(k)) {
    return `apart:${plainName(name).replace(LEGAL_SUFFIX, " ").replace(/\s+/g, " ").trim()}`;
  }
  return k;
}

/**
 * Display name for a firm known under several names: the proper spelling, and for a company
 * that invests through a venture arm, the arm. Keyed by investorKey.
 */
export const INVESTOR_DISPLAY_NAMES: Record<string, string> = {
  nfx: "NFX",
  citi: "Citi Ventures",
  salesforce: "Salesforce Ventures",
  paypal: "PayPal Ventures",
  samsung: "Samsung Ventures",
  "at and t": "AT&T Ventures",
  carrier: "Carrier Ventures",
  micron: "Micron Ventures",
  okta: "Okta Ventures",
  amd: "AMD Ventures",
  qualcomm: "Qualcomm Ventures",
  hitachi: "Hitachi Ventures",
  coinbase: "Coinbase Ventures",
  snowflake: "Snowflake Ventures",
  xerox: "Xerox Ventures",
  janvest: "Janvest Capital Partners",
  "la maison": "La Maison Partners",
  clearvision: "Clearvision Ventures",
};

export function investorDisplayName(name: string): string {
  return INVESTOR_DISPLAY_NAMES[investorKey(name)] ?? name.trim();
}
