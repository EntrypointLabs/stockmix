import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { SiteFooter } from "@/components/site-footer";
import { Nav } from "@/components/nav";
import { SiteMain } from "@/components/site-main";
import { MODE_BOOT } from "@/components/mode";
import { PwaSetup } from "@/components/pwa";
import { ResendTrades } from "@/components/resend-trades";
import { LIVE } from "@/lib/network";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  applicationName: "Stockmix",
  // Opened from the iPhone home screen: full screen, titled Stockmix, status bar matching the page.
  appleWebApp: { capable: true, title: "Stockmix", statusBarStyle: "default" },
  // Next writes only the standard tag; iOS before 16.4 still reads the Apple one to open full screen.
  other: { "apple-mobile-web-app-capable": "yes" },
  formatDetection: { telephone: false },
  title: "Stockmix: stock indexes you can describe, share and buy in one click",
  description:
    "Describe an index in plain words. Stockmix builds the basket from tokenized stocks on Base, shows its working, and only rebalances inside the rules you approve.",
};

/** Edge to edge under the notch (bars pad themselves with the safe-area insets); the keyboard resizes the layout. */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  // Invest is light; Creator pages switch this to the dark surface as the section changes (see applyMode).
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: MODE_BOOT }} />
      </head>
      <body className="min-h-dvh">
        <Nav />
        <SiteMain>{children}</SiteMain>
        <SiteFooter />
        <PwaSetup />
        {LIVE && <ResendTrades />}
      </body>
    </html>
  );
}
