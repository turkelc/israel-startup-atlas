import * as cheerio from "cheerio";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { companies, jobPostings, syncLogs } from "@/db/schema";
import { ensureSeeded } from "@/db/seed";
import { isIsraelLocation, israelPlaceIn } from "./format";
import { stripTrackingParams } from "./url-clean";
import { cleanJobTitle, parseJobCard, samePostingLink, textPieces } from "./job-title";
import { newRunId, syncOutcome, type SyncOutcome } from "./job-history";
import { recordJobSync } from "./job-history-db";
import { boardOwner, boardSlugOf, checkScrapedJob } from "./job-quality";

/** The company slug a board names, for the ownership check: the ATS token, or the slug in a Comeet page URL. */
export function boardKeyFor(provider: string, token: string): string | null {
  if (!token) return null;
  if (["greenhouse", "lever", "ashby", "workable", "smartrecruiters"].includes(provider)) return token;
  if (provider === "comeet") return /^https?:\/\//.test(token) ? boardSlugOf(token) : null;
  return null;
}

/** A job read from HTML (the web scraper, or the Comeet page's link fallback), not from an ATS API. */
export const isScrapedJob = (j: NormalizedJob) => j.atsProvider === "web" || j.externalId.startsWith("comeet-link-");

type Directory = { id: number; name: string; slug: string; domain: string | null }[];

/** Scraped jobs that are postings, with a team-name title replaced by the posting URL's role; the rest dropped. */
export function screenScrapedJobs(jobs: NormalizedJob[], company: Directory[number], all: Directory, boardUrl: string | null): NormalizedJob[] {
  const out: NormalizedJob[] = [];
  for (const j of jobs) {
    if (!isScrapedJob(j)) {
      out.push(j);
      continue;
    }
    const r = checkScrapedJob({ title: j.title, applyUrl: j.applyUrl, boardUrl }, company, all);
    if ("title" in r) out.push(r.title === j.title ? j : { ...j, title: r.title });
  }
  return out;
}

export interface NormalizedJob {
  externalId: string;
  title: string;
  department: string | null;
  location: string;
  isIsrael: boolean;
  atsProvider: string;
  applyUrl: string;
  postedAt: string | null;
}

export interface CompanySyncReport {
  companySlug: string;
  companyName: string;
  provider: string;
  boardToken: string;
  status: "ok" | "error";
  fetchedCount: number;
  israelCount: number;
  discoveredFrom?: string;
  error?: string;
  outcome?: SyncOutcome; // for the job archive: ok | empty | failed | no_source
  historyError?: string; // the archive write failed (the job sync itself is unaffected)
  screenedOut?: number; // scraped links that were not postings (job-quality.ts)
  boardOfOther?: string; // the board found or configured belongs to this other Atlas company: not linked
}

const REQUEST_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
};

async function fetchJsonWithTimeout(
  url: string,
  init?: RequestInit,
  timeoutMs = 9000
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        ...REQUEST_HEADERS,
        Accept: "application/json",
        ...(init?.headers ?? {}),
      },
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchHtmlWithTimeout(url: string, timeoutMs = 10000): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        ...REQUEST_HEADERS,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      redirect: "follow",
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchGreenhouseJobs(boardToken: string): Promise<NormalizedJob[]> {
  const data = await fetchJsonWithTimeout(
    `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardToken)}/jobs`
  );
  const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
  return jobs.map((j: Record<string, unknown>) => {
    const locObj = j.location as { name?: string } | undefined;
    const location = locObj?.name || "Unspecified";
    const depts = Array.isArray(j.departments) ? j.departments : [];
    const firstDept = (depts[0] as { name?: string } | undefined)?.name ?? null;
    return {
      externalId: String(j.id),
      title: String(j.title || "Untitled Role"),
      department: firstDept,
      location,
      isIsrael: isIsraelLocation(location),
      atsProvider: "greenhouse",
      applyUrl: String(
        j.absolute_url || `https://boards.greenhouse.io/${boardToken}/jobs/${j.id}`
      ),
      // first_published is when the job went live; updated_at changes on every edit.
      postedAt: j.first_published ? String(j.first_published) : null,
    };
  });
}

