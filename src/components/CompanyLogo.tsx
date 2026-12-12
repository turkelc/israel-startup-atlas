"use client";

import { useState } from "react";

const COLORS = [
  "bg-blue-600",
  "bg-indigo-600",
  "bg-emerald-600",
  "bg-violet-600",
  "bg-cyan-600",
  "bg-rose-600",
  "bg-amber-600",
];

function pickColor(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return COLORS[Math.abs(hash) % COLORS.length];
}

export function CompanyLogo({
  name,
  domain,
  size = "md",
}: {
  name: string;
  domain?: string;
  size?: "sm" | "md" | "lg";
}) {
  const [imgFailed, setImgFailed] = useState(false);

  const dims =
    size === "lg"
      ? "w-14 h-14 text-lg rounded-xl"
      : size === "sm"
      ? "w-7 h-7 text-[11px] rounded-md"
      : "w-9 h-9 text-xs rounded-lg";

  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("");

  if (domain && !imgFailed) {
    return (
      <div
        className={`${dims} shrink-0 bg-white border border-slate-200 flex items-center justify-center overflow-hidden p-1`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`/api/logo?d=${encodeURIComponent(domain.toLowerCase())}`}
          alt={`${name} logo`}
          className="w-full h-full object-contain"
          onError={() => setImgFailed(true)}
        />
      </div>
    );
  }

  return (
    <div
      className={`${dims} ${pickColor(
        name
      )} shrink-0 text-white font-bold flex items-center justify-center`}
    >
      {initials || "?"}
    </div>
  );
}
