import Link from "next/link";
import {
  ArrowRight,
  Building2,
  DollarSign,
  Sparkles,
  TrendingUp,
  Briefcase,
  Award,
  Newspaper,
} from "lucide-react";
import { getEcosystemOverview } from "@/lib/queries";
import { formatDate, formatUsd } from "@/lib/format";
import { CompanyLogo } from "@/components/CompanyLogo";
import { StatusBadge } from "@/components/StatusBadge";
import { FundingExplorer } from "@/components/FundingExplorer";
import { AutoSyncWatcher } from "@/components/AutoSyncWatcher";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const data = await getEcosystemOverview();
  const { metrics } = data;

  return (
    <div className="space-y-6">
      <AutoSyncWatcher
        active={data.syncState.jobsSyncing || data.syncState.newsSyncing}
      />
      {/* Hero Banner */}
      <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-blue-950 text-white rounded-2xl p-6 sm:p-8 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="max-w-2xl space-y-2.5">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-blue-500/20 border border-blue-400/30 text-blue-200 text-[11px] font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              Israeli Startup & Ecosystem Intelligence
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Open Crunchbase & Finder for Israel&apos;s Tech Ecosystem
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Track Israeli startups, funding rounds, post-money valuations,
              active VCs, M&A exits, live ATS job openings, and ecosystem news
              signals in one structured database.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            <Link
              href="/companies"
              className="px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors inline-flex items-center gap-1.5"
            >
              Explore Directory <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <Link
              href="/sync"
              className="px-4 py-2.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white transition-colors"
            >
              AI Deal Extractor &amp; Feeds
            </Link>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Capital Raised in {metrics.overviewYear}</span>
            <DollarSign className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {formatUsd(metrics.totalFundingTrackedUsd, "$0")}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Across {metrics.totalRounds} funding rounds
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Tracked Companies</span>
            <Building2 className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {metrics.totalCompanies}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {metrics.activeCount} active • {metrics.publicCount} public •{" "}
            {metrics.acquiredCount} acquired
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>$1B+ Unicorns</span>
            <Award className="w-4 h-4 text-violet-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {metrics.unicornCount}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Private companies valued at $1B+
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>{metrics.overviewYear} M&amp;A Exit Value</span>
            <TrendingUp className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {formatUsd(metrics.totalExitValueUsd, "$0")}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {metrics.totalAcquisitions} acquisitions, disclosed value
          </div>
        </div>

        <div className="col-span-2 lg:col-span-1 bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Synced Open Jobs</span>
            <Briefcase className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {metrics.totalJobs}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            <Link href="/jobs" className="text-blue-600 hover:underline">
              {metrics.israelJobsCount} in Israel • Sync ATS →
            </Link>
          </div>
        </div>
      </div>

      {/* Funding by month (line chart), sector breakdown and rounds list, filtered together by month */}
      <FundingExplorer rounds={data.yearRounds} year={data.metrics.overviewYear}>
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Top Valuations &amp; Exits
              </h2>
              <p className="text-xs text-slate-500">
                Highest-valued Israeli tech companies
              </p>
            </div>
            <Link
              href="/companies?sort=valuation_desc"
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              Leaderboard →
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {data.topValuations.map((c) => (
              <Link
                key={c.id}
                href={`/companies/${c.slug}`}
                className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/80"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <CompanyLogo name={c.name} domain={c.domain} size="sm" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {c.name}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {c.sector}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusBadge status={c.status} ticker={c.ticker} />
                  <span className="text-xs font-bold text-slate-900 tabular-nums w-16 text-right">
                    {formatUsd(c.latestValuationUsd)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </FundingExplorer>

      {/* Top Investors & Acquisitions & News Signals */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Most Active Investors
            </h2>
            <Link
              href="/investors"
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              All investors →
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {data.topInvestors.map((inv) => (
              <Link
                key={inv.id}
                href={`/investors/${inv.slug}`}
                className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/80 text-xs"
              >
                <div>
                  <div className="font-semibold text-slate-900">{inv.name}</div>
                  <div className="text-[11px] text-slate-400">
                    {inv.type} • {inv.hqCountry}
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <div className="font-semibold text-slate-800">
                    {inv.portfolioCount} companies
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {inv.dealsCount} rounds ({inv.leadCount} led)
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Newspaper className="w-4 h-4 text-indigo-600" />
              <h2 className="text-sm font-semibold text-slate-900">
                Live News &amp; Deal Signals
              </h2>
            </div>
            <Link
              href="/sync"
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              Fetch RSS / Extract Deal →
            </Link>
          </div>
          {data.recentSignals.length === 0 ? (
            <div className="p-6 text-center space-y-2">
              <p className="text-xs text-slate-500">
                {data.syncState.newsSyncing
                  ? "Auto-fetching live headlines from Globes Tech, Google News IL, CTech, and Times of Israel..."
                  : "Live RSS feeds refresh automatically every 6 hours. You can also open "}
                {!data.syncState.newsSyncing && (
                  <Link href="/sync" className="text-blue-600 font-semibold underline">
                    AI Deal Extractor &amp; Feeds
                  </Link>
                )}
                {!data.syncState.newsSyncing && " to extract a deal immediately."}
              </p>
              <div className="pt-3 border-t border-slate-100 text-left">
                <div className="text-[11px] font-semibold text-slate-500 uppercase mb-2">
                  Notable M&amp;A Exits in Database
                </div>
                <div className="space-y-2">
                  {data.recentAcquisitions.slice(0, 4).map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between text-xs"
                    >
                      <span className="text-slate-700">
                        <span className="font-semibold">{a.targetName}</span>{" "}
                        acquired by{" "}
                        <span className="font-medium">{a.acquirerName}</span>
                      </span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {formatUsd(a.priceUsd)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.recentSignals.slice(0, 6).map((sig) => (
                <div key={sig.id} className="px-5 py-3 hover:bg-slate-50/80">
                  <div className="flex items-start justify-between gap-3">
                    <a
                      href={sig.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-semibold text-slate-900 hover:text-blue-600 line-clamp-1"
                    >
                      {sig.title}
                    </a>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold shrink-0">
                      {sig.signalType}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-1">
                    <span>{sig.source}</span>
                    <span>•</span>
                    <span>{formatDate(sig.publishedAt)}</span>
                    {sig.companySlug && (
                      <>
                        <span>•</span>
                        <Link
                          href={`/companies/${sig.companySlug}`}
                          className="text-blue-600 font-medium hover:underline"
                        >
                          {sig.companyName}
                        </Link>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
