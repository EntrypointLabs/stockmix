# Stockmix brand assets

The Stockmix logo is the Mooncap mark beside the lowercase wordmark. Every file here is shared by the website and the dashboard.

| Folder | What it holds | Use it for |
|---|---|---|
| `assets/mark` | The Mooncap on its own, in white, black, red and `currentColor` | Anywhere the mark stands alone |
| `assets/wordmark` | "stockmix" as outlined Inter Bold | Places with no room for the mark |
| `assets/lockup` | Mark and wordmark together | Headers, footers, emails, decks |
| `assets/tile` | The mark on a rounded square | App icons and store listings |
| `assets/social` | Square avatars, the OG image (1200×630) and the X banner (1500×500) | Social profiles and link previews |
| `assets/favicon` | `favicon.ico`, `icon.svg`, `apple-icon.png`, 192 and 512 PNGs | Browser tabs and home screens |

## Colours

| Name | Value |
|---|---|
| Red | `#e5484d` |
| Ink | `#0a0b0d` |
| White | `#ffffff` |

## Rules

- In the product, use the single-colour lockup: white on dark surfaces, ink on light ones.
- The red tile is for icons and avatars. Don't put the red tile on a red background.
- Keep clear space around the logo equal to the height of the Mooncap's stem.
- Don't recolour, outline, rotate or stretch the mark, and don't redraw the wordmark in another typeface.

## Favicons

Next.js serves icons from each app's `src/app` folder, so `favicon.ico`, `icon.svg` and `apple-icon.png` are copied there from `assets/favicon`. When the icon changes, update the copies in `apps/web/src/app` and `apps/dashboard/src/app`.
