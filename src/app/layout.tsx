import type { Metadata } from "next";
import "./globals.css";
import Link from "next/link";
import Script from "next/script";
import { Github, Linkedin } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { hasLiveSignalsBatch } from "@/lib/signals-source";
import { DigestSubscribe } from "@/components/DigestSubscribe";
import { digestFormUrl } from "@/lib/digest-form";
import { SITE_DESCRIPTION, SITE_URL } from "@/lib/site";

// Analytics: set NEXT_PUBLIC_GA_ID in Vercel to a Tag Manager container (GTM-XXXXXXX) or a GA4 ID (G-XXXXXXXXXX); nothing loads when empty
const GA_ID = process.env.NEXT_PUBLIC_GA_ID;

// Pages are rebuilt from the database at most once an hour (data changes nightly)
export const revalidate = 3600;

const DESCRIPTION = SITE_DESCRIPTION;

export const metadata: Metadata = {
  // Absolute URLs (canonical, Open Graph, images) use the site address, on every host the site is served from.
  metadataBase: new URL(SITE_URL),
  title: { default: "Israel Startup Atlas", template: "%s · Israel Startup Atlas" },
  description: DESCRIPTION,
  openGraph: { title: "Israel Startup Atlas", description: DESCRIPTION, images: ["/brand/primary-logo.png"], type: "website" },
  twitter: { card: "summary", title: "Israel Startup Atlas", description: DESCRIPTION, images: ["/brand/primary-logo.png"] },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen flex flex-col bg-slate-50 text-slate-900 antialiased">
        {GA_ID?.startsWith("GTM-") ? (
          <>
            <Script id="gtm" strategy="afterInteractive">
              {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${GA_ID}');`}
            </Script>
            <noscript>
              <iframe src={`https://www.googletagmanager.com/ns.html?id=${GA_ID}`} height="0" width="0" style={{ display: "none", visibility: "hidden" }} />
            </noscript>
          </>
        ) : GA_ID ? (
          <>
            <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} strategy="afterInteractive" />
            <Script id="ga" strategy="afterInteractive">
              {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${GA_ID}');`}
            </Script>
          </>
        ) : null}
        <Navbar showSignals={await hasLiveSignalsBatch()} />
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
              {digestFormUrl() && (
                <>
                  <span>·</span>
                  <DigestSubscribe variant="link" />
                </>
              )}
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
