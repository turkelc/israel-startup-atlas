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

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const ISRAEL_LOCATION_PATTERNS = [
  "israel",
  "tel aviv",
  "tel-aviv",
  "herzliya",
  "haifa",
  "jerusalem",
  "ra'anana",
  "raanana",
  "petah tikva",
  "netanya",
  "ramat gan",
  "rehovot",
  "kfar saba",
  "hod hasharon",
  "be'er sheva",
  "beersheba",
  "yokneam",
  "caesarea",
  "givatayim",
  "bnei brak",
  "modiin",
  "il",
];

export function isIsraelLocation(location: string): boolean {
  const lower = location.toLowerCase();
  return ISRAEL_LOCATION_PATTERNS.some((p) => {
    if (p === "il") {
      return /\bil\b/i.test(lower) || /\b(isr)\b/i.test(lower);
    }
    return lower.includes(p);
  });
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