export async function fetchLeverJobs(boardToken: string): Promise<NormalizedJob[]> {
  const data = await fetchJsonWithTimeout(
    `https://api.lever.co/v0/postings/${encodeURIComponent(boardToken)}?mode=json`
  );
  const jobs = Array.isArray(data) ? data : [];
  return jobs.map((j: Record<string, unknown>) => {
    const cats =
      (j.categories as
        | { location?: string; department?: string; team?: string }
        | undefined) ?? {};
    const location = cats.location || "Unspecified";
    return {
      externalId: String(j.id),
      title: String(j.text || "Untitled Role"),
      department: cats.department || cats.team || null,
      location,
      isIsrael: isIsraelLocation(location),
      atsProvider: "lever",
      applyUrl: String(
        j.hostedUrl || `https://jobs.lever.co/${boardToken}/${j.id}`
      ),
      postedAt: j.createdAt ? new Date(Number(j.createdAt)).toISOString() : null,
    };
  });
}

export async function fetchAshbyJobs(boardToken: string): Promise<NormalizedJob[]> {
  const data = await fetchJsonWithTimeout(
    `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(boardToken)}`
  );
  const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
  return jobs.map((j: Record<string, unknown>) => {
    const location = String(j.location || "Unspecified");
    return {
      externalId: String(j.id),
      title: String(j.title || "Untitled Role"),
      department: j.department ? String(j.department) : null,
      location,
      isIsrael: isIsraelLocation(location),
      atsProvider: "ashby",
      applyUrl: String(
        j.jobUrl || `https://jobs.ashbyhq.com/${boardToken}/${j.id}`
      ),
      postedAt: j.publishedAt ? String(j.publishedAt) : null,
    };
  });
}

export async function fetchComeetApiJobs(
  uid: string,
  token: string
): Promise<NormalizedJob[]> {
  const data = await fetchJsonWithTimeout(
    `https://www.comeet.co/careers-api/2.0/company/${encodeURIComponent(
      uid
    )}/positions?token=${encodeURIComponent(token)}`
  );
  const jobs = Array.isArray(data) ? data : [];
  return normalizeComeetArray(jobs);
}

function normalizeComeetArray(jobs: Record<string, unknown>[]): NormalizedJob[] {
  return jobs.map((j) => {
    const locObj = j.location as
      | { name?: string; country?: string; city?: string }
      | undefined;
    const location =
      locObj?.name ||
      [locObj?.city, locObj?.country].filter(Boolean).join(", ") ||
      "Israel";
    return {
      externalId: String(j.uid || j.id || j.name),
      title: String(j.name || "Untitled Role"),
      department: j.department ? String(j.department) : null,
      location,
      isIsrael: isIsraelLocation(location),
      atsProvider: "comeet",
      applyUrl: String(
        j.url_active_page || j.url_comeet_hosted_page || "https://www.comeet.com"
      ),
      // Comeet only exposes time_updated, not a posting date; the page shows "Added" (first seen) instead.
      postedAt: null,
    };
  });
}

