/**
 * Rules on text the Atlas already holds (headlines, summaries, the source article), no model and no search:
 * - originSentence: the sentence that states a company's Israeli origin right next to its name
 *   ("Israeli AI cyber startup Terra", "Israeli company Enlight Renewable Energy", "Monday.com, the Tel Aviv-based ...").
 * - companyIsBuyer: the headline makes the company the buyer ("Cellebrite Acquires ... Vetric"): not its own exit.
 * - nonStartupFinancing: a bond, debt or public/secondary offering is not a startup funding round.
 * - sameNameAcrossScripts: a Hebrew company name written for a Latin one (אירגיולר = Irregular), by consonant skeleton.
 */

const CITY = "tel[- ]aviv|jerusalem|haifa|herzliya|ramat[- ]gan|petah[- ]tikva|ra'?anana|netanya|rehovot|yokneam|be'?er[- ]sheva|beersheba|hod hasharon|kfar saba|caesarea|ness ziona|modiin";
/** A phrase that states where a company comes from (an office or R&D center there is not one). */
const ORIGIN = `(?:israeli(?:-founded|-based)?|israel's|israel-based|(?:${CITY})-based|founded in israel|(?:based|headquartered) in (?:israel|${CITY}))`;
/** Words that break the link between the origin phrase and the name: verbs and joining words of another clause. */
const BREAK =
  /^(acquires?|acquired|acquiring|buys?|bought|buying|sells?|sold|backs?|backed|invests?|invested|leads?|led|joins?|joined|partners?|merges?|says?|said|to|and|or|but|by|from|with|of|for|in|on|at|as|than|while|after|before|its|their|his|her|which|who|that|has|have|had|will|would)$/i;

const flat = (t: string) => t.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const WORD = "[\\p{L}\\p{N}&.'-]+";

