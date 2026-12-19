// @ts-check
import { defineConfig } from "astro/config";

/** Build-time switch (preview | production). Everything SEO-related keys off this one value. */
const SITE_ENV = process.env.SITE_ENV === "production" ? "production" : "preview";
const ORIGIN = SITE_ENV === "production" ? "https://zekemitry.com" : "https://zeke.innocloud.net";

export default defineConfig({
  site: ORIGIN,
  srcDir: "./app",
  outDir: process.env.OUT_DIR ?? "./dist",
  output: "static",
  trailingSlash: "ignore",
  build: {
    format: "directory",
    inlineStylesheets: "never", // strict CSP: style-src 'self'
  },
  devToolbar: { enabled: false },
  vite: {
    // cssMinify esbuild: lightningcss folds animation-timeline into the animation shorthand, which Chrome rejects.
    build: { assetsInlineLimit: 0, cssMinify: "esbuild" }, // assetsInlineLimit 0: strict CSP, no inlined module scripts
    define: {
      "import.meta.env.SITE_ENV": JSON.stringify(SITE_ENV),
      "import.meta.env.SITE_ORIGIN": JSON.stringify(ORIGIN),
      "import.meta.env.BUILD_YEAR": JSON.stringify(process.env.BUILD_YEAR ?? "2026"),
    },
  },
});
