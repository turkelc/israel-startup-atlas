/**
 * Diagnostic: checks the Gemini key, then shows exactly what happens when we fetch a few company sites.
 * Run with:  npx tsx scripts/check-sites.ts
 */
const SITES = ["https://traceloop.com", "https://guidde.com", "https://wonderful.ai", "https://www.cyera.com", "https://oasis.security"];

async function checkGemini() {
  try {
    (process as unknown as { loadEnvFile: (p: string) => void }).loadEnvFile(".env.local");
  } catch {
    console.log("Gemini: .env.local not found");
    return;
  }
  const key = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  if (!key) return console.log("Gemini: GEMINI_API_KEY is empty");
  const call = async (body: object) => {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) return `HTTP ${res.status}: ${text.slice(0, 300)}`;
    return "OK: " + (JSON.parse(text)?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text).join("") ?? "").slice(0, 120);
  };
  console.log(`Gemini (${model}) plain:  ` + (await call({ contents: [{ parts: [{ text: "Reply with the single word: pong" }] }] })));
  console.log(
    `Gemini (${model}) search: ` +
      (await call({
        contents: [{ parts: [{ text: 'What is the official website domain of the Israeli startup "Traceloop"? Answer with the domain only.' }] }],
        tools: [{ google_search: {} }],
      }))
  );
}

(async () => {
  await checkGemini();
  for (const url of SITES) {
    const t = Date.now();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const res = await fetch(url, {
        signal: controller.signal,
        redirect: "follow",
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml",
        },
      });
      clearTimeout(timer);
      const html = await res.text();
      const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim().slice(0, 70);
      console.log(`${url} -> HTTP ${res.status} in ${Date.now() - t}ms, final ${res.url}, ${html.length} bytes, title: ${title ?? "(none)"}`);
    } catch (e) {
      const err = e as Error & { cause?: { code?: string; message?: string } };
      console.log(`${url} -> FAILED in ${Date.now() - t}ms: ${err.name} ${err.message} ${err.cause?.code ?? ""} ${err.cause?.message ?? ""}`);
    }
  }
})();
