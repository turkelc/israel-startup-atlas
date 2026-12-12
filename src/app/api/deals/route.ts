import { NextRequest, NextResponse } from "next/server";
import { ensureSeeded } from "@/db/seed";
import { ingestEvent } from "@/lib/ingest";
import { triggerCompanyScanInBackground } from "@/lib/auto-sync";

// Manual commit from the AI Deal Extractor: goes through the same event pipeline as automatic news.
export async function POST(req: NextRequest) {
  try {
    await ensureSeeded();
    const body = await req.json();
    const sourceUrl = String(body.sourceUrl || "").trim();
    if (!sourceUrl) {
      return NextResponse.json({ error: "A source URL is required: every record must link to its source." }, { status: 400 });
    }
    const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
    const result = await ingestEvent({
      kind: body.kind === "acquisition" ? "acquisition" : "funding",
      companyName: String(body.companyName || ""),
      companyWebsite: body.companyWebsite || null,
      tagline: body.tagline || null,
      sector: body.sector || null,
      hqCity: body.hqCity || null,
      announcedDate: String(body.announcedDate || new Date().toISOString().slice(0, 10)),
      roundType: body.roundType || null,
      amountUsd: num(body.amountUsd),
      postMoneyValuationUsd: num(body.postMoneyValuationUsd),
      leadInvestors: Array.isArray(body.leadInvestors) ? body.leadInvestors : [],
      otherInvestors: Array.isArray(body.otherInvestors) ? body.otherInvestors : [],
      acquirerName: body.acquirerName || null,
      summary: body.summary || null,
      notes: body.summary || null,
      sourceUrl,
    });
    if (result.status === "skipped") {
      return NextResponse.json({ error: `Not saved: ${result.reason}` }, { status: 400 });
    }
    if (result.companyCreated) triggerCompanyScanInBackground(result.companySlug);
    return NextResponse.json({ ok: true, kind: body.kind, companySlug: result.companySlug, status: result.status }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to save deal" }, { status: 500 });
  }
}
