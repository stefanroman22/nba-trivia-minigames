# Swish Quest video style

Every Swish Quest video follows this page (owner, 2026-12-28). It adds the brand to the shared guide, which is kept outside this
repository so other projects use it too:

- `C:\Users\stefa\.agents\skills\hyperframes` on the owner's PC: how to plan, animate, check and render (HyperFrames, HTML to video).
- `C:\Users\stefa\.agents\skills\owner-video-rules`: the owner's own rules for all videos. They win over the guide.

A cloud session without his PC asks to connect it, or installs the public guide with `npx hyperframes skills`.

## Steps
1. Read both folders and this page.
2. Agree with the owner what appears in the video.
3. Show a still of every frame, made from the real app. He approves each one.
   A separate agent first checks every fact in the frames, demo questions too (owner, 2026-12-28).
4. Animate only after every frame is approved.
5. A second agent reviews the video against the guide and this page before he sees it.
6. He approves the video. Publishing needs his separate yes.
7. Feedback that helps any video goes in `owner-video-rules`; feedback about Swish Quest goes here.

## Format
- 1080 by 1920, 30 frames a second, 15 to 30 seconds.
- Headline and the part of the screen that matters stay between 168 and 1330 px from the top: the apps cover the rest.
- Frame 0 is the cover: a question already on screen, never black, never only the logo.

## Look (values from `docs/STYLE_GUIDE.md`, loaded with `brand.css`)
- Ground: `--bg` with the site's orange glow from the top and its dot pattern.
- Headline: Russo One, 104px, left, top at 186px, at most two lines, no full stop at the end. One part of it in `--brand`.
- Screens: the app's own parts in the app's style, rebuilt bigger for a phone video. The layout may change when the video gets
  better; what the game does may not (owner, 2026-12-28).
- Orange is the only accent. Green only for a right answer, red only for a wrong one.
- End card: logo centred on its round part (the stripes on its left pull it off centre), "Swish Quest is live", a big "Free",
  under it smaller "No sign-up to play", the address on an orange button. "Free" never gets a screen of its own (owner, 2026-12-28). The logo appears nowhere else except inside the app.

## Motion (proposal, checked with the first video)
- Parts arrive on a long soft landing, 0.45 to 0.7 seconds, one after another, 40 to 80 milliseconds apart.
- Camera moves ease in and out, 0.5 to 0.8 seconds. Nothing bounces except a right answer.
- Headlines come in word by word and then stand still.
- Every scene grows out of something on screen: a square, a tile or a button becomes the next scene. No slideshow cuts.

## Content
- Length, text amount, posting times and platform rules: `docs/marketing/social/POSTING_GUIDE.md`.
- Game cards appear in the order in which the video shows the games (owner, 2026-12-28).
- Never say how many games there are. Show a few big cards one by one and hint that there is more to find (owner, 2026-12-28).
- Make the viewer want to play: a question, a clock running down, a winner, a friend to beat, a ranking.
- Tic-Tac-Toe against someone is drawn with X and O on a real grid: you orange X, the other blue O, the player's name under it.
- Online play has three ways: a random opponent, a friend, your own room. Show a room with 3 players and never name the limit
  (owner, 2026-12-28).
- Rankings: friends first and on the left, then the global top 10 with "You" in the middle of it (owner, 2026-12-28).
- Players in a demo match or ranking are invented names with initials, never real accounts.
- A video is posted only when everything it shows works on the live site.
- Questions and answers come from the game data and are checked.
- No player photos and no club logos, not even altered ones: names and our own team badges only.
- No survey numbers from Fan Favorites as if they were a real poll.
- Only claims that are true on the live site that day.
