import type { NextConfig } from "next";

/** Set to the web app's origin to serve the landing page from this app's domain. */
const webOrigin = process.env.WEB_ORIGIN?.trim().replace(/\/+$/, "");

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // A restored build cache can keep an older globals.css body, shipping pages without their styles.
  experimental: { turbopackFileSystemCacheForBuild: false },
  turbopack: {
    rules: {
      // Only the Tailwind entry file: matching every stylesheet would turn CSS modules into global CSS.
      "globals.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    // The service worker must never be served from a cache, or a fix to it can take a day to reach phones.
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
  async rewrites() {
    if (!webOrigin) return [];
    return ["/web-static/:path+", "/landing/:path+"].map((source) => ({ source, destination: `${webOrigin}${source}` }));
  },
};

export default nextConfig;
