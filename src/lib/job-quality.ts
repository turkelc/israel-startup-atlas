/**
 * Is a job scraped from a career page a real posting? Pure functions (no database), used by ats-sync before a
 * scraped job is saved. Only jobs read from HTML are checked: the generic web scraper ("web") and the Comeet hosted
 * page's link fallback. Jobs from an ATS API (Greenhouse, Lever, Ashby, Comeet API, Workable, SmartRecruiters) are
 * not touched.
 *
 * What the review queue found in production (Dec 2026), and the rule that stops each:
 * - a team or category name instead of the title ("Sales", "Engineering", "Hermes", "India", "Tel Aviv office"):
 *   the title is taken from the posting's URL when that names a role ("/careers/ai-software-engineer/"), otherwise
 *   the job is dropped;
 * - page text ("Clear filters", "Browse open roles", "Tel AvivView open roles", "Candidate Privacy Notice", "What
 *   you'll do", "50 open positions ✦", "Life At Akamai", "RN Jobs", "Jobs in Maryland"): dropped;
 * - codes from a Comeet page's filter links ("FF. 6F.", ". CD."): dropped (no word in the title);
 * - a link that is not a posting page (a "#section" of the board, the board page itself): dropped;
 * - a posting on another company's ATS board ("comeet.com/jobs/cyera/..." on Oasis Security's page): dropped, and
 *   the board itself is not linked to the company (boardOwner).
 * - Hebrew-only titles on a scraped board (Zengo's site was a different business's "מחפש מטפל לילד"): dropped. The
 *   Atlas is in English and Israeli startups' boards give Latin-letter titles; an ATS feed in Hebrew is not checked.
 */

/** A team, function or place name that career pages print above or beside a posting. */
const CATEGORY = new Set(
  [
    "sales", "product", "products", "engineering", "r&d", "rnd", "research", "research & development", "marketing", "growth",
    "finance", "legal", "operations", "ops", "design", "data", "data science", "hr", "people", "people & culture", "talent",
    "customer success", "customer experience", "customer support", "support", "business development", "partnerships",
    "partnership growth", "account management", "g&a", "admin", "administration", "it", "security", "information security",
    "claims", "general", "other", "all", "management", "executive", "strategy", "bizops", "revenue", "solutions", "professional services",
    "india", "israel", "united states", "usa", "us", "uk", "united kingdom", "emea", "apac", "europe", "north america", "remote", "hybrid",
    "germany", "france", "spain", "poland", "romania", "ukraine", "canada", "australia", "japan", "singapore", "new york", "london",
    "tel aviv", "jerusalem", "haifa", "herzliya", "hermes", "product management", "program management", "project management",
    "technical operations", "field services", "creative", "analytics", "customer service", "client operations", "devops", "qa",
  ]
);

/** Words that name a role: a URL slug with one of them is a posting's title. */
const ROLE_WORD =
  /\b(engineer|engineering manager|developer|programmer|architect|designer|scientist|researcher|analyst|manager|director|head|lead|leader|vp|president|officer|cto|cfo|coo|ceo|cmo|executive|representative|rep|specialist|consultant|strategist|associate|coordinator|administrator|recruiter|partner|counsel|attorney|lawyer|controller|accountant|bookkeeper|writer|editor|marketer|marketeer|technician|operator|intern|student|expert|advocate|owner|planner|buyer|tester|qa|devops|sre|staff|principal|fellow|physicist|chemist|biologist|nurse|instructor|trainer|agent|investigator|auditor|economist|creator|producer|technologist|generalist|tl)s?\b/i;

