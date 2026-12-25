import * as cheerio from "cheerio";
import { db } from "@/db";
import { investors } from "@/db/schema";
import { ensureSeeded } from "@/db/seed";
import { parseUsdFromText } from "./format";

export interface ExtractedDeal {
  kind: "funding" | "acquisition";
  companyName: string;
  companyWebsite?: string;
  sector: string;
  hqCity: string;
  tagline?: string;
  roundType: string;
  announcedDate: string;
  amountUsd: number | null;
  postMoneyValuationUsd: number | null;
  leadInvestors: string[];
  otherInvestors: string[];
  acquirerName?: string;
  summary: string;
  sourceUrl?: string;
  extractionMode: "gemini" | "openai" | "heuristic";
}

/** The longest articleBody in the page's JSON-LD blocks (an object, an array, or an @graph), or "". */
export function articleBodyFromJsonLd(blocks: string[]): string {
  let best = "";
  const visit = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(visit);
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (typeof o.articleBody === "string" && o.articleBody.length > best.length) best = o.articleBody;
    if (o["@graph"]) visit(o["@graph"]);
  };
  for (const b of blocks) {
    try {
      visit(JSON.parse(b));
    } catch {
      // a broken block
    }
  }
  return best.replace(/\s+/g, " ").trim();
}

