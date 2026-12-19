/**
 * Removes tracking parameters from a URL before it is stored:
 * - names starting with `pms_` or `utm_` (any case)
 * - these names exactly (any case): gclid, fbclid, ref, source, src, gh_src, lever-source. The same list as the
 *   operations sheet's duplicate check (sheets/src/core/dedupe.js TRACKING_PARAM). Measured on 19 Dec 2026: no
 *   current job key changes (no scraped job link carries one of them); 10 Comeet links lose a `?ref=`.
 * - any parameter whose value contains an email address (plain or %40-encoded)
 *
 * Every other parameter is kept as-is, in its original order and encoding
 * (e.g. Greenhouse `gh_jid`, bare keys like `?senior-engineer&uid=D9.E66`).
 * The query is split by hand rather than with URLSearchParams, which would
 * re-encode values and turn bare keys into `key=`.
 *
 * data/fix-tracking-params.sql applied the pms_/utm_/email rules to rows already in the database. The named params
 * need no SQL: the next jobs sync rewrites job_postings and updates job_history.apply_url (changedFields).
 */
const TRACKING_PREFIXES = ["pms_", "utm_"];
const TRACKING_NAMES = new Set(["gclid", "fbclid", "ref", "source", "src", "gh_src", "lever-source"]);
const EMAIL_RE = /[^\s@&=?#\/]+@[^\s@&=?#\/]+\.[^\s@&=?#\/]+/;

function decode(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    return s.replace(/%40/gi, "@");
  }
}

function isTracking(param: string): boolean {
  const eq = param.indexOf("=");
  const name = (eq === -1 ? param : param.slice(0, eq)).toLowerCase();
  if (TRACKING_PREFIXES.some((p) => name.startsWith(p)) || TRACKING_NAMES.has(name)) return true;
  const value = eq === -1 ? "" : param.slice(eq + 1);
  return EMAIL_RE.test(decode(value));
}

export function stripTrackingParams(url: string): string {
  const hashAt = url.indexOf("#");
  const beforeHash = hashAt === -1 ? url : url.slice(0, hashAt);
  const hash = hashAt === -1 ? "" : url.slice(hashAt);

  const qAt = beforeHash.indexOf("?");
  if (qAt === -1) return url;

  const base = beforeHash.slice(0, qAt);
  const kept = beforeHash
    .slice(qAt + 1)
    .split("&")
    .filter((p) => p !== "" && !isTracking(p));

  return base + (kept.length ? `?${kept.join("&")}` : "") + hash;
}
