/**
 * Domain parking and domain marketplace pages. A company's old domain that lapsed (or was never theirs) can land
 * on one of these: the page still carries the domain name, so it can pass a name check, and its favicon is the
 * marketplace's logo (Oversee -> aftermarket.com, Act Security -> nameagents.com in December 2026).
 * A site that redirects to, or is served by, one of these hosts is never stored as a company's website or logo.
 */
export const PARKING_HOSTS = [
  "aftermarket.com",
  "afternic.com",
  "above.com",
  "atom.com",
  "bodis.com",
  "dan.com",
  "domainmarket.com",
  "efty.com",
  "hugedomains.com",
  "nameagents.com",
  "namebright.com",
  "namecheap.com",
  "parkingcrew.net",
  "parklogic.com",
  "sav.com",
  "sedo.com",
  "sedoparking.com",
  "squadhelp.com",
  "undeveloped.com",
];

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** Is this URL on a parking or marketplace host (or one of its subdomains, e.g. static.aftermarket.com)? */
export function isParkingHost(url: string): boolean {
  const host = hostOf(url);
  return Boolean(host) && PARKING_HOSTS.some((p) => host === p || host.endsWith(`.${p}`));
}

const FOR_SALE_TITLE = /\b(is for sale|domain (?:name )?(?:is )?for sale|buy this domain|this domain may be for sale|domain is parked|parked free)\b/i;

/**
 * Why a fetched page is a parked or for-sale domain, or null when it is not: the final URL (after redirects) is a
 * parking host, the title offers the domain for sale, or the page loads its scripts, styles or icons from one.
 */
export function parkedReason(finalUrl: string, html: string): string | null {
  if (isParkingHost(finalUrl)) return `redirects to ${hostOf(finalUrl)}`;
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  if (FOR_SALE_TITLE.test(title)) return `domain for sale ("${title.trim().slice(0, 80)}")`;
  for (const m of html.matchAll(/<(?:script|link|img)\b[^>]*?\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
    if (isParkingHost(m[1])) return `page served from ${hostOf(m[1])}`;
  }
  return null;
}
