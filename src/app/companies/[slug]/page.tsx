import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  Briefcase,
  Building2,
  Calendar,
  ExternalLink,
  Globe,
  MapPin,
  Users,
  Newspaper,
} from "lucide-react";
import { getCompanyProfile } from "@/lib/queries";
import { formatDate, formatUsd } from "@/lib/format";
import { CompanyLogo } from "@/components/CompanyLogo";
import { StatusBadge, UnicornBadge } from "@/components/StatusBadge";
import { CompanySyncJobsButton } from "@/components/CompanySyncJobsButton";
import { AutoSyncWatcher } from "@/components/AutoSyncWatcher";

export const dynamic = "force-dynamic";

export default async function CompanyProfilePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const profile = await getCompanyProfile(slug);
  if (!profile) notFound();

  const { company, rounds, investors, acquisitions, jobs, signals } = profile;

  return (
    <div className="space-y-6">
      <Link
        href="/companies"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Companies Directory
      </Link>

      {/* Company Header Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-5">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <CompanyLogo name={company.name} domain={company.domain} size="lg" />
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-bold text-slate-900">
                  {company.name}
                </h1>
                <StatusBadge status={company.status} ticker={company.ticker} />
                {company.isUnicorn === 1 && <UnicornBadge />}
              </div>
              <p className="text-sm text-slate-600 max-w-2xl">
                {company.tagline}
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-1">
                <span className="inline-flex items-center gap-1">
                  <Building2 className="w-3.5 h-3.5 text-slate-400" />
                  {company.sector}
                  {company.subSector ? ` • ${company.subSector}` : ""}
                </span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  {company.hqCity === "Israel" ? "Israel" : `${company.hqCity}, Israel`}
                </span>
                {company.websiteStatus === "unverified" && (
                  <span className="inline-flex items-center gap-1 text-amber-700" title="The website could not be confirmed with two independent signals yet; it is re-checked weekly">
                    ⚠ Website not verified
                  </span>
                )}
                {company.israelEvidence && (
                  <span className="inline-flex items-center gap-1 text-emerald-700" title="Why we believe this site belongs to an Israeli company">
                    ✓ Israel: {company.israelEvidence}
                  </span>
                )}
                {company.foundedYear && (
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                    Founded {company.foundedYear}
                  </span>
                )}
                {company.employeesRange && (
                  <span className="inline-flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-slate-400" />
                    {company.employeesRange} employees
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start">
            {company.website && (
            <a
                href={company.website}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:border-blue-500 hover:text-blue-600"
              >
                <Globe className="w-3.5 h-3.5" />
                {company.domain}
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {company.careersUrl && (
              <a
                href={company.careersUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <Briefcase className="w-3.5 h-3.5" />
                Careers Page
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </div>

        {/* Key Metrics Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-slate-100">
          <div className="bg-slate-50 rounded-xl p-3.5">
            <div className="text-[11px] font-medium text-slate-500 uppercase">
              Total Funding
            </div>
            <div className="text-xl font-bold text-slate-900 mt-0.5 tabular-nums">
              {formatUsd(company.totalFundingUsd, "Undisclosed")}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Across {rounds.length} disclosed round{rounds.length === 1 ? "" : "s"}
            </div>
          </div>

          <div className="bg-slate-50 rounded-xl p-3.5">
            <div className="text-[11px] font-medium text-slate-500 uppercase">
              Latest Valuation
            </div>
            <div className="text-xl font-bold text-slate-900 mt-0.5 tabular-nums">
              {formatUsd(company.latestValuationUsd)}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5 truncate">
              {company.valuationSource
                ? `${company.valuationSource}${
                    company.valuationDate ? ` (${formatDate(company.valuationDate)})` : ""
                  }`
                : "Not publicly disclosed"}
            </div>
          </div>

          <div className="bg-slate-50 rounded-xl p-3.5">
            <div className="text-[11px] font-medium text-slate-500 uppercase">
              Latest Round
            </div>
            <div className="text-xl font-bold text-slate-900 mt-0.5">
              {company.lastRoundType || "—"}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {formatDate(company.lastRoundDate)}
            </div>
          </div>

          <div className="bg-slate-50 rounded-xl p-3.5">
            <div className="text-[11px] font-medium text-slate-500 uppercase">
              Open Positions
            </div>
            <div className="text-xl font-bold text-emerald-700 mt-0.5 tabular-nums">
              {jobs.length}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {company.atsProvider
                ? `${company.atsProvider} (${jobs.filter((j) => j.isIsrael === 1).length} in IL)`
                : "No public ATS linked"}
            </div>
          </div>
        </div>

        {/* Overview & Founders */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2">
          <div className="lg:col-span-8 space-y-2">
            <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Overview
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              {company.description}
            </p>
          </div>
          <div className="lg:col-span-4 space-y-2">
            <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Founders
            </h2>
            {company.foundersList.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {company.foundersList.map((f) => (
                  <span
                    key={f}
                    className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-800 text-xs font-medium"
                  >
                    {f}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">Not listed</p>
            )}
          </div>
        </div>
      </div>

      {/* Acquisitions / Exit Alert if applicable */}
      {acquisitions.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-bold text-amber-900 uppercase tracking-wider">
            Acquisition / Exit Record
          </div>
          {acquisitions.map((a) => (
            <div
              key={a.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div>
                <div className="text-sm font-semibold text-amber-950">
                  Acquired by {a.acquirerName} ({a.dealStatus})
                </div>
                {a.summary && (
                  <p className="text-xs text-amber-900/80 mt-0.5">{a.summary}</p>
                )}
                {a.sourceUrl && (
                  <a
                    href={a.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-amber-800 hover:underline mt-0.5"
                  >
                    Source <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
              <div className="text-right shrink-0">
                <div className="text-lg font-bold text-amber-950 tabular-nums">
                  {formatUsd(a.priceUsd)}
                </div>
                <div className="text-[11px] text-amber-800">
                  {formatDate(a.closedDate || a.announcedDate)}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Funding Rounds & Investors Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Funding Rounds ({rounds.length})
            </h2>
            <Link
              href="/sync"
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              + Add round
            </Link>
          </div>
          {rounds.length === 0 ? (
            <div className="p-6 text-xs text-slate-500">
              No private funding rounds recorded.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-3">Round</th>
                    <th className="py-2.5 px-3 text-right">Amount</th>
                    <th className="py-2.5 px-3 text-right">Valuation</th>
                    <th className="py-2.5 px-4">Investors</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {rounds.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap text-slate-600 tabular-nums">
                        {formatDate(r.announcedDate)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold border border-blue-100">
                          {r.roundType}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-right font-semibold text-slate-900 tabular-nums">
                        {formatUsd(r.amountUsd)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-right text-slate-600 tabular-nums">
                        {formatUsd(r.postMoneyValuationUsd, "—")}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1">
                          {r.investors.length > 0 ? (
                            r.investors.map((inv) => (
                              <Link
                                key={inv.id}
                                href={`/investors/${inv.slug}`}
                                className={`px-2 py-0.5 rounded text-[11px] border ${
                                  inv.isLead
                                    ? "bg-indigo-50 text-indigo-800 border-indigo-200 font-semibold"
                                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                                }`}
                              >
                                {inv.name}
                                {inv.isLead ? " (Lead)" : ""}
                              </Link>
                            ))
                          ) : (
                            <span className="text-slate-400">Undisclosed</span>
                          )}
                        </div>
                        {r.notes && (
                          <div className="text-[11px] text-slate-400 mt-1">
                            {r.notes}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1">
                          {[r.sourceUrl, ...(r.verifySources ? (JSON.parse(r.verifySources) as string[]) : [])]
                            .filter((u): u is string => Boolean(u))
                            .map((u, k) => (
                              <a
                                key={u}
                                href={u}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline"
                                title={u}
                              >
                                {k === 0 ? "Source" : new URL(u).hostname.replace(/^www\./, "")} <ExternalLink className="w-3 h-3" />
                              </a>
                            ))}
                          {r.verifyStatus && (
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded ${/sources$/.test(r.verifyStatus) ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}
                              title="Independent articles checked for this round"
                            >
                              {/sources$/.test(r.verifyStatus) ? `✓ ${r.verifyStatus}` : r.verifyStatus}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <h2 className="text-sm font-semibold text-slate-900">
              Investors ({investors.length})
            </h2>
          </div>
          {investors.length === 0 ? (
            <div className="p-5 text-xs text-slate-500">
              Investors were not disclosed in the sources found.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {investors.map((inv) => (
                <Link
                  key={inv.id}
                  href={`/investors/${inv.slug}`}
                  className="px-5 py-3 flex items-center justify-between hover:bg-slate-50 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-900">{inv.name}</div>
                    <div className="text-[11px] text-slate-400">{inv.type}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-medium text-slate-700">
                      {inv.totalRounds} round{inv.totalRounds === 1 ? "" : "s"}
                    </div>
                    {inv.leadRounds > 0 && (
                      <div className="text-[10px] font-semibold text-indigo-600">
                        Led {inv.leadRounds}
                      </div>
                    )}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Open Jobs Section */}
      <div
        id="jobs"
        className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden"
      >
        <AutoSyncWatcher active={jobs.length === 0} />
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-emerald-600" />
              Open Jobs ({jobs.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {company.atsProvider
                ? `Auto-synced via ${company.atsProvider} (${company.atsBoardToken})`
                : company.careersUrl
                ? `Scanning career page: ${company.careersUrl}`
                : "Auto-discovering career board from company website"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {company.careersUrl && (
              <a
                href={company.careersUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:border-blue-500 hover:text-blue-600"
              >
                Open Career Site <ExternalLink className="w-3 h-3" />
              </a>
            )}
            <CompanySyncJobsButton
              companySlug={company.slug}
              provider={company.atsProvider || "careers"}
            />
          </div>
        </div>

        {jobs.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span>
              Background scanner is checking{" "}
              <span className="font-medium text-slate-700">
                {company.careersUrl || company.website}
              </span>{" "}
              for embedded ATS boards (Greenhouse, Comeet, Ashby, Lever) or open
              role links. This page refreshes automatically when roles are
              found.
            </span>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {jobs.slice(0, 50).map((job) => (
              <div
                key={job.id}
                className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 text-xs"
              >
                <div>
                  <a
                    href={job.applyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-slate-900 hover:text-blue-600"
                  >
                    {job.title}
                  </a>
                  <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2">
                    <span>{job.location}</span>
                    {job.department && (
                      <>
                        <span>•</span>
                        <span>{job.department}</span>
                      </>
                    )}
                    {job.isIsrael === 1 && (
                      <span className="px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 font-semibold text-[10px]">
                        Israel
                      </span>
                    )}
                  </div>
                </div>
                <a
                  href={job.applyUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 text-slate-700 font-medium hover:border-blue-500 hover:text-blue-600 shrink-0"
                >
                  Apply <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Matched News Signals */}
      {signals.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2">
            <Newspaper className="w-4 h-4 text-indigo-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Matched News Signals ({signals.length})
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            {signals.map((s) => (
              <div key={s.id} className="px-5 py-3 text-xs">
                <a
                  href={s.url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-slate-900 hover:text-blue-600"
                >
                  {s.title}
                </a>
                <div className="text-[11px] text-slate-400 mt-1">
                  {s.source} • {formatDate(s.publishedAt)} • {s.signalType}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
