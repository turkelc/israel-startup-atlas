import { NextResponse } from "next/server";
import { buildSignalsSource } from "@/lib/signals-source";

export const dynamic = "force-dynamic";

/** Read-only export for the Growth Signals Apps Script: public data only (see src/lib/signals-source.ts). */
export async function GET() {
  try {
    const data = await buildSignalsSource();
    return NextResponse.json(data, { headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=3600" } });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to build source" }, { status: 500 });
  }
}
