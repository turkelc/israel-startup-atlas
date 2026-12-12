"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  Briefcase,
  ExternalLink,
  MapPin,
  RefreshCw,
  Search,
} from "lucide-react";
import { CompanyLogo } from "./CompanyLogo";
import { AutoSyncWatcher } from "./AutoSyncWatcher";

export interface JobRow {
  id: number;
  externalId: string;
  title: string;
  department: string | null;
  location: string;
  isIsrael: number;
  atsProvider: string;
  applyUrl: string;
  companyName: string;
  companySlug: string;
  companySector: string;
  companyDomain: string;
}

export function JobsBoard({
  initialJobs,
  sectors,
  atsCompanies,
  syncState,
}: {
  initialJobs: JobRow[];
  sectors: string[];
  atsCompanies: {
    slug: string;
    name: string;
    atsProvider: string | null;
    atsBoardToken: string | null;
    careersUrl: string | null;
  }[];
  syncState: {
    jobsSyncing: boolean;
    lastJobsSyncAt: string | null;
    lastJobsMessage: string | null;
  };
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [sector, setSector] = useState("all");
  const [companySlug, setCompanySlug] = useState("all");
  const [israelOnly, setIsraelOnly] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const filtered = useMemo(() => {
    let list = initialJobs;
    if (israelOnly) list = list.filter((j) => j.isIsrael === 1);
    if (sector !== "all") list = list.filter((j) => j.companySector === sector);
    if (companySlug !== "all") {
      list = list.filter((j) => j.companySlug === companySlug);
    }
    if (q.trim()) {
      const lower = q.toLowerCase().trim();
      list = list.filter(
        (j) =>
          j.title.toLowerCase().includes(lower) ||
          (j.department ?? "").toLowerCase().includes(lower) ||
          j.location.toLowerCase().includes(lower) ||
          j.companyName.toLowerCase().includes(lower)
      );
    }
    return list;
  }, [initialJobs, israelOnly, sector, companySlug, q]);

  async function handleSyncAll() {
    setSyncing(true);
    setSyncMessage(null);
    try {
      const res = await fetch("/api/sync/jobs", { method: "POST" });
      const data = await res.json();
      if (res.ok) {
        setSyncMessage(
          `Synced ${data.succeededBoards}/${data.totalBoards} ATS boards — ${data.totalJobs} live jobs stored.`
        );
        router.refresh();
      } else {
        setSyncMessage(data.error || "Sync failed");
      }
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : "Network error");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="space-y-4">
      <AutoSyncWatcher active={syncState.jobsSyncing || initialJobs.length === 0} />

      {/* Auto-Sync Status Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Automatic Career Page &amp; ATS Aggregation ({atsCompanies.length}{" "}
              company career sites)
            </h2>
            {syncState.jobsSyncing && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-semibold border border-blue-200">
                <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                Auto-scanning
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Automatically scans company career URLs and discovers Greenhouse,
            Comeet, Ashby, Lever, Workable, and JSON-LD job boards every 6 hours.
          </p>
          {(syncMessage || syncState.lastJobsMessage) && (
            <p className="text-xs font-medium text-blue-700 mt-1.5">
              {syncMessage ||
                `${syncState.lastJobsMessage} (${
                  syncState.lastJobsSyncAt
                    ? new Date(syncState.lastJobsSyncAt).toLocaleString()
                    : ""
                })`}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={handleSyncAll}
          disabled={syncing || syncState.jobsSyncing}
          className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-200 bg-white text-slate-700 hover:border-blue-500 hover:text-blue-600 disabled:opacity-60 shrink-0"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${
              syncing || syncState.jobsSyncing ? "animate-spin" : ""
            }`}
          />
          {syncing || syncState.jobsSyncing ? "Scanning..." : "Force Refresh"}
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
        <div className="md:col-span-4 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Role title, team, city..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg outline-none focus:border-blue-500"
          />
        </div>
        <div className="md:col-span-3">
          <select
            value={companySlug}
            onChange={(e) => setCompanySlug(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white outline-none focus:border-blue-500"
          >
            <option value="all">All Companies</option>
            {atsCompanies.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-3">
          <select
            value={sector}
            onChange={(e) => setSector(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white outline-none focus:border-blue-500"
          >
            <option value="all">All Sectors</option>
            {sectors.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-2 flex items-center justify-between md:justify-end gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none">
            <input
              type="checkbox"
              checked={israelOnly}
              onChange={(e) => setIsraelOnly(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            <span className="font-medium text-slate-700">Israel only</span>
          </label>
        </div>
      </div>

      {/* Job List */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center space-y-3">
          <Briefcase className="w-8 h-8 text-slate-300 mx-auto" />
          <div className="text-sm font-semibold text-slate-800">
            {initialJobs.length === 0
              ? "Auto-scanning company career pages in the background..."
              : "No matching roles for current filters"}
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {initialJobs.length === 0
              ? "Open positions will appear automatically as soon as the initial scan completes. You can also jump directly to any company's career page below:"
              : "Try unchecking 'Israel only' or clearing the search filters."}
          </p>
          {initialJobs.length === 0 && (
            <div className="flex flex-wrap justify-center gap-2 pt-2 max-w-3xl mx-auto">
              {atsCompanies
                .filter((c) => c.careersUrl)
                .slice(0, 14)
                .map((c) => (
                  <a
                    key={c.slug}
                    href={c.careersUrl!}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 text-xs text-slate-700 hover:border-blue-400 hover:text-blue-600"
                  >
                    {c.name} <ExternalLink className="w-3 h-3" />
                  </a>
                ))}
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm divide-y divide-slate-100">
          <div className="px-4 py-2.5 bg-slate-50 text-xs font-medium text-slate-500 flex items-center justify-between rounded-t-xl">
            <span>Showing {filtered.length} open roles</span>
            <span className="text-[11px]">Direct ATS application links</span>
          </div>
          {filtered.slice(0, 150).map((job) => (
            <div
              key={job.id}
              className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
            >
              <div className="flex items-start gap-3 min-w-0">
                <Link href={`/companies/${job.companySlug}`}>
                  <CompanyLogo
                    name={job.companyName}
                    domain={job.companyDomain}
                    size="md"
                  />
                </Link>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={job.applyUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sm font-semibold text-slate-900 hover:text-blue-600"
                    >
                      {job.title}
                    </a>
                    {job.isIsrael === 1 && (
                      <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-blue-50 text-blue-700 border border-blue-200">
                        Israel
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1">
                    <Link
                      href={`/companies/${job.companySlug}`}
                      className="font-medium text-slate-700 hover:text-blue-600"
                    >
                      {job.companyName}
                    </Link>
                    <span>•</span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3" />
                      {job.location}
                    </span>
                    {job.department && (
                      <>
                        <span>•</span>
                        <span>{job.department}</span>
                      </>
                    )}
                    <span>•</span>
                    <span className="uppercase text-[10px] text-slate-400">
                      {job.atsProvider}
                    </span>
                  </div>
                </div>
              </div>
              <a
                href={job.applyUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 text-slate-700 hover:border-blue-500 hover:text-blue-600 shrink-0 self-start sm:self-center"
              >
                Apply <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
