export function formatUsd(
  amount: number | null | undefined,
  fallback = "Undisclosed"
): string {
  if (amount === null || amount === undefined || amount <= 0) {
    return fallback;
  }
  if (amount >= 1_000_000_000) {
    const val = amount / 1_000_000_000;
    return `$${Number.isInteger(val) ? val : val.toFixed(2).replace(/\.?0+$/, "")}B`;
  }
  if (amount >= 1_000_000) {
    const val = amount / 1_000_000;
    return `$${Number.isInteger(val) ? val : val.toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (amount >= 1_000) {
    const val = amount / 1_000;
    return `$${Math.round(val)}K`;
  }
  return `$${amount.toLocaleString("en-US")}`;
}

export function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  if (/^\d{4}$/.test(dateStr)) return dateStr;
  if (/^\d{4}-\d{2}$/.test(dateStr)) {
    const [y, m] = dateStr.split("-");
    const date = new Date(Number(y), Number(m) - 1, 1);
    return date.toLocaleDateString("en-US", { month: "short", year: "numeric" });
  }
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** A real calendar date from an ATS value (ISO string or epoch seconds/ms), or null. */
function parseJobDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const v = value.trim();
  const d = /^\d{10}$/.test(v) ? new Date(Number(v) * 1000) : /^\d{13}$/.test(v) ? new Date(Number(v)) : new Date(v);
  const t = d.getTime();
  if (Number.isNaN(t) || d.getUTCFullYear() < 2000 || t > Date.now() + 86_400_000) return null;
  return d;
}

/**
 * Jobs page order: newest posting date first, one list (not grouped by company). Jobs without a usable posting date
 * go last, newest first by when the atlas first saw them; ties by company and title so the order is stable.
 */
export function byPostedDate<T extends { postedAt: string | null; firstSeenAt: string | null; title: string; companyName?: string }>(a: T, b: T): number {
  const pa = parseJobDate(a.postedAt)?.getTime() ?? null;
  const pb = parseJobDate(b.postedAt)?.getTime() ?? null;
  if (pa !== null && pb !== null && pa !== pb) return pb - pa;
  if ((pa === null) !== (pb === null)) return pa === null ? 1 : -1;
  if (pa === null) {
    const fa = parseJobDate(a.firstSeenAt)?.getTime() ?? 0;
    const fb = parseJobDate(b.firstSeenAt)?.getTime() ?? 0;
    if (fa !== fb) return fb - fa;
  }
  return (a.companyName ?? "").localeCompare(b.companyName ?? "") || a.title.localeCompare(b.title);
}

/** "Posted Dec 3, 2026" when the ATS gave a usable date, else "Added <date>" from when the atlas first saw it. */
export function jobDateLabel(postedAt: string | null | undefined, firstSeenAt: string | null | undefined): string | null {
  const fmt = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const posted = parseJobDate(postedAt);
  if (posted) return `Posted ${fmt(posted)}`;
  const added = parseJobDate(firstSeenAt);
  return added ? `Added ${fmt(added)}` : null;
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Israeli places, matched as whole words ("lod" must not match "Lodz").
const ISRAEL_PLACES: [RegExp, string][] = [
  [/\btel[- ]aviv\b/, "Tel Aviv"],
  [/\bherzl?iya\b/, "Herzliya"],
  [/\bhaifa\b/, "Haifa"],
  [/\bjerusalem\b/, "Jerusalem"],
  [/\bra'?anana\b/, "Ra'anana"],
  [/\bpetah? tikv?a\b|\bpetach tikva\b|\bpetah tiqwa\b/, "Petah Tikva"],
  [/\bnetanya\b/, "Netanya"],
  [/\bramat gan\b/, "Ramat Gan"],
  [/\brehovot\b/, "Rehovot"],
  [/\bkfar saba\b/, "Kfar Saba"],
  [/\bkfar yona\b/, "Kfar Yona"],
  [/\bhod hasharon\b/, "Hod Hasharon"],
  [/\bbe'?er sheva\b|\bbeersheba\b/, "Be'er Sheva"],
  [/\byokneam\b/, "Yokneam"],
  [/\bcaesarea\b/, "Caesarea"],
  [/\bgivatayim\b/, "Givatayim"],
  [/\bbnei brak\b/, "Bnei Brak"],
  [/\bmodi'?in\b/, "Modi'in"],
  [/\brosh ha'?ayin\b/, "Rosh HaAyin"],
  [/\bor yehuda\b/, "Or Yehuda"],
  [/\bashdod\b/, "Ashdod"],
  [/\bashkelon\b/, "Ashkelon"],
  [/\bnazareth\b/, "Nazareth"],
  [/\byavne\b/, "Yavne"],
  [/\blod\b/, "Lod"],
  [/\bairport city\b/, "Airport City"],
  [/\bmigdal ha'?emek\b/, "Migdal HaEmek"],
];
// "IL" is also the US state code for Illinois: only count it as Israel without any US context.
const US_CONTEXT =
  /\b(usa?|united states|chicago|illinois|remote,? us|(al|ak|az|ar|ca|co|ct|de|fl|ga|hi|ia|id|in|ks|ky|la|ma|md|me|mi|mn|mo|ms|mt|nc|nd|ne|nh|nj|nm|nv|ny|oh|ok|or|pa|ri|sc|sd|tn|tx|ut|va|vt|wa|wi|wv|wy|dc))\b/;

/** The Israeli place a text names ("Haifa", or "Israel"), or null. Used to store a location the page states. */
export function israelPlaceIn(text: string): string | null {
  const lower = text.toLowerCase();
  for (const [re, name] of ISRAEL_PLACES) if (re.test(lower)) return name;
  if (/\bisrael\b/.test(lower)) return "Israel";
  return null;
}

export function isIsraelLocation(location: string): boolean {
  const lower = location.toLowerCase();
  if (israelPlaceIn(lower)) return true;
  if (/\b(il|isr)\b/.test(lower)) return !US_CONTEXT.test(lower.replace(/\b(il|isr)\b/g, " "));
  return false;
}

export function parseUsdFromText(text: string): number | null {
  const match = text.match(/\$\s?(\d+(?:\.\d+)?)\s*(billion|bn|b|million|mn|m|k)\b/i);
  if (!match) return null;
  const num = parseFloat(match[1]);
  const unit = match[2].toLowerCase();
  if (unit.startsWith("b")) return Math.round(num * 1_000_000_000);
  if (unit.startsWith("m")) return Math.round(num * 1_000_000);
  if (unit === "k") return Math.round(num * 1_000);
  return null;
}

export function safeJsonParseArray(val: string | null | undefined): string[] {
  if (!val) return [];
  try {
    const parsed = JSON.parse(val);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/** Main stage buckets for filters and charts; the exact label (e.g. "Series B extension") stays on the round. */
export const ROUND_CATEGORIES = ["Pre-Seed", "Seed", "Series A", "Series B", "Series C", "Series D+", "Growth & Other", "Undisclosed"];
export function roundCategory(t?: string | null): string {
  const s = (t ?? "").toLowerCase();
  if (!s || /undisclosed|two rounds/.test(s)) return "Undisclosed";
  const series = [...s.matchAll(/series ([a-z])/g)].map((m) => m[1]).sort();
  const top = series.pop(); // "Seed and Series A" counts as Series A
  if (top) return top === "a" ? "Series A" : top === "b" ? "Series B" : top === "c" ? "Series C" : "Series D+";
  if (/seed/.test(s.replace(/pre-?seed/g, ""))) return "Seed";
  if (/pre-?seed/.test(s)) return "Pre-Seed";
  return "Growth & Other";
}

/** Funding-stage filter on Companies: the stage category of the latest round, or "No funding data" without rounds. */
export const NO_FUNDING_DATA = "No funding data";
export const FUNDING_STAGE_OPTIONS = [...ROUND_CATEGORIES, NO_FUNDING_DATA];
export function fundingStage(lastRoundType?: string | null): string {
  return lastRoundType ? roundCategory(lastRoundType) : NO_FUNDING_DATA;
}
