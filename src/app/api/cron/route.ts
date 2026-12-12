import { NextRequest, NextResponse } from "next/server";
import { syncNewsFeeds } from "@/lib/news-sync";
import { extractPendingSignals } from "@/lib/news-extract";
import { enrichPending } from "@/lib/enrich";
import { syncAllCompanyJobs } from "@/lib/ats-sync";
import { discoverIsraeliBoards } from "@/lib/discovery";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * One endpoint for a scheduler (Vercel Cron, GitHub Actions, any cron service).
 * Set CRON_SECRET and call with header "Authorization: Bearer <CRON_SECRET>".
 * ?step=news | jobs | discover | all (default all)
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const step = req.nextUrl.searchParams.get("step") || "all";
  const out: Record<string, unknown> = {};
  if (step === "news" || step === "all") {
    out.news = (await syncNewsFeeds()).status;
    out.extraction = await extractPendingSignals();
    out.enrichment = await enrichPending(15);
  }
  if (step === "jobs" || step === "all") out.jobs = (await syncAllCompanyJobs()).status;
  if (step === "discover" || step === "all") out.discovery = await discoverIsraeliBoards();
  return NextResponse.json(out);
}
