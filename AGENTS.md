## Repository layout

A pnpm workspace with two Next.js apps and three small packages:

- `apps/web`: the public landing page (light). Port 3000.
- `apps/dashboard`: the signed-in product, sign-in, Terms, Privacy and every API route (dark shell). Port 3001.
- `packages/ui`: design tokens and base CSS both apps import. `packages/config`: the URLs that link the apps and the session cookie name.
- `contracts`: Solidity sources, ABIs and deployments, imported by the dashboard as `@mandate/contracts`.

Links from one app to the other are plain `<a>` tags built with `webUrl()` or `dashboardUrl()` from `@mandate/config`, never `next/link` and never a hardcoded host.

Next.js is installed per app, so its agent rules live in `apps/web/AGENTS.md` and `apps/dashboard/AGENTS.md`, where `next dev` writes and refreshes them. Read the one for the app you are changing before writing Next.js code.

## Design rules

- **Three-second rule.** Someone should understand what a screen is and what to do next within 3 seconds. Use icons and logos to make that faster, not just words.
- **Follow the industry standard.** When building a common pattern (sign-in, payments, wallets, "secured by"), match how leading products do it, including the brand marks people expect. Example: a "Protected by Privy" line uses Privy's official logo lockup (`apps/dashboard/src/components/privy-badge.tsx`), and "Continue with Google" or "Continue with Apple" show those logos.
- **Use official brand assets.** Take logos from the vendor's SDK or brand kit. Don't redraw them.
- **Two calls to action at most.** Never stack three or more buttons in one spot. A sign-in page gets one primary button and one secondary at most; "Forgot password" and similar go in as a text link, not a third button. The same applies to a row: the top bar holds the page title plus no more than two actions (Transfer and the avatar). Navigation lives in the icon rail (desktop) or the tab bar (phones); the Invest/Creator switch sits at the foot of the rail, like Coinbase's Advanced toggle. Anything else, such as "New index", lives in the navigation or on the page where it belongs, never repeated in several places.
- **Don't call the product a demo.** No "this is a demo", "simulated" or "demo balances" notices anywhere in the app. The exceptions are the Terms and Privacy pages, and chart labels that say the data isn't real price history.
- **Coinbase Advanced, one to one.** The app follows Coinbase Advanced's web layout and colours: flat surfaces split by hairlines, neutral greys for secondary text, an icon rail (icon over label), a second panel where a page needs one, and grey pill buttons. Stockmix red replaces Coinbase blue, and only on primary CTAs and active states. No tinted or brown surfaces.
- **Invest is light, Creator is dark.** The two sections must look different at a glance: Invest uses the light palette and Creator the dark one (`data-theme` in `packages/ui/tokens.css`). Use the colour tokens, never a hardcoded hex that only works in one palette. Switching sections swaps the palette and navigation in the same frame as the press, with the new palette growing as a circle from the toggle; it never waits for the route to load. The landing and sign-in pages keep their own light design.
- **Wallet funding follows the standard Receive pattern.** Users fund their Privy wallet in the app: network picker, balance, QR code, address with Copy, a wrong-network warning, Privy's Add funds sheet as the primary action, and the "Protected by Privy" lockup. Never ask them to connect an outside wallet to fund.
- **Loading and empty states.** While data loads, show a skeleton shaped like the screen (`apps/dashboard/src/components/skeletons.tsx`), never a signed-out state or "Loading…" text. Every app route has a `loading.tsx` with its skeleton so a navigation shows something at once: wait for both the session and Privy (`wallet.ready`) before deciding someone is signed out. Every list, table and panel that can be empty uses `EmptyState` from `apps/dashboard/src/components/ui.tsx`: an icon, a short title, one line of help and at most one action.
- **Focus.** Text fields show focus by turning their own border red, never with a second outline inside the border. Buttons and links keep the focus ring.
