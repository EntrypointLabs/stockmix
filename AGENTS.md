<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Design rules

- **Three-second rule.** Someone should understand what a screen is and what to do next within 3 seconds. Use icons and logos to make that faster, not just words.
- **Follow the industry standard.** When building a common pattern (sign-in, payments, wallets, "secured by"), match how leading products do it, including the brand marks people expect. Example: a "Protected by Privy" line uses Privy's official logo lockup (`src/components/privy-badge.tsx`), and "Continue with Google" or "Continue with Apple" show those logos.
- **Use official brand assets.** Take logos from the vendor's SDK or brand kit. Don't redraw them.
- **Two calls to action at most.** Never stack three or more buttons in one spot. A sign-in page gets one primary button and one secondary at most; "Forgot password" and similar go in as a text link, not a third button. The same applies to a row: the top bar holds the page title plus no more than two actions (the avatar, and on phones the Invest/Creator switch). Navigation lives in the sidebar (desktop) or the tab bar (phones). Anything else, such as "New index", lives in the navigation or on the page where it belongs, never repeated in several places.
- **Don't call the product a demo.** No "this is a demo", "simulated" or "demo balances" notices anywhere in the app. The exceptions are the Terms and Privacy pages, and chart labels that say the data isn't real price history.
