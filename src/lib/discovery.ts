/**
 * Jobs -> companies discovery.
 *
 * Finds Israeli companies that are hiring even if no funding news ever mentioned them:
 * Gemini (with Google Search) is asked for public ATS boards that list jobs in Israel.
 * Every lead is verified by fetching the board from the ATS itself; only boards with
 * at least one Israel-located job create a company. Hallucinated boards fail that check.
 */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { companies, syncLogs } from "@/db/schema";
import { geminiSearchJson, hasGemini, GeminiQuotaError } from "./gemini";
import { ATS_PROVIDERS, parseBoardUrl } from "./ats-registry";
import { resolveCompany } from "./ingest";
import { discoveryReviewReason } from "./company-guards";
import { syncCompanyJobs } from "./ats-sync";

const CITIES = ["Tel Aviv", "Herzliya", "Haifa", "Jerusalem", "Petah Tikva", "Ramat Gan", "Ra'anana"];

interface Lead {
  company: string;
  boardUrl: string;
}

export async function discoverIsraeliBoards(opts: { maxQueries?: number } = {}) {
  if (!hasGemini()) return { status: "skipped", reason: "GEMINI_API_KEY not set" };
  const known = await db.select().from(companies);
  const knownTokens = new Set(known.map((c) => `${c.atsProvider}|${(c.atsBoardToken || "").toLowerCase()}`));

  // Rotate through provider x city pairs so each run looks somewhere new.
  const pairs = ATS_PROVIDERS.flatMap((p) => CITIES.map((city) => ({ p, city })));
  const start = Math.floor(Date.now() / (6 * 3600 * 1000)) % pairs.length;
  const batch = Array.from({ length: Math.min(opts.maxQueries ?? 4, pairs.length) }, (_, i) => pairs[(start + i) % pairs.length]);

  let leads = 0, created = 0, verified = 0;
  for (const { p, city } of batch) {
    let found: Lead[] | null = null;
    try {
      found = await geminiSearchJson<Lead[]>(
        `List up to 25 technology companies that currently have job openings in ${city}, Israel on public ${p.name} job boards.
Return [{"company": "name", "boardUrl": "the public ${p.name} board URL"}]. Only include URLs you actually found.`,
        "discovery"
      );
    } catch (e) {
      // Off by default since 16 Dec 2026 (GEMINI_GROUNDED_DISCOVERY = 0): a budget limit ends the step quietly.
      if (e instanceof GeminiQuotaError) return { status: "skipped", reason: e.message, leads, created, verified };
      continue;
    }
    for (const lead of found ?? []) {
      leads++;
      const parsed = lead?.boardUrl ? parseBoardUrl(lead.boardUrl) : null;
      if (!parsed || !lead.company) continue;
      const key = `${parsed.provider.id}|${parsed.token.toLowerCase()}`;
      if (knownTokens.has(key)) continue;
      knownTokens.add(key);
      try {
        const jobs = await parsed.provider.fetchJobs(parsed.token);
        if (!jobs.some((j) => j.isIsrael)) continue; // verification
        verified++;
        // A board with one Israeli job is not proof of an Israeli startup (MongoDB, Figma, Wolt...):
        // a company created here stays hidden until reviewed. Attaching a board to a known company is unchanged.
        const { company, created: isNew } = await resolveCompany({
          name: lead.company,
          origin: "ats_discovery",
          hiddenReason: discoveryReviewReason(jobs.filter((j) => j.isIsrael).length, jobs.length),
        });
        if (isNew) created++;
        if (!company.atsProvider) {
          await db
            .update(companies)
            .set({ atsProvider: parsed.provider.id, atsBoardToken: parsed.token, updatedAt: new Date().toISOString() })
            .where(eq(companies.id, company.id));
          await syncCompanyJobs(company.slug);
        }
      } catch {
        // board not reachable: drop the lead
      }
    }
  }

  await db.insert(syncLogs).values({
    syncType: "ats_discovery",
    status: "success",
    itemsProcessed: created,
    message: `Board discovery: ${leads} leads, ${verified} verified Israeli boards, ${created} new companies (hidden pending review).`,
    createdAt: new Date().toISOString(),
  });
  return { status: "success", leads, verified, created };
}
