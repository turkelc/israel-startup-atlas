/**
 * Trusted Israeli news outlets. A new company first reported by one of them is created visible, with the outlet and
 * the link in israel_evidence (they cover Israeli companies without always saying "Israeli"). Companies first
 * reported elsewhere without a stated Israeli link are created hidden and searched (origin-verify.ts).
 * Not for an acquired company: it is often the foreign target of an Israeli buyer (news-extract.ts).
 * An outlet is recognised by the article's host, or, for a Google News link, by the publisher name Google gives.
 */
const OUTLETS: { name: string; hosts: string[]; source: RegExp }[] = [
  { name: "CTech", hosts: ["calcalistech.com"], source: /^(ctech|ctech by calcalist|calcalistech)\b/i },
  { name: "Calcalist", hosts: ["calcalist.co.il"], source: /^calcalist\b/i },
  { name: "Globes", hosts: ["globes.co.il"], source: /^globes\b/i },
  { name: "Geektime", hosts: ["geektime.com", "geektime.co.il"], source: /^geektime\b/i },
  { name: "The Times of Israel", hosts: ["timesofisrael.com"], source: /^(the )?times of israel\b/i },
  { name: "Haaretz", hosts: ["haaretz.com", "haaretz.co.il"], source: /^haaretz\b/i },
  { name: "Ynet", hosts: ["ynetnews.com", "ynet.co.il"], source: /^ynet(news)?\b/i },
];

export const TRUSTED_OUTLET_NAMES = OUTLETS.map((o) => o.name);

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** A link through an aggregator (Google News), not the publisher's own page. */
export function isAggregatorLink(url: string | null | undefined): boolean {
  return /^(news\.google\.com|vertexaisearch\.cloud\.google\.com)$/.test(hostOf(url ?? ""));
}

/** The trusted outlet that published this article, or null. */
export function trustedIsraeliOutlet(url: string | null | undefined, sourceName?: string | null): string | null {
  const host = hostOf(url ?? "");
  const byHost = OUTLETS.find((o) => o.hosts.some((h) => host === h || host.endsWith("." + h)));
  if (byHost) return byHost.name;
  // The publisher name counts only for an aggregator link: a foreign site's page never becomes trusted by its name.
  if (!isAggregatorLink(url)) return null;
  const name = (sourceName ?? "").trim();
  return OUTLETS.find((o) => o.source.test(name))?.name ?? null;
}

/** israel_evidence for a company first reported by a trusted outlet. */
export const outletEvidence = (outlet: string, url: string) => `Reported by ${outlet}: ${url}`;
export const OUTLET_EVIDENCE_PREFIX = "Reported by ";
