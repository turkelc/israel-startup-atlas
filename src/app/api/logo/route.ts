import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { companies } from "@/db/schema";
import { isFallbackLogo } from "@/lib/logo";

// /api/logo?d=<domain> -> redirects to the stored logo URL (or the favicon fallback).
export async function GET(req: NextRequest) {
  const domain = (req.nextUrl.searchParams.get("d") || "").toLowerCase();
  if (!domain) return new NextResponse(null, { status: 404 });
  const [c] = await db.select({ logoUrl: companies.logoUrl }).from(companies).where(eq(companies.domain, domain)).limit(1);
  // No stored logo (or the site has none): 404, and the component shows the company's initials.
  if (!c?.logoUrl || isFallbackLogo(c.logoUrl)) {
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "public, max-age=600" } });
  }
  const res = NextResponse.redirect(c.logoUrl, 302);
  res.headers.set("Cache-Control", "public, max-age=86400");
  return res;
}
