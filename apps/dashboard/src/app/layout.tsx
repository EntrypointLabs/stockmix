import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { SiteFooter } from "@/components/site-footer";
import { Nav } from "@/components/nav";
import { SiteMain } from "@/components/site-main";
import { MODE_BOOT } from "@/components/mode";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Stockmix: stock indexes you can describe, share and buy in one click",
  description:
    "Describe an index in plain words. Stockmix builds the basket from tokenized stocks on Base, shows its working, and only rebalances inside the rules you approve.",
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
      </body>
    </html>
  );
}
