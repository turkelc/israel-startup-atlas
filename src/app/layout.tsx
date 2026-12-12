import type { Metadata } from "next";
import "./globals.css";
import Link from "next/link";
import { Github, Linkedin } from "lucide-react";
import { Navbar } from "@/components/Navbar";

// Pages are rebuilt from the database at most once an hour (data changes nightly)
export const revalidate = 3600;

const DESCRIPTION =
  "Israeli startups, funding rounds, acquisitions, investors and open jobs. Every round linked to its source, updated daily.";

export const metadata: Metadata = {
  title: { default: "Israel Startup Atlas", template: "%s · Israel Startup Atlas" },
  description: DESCRIPTION,
  openGraph: { title: "Israel Startup Atlas", description: DESCRIPTION, images: ["/brand/primary-logo.png"], type: "website" },
  twitter: { card: "summary", title: "Israel Startup Atlas", description: DESCRIPTION, images: ["/brand/primary-logo.png"] },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen flex flex-col bg-slate-50 text-slate-900 antialiased">
        <Navbar />
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {children}
        </main>
        <footer className="border-t border-slate-200 bg-white mt-12">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
            <div className="flex items-center gap-2">
              <img src="/brand/icon.png" alt="" width={18} height={18} className="w-[18px] h-[18px] object-contain" />
              <span className="font-semibold text-navy">
                Israel Startup <span className="text-blue-600">Atlas</span>
              </span>
              <span className="hidden md:inline">· Every round linked to its source · Updated daily</span>
            </div>
            <div className="flex items-center gap-3">
              <Link href="/about" className="hover:text-blue-600">About &amp; methodology</Link>
              <span>·</span>
              <span>
                Built by{" "}
                <a href="https://www.linkedin.com/in/cemturkel" target="_blank" rel="noopener" className="font-medium text-navy hover:text-blue-600">
                  Cem Turkel
                </a>
              </span>
              <a href="https://www.linkedin.com/in/cemturkel" target="_blank" rel="noopener" aria-label="LinkedIn" className="hover:text-blue-600">
                <Linkedin className="w-3.5 h-3.5" />
              </a>
              <a href="https://github.com/turkelc" target="_blank" rel="noopener" aria-label="GitHub" className="hover:text-blue-600">
                <Github className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
