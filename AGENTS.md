<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Design rules

- **Three-second rule.** Someone should understand what a screen is and what to do next within 3 seconds. Use icons and logos to make that faster, not just words.
- **Follow the industry standard.** When building a common pattern (sign-in, payments, wallets, "secured by"), match how leading products do it, including the brand marks people expect. Example: a "Protected by Privy" line uses Privy's official logo lockup (`src/components/privy-badge.tsx`), and "Continue with Google" or "Continue with Apple" show those logos.
- **Use official brand assets.** Take logos from the vendor's SDK or brand kit. Don't redraw them.
- **Two calls to action at most.** Never stack three or more buttons in one spot. A sign-in page gets one primary button and one secondary at most; "Forgot password" and similar go in as a text link, not a third button. The same applies to a row: the top bar holds the page title plus no more than two actions (Transfer and the avatar). Navigation lives in the icon rail (desktop) or the tab bar (phones); the Invest/Creator switch sits at the foot of the rail, like Coinbase's Advanced toggle. Anything else, such as "New index", lives in the navigation or on the page where it belongs, never repeated in several places.
- **Don't call the product a demo.** No "this is a demo", "simulated" or "demo balances" notices anywhere in the app. The exceptions are the Terms and Privacy pages, and chart labels that say the data isn't real price history.
- **Coinbase Advanced, one to one.** The app follows Coinbase Advanced's web layout and colours: near-black surfaces split by hairlines, white text with grey secondary text, an icon rail (icon over label), a second panel where a page needs one, and grey pill buttons. Mandate red replaces Coinbase blue, and only on primary CTAs and active states. No tinted or brown darks. The landing and sign-in pages keep their light design.
- **Wallet funding follows the standard Receive pattern.** Users fund their Privy wallet in the app: network picker, balance, QR code, address with Copy, a wrong-network warning, Privy's Add funds sheet as the primary action, and the "Protected by Privy" lockup. Never ask them to connect an outside wallet to fund.
- **Loading and empty states.** While data loads, show a skeleton shaped like the screen (`src/components/skeletons.tsx`), never a signed-out state or "Loading…" text: wait for both the session and Privy (`wallet.ready`) before deciding someone is signed out. Every list, table and panel that can be empty uses `EmptyState` from `src/components/ui.tsx`: an icon, a short title, one line of help and at most one action.
- **Focus.** Text fields show focus by turning their own border red, never with a second outline inside the border. Buttons and links keep the focus ring.