export async function fetchComeetHostedPage(url: string): Promise<{
  jobs: NormalizedJob[];
  uid?: string;
  token?: string;
}> {
  const html = await fetchHtmlWithTimeout(url);

  // 1) Try COMPANY_UID + TOKEN embedded in Comeet page JS
  const uidMatch =
    html.match(/company_uid['"]?\s*[:=]\s*['"]([A-Z0-9.]+)['"]/i) ||
    html.match(/COMPANY_UID\s*=\s*['"]([A-Z0-9.]+)['"]/);
  const tokenMatch =
    html.match(/(?:company_)?token['"]?\s*[:=]\s*['"]([A-Z0-9]{10,})['"]/i) ||
    html.match(/TOKEN\s*=\s*['"]([A-Z0-9]{10,})['"]/);

  if (uidMatch?.[1] && tokenMatch?.[1]) {
    try {
      const apiJobs = await fetchComeetApiJobs(uidMatch[1], tokenMatch[1]);
      if (apiJobs.length > 0) {
        return { jobs: apiJobs, uid: uidMatch[1], token: tokenMatch[1] };
      }
    } catch {
      // Fall through to inline JSON extraction
    }
  }

  // 2) Try inline COMPANY_POSITIONS_DATA = [...] JSON in Comeet HTML
  const posDataMatch = html.match(
    /COMPANY_POSITIONS_DATA\s*=\s*(\[[\s\S]*?\]);/
  );
  if (posDataMatch?.[1]) {
    try {
      const parsed = JSON.parse(posDataMatch[1]);
      if (Array.isArray(parsed)) {
        return {
          jobs: normalizeComeetArray(parsed),
          uid: uidMatch?.[1],
          token: tokenMatch?.[1],
        };
      }
    } catch {
      // Continue
    }
  }

  // 3) Fallback parse links on Comeet page
  const $ = cheerio.load(html);
  const jobs: NormalizedJob[] = [];
  $("a[href*='/jobs/']").each((idx, el) => {
    const href = $(el).attr("href") || "";
    const text = $(el).text().replace(/\s+/g, " ").trim();
    if (text.length < 4 || text.length > 120) return;
    if (/^(jobs|careers|back|all|apply)$/i.test(text)) return;
    const abs = new URL(href, url).toString();
    jobs.push({
      externalId: `comeet-link-${idx}-${abs.slice(-24)}`,
      title: text,
      department: null,
      location: "Unspecified", // the link carries no location; never a default
      isIsrael: false,
      atsProvider: "comeet",
      applyUrl: abs,
      postedAt: null,
    });
  });

  return { jobs, uid: uidMatch?.[1], token: tokenMatch?.[1] };
}

export async function fetchWorkableJobs(slug: string): Promise<NormalizedJob[]> {
  const data = await fetchJsonWithTimeout(
    `https://apply.workable.com/api/v3/accounts/${encodeURIComponent(slug)}/jobs`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "", location: [], department: [], worktype: [] }),
    }
  );
  const results = Array.isArray(data?.results) ? data.results : [];
  return results.map((j: Record<string, unknown>) => {
    const loc = (j.location as { city?: string; country?: string } | undefined) ?? {};
    const location =
      [loc.city, loc.country].filter(Boolean).join(", ") || "Unspecified";
    return {
      externalId: String(j.shortcode || j.id),
      title: String(j.title || "Untitled Role"),
      department: Array.isArray(j.department)
        ? String(j.department[0] || "")
        : j.department
        ? String(j.department)
        : null,
      location,
      isIsrael: isIsraelLocation(location),
      atsProvider: "workable",
      applyUrl: `https://apply.workable.com/${slug}/j/${j.shortcode}/`,
      postedAt: j.published ? String(j.published) : null,
    };
  });
}

export async function fetchSmartRecruitersJobs(slug: string): Promise<NormalizedJob[]> {
  const data = await fetchJsonWithTimeout(
    `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(
      slug
    )}/postings`
  );
  const content = Array.isArray(data?.content) ? data.content : [];
  return content.map((j: Record<string, unknown>) => {
    const loc =
      (j.location as { city?: string; country?: string } | undefined) ?? {};
    const dept = (j.department as { label?: string } | undefined)?.label ?? null;
    const location =
      [loc.city, loc.country].filter(Boolean).join(", ") || "Unspecified";
    return {
      externalId: String(j.id),
      title: String(j.name || "Untitled Role"),
      department: dept,
      location,
      isIsrael: isIsraelLocation(location),
      atsProvider: "smartrecruiters",
      applyUrl: `https://jobs.smartrecruiters.com/${slug}/${j.id}`,
      postedAt: j.releasedDate ? String(j.releasedDate) : null,
    };
  });
}

export interface DiscoveredCareerResult {
  provider: string;
  boardToken: string;
  comeetUid?: string;
  comeetToken?: string;
  jobs: NormalizedJob[];
  sourceUrl: string;
}

const SKIP_NAV_TITLES = new Set([
  "careers",
  "jobs",
  "open positions",
  "open roles",
  "view all",
  "learn more",
  "apply now",
  "apply",
  "about",
  "about us",
  "contact",
  "contact us",
  "privacy",
  "privacy policy",
  "terms",
  "home",
  "blog",
  "login",
  "sign in",
]);

// Link texts that are buttons, not job titles ("View position", "More info", "Details →", "0 Positions", ...)
export const GENERIC_JOB_TITLE =
  /^(view|see|read|learn|apply|more|show|explore|send|details|find out|click|go to|check)\b|^open\s+(positions?|roles?|jobs?)\b|\bpositions?$|^\d+\s+(open\s+)?(positions?|roles?|jobs?)$|^(details|info|more info|apply now|view role|view job)\W*$|→|שלחו|לפרטים|הגש/i;

/** Title from a job URL: /careers/senior-data-analyst-123 -> "Senior Data Analyst". */
function titleFromUrl(url: string): string | null {
  try {
    const seg = decodeURIComponent(new URL(url).pathname.split("/").filter(Boolean).pop() || "");
    const words = seg.replace(/\.[a-z]+$/i, "").replace(/[-_]+/g, " ").replace(/\b[0-9a-f]{6,}\b|\b\d+\b/gi, "").trim().split(/\s+/).filter(Boolean);
    if (words.length < 2 || words.some((w) => w.length > 25)) return null;
    const t = words.map((w) => (w.length <= 3 && /^(qa|ui|ux|ai|bi|hr|it|vp|r&d)$/i.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(" ");
    return GENERIC_JOB_TITLE.test(t) ? null : t;
  } catch {
    return null;
  }
}

function extractJsonLdAndHtmlJobs(html: string, baseUrl: string): NormalizedJob[] {
  const $ = cheerio.load(html);
  const jobs: NormalizedJob[] = [];
  const seenUrls = new Set<string>();

  // 1) Schema.org JobPosting JSON-LD
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).html();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      const items = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.["@graph"])
        ? parsed["@graph"]
        : [parsed];
      for (const item of items) {
        if (item?.["@type"] !== "JobPosting" || !item.title) continue;
        const loc =
          item.jobLocation?.address?.addressLocality ||
          item.jobLocation?.address?.addressCountry ||
          "Israel";
        const url = String(item.url || baseUrl);
        if (seenUrls.has(url)) continue;
        seenUrls.add(url);
        jobs.push({
          externalId: `jsonld-${Buffer.from(url).toString("base64").slice(0, 20)}`,
          title: String(item.title),
          department: item.occupationalCategory
            ? String(item.occupationalCategory)
            : null,
          location: String(loc),
          isIsrael: isIsraelLocation(String(loc)),
          atsProvider: "web",
          applyUrl: url,
          postedAt: item.datePosted ? String(item.datePosted) : null,
        });
      }
    } catch {
      // Ignore invalid JSON-LD
    }
  });

  if (jobs.length > 0) return jobs;

  // 2) Heuristic job link extraction from custom career pages
  $("a[href]").each((idx, el) => {
    const href = $(el).attr("href") || "";
    if (!href || href.startsWith("#") || href.startsWith("mailto:")) return;
    let absUrl = "";
    try {
      absUrl = new URL(href, baseUrl).toString();
    } catch {
      return;
    }
    const lowerUrl = absUrl.toLowerCase();
    const looksLikeJobLink =
      /(\/jobs\/|\/job\/|\/positions\/|\/position\/|\/openings\/|\/role\/|\/careers\/.+|gh_jid=|lever\.co|ashbyhq\.com|comeet\.com\/jobs|workable\.com\/j\/)/.test(
        lowerUrl
      );
    if (!looksLikeJobLink) return;
    if (absUrl === baseUrl || absUrl === `${baseUrl}/`) return;

    // The link's pieces (title, team, place) read separately, so they are not glued into one title
    const card = parseJobCard(textPieces($, el));
    let rawText = card.title;
    if (SKIP_NAV_TITLES.has(rawText.toLowerCase())) return;
    if (!rawText || GENERIC_JOB_TITLE.test(rawText)) {
      // A button inside a job card: take the card's heading, else the URL slug.
      let heading = "";
      let node = $(el).parent();
      for (let depth = 0; depth < 3 && node.length && !heading; depth++) {
        // Only a card: a container holding this one job link, not a whole list or page
        if (node.find("a[href]").length > 2) break;
        heading = node.find("h1,h2,h3,h4,h5,[class*='title'],[class*='Title'],[class*='name']").first().text().replace(/\s+/g, " ").trim();
        node = node.parent();
      }
      rawText = heading && !GENERIC_JOB_TITLE.test(heading) && heading.length <= 120 ? heading : titleFromUrl(absUrl) || "";
    }
    if (rawText.length < 5 || rawText.length > 120) return;
    // The same posting linked twice on one page (another case, a trailing slash): kept once
    const linkKey = samePostingLink(absUrl);
    if (seenUrls.has(absUrl) || seenUrls.has(linkKey)) return;
    seenUrls.add(absUrl);
    seenUrls.add(linkKey);

    // Store only a location the card itself names; never a default city or a placeholder.
    const parentText = $(el).parent().text().replace(/\s+/g, " ").trim();
    const place = card.location ? null : israelPlaceIn(parentText) ?? israelPlaceIn(rawText);
    const location = card.location ?? (place ? (place === "Israel" ? "Israel" : `${place}, Israel`) : "Unspecified");

    jobs.push({
      externalId: `web-${idx}-${Buffer.from(absUrl).toString("base64").slice(0, 18)}`,
      title: rawText,
      department: null,
      location,
      isIsrael: card.location ? isIsraelLocation(card.location) : place !== null,
      atsProvider: "web",
      applyUrl: absUrl,
      postedAt: null,
    });
  });

  return jobs;
}

