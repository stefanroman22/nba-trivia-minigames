---
id: "t-20261207-ui-fan-favorites-giannis-antetokounmpo"
title: "UI: Fan Favorites: 'Giannis Antetokounmpo' is cut with an ellipsis in its revealed slot at phone-414"
status: "Done"
priority: "P2"
category: "frontend"
difficulty: "standard"
target: "dev"
source: "migrated 2026-12-07, was ui-check fp:2968b642e02e ids:UIC-20261122-0322-003 run:20261122-0322"
needsOwner: false
paused: false
attempts: 1
branch: "team/ui-fan-favorites-giannis"
commit: "4d357252395ef0b6f651190a7aa2e48ff4aebaa7"
model: "sonnet · medium"
createdAt: "2026-12-07T08:35:49.748Z"
updatedAt: "2026-12-12T10:10:30.333Z"
doneAt: "2026-12-12T10:10:30.333Z"
---
> Moved from the Notion board on 2026-12-07. Its `findings.json` attachment did not move with it, so verify with the ui-check ids named under Acceptance (`node scripts/ui-check/run.mjs --only "<ids>" --vp all --mode dev`), not with `verify.mjs --from`. It ships to `dev` like any ticket. Two earlier pipeline attempts failed; the reason was not recorded.

UI check run 20261122-0322 (prod build · code main@e3c80db) found 1 open finding(s) that share files or acceptance checks, so they are fixed together by frontend-engine. Target: main.

## Findings

### UIC-20261122-0322-003 · Fan Favorites: 'Giannis Antetokounmpo' is cut with an ellipsis in its revealed slot at phone-414

minor · frontend · layout · route /fan-favorites · viewports phone-414 · state: perfect, slot 10 revealed

Current: At phone-414 the long name needs three lines (text 93x44 px) in the 2-line clamped box (100x28 px): the slot shows 'Giannis / Antetokoun...' and the revealed answer cannot be read. The earlier fix (fixed 42 px slot height, 2-line clamp) stopped the stage growing but the clamp now hides the name; the font-size 11 px and tight padding rules apply only up to 400 px, not to 414.

Expected: Every revealed answer is fully readable (text fits its box, Rule 1.x) without the stage or slot changing height (Rule 6.2).

Evidence: check GM-fan-favorites-perfect · answer text vs box 93x44 in 100x28px @phone-414 · selector div.gf > div.gf-board > div.ff-board > div.ff-slot.is-hit:nth-of-type(10) > span.ff-answer

<image source="notion-file-block://4202cfb1-c595-81ed-a29e-fe697e05d194/1ff4d901-162d-4841-aaab-7d6b3b0f90e6?space_id=af32cfb1-c595-81b7-8a30-0003e70f938a&name=GM-fan-favorites-perfect.jpg">
UIC-20261122-0322-003 GM-fan-favorites-perfect
</image>

- shot (run dir): shots/GM-fan-favorites-perfect/games@phone-414-clipped-1.jpg

Files:

- src/styles/FanFavorites.css:101 — .gf-board .ff-answer 2-line clamp at max-width 480px: the name needs 3 lines at 12.5 px
- src/styles/FanFavorites.css:110 — the narrow-phone rules (11 px font, smaller rank and count badge) stop at max-width 400px; extend them to 480px

How to fix:

- Change: Apply the max-width 400px block (ff-slot padding 4px 6px, 18 px rank, 10.5 px count, 11 px answer) to max-width 480px
- Change: If 'Antetokounmpo' still wraps to a third line at 414, give long answers a smaller font (for example 10 px via a length-based modifier class set in FanFavorites.tsx line 281) rather than growing the fixed 42 px slot
- Change: Keep the fixed slot height so Rule 6.2 stays satisfied
- Reuse: the existing narrow-phone rules in src/styles/FanFavorites.css
- Rules: RULE 1.0, RULE 1.1, RULE 6.2

Acceptance:

- GM-fan-favorites-perfect on games@phone-414 no longer lists the clipped span.ff-answer line (slot 10, 'Giannis Antetokounmpo')
- check GM-fan-favorites-perfect @ games@phone-414 passes
- verify: node scripts/ui-check/verify.mjs UIC-20261122-0322-003 --from \<attached findings.json> --mode dev

## Pipeline

- Engine protocol: "Fixing a UI-check finding" in .claude/agents/frontend-engine.md; the full finding objects are in the attached findings.json (this body is a summary).
- QA: verify assertion runs the attached findings (node scripts/ui-check/verify.mjs --from \<attached findings.json>); every finding must PASS.
- Ship: Target main — branch from origin/main, PR into main, then back-merge main into dev.
- Fingerprints (Source key = rule\|route\|selector):
- 2968b642e02e = clipped\|/fan-favorites\|div.gf > div.gf-board > div.ff-board > div.ff-slot.is-hit:nth-of-type(10) > span.ff-answer
