import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, Globe } from "lucide-react";
import { getInvestorProfile } from "@/lib/queries";
import { formatDate, formatUsd } from "@/lib/format";
import { CompanyLogo } from "@/components/CompanyLogo";
import { StatusBadge } from "@/components/StatusBadge";
import type { Metadata } from "next";
import { pageMeta } from "@/lib/site";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  return pageMeta(`/investors/${encodeURIComponent(slug)}`);
}

export const dynamic = "force-dynamic";

export default async function InvestorProfilePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const profile = await getInvestorProfile(slug);
  if (!profile) notFound();

  const { investor, rounds, portfolio } = profile;
  const ledCount = rounds.filter((r) => r.isLead).length;

  return (
    <div className="space-y-6">
      <Link
        href="/investors"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Investors Directory
      </Link>

      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-slate-900">
                {investor.name}
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-semibold">
                {investor.type}
              </span>
            </div>
            <div className="text-xs text-slate-500">HQ: {investor.hqCountry}</div>
            {investor.description && (
              <p className="text-sm text-slate-600 max-w-2xl pt-1">
                {investor.description}
              </p>
            )}
          </div>
          {investor.website && (
            <a
              href={investor.website}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:border-blue-500 hover:text-blue-600 shrink-0 self-start"
            >
              <Globe className="w-3.5 h-3.5" /> Website{" "}
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>

        <div className="grid grid-cols-3 gap-4 pt-4 border-t border-slate-100">
          <div className="bg-slate-50 rounded-xl p-3.5">
            <div className="text-[11px] font-medium text-slate-500 uppercase">
              Portfolio Companies
            </div>
            <div className="text-xl font-bold text-slate-900 mt-0.5 tabular-nums">
              {portfolio.length}
            </div>
          </div>
          <div className="bg-slate-50 rounded-xl p-3.5">
            <div className="text-[11px] font-medium text-slate-500 uppercase">
              Tracked Rounds
            </div>
            <div className="text-xl font-bold text-slate-900 mt-0.5 tabular-nums">
              {rounds.length}
            </div>
          </div>
          <div className="bg-slate-50 rounded-xl p-3.5">
            <div className="text-[11px] font-medium text-slate-500 uppercase">
              Rounds Led
            </div>
            <div className="text-xl font-bold text-indigo-700 mt-0.5 tabular-nums">
              {ledCount}
            </div>
          </div>
        </div>
      </div>

      {/* Portfolio */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h2 className="text-sm font-semibold text-slate-900">
            Israeli Ecosystem Portfolio ({portfolio.length})
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 divide-y md:divide-y-0 md:gap-px bg-slate-100">
          {portfolio.map((c) => (
            <Link
              key={c.id}
              href={`/companies/${c.slug}`}
              className="bg-white p-4 hover:bg-slate-50 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <CompanyLogo name={c.name} domain={c.domain} size="sm" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 truncate">
                    {c.name}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {c.sector} • {c.roundsWithInvestor} round
                    {c.roundsWithInvestor === 1 ? "" : "s"}
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0 space-y-1">
                <StatusBadge status={c.status} ticker={c.ticker} />
                <div className="text-[11px] font-semibold text-slate-700 tabular-nums">
                  {formatUsd(c.latestValuationUsd || c.totalFundingUsd)}
                </div>
              </div>
            </Link>
          ))}
        </div>
      </div>

      {/* Round History */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h2 className="text-sm font-semibold text-slate-900">
            Investment History ({rounds.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-4">Company</th>
                <th className="py-2.5 px-3">Round</th>
                <th className="py-2.5 px-3">Role</th>
                <th className="py-2.5 px-3 text-right">Round Size</th>
                <th className="py-2.5 px-4 text-right">Valuation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {rounds.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 whitespace-nowrap text-slate-500 tabular-nums">
                    {formatDate(r.announcedDate)}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <Link
                      href={`/companies/${r.companySlug}`}
                      className="font-semibold text-slate-900 hover:text-blue-600"
                    >
                      {r.companyName}
                    </Link>
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold">
                      {r.roundType}
                    </span>
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    {r.isLead ? (
                      <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold border border-indigo-200">
                        Lead
                      </span>
                    ) : (
                      <span className="text-slate-500">Participant</span>
                    )}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap text-right font-semibold text-slate-900 tabular-nums">
                    {formatUsd(r.amountUsd)}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap text-right text-slate-600 tabular-nums">
                    {formatUsd(r.postMoneyValuationUsd, "—")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