/** Page text, not a posting. */
const PAGE_TEXT = [
  /^(clear|reset|apply)\s+(all\s+)?filters?$/i,
  /\b(browse|view|see|explore|search)\s+(all\s+)?(open\s+)?(roles|positions|jobs|openings|opportunities)\b/i,
  /\bprivacy\s+(notice|policy|statement)\b|\bcookies?\s+(policy|settings|preferences)\b|\bterms\s+(of|and)\s+(use|service|conditions)\b/i,
  /^what\s+you('|’)?ll\s+(do|bring|need)\b|^what\s+(we|you)\s+(offer|will do|look for)\b|^(requirements|responsibilities|benefits|perks|about the role|about us|our values|our culture|why join( us)?|join (us|our team)|meet the team)\W*$/i,
  /^\d+\s+(open\s+)?(positions?|roles?|jobs?|openings?)\b/i,
  /^life\s+(at|@)\b/i,
  /^(all\s+)?jobs\s+(in|at)\b|^[\w/&.\- ]{1,30}\s+jobs$/i, // "Jobs in Maryland", "RN Jobs": a list of jobs, not one
  /^(all|any)\s+(departments?|locations?|teams?|offices?)$/i,
  /^(back|load more|show more|next|previous)\b/i,
  /^(our\s+[\p{L}]+|teams?|job\s+openings?|open\s+jobs|future\s+opportunities|general\s+application.*|workplace\s+diversity|diversity(\s+&\s+inclusion)?|careers?|join\s+\w+!?)\W*$/iu,
];

const HEBREW = /[֐-׿]/;
const LATIN = /[A-Za-z]/;

/** A title made of a known category, or "<place> office". */
export function isCategoryTitle(title: string): boolean {
  const t = title.trim().toLowerCase().replace(/\s+/g, " ").replace(/[•·|:,]+$/, "").trim();
  // "Tel Aviv office", "London Office": a place and "office" (a role title with "office" names a role: "CTO Office")
  return CATEGORY.has(t) || (/^[\p{L} .'-]{2,30}\s+office$/u.test(t) && t.split(" ").length <= 3 && !ROLE_WORD.test(t) && !/\b(cto|ceo|cfo|cio|ciso)\b/.test(t));
}

/** True when the title has a word: at least three letters in a row (Latin or Hebrew). "FF. 6F." and ". CD." have none. */
const hasWord = (t: string) => /[A-Za-z]{3,}|[֐-׿]{3,}/.test(t);

/** A title from a posting's URL slug, when it names a role: /careers/ai-software-engineer/94.D58/ -> "AI Software Engineer". */
export function titleFromPostingUrl(url: string): string | null {
  let path: string[];
  try {
    path = new URL(url).pathname.split("/").filter(Boolean).map((s) => decodeURIComponent(s));
  } catch {
    return null;
  }
  const id = /^(?:[0-9a-f]{1,3}\.[0-9a-f]{2,4}|[0-9a-f-]{8,}|\d+)$/i; // Comeet ids (94.D58), UUIDs, numbers
  for (const seg of [...path].reverse()) {
    if (id.test(seg)) continue;
    const words = seg
      .replace(/\.[a-z]{2,4}$/i, "")
      .replace(/[-_]+/g, " ")
      .split(/\s+/)
      .filter((w) => w && !id.test(w) && !/^[0-9a-f]{1,3}\.[0-9a-f]{2,4}$/i.test(w))
      .filter((w) => !/^\d+$/.test(w));
    if (words.length < 1 || words.length > 10 || words.some((w) => w.length > 25)) continue;
    const title = words
      .map((w) => (/^(ai|qa|ui|ux|bi|hr|it|vp|sdr|bdr|sre|cto|cfo|ceo|coo|cmo|ml|r&d|emea|apac|us|uk|tl)$/i.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
      .join(" ");
    return ROLE_WORD.test(title) && !isCategoryTitle(title) ? title : null;
  }
  return null;
}

/** Hosts of job boards: a posting there is not on the company's own site. */
const ATS_HOST = /(^|\.)(comeet\.com|comeet\.co|greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|hibob\.com|bamboohr\.com|breezy\.hr|recruitee\.com|teamtailor\.com|personio\.(de|com)|jobvite\.com|icims\.com|myworkdayjobs\.com|rippling\.com|pinpointhq\.com|dueto\.io|gem\.com|join\.com|paylocity\.com|dover\.io)$/i;

/** The company slug in a job-board URL: comeet.com/jobs/<slug>/…, jobs.lever.co/<slug>/…, boards.greenhouse.io/<slug>, … */
export function boardSlugOf(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  const seg = u.pathname.split("/").filter(Boolean);
  if (/(^|\.)comeet\.com$/.test(host) && seg[0] === "jobs") return seg[1] ?? null;
  if (/(^|\.)(lever\.co|ashbyhq\.com|greenhouse\.io|smartrecruiters\.com)$/.test(host)) return seg[0] && seg[0] !== "embed" ? seg[0] : null;
  if (/^apply\.workable\.com$/.test(host)) return seg[0] && seg[0] !== "j" ? seg[0] : null;
  return null;
}

/** The board key: lower-case letters and digits only ("Oasis-Security" -> "oasissecurity"). */
export const boardKey = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/^jobs\./, "").replace(/[^a-z0-9]/g, "");

type Co = { id: number; name: string; slug: string; domain: string | null };

/** The keys that name a company: its name, slug and domain stem ("oasis.security" -> "oasis", "oasissecurity"). */
function ownKeys(c: Co): Set<string> {
  const d = (c.domain ?? "").toLowerCase();
  const stem = d.split(".")[0] ?? "";
  return new Set([boardKey(c.name), boardKey(c.slug), boardKey(stem), boardKey(d.replace(/\.[a-z]+$/, ""))].filter((k) => k.length >= 3));
}

/**
 * Whose board is this? For a board key (an ATS slug or token): null when it names the company itself or no Atlas
 * company, otherwise the other company it names ("cyera" on Oasis Security's page -> Cyera).
 */
export function boardOwner(key: string | null | undefined, company: Co, all: Co[]): Co | null {
  const k = boardKey(key);
  if (k.length < 3 || ownKeys(company).has(k)) return null;
  return all.find((c) => c.id !== company.id && ownKeys(c).has(k)) ?? null;
}

export type ScrapedJob = { title: string; applyUrl: string; boardUrl?: string | null };

/**
 * The checked job: { title } (possibly taken from its URL) when it is a real posting, or { problem } when it is not.
 */
export function checkScrapedJob(job: ScrapedJob, company: Co, all: Co[]): { title: string } | { problem: string } {
  const raw = (job.title ?? "").replace(/\s+/g, " ").trim();
  let u: URL;
  try {
    u = new URL(job.applyUrl);
  } catch {
    return { problem: "no posting link" };
  }
  if (u.hash && u.hash.length > 1 && !/^#\/?(job|position|p)\b/i.test(u.hash)) return { problem: "a section of the page, not a posting" };
  const board = job.boardUrl ? job.boardUrl.replace(/[#?].*$/, "").replace(/\/+$/, "").toLowerCase() : null;
  const link = job.applyUrl.replace(/[#?].*$/, "").replace(/\/+$/, "").toLowerCase();
  // A posting id in the query (Cycode ?pos_id=): the link is one posting, even on the board's or a list's path.
  const postingId = /(^|&)(uid|id|gh_jid|jid|jobid|job_id|pid|pos_id|position|posting)=/i.test(u.search.slice(1));
  if (board && link === board && !postingId) return { problem: "the board page, not a posting" };
  if (!postingId && /\/(careers|jobs|positions|openings|join-us)$/i.test(u.pathname.replace(/\/+$/, ""))) return { problem: "a list page, not a posting" };
  // A posting on the company's own site or on a job board; a page of another site is not the company's posting.
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const own = (company.domain ?? "").toLowerCase().replace(/^www\./, "");
  const boardHost = job.boardUrl ? (() => { try { return new URL(job.boardUrl).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } })() : "";
  // The same site: the domain, a subdomain, or the same name spelled with or without a hyphen (altair-semi.com and
  // altairsemi.com).
  const stem = (h: string) => boardKey(h.split(".").slice(0, -1).join("."));
  const sameSite = (h: string, d: string) => !!d && (h === d || h.endsWith(`.${d}`) || (stem(h).length >= 4 && stem(h) === stem(d)));
  const linkedinPosting = /(^|\.)linkedin\.com$/.test(host) && /^\/jobs\/view\/\d+/.test(u.pathname);
  if (!sameSite(host, own) && !sameSite(host, boardHost) && !isAtsHost(host) && !linkedinPosting) return { problem: `a page on another site (${host})` };
  const other = boardOwner(boardSlugOf(job.applyUrl), company, all);
  if (other) return { problem: `a posting of ${other.name} (its job board)` };
  if (!hasWord(raw)) return { problem: "a code, not a title" };
  if (HEBREW.test(raw) && !LATIN.test(raw)) return { problem: "a Hebrew-only title on a scraped page" };
  if (PAGE_TEXT.some((re) => re.test(raw)) || /view open roles$/i.test(raw)) return { problem: "page text, not a posting" };
  if (isCategoryTitle(raw)) {
    const fromUrl = titleFromPostingUrl(job.applyUrl);
    return fromUrl ? { title: fromUrl } : { problem: "a team or place name, and the link names no role" };
  }
  return { title: raw };
}

/** True for a host that is a job board (not the company's own site). */
export const isAtsHost = (host: string) => ATS_HOST.test(host);
