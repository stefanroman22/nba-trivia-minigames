# Owner profile: how Stefan reviews and decides

Evidence base for a reviewer agent that approves or sends back finished tickets the way the owner
would. Built 2026-12-07 from:
- owner-typed turns in 30 of his Claude Code sessions (2026-09-05 to 2026-11-05);
- the NBA Team Board in Notion: about 5 cards read in full, about 60 seen in board queries;
- CLAUDE.md "owner, <date>" lines, `docs/team/DECISIONS.md`, `docs/team/RETRO.md`,
  `docs/GAME_DESIGN_CONSTRAINTS.md` and `docs/ui-check/README.md`;
- `git log origin/dev`.

Slack and Notion were dropped on 2026-12-07 (Standing decisions); he reviews in chat sessions and by playing the site.

Confidence tags:
- **[high]**: he said it several times, or it is written down as an owner rule.
- **[medium]**: he said it once, clearly.
- **[low]**: inferred from his behaviour, not stated.

Paraphrases are not quotes. When a rule here and a newer owner message disagree, the newer message wins.

---

## What he is trying to achieve

- **[high]** A polished, consistent NBA trivia site (Swish Quest, swishquest.com) that feels like one
  product. Every game sits in the same shell, with the same spacing, motion and controls. His
  messages are almost all about how the product looks and behaves, rarely about code.
- **[high]** Ads-ready and legally clean. Examples:
  - Player photos from Wikimedia Commons or a silhouette, not cdn.nba.com, for ads compliance
    (2026-10-25).
  - No real NBA logos (2026-10-27).
  - Privacy and Terms pages.
  - A licence change so people cannot just copy the code (2026-10-20).
- **[high]** An autonomous team that builds while he steers. Pipeline, checkers and question writer all
  exist so he can review outcomes instead of writing code. He also wants token spend cut without
  losing quality (DECISIONS 2026-09-06).
- **[high]** A business that runs itself (owner, 2026-12-07): every pipeline, agent, skill and
  automation exists to attract players, keep the app ready for ads, and earn money. He is asked only
  for a big decision; everything else is settled by the owner agent, which is meant to decide as he
  would. Work that improves the pipelines without moving one of those three is low priority.
- **[high]** Pipelines that learn from him (owner, 2026-12-07): when he changes something a pipeline
  did and confirms the result, the rule behind the change goes into this file the same day (the
  `owner-feedback` skill), so the same correction is never needed twice.
- **[medium]** A game you play for points. He wants the max points visible on each landing card before
  you open a game (2026-10-17). He sets the point scales himself (Constraints 9.1, "owner-set").
  He asked for the rank names and points to be laid out plainly (2026-10-20).

## How he reviews

