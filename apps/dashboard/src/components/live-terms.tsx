import { FEE_NOTICE_DAYS } from "@/lib/fees";
import { Contact, LegalPage } from "./legal-page";

/** Terms for the app when it trades real stocks. What it says the app does is checked against the code; have a lawyer review the rest. */
export function LiveTerms() {
  return (
    <LegalPage title="Terms" intro="Stockmix lets you buy baskets of tokenized stocks on Base with your own wallet. By creating an account or using the site you agree to these terms.">
      <h2>1. This is real money</h2>
      <p>
        Buying an index swaps USDC in your wallet for tokenized stocks, which go straight to the same wallet. We never
        hold your USDC or your stocks. Trades on Base can’t be reversed. You can lose some or all of what you put in.
      </p>

      <h2>2. What you own</h2>
      <p>
        You own the stock tokens, not a share of a fund. Tokenized stocks are issued by third parties under their own
        terms, and may not give you a shareholder’s rights. They can trade above or below the underlying share, and may
        be paused, frozen or stop trading. Once bought, your stocks don’t change by themselves, even if the creator
        later changes the index.
      </p>

      <h2>3. How trades are made</h2>
      <p>
        Each stock is a separate trade, routed by KyberSwap across exchanges and market makers on Base that we don’t
        control. The review shows an estimate. Each trade goes through only if it returns no less than 1% below its final
        quote, so some stocks in an order can fill while others don’t. You keep what filled and can try the rest again.
        The part of an index held as cash simply stays in your wallet as USDC.
      </p>

      <h2>4. Not investment advice</h2>
      <p>
        Indexes are made by their creators, not by us. Nothing here is a recommendation to buy or sell, and past or
        backtested performance says nothing about future results. Prices come from public sources and may be delayed,
        incomplete or wrong.
      </p>

      <h2>5. Who can use it</h2>
      <p>
        You must be at least 18 and allowed to buy tokenized stocks where you live. They aren’t offered to US persons or
        in some other countries, and you may not use Stockmix to get around that. We may limit how much you can buy.
      </p>

      <h2>6. Creator fees</h2>
      <p>
        A creator fee of 0% to 5% is added to each buy and paid in USDC to the creator’s wallet in the same transaction.
        The review shows it before you confirm. Creators can lower it at any time, and raise it only with {FEE_NOTICE_DAYS} days’
        notice. A creator with no linked wallet isn’t paid one, and you aren’t charged. Fees aren’t refunded when you sell.
      </p>

      <h2>7. What you publish and share</h2>
      <p>
        An index’s name, description, rules, performance, number of stocks and largest holdings are public. The full list is
        shown to you and to people who buy it, unless you make it public. That doesn’t make it secret: trades on Base are
        public, and buyers may share what they see. Posts show your username, the index, whether you bought or sold, and
        your note, never the amount. Don’t publish anything unlawful or misleading, or post to move a price.
      </p>
      <p>
        Copying a post places one order of your own. It doesn’t follow what that person does next, and they may already
        have sold.
      </p>

      <h2>8. Your account and wallet</h2>
      <p>
        Keep your sign-in secure. Anyone who can sign in as you can move what’s in your Stockmix wallet. We can’t recover
        funds sent to a wrong address or network. We may remove indexes, posts or accounts that break these terms, but that
        never affects what’s in your wallet.
      </p>

      <h2>9. No warranty</h2>
      <p>
        The site is provided as is and may be unavailable, change or stop at any time. Your stocks stay in your wallet and
        can be moved or sold elsewhere. To the extent the law allows, we aren’t liable for losses from using it.
      </p>

      <h2>10. Changes and contact</h2>
      <p>We may update these terms; the date at the top shows the latest version. Questions go to <Contact />.</p>
    </LegalPage>
  );
}

export function LivePrivacy() {
  return (
    <LegalPage title="Privacy notice" intro="Stockmix collects as little as it can to run. This page lists what that is.">
      <h2>What we collect</h2>
      <ul>
        <li><strong>Sign-in details.</strong> Our sign-in provider Privy confirms who you are and gives us an app-specific
          identifier. We store a one-way fingerprint of it, not your email address or social profile.</li>
        <li><strong>Wallet addresses</strong> you link, including the wallet Privy creates for you.</li>
        <li><strong>Your trades</strong> made through Stockmix, the indexes you publish, and creator fees.</li>
        <li><strong>Your profile and feed.</strong> Your name and photo if you add them, who you follow, what you post and copy,
          and when you last looked.</li>
        <li><strong>Your country</strong>, worked out from your connection, to decide whether buying is available. We don’t store it.</li>
        <li><strong>A session cookie</strong> that keeps you signed in for up to seven days. We don’t use advertising or
          analytics cookies.</li>
      </ul>

      <h2>What’s public</h2>
      <p>Your username, photo, indexes, shared trades and follower count are visible to anyone. Creators can see the usernames of
        people who hold their index and the amounts. Everything your wallet does on Base is public and permanent, and
        someone may be able to connect your wallet to you.</p>

      <h2>Who processes it</h2>
      <ul>
        <li><strong>Privy</strong>: sign-in, your wallet and adding funds.</li>
        <li><strong>Vercel</strong>: hosting and storage.</li>
        <li><strong>KyberSwap</strong>: receives your wallet address and the amounts to route each trade.</li>
        <li><strong>A Base network provider</strong>: receives your wallet address to read balances and send trades.</li>
      </ul>
      <p>We don’t sell personal data or use it for advertising.</p>

      <h2>How long</h2>
      <p>We keep your data while you have an account. You can ask us to delete it at any time. Nobody can delete what is already on Base.</p>

      <h2>Your rights</h2>
      <p>You can ask to see, correct or delete the data we hold about you by contacting <Contact />.</p>
    </LegalPage>
  );
}
