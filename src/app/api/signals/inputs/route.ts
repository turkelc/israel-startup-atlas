import { NextResponse } from "next/server";
import { getSignalsInputs } from "@/lib/signals-queries";

export const dynamic = "force-dynamic";

/**
 * Scoring inputs of the live Growth Signals batch (public data: the same facts /signals shows), loaded by the
 * browser only when a visitor applies custom weights. Read-only. ?batch= must name the live batch, so a cached
 * response never mixes batches.
 */
export async function GET(req: Request) {
  const batch = new URL(req.url).searchParams.get("batch") ?? "";
  if (!/^[A-Za-z0-9_.-]{1,80}$/.test(batch)) return NextResponse.json({ error: "batch is required" }, { status: 400 });
  try {
    const data = await getSignalsInputs(batch);
    if (!data) return NextResponse.json({ error: "No inputs for this batch" }, { status: 404, headers: { "Cache-Control": "no-store" } });
    return NextResponse.json(data, { headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=86400" } });
  } catch {
    return NextResponse.json({ error: "Failed to read inputs" }, { status: 500 });
  }
}
