import type { MetadataRoute } from "next";

/** The install manifest: Stockmix opens full screen from the home screen, straight into Portfolio. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Stockmix",
    short_name: "Stockmix",
    description: "Describe a stock index in plain words, then share it and buy it in one tap.",
    start_url: "/portfolio?source=pwa",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    categories: ["finance", "business"],
    icons: [
      { src: "/pwa/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/pwa/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // Long-press the home screen icon to jump straight to these.
    shortcuts: [
      { name: "Markets", short_name: "Markets", url: "/explore?source=pwa", icons: [{ src: "/pwa/icon-192.png", sizes: "192x192" }] },
      { name: "Transfer", short_name: "Transfer", url: "/transfer?source=pwa", icons: [{ src: "/pwa/icon-192.png", sizes: "192x192" }] },
      { name: "Create an index", short_name: "Create", url: "/create?source=pwa", icons: [{ src: "/pwa/icon-192.png", sizes: "192x192" }] },
    ],
    // Shown in Android's richer install sheet and on desktop.
    screenshots: [
      { src: "/pwa/screen-markets.png", sizes: "1170x2532", type: "image/png", form_factor: "narrow", label: "Markets: every index, its price and how it moved" },
      { src: "/pwa/screen-index.png", sizes: "1170x2532", type: "image/png", form_factor: "narrow", label: "An index: what it holds and how to buy it" },
      { src: "/pwa/screen-wide.png", sizes: "2560x1600", type: "image/png", form_factor: "wide", label: "Stockmix on a computer" },
    ],
  };
}
