"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { RefreshCw } from "lucide-react";

export function CompanySyncJobsButton({
  companySlug,
  provider,
}: {
  companySlug: string;
  provider: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function handleSync() {
    setLoading(true);
    setMsg(null);
    try {
      const res = await fetch(
        `/api/sync/jobs?company=${encodeURIComponent(companySlug)}`,
        { method: "POST" }
      );
      const data = await res.json();
      if (data.status === "ok") {
        setMsg(
          `Synced ${data.fetchedCount} roles (${data.israelCount} in Israel)`
        );
        router.refresh();
      } else {
        setMsg(data.error || "Sync failed");
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      {msg && <span className="text-xs text-slate-600">{msg}</span>}
      <button
        type="button"
        onClick={handleSync}
        disabled={loading}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 bg-white text-slate-700 hover:border-blue-500 hover:text-blue-600 disabled:opacity-60 transition-colors"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
        {loading ? "Scanning..." : `Rescan (${provider || "careers"})`}
      </button>
    </div>
  );
}
