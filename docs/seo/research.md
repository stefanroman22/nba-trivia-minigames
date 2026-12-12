# SEO and GEO research notes

What the weekly SEO run's research step (skill `seo-research`, `docs/seo/README.md`) already checked, with dates, so
the next run builds on it instead of repeating it. The seo agent rewrites this file on every weekly run and the run
commits it to `dev` with `docs/seo/owner-actions.md`.

**Public file: no query, number or private figure.** The repository is public: topics, page paths, sources and dates
only; never a Search Console query, a click, impression, CTR or position figure, or a player count. The run refuses to
commit this file when it holds one of the run's queries or a `<n> impressions|clicks` figure.

Rewrite rule: keep the header and every row; add one row per topic checked, newest first (a topic checked again gets a
new row, the old one stays); verdict `filed` (a ticket or an owner action, the finding id in the note), `not now` (the
reason) or `rejected` (why it does not help or is not allowed). Rows older than six months fold into `## Older`, one
line per topic. Under about 200 lines.

## Checked
| date | topic | source (URL, source date) | verdict | note |
|---|---|---|---|---|
| 2026-10-25 | onpage-baseline | https://developers.google.com/search/docs/fundamentals/creating-helpful-content (read 2026-10-25) | filed | the 11 on-page areas of `docs/seo/onpage-guide.md` (audit of 25 October 2026) are the OP checks of `scripts/seo/CHECKS.md`; their failures become OP cards, never a research idea again |

## Open threads
_none yet_

## Older
_none yet_
