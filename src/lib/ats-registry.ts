/**
 * ATS registry: the one place that lists the applicant tracking systems we read.
 *
 * Each entry says how to recognise a board URL (for discovery and career-page links),
 * how to guess a board token from a company name, and how to fetch its jobs.
 * Career-page HTML detection lives in ats-sync.ts (discoverAndScanCareerPage).
 * To support a new ATS: add its fetcher in ats-sync.ts and one entry here.
 */
import {
  fetchGreenhouseJobs,
  fetchLeverJobs,
  fetchAshbyJobs,
  fetchWorkableJobs,
  fetchSmartRecruitersJobs,
  fetchComeetHostedPage,
  type NormalizedJob,
} from "./ats-sync";

export interface AtsProvider {
  id: string;
  name: string;
  /** Matches a public board URL; group 1 is the board token. */
  boardUrl: RegExp;
  /** Can the board be fetched from a token guessed from the company name? */
  probeable: boolean;
  fetchJobs: (token: string) => Promise<NormalizedJob[]>;
}

export const ATS_PROVIDERS: AtsProvider[] = [
  {
    id: "greenhouse",
    name: "Greenhouse",
    boardUrl: /(?:job-boards|boards)(?:\.eu)?\.greenhouse\.io\/([a-z0-9_-]+)/i,
    probeable: true,
    fetchJobs: fetchGreenhouseJobs,
  },
  {
    id: "lever",
    name: "Lever",
    boardUrl: /jobs\.(?:eu\.)?lever\.co\/([a-z0-9_-]+)/i,
    probeable: true,
    fetchJobs: fetchLeverJobs,
  },
  {
    id: "ashby",
    name: "Ashby",
    boardUrl: /jobs\.ashbyhq\.com\/([a-z0-9_.-]+)/i,
    probeable: true,
    fetchJobs: fetchAshbyJobs,
  },
  {
    id: "workable",
    name: "Workable",
    boardUrl: /apply\.workable\.com\/([a-z0-9_-]+)/i,
    probeable: true,
    fetchJobs: fetchWorkableJobs,
  },
  {
    id: "smartrecruiters",
    name: "SmartRecruiters",
    boardUrl: /(?:jobs|careers)\.smartrecruiters\.com\/([A-Za-z0-9_-]+)/i,
    probeable: true,
    fetchJobs: fetchSmartRecruitersJobs,
  },
  {
    // Comeet boards need a company uid, so they are found from career pages or hosted URLs, not guessed.
    id: "comeet",
    name: "Comeet",
    boardUrl: /(https?:\/\/(?:www\.)?comeet\.com\/jobs\/[a-z0-9_-]+\/[a-z0-9_.-]+)/i,
    probeable: false,
    fetchJobs: async (url) => (await fetchComeetHostedPage(url)).jobs,
  },
];

const IGNORED_TOKENS = new Set(["embed", "v1", "assets", "j", "jobs", "api", "careers", "search"]);

/** Recognise a board URL and return its provider and token. */
export function parseBoardUrl(url: string): { provider: AtsProvider; token: string } | null {
  for (const p of ATS_PROVIDERS) {
    const m = url.match(p.boardUrl);
    if (m?.[1] && !IGNORED_TOKENS.has(m[1].toLowerCase())) return { provider: p, token: m[1] };
  }
  return null;
}

/** Board tokens worth trying for a company name: "Mint Security" -> mintsecurity, mint-security, mint. */
export function tokenCandidates(name: string): string[] {
  const words = name.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  const out = new Set([words.join(""), words.join("-")]);
  if (words.length > 1 && words[0].length >= 4) out.add(words[0]);
  return [...out].filter((t) => t.length >= 3);
}

/**
 * Try guessed tokens on each probeable ATS. A guess only counts when the board
 * has at least one job located in Israel, which guards against a same-named
 * company abroad.
 */
export async function probeBoards(name: string): Promise<{ provider: string; token: string; jobs: NormalizedJob[] } | null> {
  // All guesses at once: a missing board answers fast (404), so this takes about one request's time.
  const tries = tokenCandidates(name).flatMap((token) => ATS_PROVIDERS.filter((x) => x.probeable).map((p) => ({ p, token })));
  const results = await Promise.all(
    tries.map(async ({ p, token }) => {
      try {
        const jobs = await p.fetchJobs(token);
        return jobs.some((j) => j.isIsrael) ? { provider: p.id, token, jobs } : null;
      } catch {
        return null; // board does not exist on this ATS
      }
    })
  );
  return results.find(Boolean) ?? null;
}
