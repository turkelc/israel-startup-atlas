// The latest Growth Signals weekly report (a Google Slides deck), linked on /signals. Read server-side from the
// scoring web app's read-only ?view=report JSON and cached for about an hour. Only a Google Slides share link
// passes; anything else (no report yet, an error, an unexpected value) hides the link.
import { scoringEmbedUrl } from "./signals-embed";

export type LatestReport = { url: string; date: string; batchId: string };

const DECK_URL = /^https:\/\/docs\.google\.com\/presentation\/d\/[A-Za-z0-9_-]{20,100}\/edit\?usp=sharing$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const BATCH = /^[A-Za-z0-9_.-]{1,60}$/;

export function parseLatestReport(json: unknown): LatestReport | null {
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  if (j.ok !== true || typeof j.url !== "string" || typeof j.date !== "string" || typeof j.batch_id !== "string") return null;
  if (!DECK_URL.test(j.url) || !DATE.test(j.date) || !BATCH.test(j.batch_id)) return null;
  return { url: j.url, date: j.date, batchId: j.batch_id };
}

export async function getLatestReport(execUrl: string | null = scoringEmbedUrl()): Promise<LatestReport | null> {
  if (!execUrl) return null;
  try {
    const res = await fetch(`${execUrl}?view=report`, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    return parseLatestReport(await res.json());
  } catch {
    return null;
  }
}
