# Design sense: what the owner's yes and no look like

The visual guide of the owner agent (`stefan`), read in the design pass of `.claude/skills/owner-review/SKILL.md`.
His standard, in his words: "Simple, professional, minimalist and smooth" (2026-09-06).

**How to use it.** Look at the before and the after. Name the weakest thing on the screen. Ask whether the screen got
better, not only whether it is correct. Then send it back with one concrete improvement, or say why it is good enough.

**What counts as an example.** *His no* is something he sent back or asked to have changed. *His yes* is the version
built from that answer. In every double picture the left half is his no and the right half is his yes, at 390 px wide.
Pictures are captures of the commit named and its parent, with test data. His words are in quotation marks; a reason
without them is the writer's reading, not his words. The "Ask" lines are the writer's too.

**Where the examples come from.** The board on `team-state` starts on 2026-12-07.
- Pairs 5, 9, 10 and 12 name their ticket on that board.
- The other nine are older and have no ticket there: he said them in a chat session, or (pair 2) on a card of the old
  Notion board. They name the session date and the commit. The source is
  `docs/team/OWNER_PROFILE.md`, "Reasons he sends work back".

Keep this file under 200 lines: replace a weaker example instead of adding one. Rule numbers are those of
`docs/GAME_DESIGN_CONSTRAINTS.md`, which wins when the two disagree.

---

## Hierarchy

One thing leads on each screen. What helps a player choose is visible before the choice. What the board already shows
is not said again.

**1. Points before you open a game** · session 2026-10-17, commit `62498544`

![Game cards without and with the points chip](design-sense/hierarchy-points.jpg)
- His no: the card shows a name and "Play now"; what a game is worth only appears after opening it.
- His yes: one small "up to 100 pts" chip in the style the site already had, clear of the title.

**2. The result is said once** · P0 card of the old board, commit `6da54201` of 2026-10-04 (Rule 7.1)

![Result line with and without the found count](design-sense/hierarchy-count.jpg)
- His no: "Found 1/8" beside the points, right under a board that shows the one found answer.
- His yes: the points stand alone. The two halves are different questions: compare only the line under the board.
- Not part of the yes: the empty space under the buttons. It is older than pair 3, which removed part of it.

Ask: what do I see first, and is it what the player came for? Can a line go without losing a fact?

## Spacing

Space is even and has a reason. Empty space that belongs to something invisible is a defect.

**3. No leftover space under the last button** · session 2026-10-07, commit `260bfcfc` (Rule 4.5)

![End of Fan Favorites, whole panel, with and without the hole under the buttons](design-sense/spacing-stage.jpg)
- His no: 18 px above the first line, 61 px under the buttons, because a hidden link still holds its space.
- His yes: 18 px above, 15 px below (measured to the text and button edges; the padding is the same 14 px on both
  sides). His rule: the space under the last element equals the space above the first, in every state.
- Wordle at the same commit still kept 52 px under its button, so it is not the example.

**4. Fields use the width of the sheet** · session 2026-10-07, commit `361f6379`

![Login form with narrow and with full-width fields](design-sense/spacing-login.jpg)
- His no: fields narrower than the tabs above them, with a gap under the tabs that nothing explains.
- His yes: tabs, fields and buttons share one left and one right edge, and the sheet gets shorter.

