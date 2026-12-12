/**
 * Small Gemini client shared by the pipeline.
 * The model is configurable (GEMINI_MODEL) so it can move to newer Flash models without code changes.
 */
const MODEL = () => process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

export function hasGemini() {
  return Boolean(process.env.GEMINI_API_KEY);
}

export class GeminiQuotaError extends Error {}

// Search grounding has no free quota on some keys; after a 429 we stop trying it for a while.
let searchBlockedUntil = 0;
export const searchAvailable = () => Date.now() > searchBlockedUntil;

async function call(body: unknown): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL()}:generateContent?key=${encodeURIComponent(key)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  // 429 = rate limit or no quota for this feature; 402 = prepaid credits used up. Either way: back off.
  if (res.status === 429 || res.status === 402) throw new GeminiQuotaError(`Gemini quota (${res.status}): ${(await res.text()).slice(0, 200)}`);
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = await res.json();
  const parts = json?.candidates?.[0]?.content?.parts ?? [];
  return parts.map((p: { text?: string }) => p.text ?? "").join("");
}

/** Structured output: the response is guaranteed to match `schema`. */
export async function geminiJson<T>(prompt: string, schema: object): Promise<T> {
  const text = await call({
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: schema },
  });
  return JSON.parse(text) as T;
}

/**
 * Grounded with Google Search, for facts that need the live web (a company's website,
 * public job boards). Search grounding cannot be combined with a response schema,
 * so the prompt asks for JSON and we parse the first JSON value in the answer.
 * Anything returned here is a lead to verify, never a fact to store directly.
 */
export async function geminiSearchJson<T>(prompt: string): Promise<T | null> {
  if (!searchAvailable()) throw new GeminiQuotaError("search grounding unavailable");
  const text = await call({
    contents: [{ role: "user", parts: [{ text: prompt + "\n\nAnswer with JSON only, no prose." }] }],
    tools: [{ google_search: {} }],
    generationConfig: { temperature: 0 },
  }).catch((e) => {
    if (e instanceof GeminiQuotaError) searchBlockedUntil = Date.now() + 6 * 3600 * 1000;
    throw e;
  });
  const m = text.match(/[[{][\s\S]*[\]}]/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]) as T;
  } catch {
    return null;
  }
}
