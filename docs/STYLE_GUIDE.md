# Swish Quest style guide

What the site looks like today, read from `src/styles/` on 2026-12-28 (the admin page left out). The values live in the
code: colours, fonts, corner and shadow in `src/styles/theme.css`, buttons, chips, cards and fields in
`src/styles/ui.css`, the hero in `src/styles/LandPage.css`. When this page and the code differ, the code is right.
Rules for games: `docs/GAME_DESIGN_CONSTRAINTS.md`. Rules for pages: `docs/constraints/UI_SHELL_CONSTRAINTS.md`.
Marketing reuses these files through `docs/marketing/brand/brand.css`.

## Colour
The site runs dark. Orange is the only accent; green and red mean right and wrong, nothing else.

| Token | Dark | Light (defined, not used on the site) | Use |
|---|---|---|---|
| `--bg` | `#101010` | `#f3f0ea` | page |
| `--bg2` | `#161616` | `#ffffff` | second page background |
| `--surface` | `#1c1c1e` | `#ffffff` | cards |
| `--surface2` | `#232327` | `#f4f1ea` | answer buttons, fields |
| `--surface3` | `#2b2b30` | `#e9e4da` | tracks, inactive fills |
| `--line` / `--line2` | white at 9% / 17% | near-black at 10% / 18% | hairline / stronger border |
| `--text` | `#f5f3ef` | `#1a1714` | text |
| `--muted` | `#9c9a95` | `#6c685f` | secondary text |
| `--brand` | `#ff6a1a` | same | the accent |
| `--brand2` | `#ff8a3d` | same | lighter orange, on photos and in gradients |
| `--brand-deep` | `#c2510a` | same | active tab |
| `--brand-soft` | orange at 14% | 12% | tint, glow |
| `--good` / `--good-soft` | `#2fc762` / 16% | same / 14% | right answer |
| `--bad` / `--bad-soft` | `#ff4d4d` / 16% | same / 12% | wrong answer |

- Text on orange or red is `#201005`, not white: white on the orange is 2.86:1, too low to read well.
- Orange gradient text: `#ff8a3d` to `#ff6a1a` to `#ffb347`, left to right (`.gradient-orange`).
- Team colours come from `src/constants/nbaTeamColors.ts` and appear only on team badges and team names.

## Type
| | Font | Weight | Used for |
|---|---|---|---|
| Display | Russo One (`.font-display`) | 400, letter spacing 0.4px | headings, game, team and player names, big numbers |
| Text | Chakra Petch | 400, 500, 600, 700 | everything else |

Both are our own files in `public/fonts/`. Numbers use equal-width digits (`.tnum`).

| Role | Size | Line height |
|---|---|---|
| Hero heading | 30 to 58px | 1.03 |
| Hero text | 14 to 18px, `--muted` | 1.55 |
| Large number | 24px, display | 1 |
| Game tile name | 16 to 18px, display | |
| Button | 13 / 14 / 16px, weight 700 | |
| Text in the interface | 12 to 14px (12px and 13px are the most used) | 1.2 to 1.5 |
| Label, chip | 11px, weight 700, letter spacing 0.5px | |
| Hero badge | 11px, weight 600, capitals, letter spacing 1.5px, orange | |

## Spacing
There are no spacing tokens. These are the steps the site uses most:

| Step | Use |
|---|---|
| 4, 6, 8px | inside a control, icon to text |
| 10, 12px | between controls |
| 16px | card padding, between tiles |
| 20px | between the parts of a game or the hero |
| 30px | inside the game stage (14px on small phones) |
| 26 to 56px | inside the hero |
| 44px | above the games section |

## Corners
| Radius | Use |
|---|---|
| 10px | buttons, fields |
| 14px (`--radius`) | game tiles |
| 16px | cards, the game stage |
| 18px | hero |
| 30px or more | chips, badges |
| 50% | avatars, dots, team badges |

## Depth and texture
- Every card has a 1px `--line` border. Big raised surfaces add `--shadow`: `0 22px 60px -18px rgba(0,0,0,.65)`.
- The main button glows: `0 12px 30px -12px` in orange.
- Hero and game stage: a soft orange glow from the top over `--surface`, with a fine dot pattern (1px dots, 24 to 26px apart)
  that fades out.
- Text on a photo sits on a dark fade from 25% at the top to 90% at the bottom.

## Parts
| Part | Class | Look |
|---|---|---|
| Main button | `.btn .btn-primary .btn-lg` | orange, `#201005` text, 52px high, 30px side padding |
| Second button | `.btn .btn-secondary` | clear, `--line2` border |
| Chip | `.chip`, `.chip-brand`, `.chip-good`, `.chip-bad` | 5px by 12px padding, pill |
| Card | `.surface` | `--surface`, `--line` border, 16px corners |
| Game stage | `.stage-shell` | card with the orange glow and `--shadow` |
| Logo | `public/logo-512.png` | ball and hoop, next to the name in the display font |

## Known gaps
- Font sizes, spacing and corners are typed as numbers in each stylesheet: 26 different font sizes in pixels, and spacing steps
  such as 5, 7, 9 and 11px next to the ones above. New work uses the steps in this guide.
- `#201005` (text on orange) and white have no token.