**5. A wall of text is shortened** · `t-20261221-marketing-privacy-policy-and-record-of`, commit `50617329` (in words)
- His no: one table row on the privacy page held the full list of events and fields. He chose option A of the
  question, which included "shorten the long table row on phones" (the question's words; his were "Yes A").
- His yes: the row says what is recorded, and the detail moved to normal text under the table. He approved this final
  text ("yes"). That is no yes to its look: on a phone the row is still eight lines of bold text.

Ask: do the edges line up, and is every gap one the page already uses?

## Alignment

One centre line. Things in a row share a baseline. He sees a few pixels.

**6. Titles line up across a row** · session 2026-10-17, commit `4c4cd7fb`

![Game tiles with uneven and with aligned titles](design-sense/alignment-tiles.jpg)
- His no: "Who Are Ya?" sits lower than "Career Path Challenge" beside it, because one title has two lines.
- His yes: both titles start on the same line, even though the gap above "Play now" grows.

**7. The answer field sits on the centre line** · session 2026-10-16, commit `6118e792` (Rules 4.7 and 4.8)

![Answer field off centre and centred](design-sense/alignment-input.jpg)
- His no: field and button are centred as a pair, so the field itself is about 50 px left of "Close game".
- His yes: the field is centred with everything else and the button hangs beside it.

Ask: draw one vertical line through the middle. What is off it, and is that on purpose?

## Contrast

One accent colour. Secondary actions are neutral. Something you can click answers clearly
when you point at it.

**8. A text link must react** · session 2026-10-16, commit `6118e792` (in words: it is a hover state behind a login)
- His no: a plain text link in the profile only got a little brighter under the pointer.
- His yes: it changes to a clearly lighter colour and gets an underline.

Also his, without a kept "before": Skip in Who Would Win, a secondary action, is neutral, not orange.

Ask: is a secondary action orange? Does anything orange compete with the main action?

## Copy tone

Short, plain and true now.

**9. The streak line shows the streak** · `t-20261209-daily-streak-for-guests-too-with-a`, commit `fcee4c61`

![The streak line on the end panel and on the home page](design-sense/copy-streak.jpg)
- His no (in words, that version was not kept): the home line only said "Today's NBA Wordle is still open".
  The question gave the reason (the player never sees what they'd lose) and proposed the new wording; both are the
  agent's. He answered "Ship with streak count".
- His yes (picture; both halves are the yes): "4 days in a row. Today's Wordle is still open." One quiet line, one row.

**10. Say what is true today** · `t-20261207-owner-legal-privacy-page-says-photo`, commit `5e038dd9`

![Privacy row with and without the outdated clause](design-sense/copy-photo.jpg)
- His no: "Photo upload is switched off until our automatic photo check is live", when it was already live.
  His answer: "Fix the text".
- His yes: "Profile photo (optional), resized to 256x256". His words: "Ship the version that describes current
  status of app".

Ask: can it be half as long? Is every word true on the day it ships?

## States

Idle, loading, playing, feedback and the end are one screen that changes, not five screens. A loss is quiet.

**11. A loss is not announced** · session 2026-10-07, commit `778da78d` (Rule 6.3)

![End of a lost Wordle with and without Out of guesses](design-sense/states-loss.jpg)
- His no: "Out of guesses" next to 0/500 pts, under a full board and the answer. The
  lives indicator (here the full board) and the reveal already say it; a third message is noise (Rule 6.3).
- His yes: the answer and the points say it. He then asked for the same fix in every game, not only this one.

Ask: did I look at every state the change touches, a loss and an empty one included? Does the same problem exist in
another game?

## Motion

Smooth, and only what changed moves. Durations are his: never ask for a retune, only for the rule. Both examples are
in words, because a still picture cannot show them honestly.

**12. One pace for every reveal** · `t-20261207-owner-feel-tic-tac-toe-reveal-timing`, commit `342381eb` (Rule 7.2)
- His no: Tic-Tac-Toe revealed its answers at its own, slower pace (500 ms, then 380 ms each).
- His yes: "Match the rule": 300 ms, then 260 ms each, as in every other game.

**13. Only the number changes** · session 2026-10-07, commit `07a39c0e` (Rule 5.1)
- His no: between rounds the whole "1/5" faded, although "/5" stays the same.
- His yes: only the current number fades. Title, boxes and "/5" stay still.

Ask: what moved that did not change? Did anything jump, flicker, shrink or grow?

---

## What this guide cannot tell you yet

- `docs/team/design-verdicts.json` holds ten past cards: 9 of 10 agree. That proves little, because he approved all
  ten; always approving would have scored 10 of 10. Three of the ten had nothing visible to weigh (footer link, ad map
  with ads off, player index); without them it is 6 of 7.
- The one miss: the agent would have sent back the home-page notice about the privacy change, for pushing Play down on
  a phone. He approved the wording. That is no evidence about the space the notice takes.
- He judged most of the ten from a text summary, without pictures, so those answers say little about looks.
- His real no's on the look of a screen are mostly from October 2026. Prefer a newer one when it comes.
