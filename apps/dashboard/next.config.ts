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
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    if (!webOrigin) return [];
    return ["/web-static/:path+", "/landing/:path+"].map((source) => ({ source, destination: `${webOrigin}${source}` }));
  },
};

export default nextConfig;
