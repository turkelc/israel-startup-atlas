import type { Metadata } from "next";
import Link from "next/link";
import { getSignalsPage } from "@/lib/signals-queries";
import { SignalsWorkspace } from "@/components/SignalsWorkspace";
import { CompanyLogo } from "@/components/CompanyLogo";
import { formatDate } from "@/lib/format";
import { scoringEmbedUrl } from "@/lib/signals-embed";
import { queryParams } from "@/lib/signals-custom";
import { getLatestReport } from "@/lib/signals-report";
import { issueFormTemplate } from "@/lib/issue-form";
import { digestFormUrl } from "@/lib/digest-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Growth Signals for GTM Intelligence" };

export default async function SignalsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const panelUrl = scoringEmbedUrl();
  const [data, sp, report] = await Promise.all([getSignalsPage(), searchParams, getLatestReport(panelUrl)]);
  const issueTemplate = issueFormTemplate();
  const digestUrl = digestFormUrl();
  // Shared custom view (?score=…&w=…): format-checked here, checked against the rules in the browser.
  const initialQuery = queryParams(sp.score, sp.w);

  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h1 className="text-xl font-bold text-slate-900">Growth Signals for GTM Intelligence</h1>
          {(report || digestUrl) && (
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              {report && (
                <a href={report.url} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-blue-600 hover:underline">
                  Weekly report, {formatDate(report.date)} ↗
                </a>
              )}
              {digestUrl && (
                <a href={digestUrl} target="_blank" rel="noopener noreferrer"
                  className="text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md px-2.5 py-1">
                  Get the weekly digest
                </a>
              )}
            </div>
          )}
        </div>
        <p className="text-xs text-slate-500 mt-0.5">
          Growth signs of Israeli startups from sourced funding rounds and open jobs. Relevance for a product category is
          inferred, never {"purchase\u00a0intent"}. <Link href="/about#growth-signals" className="text-blue-600 hover:underline">How the scores work</Link>
          {data.batch && <span className="text-slate-400"> · Updated {formatDate((data.batch.jobsAsOf ?? data.batch.batchDate).slice(0, 10))}</span>}
        </p>
      </div>

      {!data.batch || !data.rules ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          No published batch yet. Scores appear here once the first reviewed batch is released.
        </div>
      ) : (
        <>
          <SignalsWorkspace
            companies={data.companies}
            labels={data.labels}
            rules={data.rules}
            batch={{ id: data.batch.id, batchDate: data.batch.batchDate, jobsAsOf: data.batch.jobsAsOf }}
            customAvailable={data.customAvailable}
            panelUrl={panelUrl}
            initialQuery={initialQuery}
            issueTemplate={issueTemplate}
          />

          {data.recentlyFunded.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
              <h2 className="text-sm font-semibold text-slate-900 mb-3">Recently funded (last 90 days of the batch)</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {data.recentlyFunded.map((r) => (
                  <div key={r.slug + r.date + r.text} className="flex items-center gap-2.5 text-xs">
                    <CompanyLogo name={r.name} domain={r.domain} size="sm" />
                    <div className="min-w-0">
                      <Link href={`/companies/${r.slug}`} className="font-semibold text-slate-900 hover:text-blue-600">{r.name}</Link>
                      <div className="text-slate-500 truncate">
                        {r.text}, {r.date}
                        {r.url && <> · <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">source</a></>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <p className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-1">
            <span className="font-semibold text-slate-600">About this data:</span>
            <span>Batch <span className="font-mono">{data.batch.id}</span></span>
            <span>Scoring rules {data.batch.rulesVersion}</span>
            <span>{data.companies.length} of {data.batch.populationSize} companies scored</span>
            {data.hiddenCount > 0 && <span>{data.hiddenCount} hidden: no funding or job data</span>}
            <Link href="/about#growth-signals" className="text-blue-600 hover:underline">Methodology</Link>
          </p>
        </>
      )}
    </div>
  );
}
