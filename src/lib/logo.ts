/**
 * Company logos. The logo URL is stored on the company row (companies.logo_url),
 * taken from the company's own site: apple-touch-icon first (usually a clean square
 * logo), then the largest declared icon. Google's favicon service is the fallback.
 */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { companies } from "@/db/schema";
import { isParkingHost, parkedReason } from "./parked-domain";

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

const WHITE = /^(#fff|#ffffff|#fffffff?f|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\)|rgba\(\s*255\s*,\s*255\s*,\s*255\s*,[^)]*\))$/i;

/**
 * An SVG drawn only in white (QuamCore's icon is white on a transparent background, made for a dark tab): on the
 * white logo tile it shows nothing. True when every fill and stroke it sets is white or none and it sets at least
 * one white; an SVG with no colours (black by default), any other colour, a gradient or an embedded image is fine.
 */
export function svgInvisibleOnWhite(svg: string): boolean {
  if (!/<svg\b/i.test(svg)) return false;
  if (/<(image|linearGradient|radialGradient|pattern)\b/i.test(svg)) return false;
  const colors = [...svg.matchAll(/\b(?:fill|stroke|stop-color|color)\s*[:=]\s*["']?\s*([^"';>]+?)\s*(?:["';>]|$)/gi)].map((m) => m[1].trim().toLowerCase());
  const painted = colors.filter((c) => c !== "none" && c !== "transparent" && c !== "currentcolor" && c !== "inherit");
  if (painted.length === 0 || !painted.every((c) => WHITE.test(c))) return false;
  // Elements that draw with the default black fill: a shape without a fill of its own, inside no white-filled group.
  return !/<(path|polygon|rect|circle|ellipse|text)\b(?![^>]*\bfill\s*[:=])(?![^>]*style\s*=\s*["'][^"']*fill)[^>]*>/i.test(svg) || /<(svg|g)\b[^>]*\bfill\s*[:=]\s*["']?\s*(#fff|#ffffff|white)/i.test(svg);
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
    if (!(/image|icon|svg|octet-stream/.test(type) && body.byteLength > 200)) return false;
    // A white-only SVG is invisible on the white tile: not a logo (the next candidate, or the initials, instead).
    const head = Buffer.from(body.slice(0, 200_000)).toString("utf8");
    return !svgInvisibleOnWhite(head);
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
  // A parked or for-sale domain shows the marketplace's logo, not the company's.
  if (page && parkedReason(page.finalUrl, page.html)) return "";
  const declared = page ? logoFromHtml(page.html, page.finalUrl) : null;
  if (declared && !isParkingHost(declared) && (await isImage(declared))) return declared;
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
