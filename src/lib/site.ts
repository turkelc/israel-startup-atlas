/**
 * The site's public address, from one env var (NEXT_PUBLIC_SITE_URL, set in Vercel for Production).
 * Canonical links, Open Graph URLs, the sitemap and robots.txt use it. No "@/" imports: next.config.ts imports this file.
 */
export const DEFAULT_SITE_URL = "https://www.israelstartupatlas.com";

/** The old Vercel address: still served, but its pages move permanently to the site address. */
export const LEGACY_HOST = "israel-startup-atlas.vercel.app";

export function siteUrl(value = process.env.NEXT_PUBLIC_SITE_URL): string {
  const v = (value ?? "").trim().replace(/\/+$/, "");
  return /^https:\/\/[a-z0-9.-]+$/i.test(v) ? v : DEFAULT_SITE_URL;
}

export const SITE_URL = siteUrl();

/**
 * Pages on the old Vercel address redirect (308) to the same path on the site address. Only that exact host:
 * preview deployments (other *.vercel.app hosts) and localhost are not touched. API routes are left out, so an
 * older Apps Script or bookmark that calls /api/... keeps working. Off until NEXT_PUBLIC_SITE_URL is set, so
 * nothing moves before the new domain serves the site.
 */
export function legacyRedirects(value = process.env.NEXT_PUBLIC_SITE_URL) {
  if (!value || !value.trim()) return [];
  const target = siteUrl(value);
  if (new URL(target).host === LEGACY_HOST) return [];
  return [
    {
      source: "/:path((?!api/|_next/).*)",
      has: [{ type: "host" as const, value: LEGACY_HOST }],
      destination: `${target}/:path`,
      permanent: true,
    },
  ];
}

export const SITE_DESCRIPTION =
  "Israeli startups, funding rounds, acquisitions, investors and open jobs. Every round linked to its source, updated daily.";

const OPEN_GRAPH = { title: "Israel Startup Atlas", description: SITE_DESCRIPTION, images: ["/brand/primary-logo.png"], type: "website" as const };

/**
 * A page's canonical link and Open Graph URL, relative to metadataBase (the site address). Set per page: a page
 * without it would inherit the layout's, and every page would point at the home page.
 */
export function pageMeta(path: string) {
  return { alternates: { canonical: path }, openGraph: { ...OPEN_GRAPH, url: path } };
}
