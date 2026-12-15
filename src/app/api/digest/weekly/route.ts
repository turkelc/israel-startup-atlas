import { NextResponse } from "next/server";
import { buildWeeklyDigest } from "@/lib/digest-weekly";

export const dynamic = "force-dynamic";

/** Read-only data for the weekly Israel Startup Digest: public data only, cached for an hour (src/lib/digest-weekly.ts). */
export async function GET() {
  try {
    const data = await buildWeeklyDigest();
    return NextResponse.json(data, { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=600" } });
  } catch {
    return NextResponse.json({ error: "Failed to build the weekly digest data" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
