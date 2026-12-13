/**
 * Company logos. The logo URL is stored on the company row (companies.logo_url),
 * taken from the company's own site: apple-touch-icon first (usually a clean square
 * logo), then the largest declared icon. Google's favicon service is the fallback.
 */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { companies } from "@/db/schema";

export const faviconUrl = (domain: string) =>
  `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;

export async function fetchHtml(url: string, timeoutMs = 6000): Promise<{ html: string; finalUrl: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      cache: "no-store",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
      },
    });
    if (!res.ok) return null;
    return { html: (await res.text()).slice(0, 400_000), finalUrl: res.url || url };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Pick the best logo declared in a page's <head>. */
export function logoFromHtml(html: string, baseUrl: string): string | null {
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
  const attr = (tag: string, name: string) => tag.match(new RegExp(`${name}\\s*=\\s*["']([^"']+)["']`, "i"))?.[1];
  const cands: { href: string; score: number }[] = [];
  for (const tag of links) {
    const rel = (attr(tag, "rel") || "").toLowerCase();
    const href = attr(tag, "href");
    if (!href || !/icon/.test(rel)) continue;
    const size = Number((attr(tag, "sizes") || "").split("x")[0]) || 0;
    let score = size;
    if (rel.includes("apple-touch-icon")) score += 1000;
    if (/\.svg(\?|$)/i.test(href)) score += 500;
    if (/\.ico(\?|$)/i.test(href)) score -= 200;
    cands.push({ href, score });
  }
  cands.sort((a, b) => b.score - a.score);
  for (const c of cands) {
    try {
      return new URL(c.href, baseUrl).toString();
    } catch {
      // bad href
    }
  }
  return null;
}

/** Does this URL serve a real image (not an HTML error page or an empty file)? */
async function isImage(url: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(url, { signal: controller.signal, redirect: "follow", cache: "no-store", headers: { "User-Agent": "Mozilla/5.0 (IL-Tech-Finder)" } });
    if (!res.ok) return false;
    const type = res.headers.get("content-type") || "";
    const body = await res.arrayBuffer();
    return /image|icon|svg|octet-stream/.test(type) && body.byteLength > 200;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The company's own logo, or "" when the site has none. No generic fallback is stored:
 * Google's favicon service returns a grey globe for unknown sites, which looked like a logo.
 */
export async function findLogo(website: string, html?: string): Promise<string> {
  const page = html ? { html, finalUrl: website } : await fetchHtml(website);
  const declared = page ? logoFromHtml(page.html, page.finalUrl) : null;
  if (declared && (await isImage(declared))) return declared;
  try {
    const ico = new URL("/favicon.ico", page?.finalUrl || website).toString();
    if (await isImage(ico)) return ico;
  } catch {
    // bad URL
  }
  return "";
}

/** Earlier versions stored Google's favicon service as a fallback: recheck those. */
export const isFallbackLogo = (url: string | null) => Boolean(url && url.startsWith("https://www.google.com/s2/favicons"));

/** Store logos for companies that have a website but no logo yet (or only the old generic fallback). */
export async function backfillLogos(limit = 60) {
  const rows = (await db.select().from(companies))
    // An unverified website may belong to someone else (e.g. the acquirer): no logo from it.
    .filter((c) => c.domain && c.websiteStatus !== "unverified" && (c.logoUrl === null || isFallbackLogo(c.logoUrl)))
    .slice(0, limit);
  for (let i = 0; i < rows.length; i += 4) {
    await Promise.all(
      rows.slice(i, i + 4).map(async (c) => {
        const logo = await findLogo(c.website || `https://${c.domain}`);
        await db.update(companies).set({ logoUrl: logo }).where(eq(companies.id, c.id));
      })
    );
  }
  return rows.length;
}
