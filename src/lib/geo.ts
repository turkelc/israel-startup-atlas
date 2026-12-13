/**
 * jobCountry: the country a job location names, as ISO 3166 alpha-2, or null.
 *
 * Only a location that names exactly one country gets a code. "Remote", regions ("EMEA", "West Coast"),
 * several countries ("Remote (United States | Canada)") and "Unspecified" give null: the job still counts in
 * totals, never in a country breakdown. Nothing is guessed from a company's home country.
 *
 * Two-letter codes after a comma: UPPERCASE is read as a US state ("Chicago, IL", "Austin, TX"), lowercase as a
 * country code, the way SmartRecruiters writes it ("Dallas, us", "Zürich, ch", "Tel Aviv-Yafo, il").
 */
import { isIsraelLocation } from "./format";

const US_STATE_CODES = new Set(
  "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" ")
);

// Full state names; "Georgia" and "Washington" alone are left out (also a country / a city).
const US_STATE_NAMES =
  /\b(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|wisconsin|wyoming|district of columbia)\b/;

// Lowercase ISO codes used after a comma by some job boards.
const ISO_CODES = new Set(
  "us ca gb uk de fr nl es pt it ie ch at be dk se no fi pl cz ro hu bg gr cy ua in cn hk tw jp kr sg au nz br ar mx co cl ph ae za tr th am il".split(" ")
);
const ISO_ALIASES: Record<string, string> = { uk: "GB" };

// Country names and well-known cities. Ambiguous names are left out on purpose.
const PLACES: [RegExp, string][] = [
  [/\b(united states( of america)?|usa|u\.s\.a?\.?|us)\b/, "US"],
  [/\b(new york( city)?|nyc|san francisco|sunnyvale|palo alto|mountain view|san jose|los angeles|seattle|boston|austin|dallas|houston|chicago|atlanta|miami|denver|nashville|raleigh|charlotte|las vegas|washington,? d\.?c\.?|silicon valley)\b/, "US"],
  [/\b(united kingdom|uk|england|scotland|wales|northern ireland|great britain|london|manchester|belfast|edinburgh)\b/, "GB"],
  [/\b(?<!northern )ireland\b|\bdublin\b/, "IE"],
  [/\b(germany|berlin|munich|münchen|frankfurt|hamburg|cologne)\b/, "DE"],
  [/\b(france|paris)\b/, "FR"],
  [/\b(netherlands|amsterdam|rotterdam)\b/, "NL"],
  [/\b(spain|madrid|barcelona)\b/, "ES"],
  [/\b(portugal|lisbon|porto)\b/, "PT"],
  [/\b(italy|milan|rome)\b/, "IT"],
  [/\b(switzerland|zurich|zürich|geneva)\b/, "CH"],
  [/\b(austria|vienna)\b/, "AT"],
  [/\b(belgium|brussels)\b/, "BE"],
  [/\b(denmark|copenhagen)\b/, "DK"],
  [/\b(sweden|stockholm)\b/, "SE"],
  [/\b(norway|oslo)\b/, "NO"],
  [/\b(finland|helsinki)\b/, "FI"],
  [/\b(poland|warsaw|krakow|kraków|wroclaw|wrocław)\b/, "PL"],
  [/\b(czech republic|czechia|prague)\b/, "CZ"],
  [/\b(romania|bucharest)\b/, "RO"],
  [/\b(hungary|budapest)\b/, "HU"],
  [/\b(bulgaria|sofia)\b/, "BG"],
  [/\b(greece|athens)\b/, "GR"],
  [/\b(cyprus|limassol|nicosia)\b/, "CY"],
  [/\b(ukraine|kyiv|kiev|kharkiv|lviv)\b/, "UA"],
  [/\b(india|bengaluru|bangalore|pune|mumbai|gurugram|gurgaon|hyderabad|chennai|new delhi|delhi|noida)\b/, "IN"],
  [/\b(china|shanghai|beijing|shenzhen|guangzhou)\b/, "CN"],
  [/\b(hong kong)\b/, "HK"],
  [/\b(taiwan|taipei)\b/, "TW"],
  [/\b(japan|tokyo|osaka)\b/, "JP"],
  [/\b(south korea|korea|seoul)\b/, "KR"],
  [/\b(singapore)\b/, "SG"],
  [/\b(australia|sydney|melbourne|brisbane)\b/, "AU"],
  [/\b(new zealand|auckland)\b/, "NZ"],
  [/\b(canada|toronto|vancouver|montreal|montréal|ottawa|calgary)\b/, "CA"],
  [/\b(brazil|são paulo|sao paulo)\b/, "BR"],
  [/\b(argentina|buenos aires)\b/, "AR"],
  [/\b(?<!new )mexico\b|\bmexico city\b/, "MX"],
  [/\b(colombia|bogota|bogotá|medellin|medellín)\b/, "CO"],
  [/\b(chile|santiago)\b/, "CL"],
  [/\b(philippines|manila)\b/, "PH"],
  [/\b(united arab emirates|uae|dubai|abu dhabi)\b/, "AE"],
  [/\b(south africa|cape town|johannesburg)\b/, "ZA"],
  [/\b(turkey|türkiye|istanbul)\b/, "TR"],
  [/\b(thailand|bangkok)\b/, "TH"],
  [/\b(armenia|yerevan)\b/, "AM"],
];

export function jobCountry(location: string | null | undefined): string | null {
  if (!location) return null;
  const raw = location.trim();
  if (!raw || /^unspecified$/i.test(raw)) return null;
  const lower = raw.toLowerCase();
  const found = new Set<string>();

  const israel = isIsraelLocation(raw);
  if (israel) found.add("IL");

  // "City, ST" (US state code, uppercase); "IL" after an Israeli place is Israel, not Illinois.
  for (const m of raw.matchAll(/,\s*([A-Z]{2})\b/g)) {
    if (US_STATE_CODES.has(m[1]) && !(m[1] === "IL" && israel)) found.add("US");
  }
  // "City, cc" (lowercase country code at the end of a part).
  for (const m of raw.matchAll(/,\s*([a-z]{2})\s*(?=$|[,;|/)])/g)) {
    if (ISO_CODES.has(m[1])) found.add(ISO_ALIASES[m[1]] ?? m[1].toUpperCase());
  }
  if (US_STATE_NAMES.test(lower)) found.add("US");
  for (const [re, code] of PLACES) if (re.test(lower)) found.add(code);

  return found.size === 1 ? [...found][0] : null;
}
