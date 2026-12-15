import { NextResponse } from "next/server";
import { buildHealth } from "@/lib/health";

export const dynamic = "force-dynamic";

/** Read-only pipeline health for the operations sheet's morning check (src/lib/health.ts). Cached for 5 minutes. */
export async function GET() {
  try {
    const data = await buildHealth();
    return NextResponse.json(data, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=60" } });
  } catch {
    return NextResponse.json({ error: "Failed to build the health report" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
