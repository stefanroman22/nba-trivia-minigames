---
id: "t-20261214-seo-rs-seo-geo-research-idea-how-to"
title: "[seo] RS SEO/GEO research idea: how-to-play-section-on-game-pages on 11 page(s)"
status: "Done"
priority: "P2"
category: "frontend"
difficulty: "standard"
target: "dev"
source: "seo-check fp:9fb45c474270 run:20261214-2027-seo"
needsOwner: false
paused: false
attempts: 0
branch: "team/seo-rs-seo-geo-research-idea"
commit: "da5e250acbd3c1262c665649f570ac27c74f5b2e"
model: "sonnet · medium"
createdAt: "2026-12-14T20:34:28.093Z"
updatedAt: "2026-12-23T12:35:03.409Z"
doneAt: "2026-12-23T12:35:03.409Z"
---
SEO run 20261214-2027-seo (site https://swishquest.com) proposes an SEO/GEO research idea: how-to-play-section-on-game-pages for 11 page(s), checked against the sources below. Finding SEO-20261214-2027-seo-003, severity minor. Target: dev.
## Current
each game page sends one line of its own text in the server HTML (the game description and the rounds label); the rules, the intro and the scoring live only in the How to play (i) modal, opened by a click, so the eleven game pages read near-identical to a crawler and give an AI answer nothing to cite
- https://swishquest.com/career-path
- https://swishquest.com/contexto
- https://swishquest.com/fan-favorites
- https://swishquest.com/guess-mvps
- https://swishquest.com/name-logo
- https://swishquest.com/series-winner
- https://swishquest.com/starting-five
- https://swishquest.com/tictactoe
- https://swishquest.com/who-are-ya
- https://swishquest.com/who-would-win
- https://swishquest.com/wordle
## Expected
every game page carries a visible, server-rendered "How to play <game>" section below the shared shell with the game's real rules, intro and scoring, the same text the (i) modal shows
## Sources
- https://developers.google.com/search/blog/2025/05/succeeding-in-ai-search (2025-05-21)
- https://developers.google.com/search/docs/appearance/ai-features (2026-12-14)
- https://www.sports-reference.com/immaculate-grid/basketball (2026-12-14)
- Site evidence: live HTML of /wordle on 2026-12-14: main text 757 characters, of which the game-specific part is "Guess the NBA player using Wordle rules. Daily · 5 guesses up to 500 pts"; the rules of all 19 catalogue games already exist as `intro` and `rules[]` in src/utils/GameUtils.tsx and are rendered only by the instructions modal (MiniGame.tsx open("instructions"))
## Files
- src/views/Trivia/MiniGame.tsx (render the section below the shell, never inside the idle screen: GAME_DESIGN_CONSTRAINTS RULE 2.1)
- src/utils/GameUtils.tsx (intro, rules[], roundsLabel, maxPoints per game: reuse, do not invent)
- src/app/[game]/page.tsx (server-rendered page; keep metadata and JSON-LD as they are)
## How to fix
Below the shared game shell (after the Multiplayer block, inside <main>, outside the idle-screen card), render for every visible game a server-side section: <h2>How to play {game.name}</h2>, a paragraph with game.intro, an ordered list of game.rules[].t in their order, and one line "Scoring: {roundsLabel} · up to {maxPoints} points". Use the existing GameUtils fields verbatim so the text matches the (i) modal and is true for every game (no new rules, no filler, no keyword lists). Style it as plain body text in the page tokens; it must not move the idle screen or the progress bar. Keep the (i) modal.
## Acceptance
- node scripts/seo/onpage.mjs --site https://swishquest.com (OP-05 passes on every game page: >= 150 unique visible words and an H2 matching /how to play/i); node scripts/seo/audit.mjs --only IX-08 --site https://swishquest.com still passes passes (before shipping, run it with --site set to a dev preview or localhost)
- QA assertion #1: on /wordle, main h2 → one H2 whose text matches /how to play/i, present in the server HTML without JavaScript
- QA assertion #2: on /who-would-win, main ol li → the game's rules from GameUtils, at least two items, in the server HTML
- QA assertion #3: on /wordle, .info-btn → the How to play (i) button and the idle screen are unchanged
- Fingerprint (Source key): 9fb45c474270 = RS|how-to-play-section-on-game-pages
## QA assertions
```json
[
  {
    "route": "/wordle",
    "selector": "main h2",
    "expect": "one H2 whose text matches /how to play/i, present in the server HTML without JavaScript"
  },
  {
    "route": "/who-would-win",
    "selector": "main ol li",
    "expect": "the game's rules from GameUtils, at least two items, in the server HTML"
  },
  {
    "route": "/wordle",
    "selector": ".info-btn",
    "expect": "the How to play (i) button and the idle screen are unchanged"
  }
]
```
## Finding
```json
{
  "id": "SEO-20261214-2027-seo-003",
  "check": "RS",
  "severity": "minor",
  "topic": "how-to-play-section-on-game-pages",
  "urls": [
    "https://swishquest.com/career-path",
    "https://swishquest.com/contexto",
    "https://swishquest.com/fan-favorites",
    "https://swishquest.com/guess-mvps",
    "https://swishquest.com/name-logo",
    "https://swishquest.com/series-winner",
    "https://swishquest.com/starting-five",
    "https://swishquest.com/tictactoe",
    "https://swishquest.com/who-are-ya",
    "https://swishquest.com/who-would-win",
    "https://swishquest.com/wordle"
  ],
  "current": "each game page sends one line of its own text in the server HTML (the game description and the rounds label); the rules, the intro and the scoring live only in the How to play (i) modal, opened by a click, so the eleven game pages read near-identical to a crawler and give an AI answer nothing to cite",
  "expected": "every game page carries a visible, server-rendered \"How to play <game>\" section below the shared shell with the game's real rules, intro and scoring, the same text the (i) modal shows",
  "sources": [
    {
      "url": "https://developers.google.com/search/blog/2025/05/succeeding-in-ai-search",
      "date": "2025-05-21"
    },
    {
      "url": "https://developers.google.com/search/docs/appearance/ai-features",
      "date": "2026-12-14"
    },
    {
      "url": "https://www.sports-reference.com/immaculate-grid/basketball",
      "date": "2026-12-14"
    }
  ],
  "evidence": "live HTML of /wordle on 2026-12-14: main text 757 characters, of which the game-specific part is \"Guess the NBA player using Wordle rules. Daily · 5 guesses up to 500 pts\"; the rules of all 19 catalogue games already exist as `intro` and `rules[]` in src/utils/GameUtils.tsx and are rendered only by the instructions modal (MiniGame.tsx open(\"instructions\"))",
  "files": [
    "src/views/Trivia/MiniGame.tsx (render the section below the shell, never inside the idle screen: GAME_DESIGN_CONSTRAINTS RULE 2.1)",
    "src/utils/GameUtils.tsx (intro, rules[], roundsLabel, maxPoints per game: reuse, do not invent)",
    "src/app/[game]/page.tsx (server-rendered page; keep metadata and JSON-LD as they are)"
  ],
  "howToFix": "Below the shared game shell (after the Multiplayer block, inside <main>, outside the idle-screen card), render for every visible game a server-side section: <h2>How to play {game.name}</h2>, a paragraph with game.intro, an ordered list of game.rules[].t in their order, and one line \"Scoring: {roundsLabel} · up to {maxPoints} points\". Use the existing GameUtils fields verbatim so the text matches the (i) modal and is true for every game (no new rules, no filler, no keyword lists). Style it as plain body text in the page tokens; it must not move the idle screen or the progress bar. Keep the (i) modal.",
  "acceptance": {
    "audit": "node scripts/seo/onpage.mjs --site https://swishquest.com (OP-05 passes on every game page: >= 150 unique visible words and an H2 matching /how to play/i); node scripts/seo/audit.mjs --only IX-08 --site https://swishquest.com still passes",
    "qa": [
      {
        "route": "/wordle",
        "selector": "main h2",
        "expect": "one H2 whose text matches /how to play/i, present in the server HTML without JavaScript"
      },
      {
        "route": "/who-would-win",
        "selector": "main ol li",
        "expect": "the game's rules from GameUtils, at least two items, in the server HTML"
      },
      {
        "route": "/wordle",
        "selector": ".info-btn",
        "expect": "the How to play (i) button and the idle screen are unchanged"
      }
    ]
  },
  "fingerprint": "RS|how-to-play-section-on-game-pages",
  "decision": "card"
}
```
