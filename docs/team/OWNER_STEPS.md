# Steps only the owner can do

The steps that come back. One-time setup is listed where it belongs: `docs/DEPLOYMENT.md` "Owner steps" and
`docs/marketing/README.md` "Owner to-dos". Before a report, a ticket or a to-do list asks Stefan for a step that is not
here, check that an agent or a workflow can't do it; if only he can, add its row in the same commit. When a step becomes
automatic, delete its row.

| Step | Why it cannot be automated | How often | Where |
|---|---|---|---|
| Publish a game the daily check lists | New or changed questions need your go-ahead (`CLAUDE.md` "Game data"). By themselves run: the `question-names` list, the Saturday publish of six games, and the publish after the monthly data refresh (when that refresh is switched on). | Only when an inbox item names a game, or says the automatic `question-names` publish failed | [Publish game data](https://github.com/stefanroman22/nba-trivia-minigames/actions/workflows/publish-game-data.yml) → Run workflow, `games` = the game named, untick `dry_run` |
| Promote `dev` to production | Your decision (`CLAUDE.md` "Shipping"). Only a `dev` whose every new commit the owner review cleared is promoted by itself. | When you want waiting work live | Say "promote" in a session, or [Dev CI](https://github.com/stefanroman22/nba-trivia-minigames/actions/workflows/dev-ci.yml) → Run workflow |
| Approve, change or drop a held ticket | It touches something only you decide on (legal, ads, auth, migrations, the relay, CI, game data, motion timings), or the owner review could not clear it. | When the report lists one | Answer in the "Swish Quest reports" chat |
| Answer a question in the inbox (direction, marketing) | It asks what you want; nobody else can say. | When the report lists one | Answer in the "Swish Quest reports" chat |
| Start a question-writer session | Only you start one: no automation writes or fixes questions (`CLAUDE.md` "Game data"). | When you want new questions, or one fixed | Ask in a session, e.g. "write 20 Career Path questions" |
| Change the cloud routine: paste `infra/routine/setup.sh` again, or allow a network host | Only its owner can edit it (`docs/team/PIPELINE.md` "Setup script", "Go-live"). | After that file changes, or when a run is blocked on a host | [claude.ai/code/routines](https://claude.ai/code/routines) |
| "Request indexing" for a page | Google has no API for ordinary pages (its Indexing API covers only job postings and live streams), so it takes a click while signed in. | Once per page, when the SEO run lists it | [`docs/seo/owner-actions.md`](../seo/owner-actions.md): one item, one link per page |
| Search Console access for the SEO run | Google's consent screen needs your sign-in. | Once; again only if the token stops working | [`docs/seo/README.md`](../seo/README.md) → Owner setup |
| Import the site in Bing Webmaster Tools (optional) | It needs your sign-in. Not needed for Bing to find pages: every SEO run already tells it (IndexNow). | Once, or never | [bing.com/webmasters](https://www.bing.com/webmasters) → Import from Google Search Console |
| Create, renew, rotate or revoke a credential | Only the account's owner can create or revoke one, and an agent never handles its value. | When one is needed, expires, stops working or leaks | [`docs/CREDENTIALS.md`](../CREDENTIALS.md) |
| Anything that costs money (a plan, a domain, an add-on, going over a free tier) | Money is always your decision (`CLAUDE.md` "Conventions"). | When a ticket or a report names a cost | Answer the inbox item in the "Swish Quest reports" chat |
