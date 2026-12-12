"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Briefcase,
  Newspaper,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Plus,
  RefreshCw,
} from "lucide-react";

interface ExtractedForm {
  kind: "funding" | "acquisition";
  companyName: string;
  companyWebsite: string;
  sector: string;
  hqCity: string;
  tagline: string;
  roundType: string;
  announcedDate: string;
  amountUsd: string;
  postMoneyValuationUsd: string;
  leadInvestors: string;
  otherInvestors: string;
  acquirerName: string;
  summary: string;
  sourceUrl: string;
  extractionMode?: string;
}

const SECTORS = [
  "Cybersecurity",
  "AI & ML",
  "Cloud & Infra",
  "FinTech",
  "Defense & Autonomy",
  "HealthTech & Bio",
  "Web3 & Crypto",
  "Quantum & DeepTech",
  "SaaS & Productivity",
  "AdTech & MarTech",
  "Climate & Energy",
  "Other",
];

export function SyncAndExtractConsole({
  initialLogs,
}: {
  initialLogs: {
    id: number;
    syncType: string;
    status: string;
    itemsProcessed: number;
    message: string | null;
    createdAt: string;
  }[];
}) {
  const router = useRouter();

  // ATS Sync state
  const [atsLoading, setAtsLoading] = useState(false);
  const [atsResult, setAtsResult] = useState<{
    status: string;
    totalBoards: number;
    succeededBoards: number;
    totalJobs: number;
    reports: {
      companySlug: string;
      companyName: string;
      provider: string;
      boardToken: string;
      status: string;
      fetchedCount: number;
      israelCount: number;
      error?: string;
    }[];
  } | null>(null);

  // News Sync state
  const [newsLoading, setNewsLoading] = useState(false);
  const [newsResult, setNewsResult] = useState<{
    status: string;
    totalInserted: number;
    reports: {
      feed: string;
      status: string;
      fetched: number;
      inserted: number;
      error?: string;
    }[];
  } | null>(null);

  // AI Deal Extractor state
  const [articleUrl, setArticleUrl] = useState("");
  const [articleText, setArticleText] = useState("");
  const [provider, setProvider] = useState<"auto" | "gemini" | "openai">("auto");
  const [apiKey, setApiKey] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [form, setForm] = useState<ExtractedForm | null>(null);
  const [savingDeal, setSavingDeal] = useState(false);
  const [savedNotice, setSavedNotice] = useState<{
    companySlug: string;
    companyName: string;
  } | null>(null);

  async function runAtsSync() {
    setAtsLoading(true);
    try {
      const res = await fetch("/api/sync/jobs", { method: "POST" });
      const data = await res.json();
      setAtsResult(data);
      router.refresh();
    } finally {
      setAtsLoading(false);
    }
  }

  async function runNewsSync() {
    setNewsLoading(true);
    try {
      const res = await fetch("/api/sync/news", { method: "POST" });
      const data = await res.json();
      setNewsResult(data);
      router.refresh();
    } finally {
      setNewsLoading(false);
    }
  }

  async function runExtract(e: React.FormEvent) {
    e.preventDefault();
    setExtracting(true);
    setExtractError(null);
    setSavedNotice(null);
    try {
      const res = await fetch("/api/extract-deal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: articleUrl,
          text: articleText,
          provider,
          apiKey: apiKey.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setExtractError(data.error || "Extraction failed");
        return;
      }
      const ex = data.extracted;
      setForm({
        kind: ex.kind || "funding",
        companyName: ex.companyName || "",
        companyWebsite: ex.companyWebsite || "",
        sector: ex.sector || "AI & ML",
        hqCity: ex.hqCity || "Tel Aviv",
        tagline: ex.tagline || "",
        roundType: ex.roundType || "Series A",
        announcedDate: ex.announcedDate || new Date().toISOString().slice(0, 7),
        amountUsd: ex.amountUsd ? String(ex.amountUsd) : "",
        postMoneyValuationUsd: ex.postMoneyValuationUsd
          ? String(ex.postMoneyValuationUsd)
          : "",
        leadInvestors: (ex.leadInvestors || []).join(", "),
        otherInvestors: (ex.otherInvestors || []).join(", "),
        acquirerName: ex.acquirerName || "",
        summary: ex.summary || "",
        sourceUrl: ex.sourceUrl || articleUrl,
        extractionMode: ex.extractionMode,
      });
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : "Network error");
    } finally {
      setExtracting(false);
    }
  }

  async function commitDeal(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSavingDeal(true);
    setExtractError(null);
    try {
      const res = await fetch("/api/deals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: form.kind,
          companyName: form.companyName,
          companyWebsite: form.companyWebsite,
          sector: form.sector,
          hqCity: form.hqCity,
          tagline: form.tagline,
          roundType: form.roundType,
          announcedDate: form.announcedDate,
          amountUsd: form.amountUsd ? Number(form.amountUsd) : null,
          postMoneyValuationUsd: form.postMoneyValuationUsd
            ? Number(form.postMoneyValuationUsd)
            : null,
          leadInvestors: form.leadInvestors
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          otherInvestors: form.otherInvestors
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          acquirerName: form.acquirerName,
          summary: form.summary,
          sourceUrl: form.sourceUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setExtractError(data.error || "Failed to save deal");
        return;
      }
      setSavedNotice({
        companySlug: data.companySlug,
        companyName: form.companyName,
      });
      router.refresh();
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSavingDeal(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Live Sync Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* ATS Job Sync */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-blue-600" />
                Live ATS Job Sync
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Fetches live positions from Greenhouse, Lever, Ashby & Comeet
                for tracked Israeli startups.
              </p>
            </div>
            <button
              type="button"
              onClick={runAtsSync}
              disabled={atsLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${atsLoading ? "animate-spin" : ""}`}
              />
              {atsLoading ? "Syncing..." : "Sync Jobs"}
            </button>
          </div>

          {atsResult && (
            <div className="border-t border-slate-100 pt-3 space-y-2">
              <div className="text-xs font-semibold text-slate-800">
                Synced {atsResult.succeededBoards}/{atsResult.totalBoards} boards
                ({atsResult.totalJobs} total roles)
              </div>
              <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 text-xs">
                {atsResult.reports.map((r) => (
                  <div
                    key={r.companySlug}
                    className="py-1.5 flex items-center justify-between gap-2"
                  >
                    <span className="font-medium text-slate-700">
                      {r.companyName}{" "}
                      <span className="text-slate-400">({r.boardToken})</span>
                    </span>
                    {r.status === "ok" ? (
                      <span className="text-emerald-700 font-medium">
                        {r.fetchedCount} jobs ({r.israelCount} IL)
                      </span>
                    ) : (
                      <span className="text-rose-600 text-[11px]">
                        {r.error}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* RSS News Sync */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Newspaper className="w-4 h-4 text-indigo-600" />
                Live News & Deal Signal Feed
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Ingests Globes Tech RSS, Google News IL Funding, CTech, and
                Times of Israel tech signals and links them to companies.
              </p>
            </div>
            <button
              type="button"
              onClick={runNewsSync}
              disabled={newsLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60 shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${newsLoading ? "animate-spin" : ""}`}
              />
              {newsLoading ? "Fetching..." : "Fetch News"}
            </button>
          </div>

          {newsResult && (
            <div className="border-t border-slate-100 pt-3 space-y-2">
              <div className="text-xs font-semibold text-slate-800">
                Inserted {newsResult.totalInserted} new ecosystem signals
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {newsResult.reports.map((r) => (
                  <div
                    key={r.feed}
                    className="py-1.5 flex items-center justify-between gap-2"
                  >
                    <span className="font-medium text-slate-700">{r.feed}</span>
                    {r.status === "ok" ? (
                      <span className="text-emerald-700 font-medium">
                        {r.fetched} items / +{r.inserted} new
                      </span>
                    ) : (
                      <span className="text-rose-600 text-[11px]">
                        {r.error}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* AI Deal Extractor */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-violet-600" />
              AI Deal & Acquisition Extractor
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Paste a CTech / Globes / TechCrunch article URL or press release
              text. Extracts company, round, valuation, and investors (uses
              Gemini / OpenAI if configured, or built-in heuristic parser).
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              setForm({
                kind: "funding",
                companyName: "",
                companyWebsite: "",
                sector: "Cybersecurity",
                hqCity: "Tel Aviv",
                tagline: "",
                roundType: "Series A",
                announcedDate: new Date().toISOString().slice(0, 7),
                amountUsd: "",
                postMoneyValuationUsd: "",
                leadInvestors: "",
                otherInvestors: "",
                acquirerName: "",
                summary: "",
                sourceUrl: "",
                extractionMode: "manual",
              })
            }
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 text-slate-700 hover:bg-slate-50 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Manual Entry Form
          </button>
        </div>

        <form onSubmit={runExtract} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-6">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Article URL (optional)
              </label>
              <input
                type="url"
                value={articleUrl}
                onChange={(e) => setArticleUrl(e.target.value)}
                placeholder="https://www.calcalistech.com/..."
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg outline-none focus:border-blue-500"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Extractor Engine
              </label>
              <select
                value={provider}
                onChange={(e) =>
                  setProvider(e.target.value as "auto" | "gemini" | "openai")
                }
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white outline-none focus:border-blue-500"
              >
                <option value="auto">Auto (Env Key or Heuristic)</option>
                <option value="gemini">Gemini 2.5 Flash</option>
                <option value="openai">OpenAI GPT-4o-mini</option>
              </select>
            </div>
            <div className="md:col-span-3">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Optional API Key (session only)
              </label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="AIza... or sk-... (optional)"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Or paste funding / acquisition announcement text
            </label>
            <textarea
              rows={4}
              value={articleText}
              onChange={(e) => setArticleText(e.target.value)}
              placeholder='Example: "Tel Aviv cybersecurity startup Vexa Security raises $45 million Series A led by Cyberstarts and Sequoia Capital at a $220 million valuation..."'
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={extracting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-violet-600 text-white hover:bg-violet-700 disabled:opacity-60"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {extracting ? "Extracting..." : "Extract Structured Deal"}
            </button>
            {extractError && (
              <span className="text-xs text-rose-600 inline-flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5" />
                {extractError}
              </span>
            )}
          </div>
        </form>

        {savedNotice && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              Saved deal to SQLite for {savedNotice.companyName}!
            </span>
            <Link
              href={`/companies/${savedNotice.companySlug}`}
              className="font-semibold underline"
            >
              View Company Profile →
            </Link>
          </div>
        )}

        {form && (
          <form
            onSubmit={commitDeal}
            className="border-t border-slate-200 pt-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wider">
                Review & Commit to Database
              </h3>
              {form.extractionMode && (
                <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                  Mode: {form.extractionMode}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Deal Kind
                </label>
                <select
                  value={form.kind}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      kind: e.target.value as "funding" | "acquisition",
                    })
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="funding">Funding Round</option>
                  <option value="acquisition">Acquisition / Exit</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Company Name *
                </label>
                <input
                  required
                  value={form.companyName}
                  onChange={(e) =>
                    setForm({ ...form, companyName: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Sector
                </label>
                <select
                  value={form.sector}
                  onChange={(e) => setForm({ ...form, sector: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                >
                  {SECTORS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  {form.kind === "acquisition" ? "Acquirer Name" : "Round Type"}
                </label>
                {form.kind === "acquisition" ? (
                  <input
                    value={form.acquirerName}
                    onChange={(e) =>
                      setForm({ ...form, acquirerName: e.target.value })
                    }
                    placeholder="e.g. Palo Alto Networks"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                ) : (
                  <input
                    value={form.roundType}
                    onChange={(e) =>
                      setForm({ ...form, roundType: e.target.value })
                    }
                    placeholder="Series A"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                )}
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Amount (USD integer)
                </label>
                <input
                  type="number"
                  value={form.amountUsd}
                  onChange={(e) =>
                    setForm({ ...form, amountUsd: e.target.value })
                  }
                  placeholder="45000000"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Post-Money Valuation (USD integer)
                </label>
                <input
                  type="number"
                  value={form.postMoneyValuationUsd}
                  onChange={(e) =>
                    setForm({ ...form, postMoneyValuationUsd: e.target.value })
                  }
                  placeholder="220000000"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Announced Date (YYYY-MM)
                </label>
                <input
                  value={form.announcedDate}
                  onChange={(e) =>
                    setForm({ ...form, announcedDate: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  HQ City
                </label>
                <input
                  value={form.hqCity}
                  onChange={(e) => setForm({ ...form, hqCity: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Website
                </label>
                <input
                  value={form.companyWebsite}
                  onChange={(e) =>
                    setForm({ ...form, companyWebsite: e.target.value })
                  }
                  placeholder="https://..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="md:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Lead Investors (comma-separated)
                  </label>
                  <input
                    value={form.leadInvestors}
                    onChange={(e) =>
                      setForm({ ...form, leadInvestors: e.target.value })
                    }
                    placeholder="Cyberstarts, Sequoia Capital"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Participating Investors (comma-separated)
                  </label>
                  <input
                    value={form.otherInvestors}
                    onChange={(e) =>
                      setForm({ ...form, otherInvestors: e.target.value })
                    }
                    placeholder="Aleph, TLV Partners"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="md:col-span-3">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Summary / Notes
                </label>
                <input
                  value={form.summary}
                  onChange={(e) => setForm({ ...form, summary: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingDeal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {savingDeal ? "Saving..." : "Commit Deal to Database"}
            </button>
          </form>
        )}
      </div>

      {/* Sync History Log */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
        <h3 className="text-sm font-semibold text-slate-900 mb-3">
          Recent Sync Activity Log
        </h3>
        {initialLogs.length === 0 ? (
          <p className="text-xs text-slate-500">
            No sync runs recorded yet. Trigger ATS Job Sync or RSS News Sync
            above to pull live data.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {initialLogs.map((log) => (
              <div
                key={log.id}
                className="py-2 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                      log.status === "success"
                        ? "bg-emerald-50 text-emerald-700"
                        : log.status === "partial"
                        ? "bg-amber-50 text-amber-700"
                        : "bg-rose-50 text-rose-700"
                    }`}
                  >
                    {log.status}
                  </span>
                  <span className="font-semibold text-slate-700">
                    {log.syncType}
                  </span>
                  <span className="text-slate-600">{log.message}</span>
                </div>
                <span className="text-[11px] text-slate-400">
                  {new Date(log.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
