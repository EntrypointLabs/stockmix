import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Keeps this app's assets apart from the dashboard's when the dashboard serves the landing on its own domain.
  assetPrefix: "/web-static",
  images: { path: "/web-static/_next/image" },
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
};

export default nextConfig;
