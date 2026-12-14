import type { Metadata } from "next";
import { Contact, LegalPage } from "@/components/legal-page";
import { LivePrivacy } from "@/components/live-terms";
import { LIVE } from "@/lib/network";

export const metadata: Metadata = {
  title: "Privacy | Stockmix",
  description: LIVE ? "What Stockmix collects, why, and who processes it." : "What the Stockmix demo collects, why, and who processes it.",
};

export default function Page() {
  if (LIVE) return <LivePrivacy />;
  return (
    <LegalPage title="Privacy notice" intro="Stockmix collects as little as it can to run a working demo. This page lists what that is.">
      <h2>What we collect</h2>
      <ul>
        <li><strong>Sign-in details.</strong> With email-code, Google or Apple sign-in, our sign-in provider Privy
          confirms who you are and gives us an app-specific identifier. We store a one-way fingerprint of that
          identifier, not your email address or social profile. With a demo password account we store your email,
          your username and a salted hash of your password.</li>
        <li><strong>Your activity in the demo.</strong> Indexes you publish, simulated orders, positions, balances and
          creator fees.</li>
        <li><strong>Cards you send.</strong> The names, message and details you write, and the email or wallet address
          of the person a card is for, if you give one. We use that address only to check who may claim the card. People
          who claim by email have it confirmed by Privy; we don’t add it to their account.</li>
        <li><strong>Your activity in the feed.</strong> Who you follow, the trades you choose to share and their notes,
          which posts you copied, and when you last looked.</li>
        <li><strong>A session cookie</strong> that keeps you signed in for up to seven days. We don’t use advertising
          or analytics cookies.</li>
        <li><strong>A wallet address</strong>, only if you choose to connect a wallet for the testnet vault. Anything
          you do on-chain is public on the Base Sepolia network.</li>
      </ul>

      <h2>Why</h2>
      <p>To sign you in, run the demo, show creators who holds their index, and keep the service secure. We don’t sell
        personal data or use it for advertising.</p>

      <h2>What’s public</h2>
      <p>Your username and profile photo, the indexes you publish, the trades you share and how many people follow you
        are visible to anyone. Trades stay private unless you share them, and a shared trade never shows its amount.
        People can see how many copied their post, but not who. Creators can see the usernames of people
        who hold their index and the amounts they hold.</p>

      <h2>Who processes it</h2>
      <ul>
        <li><strong>Privy</strong>: sign-in by email code, Google and Apple.</li>
        <li><strong>Vercel</strong>: hosting, and storage of the demo database.</li>
        <li><strong>Coinbase</strong>: public stock price data. Your browser doesn’t send it personal data.</li>
      </ul>

      <h2>How long</h2>
      <p>Demo data is kept for the length of the competition and its judging, then deleted. It may also be reset
        earlier. You can ask us to delete your account at any time.</p>

      <h2>Your rights</h2>
      <p>You can ask to see, correct or delete the data we hold about you by contacting <Contact />.</p>
    </LegalPage>
  );
}
