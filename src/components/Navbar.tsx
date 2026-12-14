"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  Compass,
  TrendingUp,
  Users,
  Briefcase,
  Info,
  Activity,
} from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: Compass },
  { href: "/companies", label: "Companies", icon: Building2 },
  { href: "/rounds", label: "Funding & Exits", icon: TrendingUp },
  { href: "/investors", label: "Investors", icon: Users },
  { href: "/jobs", label: "Open Jobs", icon: Briefcase },
  { href: "/signals", label: "GTM Intelligence", icon: Activity },
  { href: "/about", label: "About", icon: Info },
];

/** showSignals: the Growth Signals link appears only once a batch has been imported. */
export function Navbar({ showSignals = false }: { showSignals?: boolean }) {
  const pathname = usePathname();
  const items = NAV_ITEMS.filter((i) => showSignals || i.href !== "/signals");

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2.5 shrink-0">
              <img src="/brand/logo-horizontal.png" alt="Israel Startup Atlas" width={168} height={32} className="h-8 w-auto" />
            </Link>

            <nav className="hidden lg:flex items-center gap-1">
              {items.map((item) => {
                const active =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      active
                        ? "bg-blue-50 text-blue-700"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>
        </div>

        {/* Mobile Nav */}
        <nav className="flex lg:hidden items-center gap-1 overflow-x-auto pb-2 -mx-1 px-1">
          {items.map((item) => {
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                  active
                    ? "bg-blue-50 text-blue-700"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
