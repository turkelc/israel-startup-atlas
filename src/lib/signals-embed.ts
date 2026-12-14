// URL of the public "Customize the scoring" web app (Google Apps Script, sheets/webapp), embedded on /signals.
// Set SIGNALS_SCORING_URL in Vercel to the deployment's /exec URL. Anything else is ignored, so a typo can't
// embed an arbitrary page.
const EXEC_URL = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;

export function scoringEmbedUrl(value: string | undefined = process.env.SIGNALS_SCORING_URL): string | null {
  const url = (value ?? "").trim();
  return EXEC_URL.test(url) ? url : null;
}