export async function discoverAndScanCareerPage(
  candidateUrls: string[],
  knownHint?: string | null
): Promise<DiscoveredCareerResult | null> {
  // If a Comeet hosted URL was explicitly stored as hint, scan it directly first
  if (knownHint && knownHint.includes("comeet.com/jobs/")) {
    try {
      const comeetRes = await fetchComeetHostedPage(knownHint);
      if (comeetRes.jobs.length > 0) {
        return {
          provider: "comeet",
          boardToken: knownHint,
          comeetUid: comeetRes.uid,
          comeetToken: comeetRes.token,
          jobs: comeetRes.jobs,
          sourceUrl: knownHint,
        };
      }
    } catch {
      // Fall through to scanning candidateUrls
    }
  }

  for (const url of candidateUrls) {
    if (!url) continue;
    let html = "";
    try {
      html = await fetchHtmlWithTimeout(url);
    } catch {
      continue;
    }

    // 1. Detect Greenhouse embed or link
    const ghMatch =
      html.match(/(?:job-boards|boards)\.greenhouse\.io\/(?:embed\/job_board\/js\?for=)?([a-z0-9_-]+)/i) ||
      html.match(/boards-api\.greenhouse\.io\/v1\/boards\/([a-z0-9_-]+)/i);
    if (ghMatch?.[1] && !["embed", "v1", "assets"].includes(ghMatch[1].toLowerCase())) {
      try {
        const jobs = await fetchGreenhouseJobs(ghMatch[1]);
        if (jobs.length > 0) {
          return {
            provider: "greenhouse",
            boardToken: ghMatch[1],
            jobs,
            sourceUrl: url,
          };
        }
      } catch {
        // Continue checking other ATS patterns
      }
    }

    // 2. Detect Ashby embed or link
    const ashbyMatch =
      html.match(/jobs\.ashbyhq\.com\/([a-z0-9_.-]+[a-z0-9])/i) ||
      html.match(/ashbyhq\.com\/posting-api\/job-board\/([a-z0-9_-]+)/i);
    if (ashbyMatch?.[1]) {
      try {
        const jobs = await fetchAshbyJobs(ashbyMatch[1]);
        if (jobs.length > 0) {
          return {
            provider: "ashby",
            boardToken: ashbyMatch[1],
            jobs,
            sourceUrl: url,
          };
        }
      } catch {
        // Continue
      }
    }

    // 3. Detect Lever embed or link
    const leverMatch =
      html.match(/jobs\.lever\.co\/([a-z0-9_-]+)/i) ||
      html.match(/api\.lever\.co\/v0\/postings\/([a-z0-9_-]+)/i);
    if (leverMatch?.[1]) {
      try {
        const jobs = await fetchLeverJobs(leverMatch[1]);
        if (jobs.length > 0) {
          return {
            provider: "lever",
            boardToken: leverMatch[1],
            jobs,
            sourceUrl: url,
          };
        }
      } catch {
        // Continue
      }
    }

    // 4. Detect Comeet API credentials or hosted Comeet URL inside career page
    const comeetApiMatch = html.match(
      /comeet\.co\/careers-api\/2\.0\/company\/([A-Z0-9.]+)\/positions\?token=([A-Z0-9]+)/i
    );
    if (comeetApiMatch?.[1] && comeetApiMatch?.[2]) {
      try {
        const jobs = await fetchComeetApiJobs(comeetApiMatch[1], comeetApiMatch[2]);
        if (jobs.length > 0) {
          return {
            provider: "comeet",
            boardToken: comeetApiMatch[1],
            comeetUid: comeetApiMatch[1],
            comeetToken: comeetApiMatch[2],
            jobs,
            sourceUrl: url,
          };
        }
      } catch {
        // Continue
      }
    }

    const comeetUidMatch = html.match(
      /(?:comeet[^"']{0,60}(?:uid|company_uid)|data-comeet-uid)['":=\s]+['"]([A-Z0-9.]{4,})['"]/i
    );
    const comeetTokenMatch = html.match(
      /(?:comeet[^"']{0,60}token|data-comeet-token)['":=\s]+['"]([A-Z0-9]{10,})['"]/i
    );
    if (comeetUidMatch?.[1] && comeetTokenMatch?.[1]) {
      try {
        const jobs = await fetchComeetApiJobs(
          comeetUidMatch[1],
          comeetTokenMatch[1]
        );
        if (jobs.length > 0) {
          return {
            provider: "comeet",
            boardToken: comeetUidMatch[1],
            comeetUid: comeetUidMatch[1],
            comeetToken: comeetTokenMatch[1],
            jobs,
            sourceUrl: url,
          };
        }
      } catch {
        // Continue
      }
    }

    const comeetHostedMatch = html.match(
      /https?:\/\/(?:www\.)?comeet\.com\/jobs\/[a-z0-9_-]+\/[a-z0-9_.-]*[a-z0-9]/i // company uids have dots (cyera/17.008)
    );
    if (comeetHostedMatch?.[0]) {
      try {
        const comeetRes = await fetchComeetHostedPage(comeetHostedMatch[0]);
        if (comeetRes.jobs.length > 0) {
          return {
            provider: "comeet",
            boardToken: comeetHostedMatch[0],
            comeetUid: comeetRes.uid,
            comeetToken: comeetRes.token,
            jobs: comeetRes.jobs,
            sourceUrl: comeetHostedMatch[0],
          };
        }
      } catch {
        // Continue
      }
    }

    // 5. Detect Workable or SmartRecruiters
    const workableMatch = html.match(/apply\.workable\.com\/([a-z0-9_-]+)/i);
    if (workableMatch?.[1] && workableMatch[1] !== "j") {
      try {
        const jobs = await fetchWorkableJobs(workableMatch[1]);
        if (jobs.length > 0) {
          return {
            provider: "workable",
            boardToken: workableMatch[1],
            jobs,
            sourceUrl: url,
          };
        }
      } catch {
        // Continue
      }
    }

    const srMatch = html.match(/jobs\.smartrecruiters\.com\/([A-Za-z0-9_-]+)/i);
    if (srMatch?.[1]) {
      try {
        const jobs = await fetchSmartRecruitersJobs(srMatch[1]);
        if (jobs.length > 0) {
          return {
            provider: "smartrecruiters",
            boardToken: srMatch[1],
            jobs,
            sourceUrl: url,
          };
        }
      } catch {
        // Continue
      }
    }

    // 6. Fallback JSON-LD / HTML job link extraction directly from career page
    const webJobs = extractJsonLdAndHtmlJobs(html, url);
    if (webJobs.length > 0) {
      return {
        provider: "web",
        boardToken: url,
        jobs: webJobs,
        sourceUrl: url,
      };
    }
  }

  return null;
}

export async function syncCompanyJobs(
  companySlug: string,
  opts: { runId?: string } = {}
): Promise<CompanySyncReport> {
  const runId = opts.runId ?? newRunId();
  await ensureSeeded();
  const [company] = await db
    .select()
    .from(companies)
    .where(eq(companies.slug, companySlug));

  if (!company) {
    throw new Error(`Company '${companySlug}' not found`);
  }

  let provider = (company.atsProvider || "").toLowerCase();
  let boardToken = company.atsBoardToken || "";
  let jobs: NormalizedJob[] = [];
  let discoveredFrom: string | undefined;
  // For the job archive: did the configured ATS API answer? (An empty answer confirms zero open jobs.)
  const configuredProvider = provider || null;
  let apiCalled = false;
  let apiFailed = false;
  let apiError: string | undefined;
  let carriedFirstSeen = new Map<string, string>();
  // Every company's name, slug and domain: a board that names another Atlas company is not this one's.
  const directory: Directory = await db.select({ id: companies.id, name: companies.name, slug: companies.slug, domain: companies.domain }).from(companies);
  let boardOfOther: string | undefined;
  let screenedOut = 0;

  // Writes the archive rows; never changes the sync's own result.
  const finish = async (report: CompanySyncReport, outcome: SyncOutcome, source: string | null, note?: string) => {
    report.outcome = outcome;
    if (screenedOut) report.screenedOut = screenedOut;
    if (boardOfOther) report.boardOfOther = boardOfOther;
    try {
      await recordJobSync({ companyId: company.id, runId, outcome, source, jobs: outcome === "ok" ? jobs : [], carriedFirstSeen, note });
    } catch (err) {
      report.historyError = err instanceof Error ? err.message : String(err);
      console.warn(`job archive: ${company.slug}: ${report.historyError}`);
    }
    return report;
  };

  try {
    // Stage 1: Try configured direct ATS API first
    if (provider && boardToken) {
      try {
        if (provider === "greenhouse") {
          apiCalled = true;
          jobs = await fetchGreenhouseJobs(boardToken);
        } else if (provider === "lever") {
          apiCalled = true;
          jobs = await fetchLeverJobs(boardToken);
        } else if (provider === "ashby") {
          apiCalled = true;
          jobs = await fetchAshbyJobs(boardToken);
        } else if (provider === "comeet") {
          if (company.atsComeetUid && company.atsComeetToken) {
            apiCalled = true;
            jobs = await fetchComeetApiJobs(
              company.atsComeetUid,
              company.atsComeetToken
            );
          } else if (boardToken.includes("comeet.com/jobs/")) {
            apiCalled = true;
            const res = await fetchComeetHostedPage(boardToken);
            jobs = res.jobs;
          }
        } else if (provider === "workable") {
          apiCalled = true;
          jobs = await fetchWorkableJobs(boardToken);
        } else if (provider === "smartrecruiters") {
          apiCalled = true;
          jobs = await fetchSmartRecruitersJobs(boardToken);
        }
      } catch (err) {
        jobs = [];
        apiFailed = true;
        apiError = err instanceof Error ? err.message : String(err);
      }
    }

    // A configured board that belongs to another company (Oasis Security's page showing Cyera's Comeet board after
    // the acquisition): its jobs are not this company's, and the link is removed.
    const configuredOwner = provider ? boardOwner(boardKeyFor(provider, boardToken), company, directory) : null;
    if (configuredOwner) {
      boardOfOther = configuredOwner.name;
      jobs = [];
      apiCalled = false;
      await db
        .update(companies)
        .set({ atsProvider: null, atsBoardToken: null, atsComeetUid: null, atsComeetToken: null, updatedAt: new Date().toISOString() })
        .where(eq(companies.id, company.id));
      provider = "";
      boardToken = "";
    }

    // Stage 2: Scan company careersUrl (and fallback /careers, /jobs) if no jobs yet
    if (jobs.length === 0 && !configuredOwner) {
      const base = company.website.replace(/\/$/, "");
      const candidateUrls = Array.from(
        new Set(
          [
            company.careersUrl,
            `${base}/careers`,
            `${base}/jobs`,
            base,
          ].filter((u): u is string => Boolean(u))
        )
      );

      const discovered = await discoverAndScanCareerPage(
        candidateUrls,
        company.atsBoardToken
      );

      const discoveredOwner = discovered ? boardOwner(boardKeyFor(discovered.provider, discovered.boardToken), company, directory) : null;
      if (discovered && discoveredOwner) {
        boardOfOther = discoveredOwner.name; // found on this company's page, but another company's board: not linked
      } else if (discovered) {
        provider = discovered.provider;
        boardToken = discovered.boardToken;
        jobs = discovered.jobs;
        discoveredFrom = discovered.sourceUrl;

        // Persist newly discovered ATS provider/token back to SQLite
        await db
          .update(companies)
          .set({
            atsProvider: discovered.provider,
            atsBoardToken: discovered.boardToken,
            atsComeetUid: discovered.comeetUid ?? company.atsComeetUid,
            atsComeetToken: discovered.comeetToken ?? company.atsComeetToken,
            updatedAt: new Date().toISOString(),
          })
          .where(eq(companies.id, company.id));
      }
    }

    // Scraped links that are not postings (team names, page text, codes, other companies' postings) are dropped.
    const read = jobs.length;
    jobs = screenScrapedJobs(jobs, company, directory, discoveredFrom ?? (boardToken || null));
    screenedOut = read - jobs.length;
    if (jobs.length === 0 && (screenedOut > 0 || boardOfOther)) {
      // Nothing left is this company's posting: the rows from earlier syncs go too (the archive keeps its history).
      await db.delete(jobPostings).where(eq(jobPostings.companyId, company.id));
    }

    const outcome = syncOutcome({ jobsFound: jobs.length, apiCalled, apiFailed });
    const outcomeSource = outcome === "ok" ? jobs[0].atsProvider : outcome === "no_source" ? null : configuredProvider;
    const outcomeNote = apiFailed ? `ATS API error: ${apiError}` : undefined;

    if (jobs.length === 0 && !provider) {
      return finish({
        companySlug: company.slug,
        companyName: company.name,
        provider: "web",
        boardToken: company.careersUrl || company.website,
        status: "ok",
        fetchedCount: 0,
        israelCount: 0,
      }, outcome, outcomeSource, outcomeNote);
    }

    const now = new Date().toISOString();

    if (jobs.length > 0) {
      // Rows are replaced on every sync; keep when each posting was first seen.
      const previous = await db
        .select({ externalId: jobPostings.externalId, firstSeenAt: jobPostings.firstSeenAt, syncedAt: jobPostings.syncedAt })
        .from(jobPostings)
        .where(eq(jobPostings.companyId, company.id));
      const firstSeen = new Map(previous.map((p) => [p.externalId, p.firstSeenAt ?? p.syncedAt]));
      carriedFirstSeen = firstSeen;

      await db
        .delete(jobPostings)
        .where(eq(jobPostings.companyId, company.id));

      const seen = new Set<string>();
      const uniqueJobs = jobs.filter((j) => {
        if (seen.has(j.externalId)) return false;
        seen.add(j.externalId);
        return true;
      });

      for (const j of uniqueJobs) {
        await db.insert(jobPostings).values({
          companyId: company.id,
          externalId: j.externalId,
          title: cleanJobTitle(j.title) || "Untitled Role",
          department: j.department,
          location: j.location,
          isIsrael: j.isIsrael ? 1 : 0,
          atsProvider: j.atsProvider,
          applyUrl: stripTrackingParams(j.applyUrl),
          postedAt: j.postedAt,
          syncedAt: now,
          firstSeenAt: firstSeen.get(j.externalId) ?? now,
        });
      }

      const israelCount = uniqueJobs.filter((j) => j.isIsrael).length;

      return finish({
        companySlug: company.slug,
        companyName: company.name,
        provider: provider || "web",
        boardToken: boardToken || company.careersUrl || company.website,
        status: "ok",
        fetchedCount: uniqueJobs.length,
        israelCount,
        discoveredFrom,
      }, outcome, outcomeSource, outcomeNote);
    }

    return finish({
      companySlug: company.slug,
      companyName: company.name,
      provider: provider || "web",
      boardToken: boardToken || company.careersUrl || company.website,
      status: "ok",
      fetchedCount: 0,
      israelCount: 0,
    }, outcome, outcomeSource, outcomeNote);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return finish({
      companySlug: company.slug,
      companyName: company.name,
      provider: provider || "web",
      boardToken: boardToken || company.careersUrl || company.website,
      status: "error",
      fetchedCount: 0,
      israelCount: 0,
      error: message,
    }, "failed", configuredProvider, `sync error: ${message}`);
  }
}

export async function syncAllCompanyJobs() {
  await ensureSeeded();
  const allCompanies = await db.select().from(companies);
  // An unverified website may belong to someone else (e.g. the acquirer): its career page is not scanned.
  const targets = allCompanies.filter((c) =>
    c.websiteStatus !== "unverified" && Boolean(c.atsProvider || c.atsBoardToken || c.careersUrl || c.website)
  );

  // Run in batches of 5 to avoid overwhelming outbound connections
  const reports: CompanySyncReport[] = [];
  const batchSize = 5;
  const runId = newRunId(); // one id for the whole run, recorded per company in job_sync_runs
  for (let i = 0; i < targets.length; i += batchSize) {
    const batch = targets.slice(i, i + batchSize);
    const batchReports = await Promise.all(
      batch.map((c) => syncCompanyJobs(c.slug, { runId }))
    );
    reports.push(...batchReports);
  }

  const succeeded = reports.filter((r) => r.status === "ok");
  const totalJobs = succeeded.reduce((s, r) => s + r.fetchedCount, 0);
  const status =
    succeeded.length === reports.length
      ? "success"
      : succeeded.length > 0
      ? "partial"
      : "error";

  await db.insert(syncLogs).values({
    syncType: "ats_jobs",
    status,
    itemsProcessed: totalJobs,
    message: `Auto-scanned ${succeeded.length}/${reports.length} company career boards (${totalJobs} open jobs).` +
      ` ${reports.reduce((s, r) => s + (r.screenedOut ?? 0), 0)} scraped links were not postings; ${reports.filter((r) => r.boardOfOther).length} boards belonged to another company.` +
      ` Job archive: run ${runId}, ${reports.filter((r) => !r.historyError).length} recorded, ${reports.filter((r) => r.historyError).length} failed.`,
    createdAt: new Date().toISOString(),
  });

  return {
    status,
    totalBoards: reports.length,
    succeededBoards: succeeded.length,
    totalJobs,
    reports,
  };
}
