import type { Metadata } from "next";
import Link from "next/link";
import { getSignalsPage } from "@/lib/signals-queries";
import { SignalsExplorer } from "@/components/SignalsExplorer";
import { CompanyLogo } from "@/components/CompanyLogo";
import { formatDate } from "@/lib/format";
import { scoringEmbedUrl } from "@/lib/signals-embed";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Growth Signals for GTM Intelligence" };

export default async function SignalsPage() {
  const data = await getSignalsPage();
  const embedUrl = scoringEmbedUrl();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Growth Signals for GTM Intelligence</h1>
        <p className="text-xs text-slate-500 mt-0.5 max-w-3xl">
          Which Israeli startups show signs of growth, from sourced funding rounds and open jobs. Observed facts link to
          their source; relevance for a product category is inferred from those facts and never means a company plans to
          buy anything. <Link href="/about#growth-signals" className="text-blue-600 hover:underline">How the scores work</Link>
        </p>
      </div>

      {!data.batch ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          No published batch yet. Scores appear here once the first reviewed batch is released.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
            <span>Batch <span className="font-mono">{data.batch.id}</span></span>
            <span>Scoring rules {data.batch.rulesVersion}</span>
            <span>Data as of {formatDate((data.batch.jobsAsOf ?? data.batch.batchDate).slice(0, 10))}</span>
            <span>{data.companies.length} of {data.batch.populationSize} companies scored</span>
            {data.hiddenCount > 0 && <span>{data.hiddenCount} hidden: no funding or job data</span>}
          </div>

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

          <SignalsExplorer companies={data.companies} labels={data.labels} rulesVersion={data.batch.rulesVersion} />

          {embedUrl && (
            <section id="customize" className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
              <div className="p-4 pb-0">
                <h2 className="text-sm font-semibold text-slate-900">Customize the scoring</h2>
                <p className="text-xs text-slate-500 mt-0.5 max-w-3xl">
                  Set your own weights and see the ranking change. It runs on Google Apps Script and reads the same
                  published release. <a href={embedUrl} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">Open full page</a>
                </p>
              </div>
              <iframe
                src={embedUrl}
                title="Customize the scoring"
                loading="lazy"
                referrerPolicy="no-referrer"
                className="w-full border-0 block"
                style={{ height: 900 }}
              />
            </section>
          )}
        </>
      )}
    </div>
  );
}