/** Sentences of a text: split at . ! ? | and line breaks (not inside "monday.com" or "U.S."). */
export function sentences(text: string): string[] {
  return flat(text.replace(/\s\|\s|\s[-–—]\s(?=[A-Z])/g, ". "))
    .split(/(?<=[.!?])\s+(?=[A-Z"'(])|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The names a sentence may use for the company: its full name, and the short form when it is 4+ letters ("Terra"). */
export function nameForms(name: string, shortName?: string | null): string[] {
  const forms = [name.trim()];
  const s = (shortName ?? "").trim();
  if (s.length >= 4 && s.toLowerCase() !== name.trim().toLowerCase()) forms.push(s);
  return forms.filter(Boolean);
}

/** The sentence, or for a long one (a page whose sentences could not be split) the words around the match. */
function quoteAround(s: string, at: number, len: number): string {
  if (s.length <= 300) return s.replace(/\.$/, ""); // the full stop may be the one the splitter added to a headline
  const from = Math.max(0, s.lastIndexOf(" ", Math.max(0, at - 120)));
  const to = s.indexOf(" ", Math.min(s.length, at + len + 120));
  return s.slice(from, to < 0 ? s.length : to).trim();
}

/** Visible text of a page with its letter case kept (sentences are split on capitals): no scripts, styles or tags. */
export function plainText(html: string): string {
  return flat(
    html
      .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<\/(p|h[1-6]|li|div|title|br)>/gi, ". ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ").replace(/&euro;/g, "€").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;|&rsquo;|&lsquo;/g, "'")
      .replace(/\.\s*(\.\s*)+/g, ". ")
  );
}

function linked(middle: string): boolean {
  const words = middle.trim().split(/\s+/).filter(Boolean);
  return words.length <= 5 && !words.some((w) => BREAK.test(w.replace(/[(),]/g, "")));
}

/**
 * The sentence that states the company's Israeli origin next to its name, or null. The origin phrase must come right
 * before the name (up to five descriptive words between, no verb: "Israeli AI cyber startup Terra") or right after it
 * as an apposition ("Wiz, the Tel Aviv-based ...", "Enlight (an Israeli company)", "X is an Israeli startup").
 */
export function originSentence(name: string, text: string, shortName?: string | null): string | null {
  for (const s of sentences(text)) {
    for (const form of nameForms(name, shortName)) {
      const n = `(?<![\\p{L}\\p{N}])${esc(form).replace(/\s+/g, "\\s+")}(?![\\p{L}\\p{N}])`;
      const before = new RegExp(`(?<![\\p{L}])${ORIGIN}((?:\\s+${WORD}){0,5}?)\\s+${n}`, "giu");
      for (const m of s.matchAll(before)) if (linked(m[1])) return quoteAround(s, m.index!, m[0].length);
      const after = new RegExp(`${n}\\s*(?:,|\\(|\\s(?:is|was)\\b)\\s*(?:an?\\s+|the\\s+)?((?:${WORD}\\s+){0,4}?)${ORIGIN}(?![\\p{L}])`, "giu");
      for (const m of s.matchAll(after)) if (linked(m[1])) return quoteAround(s, m.index!, m[0].length);
    }
  }
  return null;
}

/**
 * True when the headline makes the company the buyer: "<company> acquires / to acquire / buys ...", parenthesised
 * tickers skipped ("Cellebrite (Nasdaq: CLBT) acquires"). "X acquired by Y" and "Y to acquire X" are not.
 */
export function companyIsBuyer(name: string, headline: string, shortName?: string | null): boolean {
  const h = flat(headline).replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ");
  return nameForms(name, shortName).some((form) => {
    const n = `(?<![\\p{L}\\p{N}])${esc(form).replace(/\s+/g, "\\s+")}(?![\\p{L}\\p{N}])`;
    const verb = "(?:to acquire|acquires|agrees to (?:acquire|buy)|is acquiring|is buying|to buy|buys|bought|completes (?:the )?acquisition of|snaps up|takes over|acquired(?!\\s+by))";
    return new RegExp(`${n}(?:\\s+${WORD}){0,3}?\\s+${verb}\\b`, "iu").test(h);
  });
}

/** Financing that is not a startup round: bonds, debt, public or secondary offerings. */
const NON_STARTUP =
  /\b(bonds?|debentures?|(?:senior|convertible|secured) notes|notes offering|secondary (?:offering|sale|share sale)|follow-on offering|(?<!initial )public offering|registered direct offering|at-the-market|rights offering|private placement|credit facility|term loan|debt financing|loan)\b/i;
const STARTUP_ROUND = /\b(pre-?seed|seed|series [a-h]\d?|funding round|venture round|growth round|equity round)\b/i;

/** The term that makes a reported raise a non-startup financing, or null (also null when a startup round is named). */
export function nonStartupFinancing(text: string): string | null {
  const m = text.match(NON_STARTUP);
  if (!m || STARTUP_ROUND.test(text)) return null;
  return m[1].toLowerCase();
}

/* ---------- Hebrew names ---------- */

export const hasHebrew = (s: string) => /[\u0590-\u05FF]/.test(s);

/** Consonant skeleton of a Hebrew name: vowel letters (א ה ו י ע) dropped, letters mapped to Latin sound classes. */
export function hebrewSkeleton(name: string): string {
  const map: Record<string, string> = {
    ב: "b", ג: "g", ד: "d", ז: "z", ח: "k", ט: "t", כ: "k", ך: "k", ל: "l", מ: "m", ם: "m", נ: "n", ן: "n",
    ס: "s", פ: "p", ף: "p", צ: "s", ץ: "s", ק: "k", ר: "r", ש: "s", ת: "t",
  };
  return collapse([...name.replace(/[\u0591-\u05C7'"׳״]/g, "")].map((ch) => map[ch] ?? "").join(""));
}

/** The same skeleton for a Latin name: vowels, h, w and y dropped; letters that Hebrew writes alike merged. */
export function latinSkeleton(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/ph/g, "p").replace(/ck/g, "k").replace(/(ch|kh)/g, "k").replace(/sh/g, "s").replace(/th/g, "t").replace(/(tz|ts)/g, "s")
    .replace(/c(?=[eiy])/g, "s").replace(/[cq]/g, "k").replace(/x/g, "ks").replace(/j/g, "g").replace(/f/g, "p").replace(/v/g, "b")
    .replace(/[aeiouhwy]/g, "");
  return collapse(s);
}

const collapse = (s: string) => s.replace(/(.)\1+/g, "$1");

/** True when a Hebrew name and a Latin name share their consonant skeleton (3+ consonants): אירגיולר = Irregular. */
export function sameNameAcrossScripts(hebrew: string, latin: string): boolean {
  const h = hebrewSkeleton(hebrew);
  return h.length >= 3 && h === latinSkeleton(latin);
}
