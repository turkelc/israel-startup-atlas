import { NextRequest, NextResponse } from "next/server";
import { extractDealFromInput } from "@/lib/deal-extractor";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const result = await extractDealFromInput({
      url: body.url,
      text: body.text,
      apiKey: body.apiKey,
      provider: body.provider,
    });
    return NextResponse.json({ extracted: result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Extraction failed" },
      { status: 400 }
    );
  }
}