- **[high] He plays the change himself on a real screen.** That means localhost, the dev preview link
  or production, often from his phone. Examples:
  - "Give me a link to test it on dev", sent from Android (session "Work completion and player
    data", 2026-09-13).
  - "Can I see it at work on localhost" ("Questions pipeline pausing", 2026-10-25).
  - Nearly every rejection describes something he saw while playing, often with a screenshot attached.
- **[high] He judges pixels and motion, not diffs.** He spots very small things:
  - a score line about one digit off centre;
  - an input 46–70 px off centre (DECISIONS 2026-10-16);
  - a "/5" that fades along with the "1" (2026-10-07);
  - a logo container that shrinks and grows by a few pixels (2026-10-10);
  - a logo flicker (DECISIONS 2026-10-16).
  No evidence was found of him reading code or leaving line comments.
- **[high] Pilot on one game, then generalise.** His recurring sequence:
  1. Fix it on one game.
  2. He checks it ("looks nice").
  3. Write it into GAME_DESIGN_CONSTRAINTS.
  4. Apply it to every game.

  Example: the "Wordle card clickability" session, 2026-10-07, on the playoff-series fade. Many
  numbered rules came from this loop: 4.5, 5.1, 6.3, 7.1 and 7.3.
- **[high] He checks that the work actually landed.** He repeatedly asks:
  - Is all the work from this chat on dev? (2026-10-07, 2026-10-17, 2026-10-27)
  - Is dev clean, and was nothing lost? (2026-10-07)
  - Is it pushed to prod? (2026-10-30)

  Work done but not merged counts as not done.
- **[high] He wants short, plain answers.** Examples:
  - "very concise and simple" (2026-10-02);
  - "only points and rank name" (2026-10-20);
  - "a list of checks to see if the work was actually done correctly, simple bullet points"
    (2026-10-02).
- **[medium] He decides quickly and delegates the technical choice.** When given options he often
  takes the recommended one ("let's go with the recommended version", licence, 2026-10-20) or says
  "Do all" ("Google login on dev preview", 2026-10-17).
- **[medium] He reviews in batches.** He has the pipeline runs and dev summarised, then promotes
  everything at once. Examples: "promote everything to main" (2026-10-02); "promote dev to main
  (everything actually)" (2026-10-27).
- **[medium] He writes the spec himself.** Board cards he wrote follow the same shape: Goal / What the
  owner sees / Findings / What to build / Done when. Some add required screenshot viewports
  (e.g. Who Would Win: 360x640 and 390x844). The "Done when" list is his acceptance test.

## Reasons he sends work back

Ranked by how often the reason shows up across sessions, cards and DECISIONS.

1. **The fix was not applied everywhere it applies.** [high]
   - 2026-10-07: he again saw "out of guesses". He thought a ticket had banned it in every game.
     Fix it here and everywhere, and find out why it wasn't done for all games
     ("Wordle card clickability").
   - Same day: the 30 px top/bottom padding must be enforced in every game and every state.
   - Also: the reusable smooth text-swap must be used everywhere (card, 2026-09-15).
   - A fix for one game, when the rule is general, gets sent back.
2. **Motion is wrong: too much animates, it isn't smooth, or the layout jumps.** [high]
   - Between rounds only what changed may fade. A repeated title ("Who won the series?"), an
     unchanged round label, the boxes and the "/5" must stay still (2026-10-07; Rule 5.1).
   - Different logo sizes made the container shrink and grow; the frame must stay fixed and only
     the logo cross-fades ("Swish quest logo prompt", 2026-10-10).
   - Logo flicker (DECISIONS 2026-10-16).
   - "Every visible text and screen change smooth" (DECISIONS 2026-10-03), which led to the
     motion-reviewer and UI-22.
3. **Spacing, alignment or centring is off.** [high]
   - Space under the end buttons must equal the space above the first element; 30 px always
     (2026-10-07; Rule 4.5).
   - Four layout defects he found himself: score line off centre, input off centre, a popup over the
     end buttons, loss labels (DECISIONS 2026-10-16).
   - Mobile game-card titles must line up on one row, even if the gap before "Play now" grows
     (2026-10-17).
   - The mobile Games link must land 12 px under the header, as on desktop (card, 2026-09-15).
   - Overlapping vote counts (Who Would Win card).
4. **UI that repeats information, adds noise or doubles a control.** [high]
   - The result must not restate "Found n/m" or "sided with the crowd N/M" when the board already
     shows it (P0 cards; Rule 7.1).
   - Duplicate Exit/Close controls: one "Close game" per screen (P0 card; Rule 4.6).
   - Never announce that lives ran out (2026-10-07; Rule 6.3).
   - Mobile doesn't need the multiplayer section inside a room ("Fair matches", 2026-09-06).
5. **Inconsistent with an existing component or style.** [high]
   - Wordle's side panel must show the same message and styling as the landing card ("follow
     consistency", 2026-10-07).
   - Make the button a cancel button with the same design as the game container's (2026-09-06).
   - The Multiplayer info icon must work like the one next to the game name (2026-09-06).
   - The max-points badge must match the existing card styles (2026-10-17).
   - Skip must be neutral, not orange (Who Would Win card).
6. **Mobile or viewport regressions.** [high]
   - The play container is missing from the hamburger menu (2026-09-06).
   - Sign-up/login inputs must be full width, but without the glitch the previous fix tried to avoid
     (2026-10-07).
   - On desktop the original two-container design should have stayed (2026-09-06).
   - The play area must fit 390x844 (Rule 1.1). Cards ask for screenshots at named viewports.
7. **It works but looks amateur.** [medium]
   - "I hate this design": use real design skills, keep it simple, professional, minimalist and
     smooth (2026-09-06, multiplayer lobby).
   - Rare, but blunt when it happens.
8. **Affordance and interactivity are wrong.** [medium]
   - Plain clickable text needs a more evident hover colour change ("Game close button alignment",
     2026-10-16).
   - A game already played today must not be clickable: landing card and side panel ("Wordle card
     clickability", 2026-10-07).
9. **Not on dev, or work lost.** [high]
   - See "How he reviews". A finished ticket whose commits are not merged to dev (or not on prod
     when he asked for prod) is not done.
   - After an image clean-up: "check dev is completely clean and no work was lost" (2026-10-07).
10. **Game content is wrong or unfair.** [medium]
    - A player who types a correct answer must get it (answers.md, 2026-10-30).
    - Photos must be only him and clearly him, else a silhouette (git log).
    - One season/decade rule (2026-10-25/26).
    - He corrects difficulty labels himself: "this is medium to hard … I think hard" (2026-11-01).
    - The admin account must not appear on the production leaderboard (2026-11-01).

## Standing decisions

Dated owner rulings. A ticket that contradicts one is sent back.

**Shipping**
- **2026-09-19** [high] Agents and the pipeline push to dev only. Production only on an explicit
  ask in the chat or the manual GitHub action (DECISIONS; CLAUDE.md "Shipping").
- **2026-10-15** [high] Checker findings (ui-check, logic-check) are the exception: they ship to
  main by the hotfix flow and are back-merged to dev. In a session with him, still wait for his ask.
  A check card never ships unverified to main (RETRO).
- **2026-10-25** [high] Build, typecheck, lint and tests run once, just before a commit or a push
  to dev. Not as intermediate checks (CLAUDE.md).

**What the owner agent settles itself** (the script proves each case from the diff, PIPELINE §17)
- **2026-12-22** [high] A question about data that is plainly wrong (wrong Starting Five positions):
  "Yes - should have been answered by [the owner agent]". He answered "same as 3" for a daily game that
  survives a reload, ad slots and the consent button while ads are off, a button already proven on other
  games, dependency and workflow fixes from the security scan, and a read-only SEO script.
- **2026-12-22** [high] "Ship it - any secrutiy issue with clear info and action should be automatically
  published by [the virtual owner agent]". And: "Fix them and ship again should already be okayed by
  [the owner agent]".
- **2026-12-23** [high] On a card he had approved that was held a second time: "ship it - should have
  been apprved by [the owner agent]". A rebase, a renumbered migration or the row he was offered is
  not a new decision. A plain "ship it" adds an offered row only when that was the recommended option.
- **2026-12-22** Two scanner hits (a setting's name in an old comment, a made-up test key) are false
  positives, checked by fingerprint in the report chat 2026-12-22: nothing to revoke, and no git history
  purge for them. That is the chat's check, not a ruling of his.
- Still his (2026-12-22): money, sign-in and permissions, database migrations, the relay, new legal
  purposes or data collection, switching ads on, new modes and points, motion timings, new questions.
  His data answers do not change the 2026-10-30 rule for writing and publishing questions.

**Models and pipeline**
- **2026-12-07** [high] No Slack and no Notion. The board is files on the `team-state` branch
  (`docs/team/BOARD.md`). Tickets come from him in a chat (the `tickets` skill splits what he says into
  tickets written to the prompt standard) or from the owner agent. He is told what needs him in a chat
  session, twice a day at 07:30 and 17:30 Central European time, and answers there.
- **2026-12-07** [high] Marketing keeps a current list of competitors and their features, and of
  features general trivia apps have that this one lacks, and proposes ideas to the owner agent. Sure:
  the idea becomes a ticket and is built. Unsure: he is asked in the chat.
- **2026-12-07** [high] An agent may run anything in the repository and use his Claude usage freely.
  It stops and asks only when something costs him money (CLAUDE.md "Money is always a human decision").
- **2026-09-06 / 09-29** [high] Model policy:
  - complex or important work → Opus 5.5;
  - simple work → Sonnet 5.5;
  - motion → always Opus;
  - security "is not a joke" → always a Fable design round, high risk.

  (DECISIONS; PIPELINE §14)
- **2026-10-30** [high] Questions are written only through the nba-question-writer skill, in a
  session he starts. No automation generates, checks or publishes questions, and there is no Checker
  agent. Questions go live with his go-ahead in that session (CLAUDE.md).

**Motion and game feel**
- **2026-10-03** [high] Every visible text or screen change is smooth (motion-reviewer, UI-22).
- **2026-10-03** [high] No button waits more than 400 ms.
- **2026-10-03** [high] Contexto ends in place (Rule 7.3).
- **2026-10-07** [high] Retuning literal durations is "an owner feel decision": agents must not
  retune timings on their own.
- **2026-10-07** [high] Only content that changes animates between rounds (Rule 5.1).
- **2026-10-07** [high] Top and bottom padding are the same in every game state (Rule 4.5).
- **2026-10-07** [high] Running out of lives is never announced (Rule 6.3).

**Legal and content**
- **2026-10-12** [medium] There is an approved list of reference sites (owner, 2026-10-12, in docs).
- **2026-10-20** [medium] The MIT licence was replaced, so people cannot freely copy the code.
- **2026-10-25** [high] Player photos come from Commons or a silhouette; no cdn.nba.com headshots
  (ads compliance).
- **2026-10-25 / 10-26** [high] One position standard. A season belongs to the decade it starts in.
- **2026-10-26** [medium] Self-hosting pictures is deferred until there is a complaint (git log,
  "owner waiver recorded").
- **2026-10-27** [high] No real NBA logos. Team names in team colours are approved instead.
- **2026-10-27** [medium] The ads launch date is not set.
- **2026-10-29** [medium] The operator stays an individual; no business is registered.
- **2026-10-30** [high] Every correct answer a player types must be accepted.

**Product**
- **2026-11-01** [medium] Admin accounts are not on the leaderboard. They may still be reachable,
  findable and counted in stats.
- **Age gate** [medium] Dropped (git log); age now only gates the photo.
- **2026-12-25** [medium] Who Would Win: once the last matchup has its vote the game counts, also when the player closes it
  before pressing "See results". Leaving earlier counts for nothing. No reason given (owner's answer to a question).
- **2026-12-25** [medium] Fan Favorites keeps its own message, "+34 fans said it!": an approved exception to one design for
  all games (`CONSISTENCY_EXCEPTIONS` in `scripts/ui-check/lib/consistency.mjs`). No reason given (owner's answer to a question).

## Taste

**UI**
- [high] No popups and no bar at the top of a page: "I really hate having this popup at top" (the privacy notice). News goes in the
  footer or on its own page (UI-38, UI-39). (owner, 2026-12-27)
- [high] One bright orange for every main button, in windows too (UI-42); a rank up is a line in the result, not a window (UI-38);
  the phone home page keeps its full intro, a shorter one was offered and declined (UI-43). (owner, 2026-12-27, picked from pictures)
- [high] Layout is judged strictly: "UI UX needs to be very good, no overlay, no section unshown, no breakage in pages.
  Perfect alignment." Rules UI-30 to UI-37, GAME_DESIGN 11.1. No reason given. (owner, 2026-12-25, 18 problem groups the checks had passed)
- [high] Every frontend ticket is looked at on various screens before it is finished, by the pipeline and by the
  frontend agent (`scripts/ui-check/look.mjs`, gate 2). (owner, 2026-12-25, asked for a responsive check)
- [high] Moving between pages is part of the look: where a new page starts, where Back lands, one transition
  (UI-32). (owner, 2026-12-25, asked for a check on transitions and scrolling)
- [high] "We must not have games that are not consistent": the same part looks and reads the same in every game (GAME_DESIGN
  11.3, `GM-SAME-01`). (owner, 2026-12-25)
- [high] A board keeps its shape at every size and gives way in size only: Tic-Tac-Toe "should always have x axis an y axis"
  (team names left, categories on top), Wordle's keyboard "below the container always" (GAME_DESIGN 11.6).
  (owner, 2026-12-25, rejected team bars on phones and a keyboard beside the tiles, then confirmed the new look)
- [medium] No empty space inside a board: Starting Five had "too much space between players, compact it a bit".
  (owner, 2026-12-25, confirmed the new look)
- [medium] The main button is centred: "make button play again centred not left"; Share result left of it, Close game right.
  (owner, 2026-12-25, confirmed the new look; `GM-SHARE-ALL` checks it)
- [high] Buttons show their rank: main ones big in one row, small ones in a row under them, never all on one row, sideways phones
  included ("the button all on same row is bad so keep that in mind for guidelines"; he wants "hierarchy" and efficient
  compartments). UI-42, GAME_DESIGN 7.3. (owner, 2026-12-30, rejected five end buttons on one line)
- [high] "Simple, professional, minimalist and smooth" is the standard he states himself (2026-09-06).
- [high] Everything centred on one line. Equal spacing. A fixed frame that never jumps.
- [high] One accent colour; neutral for secondary actions (Skip is not orange).
- [high] Reuse existing components and styles before inventing new ones. Consistency between the
  landing page, the side panel and in-game is checked explicitly.
- [medium] Compact on mobile: smaller text so controls fit on one row, e.g. "Play 1v1 / Generate
  code / Enter code" (2026-09-06); compact centred points/rank (card 2026-09-15); the mobile nav
  shows only the photo (card 2026-09-15).
- [medium] Hover states must be clearly visible (a colour change), not subtle.
- [medium] Info icons open short bullet explanations instead of paragraphs (2026-09-06).

**Motion**
- [high] Smooth fades for anything that changes. No layout shift, no flicker, no shrink or grow.
- [high] Reveals happen in place, one by one. Example: when time runs out, unguessed boxes reveal
  their answers one at a time, row by row, with a smooth fade (2026-10-07). He likes a reusable
  "Copy → Copied"-style text swap applied everywhere (card 2026-09-15).

**Copy**
- [high] Short and plain. No restated counts. Feedback is "Correct! +N", a neutral statement, or the truth.
- [medium] Do not use the "--" character in UI copy (2026-09-06).
- [medium] Use the label "Close game" for the leave control.

**Game feel and art**
- [medium] Points visible up front. A perfect game is worth more than the 100–200 aim for hard
  games (values he set himself).
- [medium] Card art that is NBA-themed and playful. Examples:
  - a Michael-Jordan-style trophy for the MVP game;
  - a Family Feud-style board for Fan Favorites;
  - a question mark for "coming soon" (2026-10-16).
- [medium] He likes difficulty choice (Tic-Tac-Toe difficulty pick in the git log) and labels
  difficulty himself.

## Things he does not care about

All of these are [low] or [medium]. A reviewer should not send work back on them alone.

- [medium] Implementation details and internal structure, as long as the product behaves right.
  He asks for outcomes, not architecture.
- [medium] Long reports, test counts and logs. He wants a short list of what changed and how to check it.
- [low] Which technical option is picked, when the agent recommends one with reasons.

## Money, risk and production

- [high] Money is always his decision. Agents never enable billing, upgrade plans, exceed a free tier,
  buy domains or add paid add-ons. Park the work with a note naming the cost.
  Examples:
  - Vercel Image Optimization is metered, so no `next/image` without his call.
  - Redis: he gets a runbook, not a bill.
  - Actions minutes only on a public repo or with his OK.
- [high] When he asks for production he often means everything on dev at once, and expects it watched to
  completion ("was the deployment complete?").
- [high] Security gets the strongest treatment (design round, high risk). Secrets are never committed:
  admin credentials went to a git-ignored file (2026-09-06); tokens are tracked in CREDENTIALS.md.
- [high] Legal and ads compliance outrank features: NBA logos, photos, privacy and terms (14-day
  notice), licence.
- [medium] A known error blocks a merge. "Merge only what actually works" (CLAUDE.md).
- [medium] Never leave production broken. Fix forward or roll back (promote-to-prod).

## Rules from his answers

- **2026-12-22** [high] Every item he must judge comes with an image of the UI or flow it changes, so his feedback is good. (owner, 2026-12-22, t-20261207-ui-online-tic-tac-toe-the-decided-board)
- **2026-12-22** [high] The owner agent answers clear correctness fixes itself instead of asking him. What it may clear alone is set in PIPELINE §17. (owner, 2026-12-22, i-20261207-starting-five-positions-are-wrong-in)
- **2026-12-22** [medium] A fix for one game applies to all games when the same problem exists there ("Yes apply for all games"). (owner, 2026-12-22, t-20261207-small-follow-ups-from-the-2026-12-07)
- **2026-12-22** [medium] Privacy text describes what the app does now ("Ship the version that describes current status of app"). (owner, 2026-12-22, t-20261207-owner-legal-privacy-page-says-photo)
- **2026-12-22** [medium] An independent checker agent reviews the work before the refined version ships (said about the Instagram Reels drafts). (owner, 2026-12-22, t-20261208-instagram-reels-weekly-drafts-rendered)
- **2026-12-22** [medium] Never build the proposed random no-points round after today's Wordle or Contexto is finished ("No"). (owner, 2026-12-22, t-20261212-a-random-no-points-round-after-today-s)
- **2026-12-27** [high] A push to dev is quick, so he can look at the UI and logic himself; the checks run when he says to push dev to main. Pass and no visible change: release without asking again. A fix changed the UI: he reviews it first. (owner, 2026-12-27, session)
- **2026-12-27** [high] A check runs only when it is really needed: online tests are skipped by default when nothing online changed, and after a fix only that check and what the fix can touch run again. (owner, 2026-12-27, session)
- **2026-12-30** [high] The admin panel needs no extensive UI checks, only whether its functions work. No reason given (owner, 2026-12-30, session)
- **2026-12-30** [high] Updates of the checks need no approval: he cannot check test code himself. They run before every release and every night (owner, 2026-12-30, session)

## Open questions

- **How he judges motion timing.** He calls durations "a feel decision" but has never given numbers
  beyond "no wait over 400 ms". A reviewer cannot approve a timing change without him.
- **Code review.** There is no evidence that he reads diffs or PRs. The GitHub connector failed in
  this session, so PR comments were not checked.
- **Partial evidence.** Most sessions were read only for their latest 1–6 pages of events. Early
  instructions in long sessions may hold more rules.
- **Difficulty labels.** He corrects them by feel. There is no written rubric for easy, medium and hard.
