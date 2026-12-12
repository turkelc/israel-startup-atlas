import { NextResponse, type NextRequest } from "next/server";

/**
 * On the live site (Vercel) the admin console, every API write (POST, PUT, DELETE) and every sync route are
 * closed: the nightly GitHub Action updates the database directly. Locally everything stays open.
 * /api/cron still works with "Authorization: Bearer <CRON_SECRET>".
 */
const ADMIN = [/^\/sync(\/|$)/, /^\/api\/sync(\/|$)/, /^\/api\/deals(\/|$)/, /^\/api\/extract-deal(\/|$)/, /^\/api\/cron(\/|$)/];

export function middleware(req: NextRequest) {
  if (!process.env.VERCEL) return NextResponse.next();
  const { pathname } = req.nextUrl;
  const writes = pathname.startsWith("/api/") && req.method !== "GET" && req.method !== "HEAD";
  if (!writes && !ADMIN.some((r) => r.test(pathname))) return NextResponse.next();
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") === `Bearer ${secret}`) return NextResponse.next();
  return pathname.startsWith("/api/") ? NextResponse.json({ error: "Not found" }, { status: 404 }) : NextResponse.rewrite(new URL("/404", req.url));
}

export const config = { matcher: ["/sync/:path*", "/api/:path*"] };
