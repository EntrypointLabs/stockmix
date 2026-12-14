import type { Metadata } from "next";
import { Contact, LegalPage } from "@/components/legal-page";
import { LiveTerms } from "@/components/live-terms";
import { LIVE } from "@/lib/network";
import { FEE_NOTICE_DAYS } from "@/lib/fees";

export const metadata: Metadata = {
  title: "Terms | Stockmix",
  description: LIVE ? "The terms for using Stockmix." : "The terms for using the Stockmix demo.",
};

export default function Page() {
  if (LIVE) return <LiveTerms />;
  return (
    <LegalPage title="Terms" intro="Stockmix is a demonstration built for Base’s Stocks Maxxing Season. By creating an account or using the site you agree to these terms.">
      <h2>1. It’s a demo</h2>
      <p>
        Balances, orders, creator fees and performance history on this site are simulated. No real money or real
        securities change hands, and the demo buying power you receive has no cash value and can’t be withdrawn.
        Any on-chain features run on the Base Sepolia test network, using test tokens with no value.
      </p>

      <h2>2. Not investment advice</h2>
      <p>
        Indexes on Stockmix are made by their creators, not by us. Nothing on the site is a recommendation to buy or
        sell anything, and past or simulated performance says nothing about future results. Stock quotes come from
        public data sources and may be delayed, incomplete or wrong.
      </p>

      <h2>3. Who can use it</h2>
      <p>
        You must be at least 18. Tokenized stocks on Base are only offered to eligible people outside the United
        States, so Stockmix doesn’t offer trading of real tokenized stocks to US persons. The demo itself is for
        evaluation only.
      </p>

      <h2>4. Your account</h2>
      <p>
        Keep your sign-in secure and use your own email address or social account. Choose a username that isn’t
        offensive and doesn’t impersonate anyone. We may remove indexes, usernames or accounts that break these
        terms, and we may reset demo data at any time.
      </p>

      <h2>5. What you publish</h2>
      <p>
        When you publish an index, its name, public description, themes, rules (weight cap, cash reserve, rebalancing
        permission and creator fee), number of holdings, largest one or two holdings and simulated performance become
        public, and anyone with the link can view them. The full list of holdings, their weights and your original
        description are shown only to you and to people who buy the index, unless you choose to make the basket public.
        Don’t publish anything unlawful, misleading or that you don’t have the right to share.
      </p>
      <p>
        Sharing a trade posts your username, the index, whether you bought or sold, when, and any note you write. It
        never shows the amount. Posts are public, you can remove your own at any time, and we may remove any that break
        these terms. Don’t post to mislead people about an index or to move its price.
      </p>
      <p>
        Hiding the basket on Stockmix doesn’t make it secret. Buyers can see it and may share it, and the performance
        chart reflects it. An index published as a vault on Base Sepolia lists its tokens on a public blockchain, where
        anyone can read them.
      </p>

      <h2>6. Buying an index and creator fees</h2>
      <p>
        Before you buy, the index page and the order review show the creator fee, the rules, the number of stocks, the
        cash reserve and the largest holdings. By confirming, you agree to buy a basket whose full list of holdings you
        see only after the order fills; it then stays visible to you, even after you sell. If that isn’t enough to
        decide, don’t buy.
      </p>
      <p>
        Copying someone’s post places one order of your own, for the amount you choose, at the current price. It doesn’t
        follow what they do next. The decision is yours: their post isn’t advice, and they may already have sold.
      </p>
      <p>
        A creator fee of 0% to 5% of the order is added to each purchase and credited to the creator. Creators can lower
        their fee at any time, with immediate effect. They can raise it only with {FEE_NOTICE_DAYS} days’ notice shown on the index
        page. You never pay more than the fee shown when you confirm an order: if it has changed, we ask you to review the
        order again.
      </p>
      <p>
        An index published on Base Sepolia can also have a Uniswap pool, which anyone may open. Trades there are filled
        by the index’s vault at prices from its oracle, and go through Uniswap’s contracts, which we don’t control. A
        sale can return less than the estimate, by up to 1%, or not go through.
        You can still redeem your shares from the vault for the tokens inside.
      </p>

      <h2>7. Cards</h2>
      <p>
        Making a card takes its amount, plus any creator fee, from your balance. The index is bought at its price when
        someone claims the card, so the card is worth the amount printed on it at that moment. A card with several
        indexes gives each person one of them at random, always for the same amount. Each account can claim a link once.
        You can take back any card nobody has claimed, and its full cost returns to your balance. Cards can’t be made
        or claimed in the United States.
      </p>
      <p>
        If you send a card to one person, only the account that has verified that email address, or linked that wallet,
        can claim it or read its message. Check the address before you send. Otherwise anyone who has the link or the
        printed code can open the card, read its message and claim it, so treat the link like cash.
      </p>
      <p>
        A card paid from your wallet is held by a contract on Base Sepolia. It buys index shares when you make it, so
        its value moves with the index until it is claimed, and taking it back returns the shares, not the USDC. Its
        index, amount, design and details, and any wallet it is for, are public on that network. Names, messages and
        email addresses are not. The private key in its link isn’t sent to us, so we can’t recover a lost link.
      </p>

      <h2>8. No warranty</h2>
      <p>
        The site is provided as is, without any warranty, and may be unavailable, change or stop at any time. To the
        extent the law allows, we aren’t liable for any loss arising from your use of the demo.
      </p>

      <h2>9. Changes and contact</h2>
      <p>
        We may update these terms; the date at the top shows the latest version. Questions go to <Contact />.
      </p>
    </LegalPage>
  );
}
