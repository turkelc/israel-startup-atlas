import type { NextConfig } from "next";
import { legacyRedirects } from "./src/lib/site";

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || ".next",
  serverExternalPackages: ["better-sqlite3"],
  images: {
    unoptimized: true,
  },
  // israel-startup-atlas.vercel.app → the site address (pages only; see src/lib/site.ts)
  async redirects() {
    return legacyRedirects();
  },
};

export default nextConfig;
