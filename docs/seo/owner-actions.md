# SEO owner actions

Run `20261214-2027-seo` · 2026-12-14 · site https://swishquest.com. Written by the SEO run (`docs/seo/README.md`); the
next run rewrites it, so tick boxes only as your own note: the system learns from the command under each action.

## Do now

- [ ] **OA-20261214-2027-seo-1 Request indexing: `/who-would-win`.** Search Console → property `swishquest.com` → URL inspection →
      paste `https://swishquest.com/who-would-win` → REQUEST INDEXING. Reason: NEUTRAL · Discovered - currently not indexed · last crawl never.
      Then run: `node scripts/seo/ledger.mjs requested https://swishquest.com/who-would-win`
- [ ] **OA-20261214-2027-seo-2 Verify the site in Bing Webmaster Tools: `/`.** bing.com/webmasters → sign in (Microsoft account, free) →
      My Sites → Import → sign in with the Search Console owner account → Allow → tick `swishquest.com` → Import → check that
      `https://swishquest.com/sitemap.xml` is listed under Sitemaps. Reason: research finding SEO-20261214-2027-seo-004 (the site is
      known to Google only; Bing feeds Copilot and the IndexNow engines). Needs: your sign-in, no cost.
      Then say so in a session (no ledger command for this one).
