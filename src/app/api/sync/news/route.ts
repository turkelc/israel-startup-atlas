import { NextResponse } from "next/server";
import { syncNewsFeeds } from "@/lib/news-sync";
import { extractPendingSignals } from "@/lib/news-extract";
import { enrichPending } from "@/lib/enrich";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Fetch headlines, turn deal headlines into sourced events, then enrich any new companies.
export async function POST() {
  try {
    const result = await syncNewsFeeds();
    const extraction = await extractPendingSignals();
    const enrichment = await enrichPending(15);
    return NextResponse.json({ ...result, extraction, enrichment });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "News sync failed" },
      { status: 500 }
    );
  }
}
