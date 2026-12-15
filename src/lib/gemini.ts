/**
 * Small Gemini client shared by the pipeline.
 * The model is configurable (GEMINI_MODEL) so it can move to newer Flash models without code changes.
 *
 * Every call goes through the spending guard (gemini-budget.ts): limits are checked before the call, tokens and
 * search queries are counted after it, and every failure is logged with its HTTP status and a short summary (never
 * the key). Every call has a timeout, so a silent API never blocks a run.
 */
import { GeminiBudgetSkip, recordError, recordUsage, reserve, type GroundedStep } from "./gemini-budget";

export { GeminiBudgetSkip } from "./gemini-budget";

const MODEL = () => process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
export const MODEL_TIMEOUT_MS = 45_000;
export const SEARCH_TIMEOUT_MS = 60_000;

export function hasGemini() {
  return Boolean(process.env.GEMINI_API_KEY);
}

/**
 * Stop calling for now: HTTP 429 (rate limit or quota), HTTP 402 (prepaid credits used up), or a budget limit
 * (GeminiBudgetSkip is a subclass). status: "429", "402" or "budget".
 */
export class GeminiQuotaError extends Error {
  constructor(message: string, public status = "429") {
    super(message);
  }
}

// After a 429 on a grounded call we stop trying grounding for a while.
let searchBlockedUntil = 0;
export const searchAvailable = () => Date.now() > searchBlockedUntil;

type CallOpts = { step: string; grounded?: GroundedStep; essential?: boolean; timeoutMs?: number };

async function call(body: unknown, o: CallOpts): Promise<{ text: string; json: Record<string, unknown> }> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");
  try {
    await reserve({ grounded: o.grounded, essential: o.essential });
  } catch (e) {
    if (e instanceof GeminiBudgetSkip) throw new GeminiQuotaError(e.message, "budget");
    throw e;
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL()}:generateContent`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(o.timeoutMs ?? (o.grounded ? SEARCH_TIMEOUT_MS : MODEL_TIMEOUT_MS)),
    });
  } catch (e) {
    const timedOut = (e as Error)?.name === "TimeoutError" || (e as Error)?.name === "AbortError";
    await recordError(timedOut ? "timeout" : "network", timedOut ? "no answer before the timeout" : String((e as Error)?.message ?? e), o.step);
    throw new Error(`Gemini ${timedOut ? "timeout" : "network error"}`);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    await recordError(String(res.status), text, o.step);
    // 429 = rate limit or no quota for this feature; 402 = prepaid credits used up. Either way: stop for now.
    if (res.status === 429 || res.status === 402) throw new GeminiQuotaError(`Gemini HTTP ${res.status}`, String(res.status));
    throw new Error(`Gemini HTTP ${res.status}`);
  }
  const json = (await res.json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const u = json?.usageMetadata ?? {};
  const queries = (json?.candidates ?? []).reduce(
    (n: number, c: { groundingMetadata?: { webSearchQueries?: unknown[] } }) => n + (c?.groundingMetadata?.webSearchQueries?.length ?? 0), 0);
  await recordUsage({
    in_tokens: Number(u.promptTokenCount) || 0,
    out_tokens: (Number(u.candidatesTokenCount) || 0) + (Number(u.thoughtsTokenCount) || 0),
    // A grounded answer that reports no query is still counted as one (it may have been billed).
    queries: o.grounded ? Math.max(1, queries) : queries,
  }).catch(() => {});
  const parts = json?.candidates?.[0]?.content?.parts ?? [];
  return { text: parts.map((p: { text?: string }) => p.text ?? "").join(""), json };
}

/**
 * Structured output: the response is guaranteed to match `schema`.
 * opts.step names the caller in the logs; opts.essential (news extraction only) may use the whole monthly budget.
 */
export async function geminiJson<T>(prompt: string, schema: object, opts: { step: string; essential?: boolean } = { step: "model" }): Promise<T> {
  const { text } = await call(
    {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: schema },
    },
    opts
  );
  return JSON.parse(text) as T;
}

/**
 * Grounded with Google Search, for facts that need the live web (a company's website,
 * public job boards). Search grounding cannot be combined with a response schema,
 * so the prompt asks for JSON and we parse the first JSON value in the answer.
 * Anything returned here is a lead to verify, never a fact to store directly.
 * step: the daily grounding cap that applies (gemini-budget.ts); a reached cap throws GeminiQuotaError("budget").
 */
export async function geminiSearchJson<T>(prompt: string, step: GroundedStep): Promise<T | null> {
  if (!searchAvailable()) throw new GeminiQuotaError("search grounding paused after a quota error", "429");
  const { text } = await call(
    {
      contents: [{ role: "user", parts: [{ text: prompt + "\n\nAnswer with JSON only, no prose." }] }],
      tools: [{ google_search: {} }],
      generationConfig: { temperature: 0 },
    },
    { step, grounded: step }
  ).catch((e) => {
    if (e instanceof GeminiQuotaError && e.status !== "budget") searchBlockedUntil = Date.now() + 6 * 3600 * 1000;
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
