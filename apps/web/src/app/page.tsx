import type { Metadata } from "next";
import { Inter_Tight } from "next/font/google";
import { Landing } from "@/components/landing";
import "./landing.css";

const landingFont = Inter_Tight({ subsets: ["latin"], variable: "--font-landing" });

export const metadata: Metadata = {
  title: "Stockmix | Stock indexes on Base",
  description: "Build a basket of stocks, set the weights, and share it as one index. Explore and trade indexes built by others.",
};

export default function Page() {
  return <Landing fontClass={landingFont.variable} />;
}