export async function fetchArticleText(url: string): Promise<{
  title: string;
  text: string;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
      },
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch URL: HTTP ${res.status}`);
    }
    const html = await res.text();
    const $ = cheerio.load(html);
    const structured = articleBodyFromJsonLd($('script[type="application/ld+json"]').map((_, el) => $(el).text()).get());
    $("script, style, nav, footer, header, aside, noscript").remove();
    const title = ($("title").text() || $("h1").first().text() || "").trim();
    const paragraphs = $("article p, main p, p")
      .map((_, el) => $(el).text().trim())
      .get()
      .filter((t) => t.length > 25);
    // Pages that render the story with scripts (CTech) carry it only in their JSON-LD articleBody.
    const fromParagraphs = paragraphs.join("\n\n");
    const body = (fromParagraphs.length >= 300 || structured.length <= fromParagraphs.length ? fromParagraphs : structured).slice(0, 9000);
    return {
      title,
      text: [title, body].filter(Boolean).join("\n\n"),
    };
  } finally {
    clearTimeout(timer);
  }
}

const EXTRACTION_SYSTEM_PROMPT = `You are a financial & venture capital data extractor for an Israeli startup intelligence database (like Crunchbase / Startup Nation Central Finder).
Extract structured JSON from the provided article or press release.
Return ONLY valid JSON matching this exact shape:
{
  "kind": "funding" | "acquisition",
  "companyName": "string",
  "companyWebsite": "https://... or empty string",
  "sector": "one of: Cybersecurity | AI & ML | Cloud & Infra | FinTech | Defense & Autonomy | HealthTech & Bio | Web3 & Crypto | Quantum & DeepTech | SaaS & Productivity | AdTech & MarTech",
  "hqCity": "Tel Aviv | Herzliya | Haifa | Ra'anana | Jerusalem | Netanya | Petah Tikva | Other",
  "tagline": "concise 1-sentence description of what the startup does",
  "roundType": "Seed | Pre-Seed | Series A | Series B | Series C | Series D | Series E | Series F | Series G | Growth | Strategic | Acquisition",
  "announcedDate": "YYYY-MM-DD or YYYY-MM",
  "amountUsd": number or null (integer USD, e.g. 50000000 for $50M; for acquisitions, the deal price in USD if disclosed),
  "postMoneyValuationUsd": number or null (integer USD if disclosed),
  "leadInvestors": ["array of lead investor names"],
  "otherInvestors": ["array of participating investor names"],
  "acquirerName": "string if kind is acquisition else empty string",
  "summary": "1-2 sentence factual summary of the deal"
}`;

async function extractWithGemini(
  text: string,
  apiKey: string
): Promise<Partial<ExtractedDeal>> {
  // The Atlas key goes through the shared client: counted, capped, low thinking.
  if (apiKey === process.env.GEMINI_API_KEY) {
    const { geminiJson } = await import("./gemini");
    return geminiJson<Partial<ExtractedDeal>>(`${EXTRACTION_SYSTEM_PROMPT}\n\nARTICLE TEXT:\n${text.slice(0, 12000)}`, null, { step: "extract_deal" });
  }
  // A key typed into the local admin page: its owner's account, not the Atlas counter. The key goes in a header,
  // never in the URL (URLs end up in logs).
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"}:generateContent`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `${EXTRACTION_SYSTEM_PROMPT}\n\nARTICLE TEXT:\n${text.slice(0, 12000)}`,
            },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.1,
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Gemini API HTTP ${res.status}`);
  }
  const json = await res.json();
  const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) throw new Error("Empty Gemini response");
  return JSON.parse(rawText);
}

async function extractWithOpenAI(
  text: string,
  apiKey: string
): Promise<Partial<ExtractedDeal>> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      response_format: { type: "json_object" },
      temperature: 0.1,
      messages: [
        { role: "system", content: EXTRACTION_SYSTEM_PROMPT },
        { role: "user", content: text.slice(0, 12000) },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`OpenAI API HTTP ${res.status}`);
  }
  const json = await res.json();
  const rawText = json?.choices?.[0]?.message?.content;
  if (!rawText) throw new Error("Empty OpenAI response");
  return JSON.parse(rawText);
}

async function extractHeuristic(text: string): Promise<ExtractedDeal> {
  await ensureSeeded();
  const knownInvestors = await db.select().from(investors);
  const lower = text.toLowerCase();

  const isAcquisition = /\b(acquir|bought|acquisition|merger|to buy)\b/i.test(text);

  // Detect company name from common headline patterns
  let companyName = "Unknown Startup";
  const raisedMatch =
    text.match(
      /(?:startup|company|platform|firm|maker|developer)\s+([A-Z][A-Za-z0-9.:&-]{1,35}(?:\s[A-Z][A-Za-z0-9.&-]{1,20})?)\s+(?:raises|raised|secures|closes|lands|announces)\b/
    ) ||
    text.match(
      /\b([A-Z][A-Za-z0-9.:&-]{1,35}(?:\s[A-Z][A-Za-z0-9.&-]{1,20})?)\s+(?:raises|raised|secures|closes|lands|announces)\b/
    );
  const acquiredMatch = text.match(
    /\b([A-Z][A-Za-z0-9.:&-]{1,35})\s+(?:to acquire|acquires|acquired|buys)\s+([A-Z][A-Za-z0-9.:&-]{1,35})/
  );
  if (isAcquisition && acquiredMatch) {
    companyName = acquiredMatch[2];
  } else if (raisedMatch) {
    companyName = raisedMatch[1];
  }

  // Round type
  const roundMatch = text.match(
    /\b(Pre-Seed|Seed|Series\s+[A-G]|Growth|Strategic)\b/i
  );
  const roundType = isAcquisition
    ? "Acquisition"
    : roundMatch
    ? roundMatch[1].replace(/\s+/g, " ")
    : "Growth";

  // Valuation
  const valMatch =
    text.match(
      /(?:valuation\s+of|valued\s+at|post-money\s+valuation\s+of)\s+(\$\s?\d+(?:\.\d+)?\s*(?:billion|bn|b|million|mn|m))/i
    ) ||
    text.match(
      /(?:at\s+(?:a\s+)?)(\$\s?\d+(?:\.\d+)?\s*(?:billion|bn|b|million|mn|m))\s+valuation/i
    );
  const postMoneyValuationUsd = valMatch ? parseUsdFromText(valMatch[1]) : null;

  // Amount
  const amountMatch = text.match(
    /(?:raises|raised|secures|closes|for|deal\s+worth|acquisition\s+of)\s+(\$\s?\d+(?:\.\d+)?\s*(?:billion|bn|b|million|mn|m))/i
  );
  const amountUsd = amountMatch
    ? parseUsdFromText(amountMatch[1])
    : parseUsdFromText(text);

  // Sector guess
  let sector = "AI & ML";
  if (/cyber|security|cloud|dspm|cnapp|sase|soc|threat/i.test(text)) {
    sector = "Cybersecurity";
  } else if (/fintech|payment|bank|lending|credit|insur/i.test(text)) {
    sector = "FinTech";
  } else if (/health|medical|bio|radiology|clinical|pharma/i.test(text)) {
    sector = "HealthTech & Bio";
  } else if (/quantum|semiconductor|chip|silicon|hardware/i.test(text)) {
    sector = "Quantum & DeepTech";
  } else if (/crypto|blockchain|web3|zk|rollup/i.test(text)) {
    sector = "Web3 & Crypto";
  } else if (/cloud|infra|storage|network|gpu|kubernetes/i.test(text)) {
    sector = "Cloud & Infra";
  }

  // City guess
  let hqCity = "Tel Aviv";
  for (const city of ["Herzliya", "Haifa", "Ra'anana", "Jerusalem", "Netanya", "Petah Tikva"]) {
    if (lower.includes(city.toLowerCase())) {
      hqCity = city;
      break;
    }
  }

  // Match known investors mentioned in text
  const matchedInvs = knownInvestors
    .filter((inv) => lower.includes(inv.name.toLowerCase().replace(" (a16z)", "")))
    .map((inv) => inv.name);

  return {
    kind: isAcquisition ? "acquisition" : "funding",
    companyName,
    sector,
    hqCity,
    roundType,
    announcedDate: new Date().toISOString().slice(0, 7),
    amountUsd,
    postMoneyValuationUsd,
    leadInvestors: matchedInvs.slice(0, 1),
    otherInvestors: matchedInvs.slice(1),
    acquirerName: isAcquisition && acquiredMatch ? acquiredMatch[1] : undefined,
    summary: text.split(/\n+/)[0]?.slice(0, 240) || "Extracted deal summary.",
    extractionMode: "heuristic",
  };
}

export async function extractDealFromInput(input: {
  url?: string;
  text?: string;
  apiKey?: string;
  provider?: "auto" | "gemini" | "openai";
}): Promise<ExtractedDeal> {
  let content = (input.text ?? "").trim();
  if (input.url && input.url.trim()) {
    const fetched = await fetchArticleText(input.url.trim());
    content = content ? `${fetched.text}\n\n${content}` : fetched.text;
  }

  if (!content || content.length < 20) {
    throw new Error("Provide either a valid article URL or deal text to extract.");
  }

  const geminiKey =
    (input.provider !== "openai" ? input.apiKey : undefined) ||
    process.env.GEMINI_API_KEY;
  const openaiKey =
    (input.provider !== "gemini" ? input.apiKey : undefined) ||
    process.env.OPENAI_API_KEY;

  let partial: Partial<ExtractedDeal> | null = null;
  let mode: "gemini" | "openai" | "heuristic" = "heuristic";

  if (input.provider === "openai" && openaiKey) {
    partial = await extractWithOpenAI(content, openaiKey);
    mode = "openai";
  } else if (geminiKey && input.provider !== "openai") {
    try {
      partial = await extractWithGemini(content, geminiKey);
      mode = "gemini";
    } catch {
      if (openaiKey) {
        partial = await extractWithOpenAI(content, openaiKey);
        mode = "openai";
      }
    }
  } else if (openaiKey) {
    partial = await extractWithOpenAI(content, openaiKey);
    mode = "openai";
  }

  if (!partial) {
    const fallback = await extractHeuristic(content);
    return {
      ...fallback,
      sourceUrl: input.url?.trim() || undefined,
    };
  }

  return {
    kind: partial.kind === "acquisition" ? "acquisition" : "funding",
    companyName: partial.companyName || "Unknown Startup",
    companyWebsite: partial.companyWebsite || undefined,
    sector: partial.sector || "AI & ML",
    hqCity: partial.hqCity || "Tel Aviv",
    tagline: partial.tagline || undefined,
    roundType: partial.roundType || "Series A",
    announcedDate: partial.announcedDate || new Date().toISOString().slice(0, 7),
    amountUsd: typeof partial.amountUsd === "number" ? partial.amountUsd : null,
    postMoneyValuationUsd:
      typeof partial.postMoneyValuationUsd === "number"
        ? partial.postMoneyValuationUsd
        : null,
    leadInvestors: Array.isArray(partial.leadInvestors) ? partial.leadInvestors : [],
    otherInvestors: Array.isArray(partial.otherInvestors) ? partial.otherInvestors : [],
    acquirerName: partial.acquirerName || undefined,
    summary: partial.summary || "",
    sourceUrl: input.url?.trim() || undefined,
    extractionMode: mode,
  };
}
