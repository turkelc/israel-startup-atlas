"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

export function AutoSyncWatcher({
  active,
}: {
  active: boolean;
}) {
  const router = useRouter();
  const wasSyncing = useRef(active);

  useEffect(() => {
    let cancelled = false;

    async function check() {
      try {
        const res = await fetch("/api/sync/status", { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        const isNowSyncing = Boolean(data.jobsSyncing || data.newsSyncing);

        if (wasSyncing.current && !isNowSyncing) {
          wasSyncing.current = false;
          router.refresh();
          return;
        }
        wasSyncing.current = isNowSyncing;

        if (isNowSyncing && !cancelled) {
          setTimeout(check, 3500);
        }
      } catch {
        // Ignore transient errors
      }
    }

    if (active) {
      const timer = setTimeout(check, 3000);
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    }
  }, [active, router]);

  return null;
}
