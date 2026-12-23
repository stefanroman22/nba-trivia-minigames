# owner-actions.md template

`docs/seo/owner-actions.md` is rewritten whole by every run from its `owner` findings (spec §6, §8). The owner reads
only this file, on GitHub or locally. Fill the `<…>`; keep the headings, their order and the wording around them.

## Rules
- `OA-<runId>-<n>`: the `owner` findings in `findings.json` order, `n` from 1. Same id in `REPORT.md`.
- `## Do now`: every `owner` finding except "Set up Search Console access", one checkbox each. None → the line `- none`.
- "Request indexing" is ONE checkbox item with one line per page, whatever the number of pages; its findings share one
  `OA` number. A page is listed until its request is recorded or Google indexes it, and never again after a request.
- Inspection link: the slice's `link`; when it says `none`,
  `https://search.google.com/search-console/inspect?resource_id=sc-domain%3Aswishquest.com&id=<encodeURIComponent(url)>`.
- Every item comes from an `owner` finding; an unchanged action keeps its `owner.action` and label word for word (the run
  opens an inbox item for a page or an action he was not told about, and for an item without a finding).
- `## Optional (once)`: Bing, exactly as below and nowhere else. Leave the section out once a `## Checked` row of
  `docs/seo/research.md` (topic `bing-webmaster-tools`) says the owner did it or declined it.
- `## Setup (once)`: only while the findings hold "Set up Search Console access" (no Google credentials); otherwise
  leave the whole section out.
- The reason is the Search Console verdict and status as the slice printed them, never a Search Analytics value.
- The URL in full, and the path in the bold label.

## Layout
~~~
# SEO owner actions

Run `<runId>` · <run date YYYY-MM-DD> · site <site>. Written by the SEO run (`docs/seo/README.md`); the next run rewrites it,
so tick boxes only as your own note: the system learns from the command next to each page. Every step only you can do, and why:
`docs/team/OWNER_STEPS.md`.

## Do now

- [ ] **OA-<runId>-<n> Request indexing.** Open each link, press REQUEST INDEXING, then run the command (or say in a
      session that you clicked). Google takes about 10 a day; the rest can wait. Each page is asked for once.
      - [`<path>`](<inspection link>): <verdict> · <coverageState> · last crawl <date | never>. `node scripts/seo/ledger.mjs requested <url>`
      - …
- [ ] **OA-<runId>-<n> <any other owner action>.** <click path>. Reason: <why>.

## Setup (once)

**OA-<runId>-<n> Set up Search Console access.** The weekly run cannot read Search Console until this is done;
the audit runs without it. Full text: `docs/seo/README.md` → Owner setup.

1. [ ] Google Cloud: a project; enable **Search Console API**; an OAuth client of type
       **Desktop app**; the consent screen **published to Production** (a Testing app's refresh token dies after 7
       days) with you as the only user.
2. [ ] `node scripts/seo/auth.mjs` on your PC; sign in as the Search Console owner account.
3. [ ] `gh secret set` the three Google secrets with the commands it printed. Keep `CLAUDE_CODE_OAUTH_TOKEN` as it
       is.

Then: nothing to report; the next run finds the credentials and this section goes away.

## Optional (once)

Bing Webmaster Tools. Not needed: every run already tells Bing about new and changed pages (IndexNow); this only adds
Bing's own reports. [bing.com/webmasters](https://www.bing.com/webmasters) → sign in → "Import from Google Search
Console" → pick swishquest.com. Say in a session that you did it, or that you don't want it, and it leaves this list.
~~~

## Example `## Do now` with nothing to do
~~~
## Do now

- none
~~~
