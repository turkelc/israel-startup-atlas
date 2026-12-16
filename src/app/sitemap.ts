import type { MetadataRoute } from "next";
import { isNull } from "drizzle-orm";
import { db } from "@/db";
import { companies, investors } from "@/db/schema";
import { SITE_URL } from "@/lib/site";

// Built per request like the pages, so a build (or a preview without the database) never reads the data.
export const dynamic = "force-dynamic";

const STATIC_PATHS = ["/", "/companies", "/rounds", "/investors", "/jobs", "/signals", "/about"];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages = STATIC_PATHS.map((p) => ({ url: `${SITE_URL}${p === "/" ? "" : p}` }));
  try {
    const visible = await db.select({ slug: companies.slug }).from(companies).where(isNull(companies.hiddenReason));
    const funds = await db.select({ slug: investors.slug }).from(investors);
    return [
      ...pages,
      ...visible.map((c) => ({ url: `${SITE_URL}/companies/${encodeURIComponent(c.slug)}` })),
      ...funds.map((i) => ({ url: `${SITE_URL}/investors/${encodeURIComponent(i.slug)}` })),
    ];
  } catch {
    return pages; // the main pages, rather than an error page
  }
}
