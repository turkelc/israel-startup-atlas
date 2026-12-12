import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Brand palette (Israel Startup Atlas): Deep Navy, Primary Blue, Sky Blue, Slate Gray, Light Neutral
        navy: "#0B1F44",
        sky: { DEFAULT: "#93C5FD" },
        slate: { 50: "#F5F7FB", 900: "#0B1F44" },
        ink: {
          950: "#0B1120",
          900: "#0F172A",
          800: "#1E293B",
          700: "#334155",
          500: "#64748B",
        },
        brand: {
          50: "#EFF6FF",
          100: "#DBEAFE",
          500: "#2563EB",
          600: "#1D4ED8",
          700: "#1E40AF",
        },
      },
    },
  },
  plugins: [],
};
export default config;
