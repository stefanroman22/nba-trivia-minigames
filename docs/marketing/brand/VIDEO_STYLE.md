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
4. Animate only after every frame is approved. A series in one look (the test videos, from January 2027) needs that once: after it
   he approves each finished video, not every frame (owner, 2027-01-01).
5. A second agent reviews the video against the guide and this page before he sees it.
6. He approves the video. Publishing needs his separate yes.
7. Feedback that helps any video goes in `owner-video-rules`; feedback about Swish Quest goes here.

## Format
- 1080 by 1920, 60 frames a second, 15 to 30 seconds. The launch video is longer because it shows every way to play.
- Headline and the part of the screen that matters stay between 168 and 1330 px from the top: the apps cover the rest.
- Frame 0 is the cover: a question already on screen, never black, never only the logo.

## Look (values from `docs/STYLE_GUIDE.md`, loaded with `brand.css`)
- What comes from the site: fonts, colours and game art. Parts are made for the video, simpler and bigger; do not copy the
  site's layout or details (owner, 2026-12-28).
- Everything flat: no glow, shade or blur around buttons, cards or marks (owner, 2026-12-28).
- Ground: `--bg` with a soft orange tint at the top. No dot pattern.
- Headline: Russo One, 104px, left, top at 186px, at most two lines, no full stop at the end. One part of it in `--brand`.
- What a game does on screen stays true to the game.
- Orange is the only accent. Green only for a right answer, red only for a wrong one.
- End card: logo centred on its round part (the stripes on its left pull it off centre), "Swish Quest is live", a big "Free",
  under it smaller "No sign-up to play", the address on an orange button. "Free" never gets a screen of its own (owner, 2026-12-28). The logo appears nowhere else except inside the app.

## Motion (rebuilt after the owner found video 1 not smooth, 2026-12-28)
- Every move starts softly and lands softly, 0.7 to 1.1 seconds. Never start at full speed (no `expo.out` or `power4.out`).
- Move, turn and scale only. Text never changes size or line breaks while or after its card moves. A number that changes gets a
  fixed width.
- Marks are drawn stroke by stroke and names are typed letter by letter. Nothing pops in.
- Scenes change by a camera move: zoom into a card, slide sideways, slide down. An object may travel into the next scene.
- Someone reads a question in about one second, then the answer comes. No empty waiting after a result.
- Headlines rise word by word out of their line, stand still, and leave the same way.
- Check the render frame by frame for jumps: a frame that changes far more than its neighbours is a fault. A `clip-path` with equal
  sides is the usual cause (the browser shortens it, so GSAP cannot blend it): give all four sides a different value.

## Content
- Length, text amount, posting times and platform rules: `docs/marketing/social/POSTING_GUIDE.md`.
- The intro scrolls down through the games: Tic-Tac-Toe, Series Winner, some others, and last the game that is played first. That
  card is zoomed into and becomes the game (owner, 2026-12-28; replaces "in the order of the video").
- Never say how many games there are. Show a few big cards one by one and hint that there is more to find (owner, 2026-12-28).
- Make the viewer want to play: a question, a clock running down, a winner, a friend to beat, a ranking.
- Tic-Tac-Toe against someone is drawn with X and O on a real grid: you orange X, the other blue O, the player's name under it.
- Online play has three ways: a random opponent, a friend, your own room. Show a room with 3 players and never name the limit
  (owner, 2026-12-28).
- Rankings: friends first and on the left, then the global one: "You" starts at 122, passes the others and
  stops at 6, and the next scene follows after a very short moment (owner, 2026-12-28).
- Players in a demo match or ranking are invented names with initials, never real accounts.
- A video is posted only when everything it shows works on the live site.
- Questions and answers come from the game data and are checked.
- No player photos and no club logos, not even altered ones: names and our own team badges only.
- No survey numbers from Fan Favorites as if they were a real poll.
- Only claims that are true on the live site that day.

## Quiz questions in a video (owner, 2027-01-01)
- The headline says what to do: "Name the player", and under it for which team. The viewer never has to guess that.
- A hint goes into the headline, and the clock leaves enough time to think after it (about 9 seconds).
- A clock runs from the start of a question. When parts appear one by one, it starts only after all of them are shown.
- The game details always show the date, and that it is the Finals when it is, with the game number for a lineup.
- A career path shows the years at every team.
- After the last question: a screen with "Challenge a friend now", never an empty one.
- The voice keeps talking to the viewer through the whole video, also after the hint and on the last screens: it dares them,
  counts down, asks "Did you get it?", sends them to a friend and ends with the address. No stretch with music alone.
- The last screen is always the launch video's: an orange part of the screen becomes the ball, it flies into the hoop, the logo
  moves up, then the words. Under "Swish Quest" a quiz video says "NBA trivia games" instead of "is live".

## Cover (owner, 2027-01-01)
- Every video gets its own cover about what it asks: one short question in big letters, one strong picture of it, never the answer.
- **Related to the video:** the question, names, teams and year on the cover are the ones in that video. Someone who taps it sees
  that same question. Nothing on it that the video does not show or ask.
- **Same look as the video:** the same ground with the orange tint at the top, Russo One in white with one part in `--brand`, the
  same cards, team badges, player figures and orange question mark. Flat, no photos or club logos, green and red only for answers
  (so not on a cover).
- **Made for a small picture:** two lines of about 186px, at most six words, one thing to look at. Check it at 124px wide.
- **One series, not copies:** the headline stays in the same place and size on every cover, so the profile looks like one set. The
  picture under it changes with the question.
- Before it is shown: put it beside a frame of the video. Same theme, same question, answer not given away.
- 1080 by 1920 (2160 by 3840 for YouTube). Everything that matters between 240 and 1680 px: the profile grids cut the rest off.
- Buffer takes no cover image, only a frame of the video. So the posted file ends with the cover for 0.2 seconds and the post's
  thumbnail points at it. On YouTube the cover image is uploaded by hand in YouTube Studio on a computer.
