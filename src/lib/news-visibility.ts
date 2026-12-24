/**
 * Which headlines the "Live News & Deal Signals" list shows, and the tech verdict that decides it.
 *
 * The extraction call (news-extract.ts) answers, for every headline it sees, whether it is about tech, startups,
 * venture capital or the Israeli tech economy (is_tech, with a short reason). No extra model call: the verdict comes
 * back with the deal and event fields of the same call.
 *   - A headline the model calls non-tech is hidden (hidden_reason), never deleted. A deal is never hidden.
 *   - A headline with no company and no deal link shows only when the model said is_tech = true. Headlines that never
 *     reached the model (no deal or event words, no spare slot in a call) have no verdict and stay out of the list.
 *   - A company link counts only when the company's name is in the headline as a whole word: "Al-Monitor" does not
 *     name the company "Onit", "support" does not name "Port".
 */
import { companyIsBuyer } from "./origin-text";

/**
 * The one switch for showing news headlines anywhere on the site (overview box, company pages, their JSON APIs).
 * Off for the public launch (19 Dec 2026): ingestion, the extraction call and the is_tech verdict keep running.
 */
export const SHOW_NEWS = false;

/** Labels the extraction gives a headline that reports a deal or a verified company event. */
export const LINKED_SIGNAL_TYPES = ["Funding", "Acquisition", "IPO", "Company event"] as const;

export type NewsRow = {
  signalType: string;
  matchedCompanyId: number | null;
  extractedAt: string | null;
  isTech: number | null;
  hiddenReason: string | null;
};

/** A deal or company event the extraction found (the keyword label of a headline still waiting does not count). */
export function hasDealLink(s: Pick<NewsRow, "signalType" | "extractedAt">): boolean {
  return Boolean(s.extractedAt) && (LINKED_SIGNAL_TYPES as readonly string[]).includes(s.signalType);
}

/** Shown in the news list: not hidden, and linked to a company or a deal, or judged tech news by the model. */
export function showInNewsList(s: NewsRow): boolean {
  if (s.hiddenReason) return false;
  return hasDealLink(s) || s.matchedCompanyId !== null || s.isTech === 1;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The company's name written in the text as a whole word (case ignored): not inside a longer word. Letters, digits
 * and Hebrew letters count as word characters; a name's own dots and spaces must match as written ("monday.com").
 */
export function mentionsCompanyName(text: string, name: string): boolean {
  const n = name.trim();
  if (!n) return false;
  const pattern = escapeRe(n).replace(/\s+/g, "\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, "iu").test(text);
}

/**
 * The company a headline is about when it names several: visible companies first, then ones hidden for review, then
 * other hidden ones (e.g. "Palo Alto Networks", hidden as not Israeli); among those, one the headline does not make the
 * buyer ("Palo Alto Networks acquires Terra Security" is Terra's news); then the longest name. Before 24 Dec 2026 the
 * first company in table order won, so Terra's news went to Palo Alto Networks.
 */
export function bestNewsMatch<C extends { name: string; hiddenReason: string | null }>(text: string, all: C[], headline = text): C | undefined {
  const rank = (c: C) => (!c.hiddenReason ? 0 : /^pending review:/i.test(c.hiddenReason) ? 1 : 2);
  return all
    .filter((c) => mentionsCompanyName(text, c.name))
    .sort((a, b) => rank(a) - rank(b) || Number(companyIsBuyer(a.name, headline)) - Number(companyIsBuyer(b.name, headline)) || b.name.length - a.name.length)[0];
}

export const NOT_TECH = "Not tech news";

/**
 * What the extraction's answer for one headline stores: the verdict (1, 0 or null when the model returned nothing
 * for it), the reason, and a hidden reason for a non-tech headline that is neither a deal nor a company event.
 */
export function techVerdict(
  out: { is_tech?: boolean | null; tech_reason?: string | null } | undefined,
  linked: { deal: boolean; event: boolean }
): { isTech: number | null; techReason: string | null; hiddenReason: string | null } {
  if (!out || typeof out.is_tech !== "boolean") return { isTech: null, techReason: null, hiddenReason: null };
  const reason = (out.tech_reason ?? "").replace(/\s+/g, " ").trim().slice(0, 160) || null;
  const hide = !out.is_tech && !linked.deal && !linked.event;
  return {
    isTech: out.is_tech ? 1 : 0,
    techReason: reason,
    hiddenReason: hide ? `${NOT_TECH}${reason ? `: ${reason}` : ""}` : null,
  };
}

/**
 * Headlines closed without a model call fill the empty places of the calls the run makes anyway (the last call of
 * a run is rarely full), newest first, so they get a tech verdict at no extra call. No call, no filling.
 */
export function fillSpareSlots<T>(candidates: T[], closed: T[], batch: number): { candidates: T[]; closed: T[] } {
  if (candidates.length === 0) return { candidates, closed };
  const spare = Math.ceil(candidates.length / batch) * batch - candidates.length;
  return { candidates: [...candidates, ...closed.slice(0, spare)], closed: closed.slice(spare) };
}
