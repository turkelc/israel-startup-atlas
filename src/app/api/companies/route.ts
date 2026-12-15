import { NextRequest, NextResponse } from "next/server";
import { queryCompanies } from "@/lib/queries";
import { db } from "@/db";
import { companies } from "@/db/schema";
import { ensureSeeded } from "@/db/seed";
import { triggerCompanyScanInBackground } from "@/lib/auto-sync";
import { slugify } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const data = await queryCompanies({
      q: sp.get("q") ?? undefined,
      sector: sp.get("sector") ?? undefined,
      status: sp.get("status") ?? undefined,
      hqCity: sp.get("hqCity") ?? undefined,
      unicornOnly: sp.get("unicorn") === "1",
      hasJobsOnly: sp.get("hasJobs") === "1",
      minFundingM: sp.get("minFundingM") ? Number(sp.get("minFundingM")) : undefined,
      sort: sp.get("sort") ?? "funding_desc",
    });
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to query companies" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    await ensureSeeded();
    const body = await req.json();
    const name = String(body.name || "").trim();
    if (!name) {
      return NextResponse.json({ error: "Company name is required" }, { status: 400 });
    }
    const slug = slugify(body.slug || name);
    const website = String(body.website || `https://${slug}.com`).trim();
    const domain = website
      .replace(/^https?:\/\//i, "")
      .replace(/^www\./i, "")
      .split("/")[0];

    const [created] = await db
      .insert(companies)
      .values({
        slug,
        name,
        tagline: String(body.tagline || `${name} — Israeli technology company`).trim(),
        description: String(body.description || body.tagline || `${name} is an Israeli startup.`).trim(),
        website,
        domain,
        sector: String(body.sector || "AI & ML"),
        subSector: body.subSector ? String(body.subSector) : null,
        hqCity: String(body.hqCity || "Tel Aviv"),
        foundedYear: body.foundedYear ? Number(body.foundedYear) : null,
        employeesRange: body.employeesRange ? String(body.employeesRange) : null,
        founders: body.founders ? JSON.stringify(body.founders) : "[]",
        status: String(body.status || "Active"),
        totalFundingUsd: Number(body.totalFundingUsd || 0),
        latestValuationUsd: body.latestValuationUsd ? Number(body.latestValuationUsd) : null,
        isUnicorn:
          body.latestValuationUsd && Number(body.latestValuationUsd) >= 1_000_000_000
            ? 1
            : 0,
        atsProvider: body.atsProvider ? String(body.atsProvider) : null,
        atsBoardToken: body.atsBoardToken ? String(body.atsBoardToken) : null,
        careersUrl: body.careersUrl
          ? String(body.careersUrl)
          : `${website.replace(/\/$/, "")}/careers`,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
      .returning();

    triggerCompanyScanInBackground(created.slug);

    return NextResponse.json({ company: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create company" },
      { status: 500 }
    );
  }
}
