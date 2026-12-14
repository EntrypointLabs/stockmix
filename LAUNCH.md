# Launch checklist

What has to happen before real people put real money into Stockmix on Base mainnet. Written 13 December 2026.

## Where we are

**The own-wallet version is built, and switched off.** Set `NEXT_PUBLIC_STOCKMIX_LIVE=1` and rebuild to turn it on. With it on:

- Buy, Sell and Copy swap the person's own USDC for the stocks, through KyberSwap. The stocks land in their wallet.
- The $10,000 of made-up money is gone. Portfolio and Orders come from confirmed trades on Base.
- Gift cards, vaults and selling on Uniswap are hidden.

It has been tested against Base's live prices with pretend balances. **No real trade has been made yet**, and signing in with Privy has not been tested in this mode.

With it off, the app works as before, with $10,000 of made-up money on the Base Sepolia test network.

## The smallest real launch (recommended)

**Buy each index straight into the person's own wallet.** They press Buy, and the app swaps their USDC for the stocks in the index. The stocks land in their wallet, not in a contract of ours.

| | Into their own wallet (start here) | Through our vaults (later) |
|---|---|---|
| Who holds the stocks | The buyer | Our contract |
| Our contract needs an audit | No, if we add no contract | Yes |
| Stocks available | Any with a live quote (112 today) | Only those with an on-chain price feed too (about 25) |
| Feed, follow, copy, leaderboard | Work | Work |
| Gift cards, selling an index on Uniswap | Wait for vaults | Work |

Start with people you invite, a small limit per person, and only stocks that can really be bought and sold.

## What only you can do

Needed before the first real trade:

- [x] **Choose the launch version**: own wallet first.
- [ ] **Talk to a lawyer who knows securities.** Ask: can we offer baskets of these tokens, can creators earn fees on them, which countries must we block, what do we have to ask people, and what must Terms and Privacy say? The tokens can't be offered to people in the US. This is the one item that can stop the launch.
- [ ] **Contact the Base team** through [base.org/stocks](https://www.base.org/stocks), which offers help to apps adding these stocks. Ask for the list of blocked countries too.
- [ ] **Agree terms with KyberSwap**, which the app now uses for every swap: commercial use, and how many requests we can make. Without a key, our tests were cut off after about 26 requests in 10 seconds, shared by everyone using the app. A three-stock buy needs at least nine, so a few people buying at once would already be too many.
- [ ] **Privy**: set up a production app with our real domain, turn on gas sponsorship and funding, and add a payment method. Without sponsorship, people need a little ETH to trade.
- [ ] **Buy a domain**, and check the Vercel plan allows commercial use.
- [ ] **Get a licensed source for stock prices.** The closing prices come from Yahoo Finance, which we have no licence to use commercially.
- [ ] **Create accounts** for a hosted Postgres database, a private Base RPC and error alerts.
- [ ] **Fund a test wallet** with about $100 of USDC for the first real trades. You press the buttons.
- [ ] **Pick a support email** and who answers it.

Needed later, for vaults, gift cards and Uniswap:

- [ ] **Book a contract audit.** Published prices run about $10,000 to $100,000, over 3 to 6 weeks.
- [ ] **Set up a multisig or hardware wallet** to own the contracts. Never paste its key into a chat or a file.

## What I build for the first launch

Money:

- [x] Remove the $10,000 starting balance; show the wallet's real USDC and stocks
- [x] Buy, sell and copy as real swaps, with the amount, trading cost and creator fee shown before confirming. Each swap fails rather than return over 1% less than quoted
- [x] Handle a basket where one swap fails: show what was bought and let the person retry or sell back
- [x] Creator fees paid in USDC from real trades
- [x] Feed, portfolio, orders and profiles built from confirmed on-chain trades
- [x] Spending limit per person, and a switch that stops all buying

Stocks:

- [x] Every listed stock has a price and a chart
- [x] Check which stocks can be bought and sold right now, mark them, and stop people publishing an index nobody can buy
- [x] Refuse a trade when the quote is too far from the stock's own price

Safety:

- [x] Move the app from Base Sepolia to Base; remove test faucets and the gas handouts from our key
- [ ] Block every restricted country. The app can block any list, but only the US is on it until you have the full one
- [ ] Ask people to confirm they're allowed to buy; screen wallets against sanctions lists
- [ ] Move the database from one shared file to Postgres with backups
- [ ] Limit how often each person can call the app
- [ ] Report and block for posts and people
- [ ] Error alerts, and a written plan for when something breaks
- [ ] New Terms and Privacy from the lawyer's answers. I wrote factual drafts for the live version; they are not legal advice

Good to know:

- A basket needs one approval plus one trade per stock, so an outside wallet like MetaMask asks several times. The built-in Stockmix wallet is meant to do it without asking.
- Someone who holds enough USDC could work out a hidden basket by starting a buy and reading the trades. Anyone can also read them on Base once a buyer has traded.
- Stocks only count towards an index if they were bought through Stockmix.

Then test in this order: you with $5 trades, five to ten invited people, everyone.

## Before vaults, gift cards and Uniswap go live

- [ ] Real price feeds (Chainlink), with rules for old prices, weekends and paused feeds
- [ ] Real exchange routes in place of the fake one, and the 8 decimals these tokens use
- [ ] **Fix cashing out:** today one frozen stock blocks the whole withdrawal. People must get the rest and claim that one later
- [ ] Deposit limits, a pause for new deposits, and a way to change a route or price feed
- [ ] Separate keys for publishing, gift cards and gas. One key does all three today
- [ ] Audit, fixes, a check of the fixes, then deployment

## Later

- [ ] Leaderboard ranked by returns, counting real trades only

## Which stocks can really be bought

Asked KyberSwap's router for live quotes on all 498 Coinbase stocks on Base, on Sunday 13 December 2026. These are quotes; no trade was made.

- **112** could be bought and sold with $100 within 2% of the stock's price. 97 stayed within 2% on a $10,000 buy.
- Boeing and Boot Barn are in. Jack in the Box, Symbotic and Box had no route at all.
- Many of these, Boeing included, depend on one market maker (Fermi). If it stops quoting, they can't be traded, so the app has to keep checking.

<details><summary>The 112</summary>

AAL, AAOI, AAPL, ADI, AFRM, AMC, AMD, AMZN, ANET, ANT, APP, ASTS, AUR, AVGO, AXON, BA, BAC, BE, BOOT, BRK.B, BROS, CAVA, CHWY, CLOV, CMCSA, CMG, CORZ, CRCL, CRM, CVNA, DASH, DUOL, ENPH, FIGR, FSLR, GAP, GE, GILD, GME, GOOGL, HIMS, HPQ, IBRX, INTC, INTU, IONQ, ISRG, JNJ, KO, KODK, KSS, LITE, LLY, LRCX, LULU, LUNR, LUV, LYFT, MARA, MCD, META, MNST, MP, MRK, MRNA, MRVL, MSFT, MSTR, MU, NEM, NFLX, NOW, NVDA, OKLO, ON, OPEN, ORCL, PL, PLNT, PLTR, PYPL, PZZA, QCOM, RDDT, RDW, RGTI, RKT, RUN, RXRX, SKHY, SNDK, SNOW, SOFI, SONY, SOUN, SPCX, TAP, TSLA, TTWO, UAA, UBER, ULTA, UNH, VKTX, VRT, VRTX, VST, WDC, WEN, WOLF, WULF, YUM

</details>

**xStocks doesn't fill the gap.** It lists 1,557 tokens, Boeing among them, but its current tokens aren't on Base: only 17 older ones are. On Solana, where they trade most, 12 had over $250,000 in trading pools and Boeing had none.
