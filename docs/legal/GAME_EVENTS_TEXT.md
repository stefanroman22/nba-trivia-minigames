# Game events: the withdrawn policy text

The Privacy Policy of 26 December 2026 (version 2026-12-26.1) announced that Swish Quest would count what happens in the
games from 10 January 2027. The owner withdrew it on 2026-12-27, before anything was built or collected: "let's remove it
for now - will put it when it's closer to actually change". This file keeps the text for when it comes back.

## To bring it back

1. Finish every row of [OPEN_ITEMS.md](OPEN_ITEMS.md) section A3 and get the owner's yes (marketing decision D2).
2. Put the `+` lines below back in `src/app/privacy/page.tsx` in place of the `-` lines, check them against what was really
   built, and rewrite "What changed in this version".
3. Fill in `LEGAL.changeNotice` with new dates and the summary below, then follow [RUNBOOKS.md](RUNBOOKS.md) F.
   **The notice must be up for at least 14 days before the first event is collected.** The days it was up in December
   2026 do not count.

Notice summary: `we will count what happens in the games, with no identifier for guests beyond a random per-tab code;
signed-in players' events are linked to their account.`

## The text, as a diff against the policy without it

```diff
@@ -25 +25,2 @@ export default function PrivacyPage() {
-          <li>Page views: when it is switched on, Vercel, which hosts the website, also counts page views for us. It sets no cookie, and it tells visitors apart with a hash made from the request, which is reset every day. It does receive the address of the site that sent you to us.</li>
+          <li>We count what happens in the games ourselves (not before {LEGAL.changeNotice.effective}), to see what to improve. Each record, for guests too, notes the country you connect from. There is no identifier for guests beyond a random per-tab code, which is never stored on the device. Signed-in players&apos; records are linked to their account. No analytics company is involved, and the records are deleted after 13 months.</li>
+          <li>Page views: when it is switched on, Vercel, which hosts the website, also counts page views for us. It sets no cookie, and it tells visitors apart with a hash made from the request, which is reset every day. Unlike our game events, this count does receive the address of the site that sent you to us.</li>
@@ -56,0 +58 @@ export default function PrivacyPage() {
+          [`Game events (none are collected before ${LEGAL.changeNotice.effective}): a short record of what happens in the games and on the site, with the country your connection comes from, which our hosting provider works out. For guests the only identifier is a random per-tab code, never stored on the device; signed-in players' records are linked to their account`, "See which games and changes make the service better and where players give up, so we can improve the games", "Legitimate interests", "13 months, then deleted. Totals that are not linked to anyone are kept without a time limit"],
@@ -70 +72,20 @@ export default function PrivacyPage() {
-        <strong>Page views counted by Vercel.</strong> When it is switched on, Vercel, our hosting provider, counts page
+        <strong>Game events in detail</strong> (none are collected before {LEGAL.changeNotice.effective}). We make a
+        short record each time a page or a game is opened; a game is started, finished, left, played again or followed
+        by another; a set point in the questions is reached; a daily game is completed or found already played; a result
+        is shared or a shared link is opened; a sign-up prompt is shown or a sign-up or sign-in step is taken; a streak
+        grows; an online room is created, shared, joined or finished; or the leaderboard is viewed. Each record holds
+        the game, the mode, where on the site it happened, a few numbers or fixed labels (for example the question
+        number, whether the answer was right, the score or how long it took), the time, and whether you were a guest or
+        signed in. It also holds the country your connection comes from, which our hosting provider works out from your
+        network address (we do not store the address itself), and how you arrived as one broad group (search, direct,
+        social, a shared link or from inside the site), never the web address you came from. Last, it holds a random
+        code made for that browser tab. On your device the code lives only in the tab&apos;s memory: it is never stored,
+        and it is gone when you close the tab. For guests it is the only thing that links the records of one visit, and
+        it does not tell us who you are. For signed-in players our server adds the account ID, so the records are linked
+        to their account; if you sign in or sign up, the code can also link what you did earlier in the same tab to your
+        account. As the table says, the basis is legitimate interests and the records are deleted after 13 months;
+        totals that are not linked to anyone are kept without a time limit.
+      </p>
+      <p>
+        <strong>Page views counted by Vercel.</strong> This is separate from the game events above, and what this policy
+        says about game events does not describe it. When it is switched on, Vercel, our hosting provider, counts page
@@ -89 +110 @@ export default function PrivacyPage() {
-        <li><strong>Nobody else</strong> sees your email, your game history, your time on the site, your country, your answers or your feedback. Only the operator, and anyone the operator authorises to run the service, can read those.</li>
+        <li><strong>Nobody else</strong> sees your email, your game history, your time on the site, your game events, your country, your answers or your feedback. Only the operator, and anyone the operator authorises to run the service, can read those.</li>
@@ -128 +149,2 @@ export default function PrivacyPage() {
-        do not use Google Fonts.
+        do not use Google Fonts. The game events in section 2 are counted by our own server and kept in our own database;
+        no analytics provider receives them.
@@ -217 +239 @@ export default function PrivacyPage() {
-        <li><strong>Object or restrict:</strong> where we rely on legitimate interests you can object, and ask us to limit processing while we look at it.</li>
+        <li><strong>Object or restrict:</strong> where we rely on legitimate interests you can object, and ask us to limit processing while we look at it. For the game events in section 2, write to <MailLink /> and we will delete the ones linked to your account; if you only played as a guest, your events are not linked to an account, so we cannot tell which ones are yours.</li>
@@ -275 +297,5 @@ export default function PrivacyPage() {
-      <p>Vercel&apos;s page-view counting (section 2) sets no cookie.</p>
+      <p>
+        The game events in section 2 add nothing to this list: they use no cookie and store nothing in your browser. On
+        your device, the random code for a browser tab lives only in that tab&apos;s memory.
+      </p>
+      <p>Vercel&apos;s page-view counting (section 2) sets no cookie either.</p>
@@ -339,4 +365,2 @@ export default function PrivacyPage() {
-        This version was published on {LEGAL.updated}.{" "}
-        {LEGAL.changeNotice
-          ? <>It applies straight away to accounts created from that date, which accept it at sign-up. For accounts created before, it applies from {LEGAL.changeNotice.effective}.</>
-          : "It applies to everyone from that date."}
+        This version was published on {LEGAL.updated}. It applies straight away to accounts created from that date, which
+        accept it at sign-up. For accounts created before, it applies from {LEGAL.changeNotice.effective}.
@@ -345,5 +369,4 @@ export default function PrivacyPage() {
-        <strong>What changed in this version.</strong> We took out the game events (our own count of what happens in the
-        games) that the version of 26 December 2026 announced for 10 January 2027. None were collected, and nothing
-        changes on that date. If we decide to count them after all, we will change this policy again and say so on the
-        home page first, as described above. The page views counted by Vercel (section 2), also described since 26
-        December 2026, are still switched off.
+        <strong>What changed in this version.</strong> We added the game events: our own count of what happens in the games,
+        with no identifier for guests beyond a random code made for each browser tab, kept for 13 months (sections 2, 3, 5, 8
+        and 11). Signed-in players&apos; events are linked to their account. For everyone, guests and new accounts
+        included, no game event is collected before {LEGAL.changeNotice.effective}.
```
