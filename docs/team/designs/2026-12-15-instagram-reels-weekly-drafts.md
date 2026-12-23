# Design — Instagram Reels: weekly drafts rendered from code templates

Card: t-20261208-instagram-reels-weekly-drafts-rendered · slug `instagram-reels-weekly-drafts` · 2026-12-15
Ticket 1 of 4 (generator). The dashboard, the publisher and the analysis loop are their own tickets.

> Changed after the independent check of 2026-12-23 (where this text differs, the code and `docs/marketing/social.md` hold):
> migration 0023; series from 1970-71 on only; no intro scene (14 s, frame 0 shows the question); a layout inside
> `render.SAFE_BOX`; a second storage limit for the whole bucket; log lines without the URL; rejected drafts are replaced.

## 1. Decision summary

Engine: mixed

- **Renderer: Python, Pillow frames piped to `ffmpeg`** (libx264 + a silent AAC track). Not Remotion, not a
  headless browser. Pillow is already in `backend/requirements.txt`, it loads the site's own
  `public/fonts/*.woff2` (checked in the sandbox: Pillow 13, raqm on), `ffmpeg`/`ffprobe` are in the sandbox
  and one `apt-get` away on the runner. One language, no new dependency, and the whole batch runs inside the
  Django test suite.
- **Everything lives in the `trivia` app** (rule BE-1: two apps): model `SocialPost` in `trivia/models.py`,
  code in the new package `backend/trivia/social/`, one command `manage.py social_drafts`.
- **Script and caption are deterministic code templates, with no model call.** Every on-screen string is a
  field of a data row or a fixed template sentence, so a fact cannot be invented and nothing is paid for.
- **Two quiz kinds in this ticket**: `mvp` (four options) from the MVP data and `series-winner` (two team-colour
  badges) from the playoff data. Both read the store the live site serves (DB first, bundled pool file second,
  rule BE-11). A kind registry lets later tickets add more.
- **Storage: the existing public Supabase bucket**, prefix `social/reels/<iso-week>/`, through the existing
  `StorageConfig` / `s3_client` / `public_url` / `upload_plan`. A size guard stops the job before the free tier
  is at risk.
- **Offline by construction**: `--dry-run` renders to a folder and touches neither storage nor the table; the
  tests use a fixture, a fake S3 client and a patched HTTP check.

## 2. Interfaces

### Table `trivia_socialpost` (model `trivia.models.SocialPost`)

| Column | Type | Notes |
|---|---|---|
| `platform` | `CharField(16)`, choices `instagram`, default `instagram` | later: `tiktok`, `shorts` |
| `status` | `CharField(16)`, choices `draft` `approved` `rejected` `scheduled` `posted` `failed`, default `draft` | this ticket only writes `draft` |
| `kind` | `CharField(32)` | `mvp` or `series-winner` |
| `source_game` | `CharField(32)` | pool key: `mvps` or `playoff` |
| `source_qid` | `CharField(96)` | `mvps`: the season (`2010-11`); `playoff`: `match_id` |
| `batch` | `CharField(8)` | ISO week the drafts are for, `2026-W52` |
| `script` | `JSONField(default=dict)` | the spec the renderer drew (shape below) |
| `caption` | `TextField` | without the hashtags |
| `hashtags` | `JSONField(default=list)` | list of strings, each starting with `#` |
| `link_url` | `URLField(200)` | `https://swishquest.com/<route>?s=ig` |
| `video_url` | `URLField(500, blank=True)` | public URL of the MP4 |
| `storage_key` | `CharField(200, blank=True)` | object key in the bucket |
| `video_sha256` | `CharField(64, blank=True)` | |
| `duration_ms` | `PositiveIntegerField(default=0)` | from `ffprobe` |
| `suggested_time` | `DateTimeField` | UTC |
| `chosen_time` | `DateTimeField(null=True, blank=True)` | set by the dashboard ticket |
| `owner_note` | `TextField(blank=True)` | |
| `external_post_id` | `CharField(64, blank=True)` | set by the publisher ticket |
| `error` | `TextField(blank=True)` | for `failed` |
| `created_at` / `updated_at` | `auto_now_add` / `auto_now` | |

`Meta`: `UniqueConstraint(fields=["platform", "source_game", "source_qid"], name="uniq_socialpost_platform_source")`
(a quiz item is proposed once per platform, a rejected one is not proposed again);
`Index(fields=["platform", "status", "suggested_time"])` (the dashboard list, the publisher's due query);
`Index(fields=["platform", "batch"])` (the batch's own top-up count). Docstring says what it feeds (BE-5).
Additive new table only: the dev and prod sites share one database (BE-6).

### `script` JSON

```json
{
  "kind": "mvp",
  "title": "Guess the MVP",
  "question": "Who was the 2010-11 MVP?",
  "options": [{"label": "Derrick Rose", "abbr": null}, {"label": "…"}, {"label": "…"}, {"label": "…"}],
  "answer_index": 0,
  "reveal_line": "Derrick Rose · Chicago Bulls",
  "cta": "Play at swishquest.com",
  "scenes": [{"name": "intro", "start": 0.0, "end": 1.5}, {"name": "question", "start": 1.5, "end": 4.0},
             {"name": "countdown", "start": 4.0, "end": 9.0}, {"name": "reveal", "start": 9.0, "end": 12.0},
             {"name": "cta", "start": 12.0, "end": 15.0}],
  "source": {"game": "mvps", "qid": "2010-11"}
}
```

For `series-winner`: `question` is `"<season> <round>: who won the series?"`, two options, each with the team's
full name as `label` and its abbreviation as `abbr` (drawn as a team-colour badge), `reveal_line` is
`"Won <wins>-<losses>"` (the green card already names the team). No key or value contains a logo URL: the pool rows' `*_logo*` fields are dropped
in the picker.

### Python (package `backend/trivia/social/`)

```python
# sources.py
KINDS = ("mvp", "series-winner")
def load_rows(kind) -> list[dict]            # DB first (Mvp / PlayoffSeries), bundled trivia/data/<pool>.json second
def pick_items(count, used, seed, rows_by_kind=None) -> list[dict]
    # used: set of (source_game, source_qid); returns items {"kind","source_game","source_qid","row"},
    # kinds alternated mvp, series-winner, mvp, …; deterministic for a given seed

# script.py
SHARE_ORIGIN = "https://swishquest.com"
GAME_ROUTES = {"mvp": "guess-mvps", "series-winner": "series-winner"}
def build_script(item, all_rows, seed) -> dict       # the JSON above
def build_caption(script, seed) -> str               # hook + "Answer at the end." + link; never the answer
def build_hashtags(kind) -> list[str]                # 5 to 8 tags from HASHTAGS[kind]
def link_for(kind) -> str                            # f"{SHARE_ORIGIN}/{GAME_ROUTES[kind]}?s=ig"

# schedule.py
POSTING_SLOTS = [("tue", "12:30"), ("wed", "13:00"), ("thu", "12:30"), ("fri", "13:00"), ("sun", "13:00")]
SLOT_TZ = "America/New_York"
def target_week(now) -> str                          # the ISO week after `now`, "2026-W52"
def suggest_times(week, n) -> list[datetime]         # n distinct aware UTC datetimes inside `week`, slot order

# theme.py
WIDTH, HEIGHT, FPS = 1080, 1920, 30
def font(role, size)                                 # role "display" (Russo One) | "body" (Chakra Petch 400/600/700)
def draw_text(draw, xy, text, role, size, fill, anchor="la") -> float   # per-run latin / latin-ext font choice
def team_colors(abbr) -> tuple[str, str]             # (fill, ring); neutral pair for an unknown abbreviation

# render.py
def render_frame(script, t) -> "PIL.Image.Image"     # pure, no I/O besides fonts
def render_video(script, out_path, fps=FPS) -> None  # frames -> ffmpeg stdin; raises RenderError
def probe(path) -> dict                              # {"width","height","duration","vcodec","pix_fmt","has_audio"}

# batch.py
MIN_DRAFTS, MAX_DRAFTS, DEFAULT_DRAFTS = 3, 5, 4
MAX_VIDEO_BYTES = 8 * 1024 * 1024
STORAGE_BUDGET_BYTES = 300 * 1024 * 1024             # this feature's share of the bucket
def run_batch(count, week, out_dir, dry_run, now=None, stdout=None) -> dict
    # {"week","created":[ids],"skipped":[reasons],"failed":[reasons]}
```

### Command

`python manage.py social_drafts [--count N] [--week 2026-W52] [--out DIR] [--dry-run]`

- `--count` default 4, clamped to 3..5. `--week` default `target_week(now)`. `--out` default a temp folder.
- Tops the week up to `--count`: it creates `count - existing rows of that platform and batch`, so a second run
  in the same week creates nothing.
- Per draft, in order: pick → script, caption, time → render → `probe` (must be 1080x1920, `h264`, `yuv420p`,
  duration ≤ 30 s, size ≤ `MAX_VIDEO_BYTES`) → upload → `GET` the public URL (must be 200 with
  `content-type: video/mp4`) → create the row. A row exists only for a video that passed every check.
- One log line per draft: `DRAFT id=<id> kind=<kind> 1080x1920 15.0s video/mp4 200 key=<storage_key>`.
- Exit code 1 when the week ends with fewer than 3 drafts, or when the budget guard stops the run.
- `--dry-run`: renders and probes into `--out`, prints the same lines with `id=-` and `dry-run` in place of the
  HTTP status, makes no storage call, writes no row, and reads the table only inside a `try` (a missing table
  means "nothing used yet").

### Storage

- Bucket: the existing public one (`SUPABASE_STORAGE_BUCKET`). Key:
  `social/reels/<week>/<kind>-<slug of source_qid>-<first 8 hex of sha256>.mp4`, `ContentType: video/mp4`,
  `CacheControl` = `publish.POOL_CACHE` (the hash in the key makes the object immutable).
- Each run uploads through `trivia.data_pipeline.publish.upload_plan` with one plan: the MP4 objects, then the
  manifest `social/reels/<week>/batch.json` (`{"week", "generated_at", "keys": [...]}`, `MANIFEST_CACHE`).
- Budget guard, before any upload: `list_objects_v2(Prefix="social/")` summed, plus the new files, must stay
  under `STORAGE_BUDGET_BYTES`; otherwise nothing is uploaded and the command exits 1 with
  `storage budget reached: <n> MB of 300 MB under social/; ask the owner`.

### Env vars and secrets

No new variable. The job reuses `DATABASE_URL`, `DJANGO_SECRET_KEY`, `SUPABASE_S3_ENDPOINT`, `SUPABASE_S3_REGION`,
`SUPABASE_S3_ACCESS_KEY_ID`, `SUPABASE_S3_SECRET_ACCESS_KEY`, `SUPABASE_STORAGE_BUCKET`, `QUESTIONS_PUBLIC_BASE`
(the set `maintain-questions.yml` already uses). No Instagram token, handle or metric in this ticket.

### Workflow `.github/workflows/social-drafts.yml`

`name: Social drafts` · `on: schedule: cron "0 6 * * 5"` (Friday 06:00 UTC, drafts for the following ISO week, so
the owner has the weekend to review) and `workflow_dispatch` with inputs `count` (default `4`) and `dry_run`
(boolean, default `false`) · `permissions: contents: read` · `concurrency: social-drafts`, not cancelled in
progress · one job on `ubuntu-latest`: checkout, Python 3.13, `sudo apt-get install -y ffmpeg`,
`pip install -r backend/requirements.txt -r backend/requirements-publish.txt`, run the command with `tee`,
upload the log and the rendered MP4s as an artifact (`retention-days: 7`).

## 3. File plan

| File | Change |
|---|---|
| `backend/trivia/models.py` | add `SocialPost` |
| `backend/trivia/migrations/0023_socialpost.py` | generated by `makemigrations` (keep Django's name) |
| `backend/trivia/admin_api.py` | one `DB_SOURCES` entry `socialpost` (BE-16), `latest_field: created_at` |
| `backend/trivia/social/__init__.py` | new, empty |
| `backend/trivia/social/sources.py` | new: rows and the picker |
| `backend/trivia/social/script.py` | new: script, caption, hashtags, link |
| `backend/trivia/social/schedule.py` | new: slots and suggested times |
| `backend/trivia/social/theme.py` | new: size, colours, fonts, text runs, team colours |
| `backend/trivia/social/team_colors.json` | new: abbreviation → `[fill, ring]` |
| `backend/trivia/social/render.py` | new: frames, encode, probe |
| `backend/trivia/social/batch.py` | new: the batch |
| `backend/trivia/management/commands/social_drafts.py` | new: the command |
| `backend/trivia/tests/fixtures/social_fixture.json` | new: 12 MVP rows, 12 playoff rows copied from the bundled pools |
| `backend/trivia/tests/test_social_model.py` | new |
| `backend/trivia/tests/test_social_sources.py` | new |
| `backend/trivia/tests/test_social_script.py` | new |
| `backend/trivia/tests/test_social_schedule.py` | new |
| `backend/trivia/tests/test_social_render.py` | new |
| `backend/trivia/tests/test_social_batch.py` | new |
| `.github/workflows/social-drafts.yml` | new |
| `docs/marketing/social.md` | new: audience hours and sources, the storage budget, how the job runs |
| `docs/marketing/README.md` | the Instagram (D6) bullet under "What comes later": one line pointing at `social.md` |
| `docs/DEPLOYMENT.md` | the new workflow and the secrets it reuses |
| `docs/team/CODE_MAP.md` | one entry for `backend/trivia/social/` |

No file under `src/` changes. `backend/trivia/data/`, `data_static/` and every game module stay untouched.

## 4. Risks

| Risk | How the plan prevents it |
|---|---|
| The web function starts importing Pillow (startup guard `test_startup.py`, `HEAVY` contains `PIL`) | `PIL` is imported inside functions of `theme.py` and `render.py` only; no `urls`/view module imports `trivia.social`. The existing startup test proves it. |
| Names with `ć`, `č`, `š`, `ū` draw as empty boxes: the site's fonts are split into `-latin` and `-latin-ext` files | `theme.draw_text` splits the string into runs and draws each with the file that has the glyph; a test renders `Nikola Jokić` and `Šarūnas Marčiulionis` and compares each accented glyph's mask with the `.notdef` mask. |
| The answer is visible before the reveal, or the caption spoils it | Frame tests: no pixel of the "good" colour on any option before `reveal.start`; caption test: the answer string is not in the caption. |
| A logo or photo reaches a frame | The renderer has no image input at all: it draws rectangles, arcs and text. The picker drops `*_logo*` fields; a test asserts the script JSON holds no `logo` key and no `http` except `link_url`. |
| An invented fact | Options are other rows of the same data (MVP distractors: three different MVP names from the nearest seasons); a test asserts every option label is a value found in the rows and the answer appears exactly once. Rows with an empty winner or MVP are skipped. |
| The free storage tier is exceeded | `MAX_VIDEO_BYTES` per file and `STORAGE_BUDGET_BYTES` for the prefix stop the run and tell the owner. Flat graphics at CRF 23 are small (expected 1 to 3 MB each). Deleting old videos is left to the publisher ticket, which knows what was posted. |
| A draft row with a dead URL | The row is created last, after the public `GET` returned 200 and `video/mp4`. An upload that fails the check leaves an orphan object, named in the log, and no row. |
| A second dispatch in the same week doubles the batch | Top-up count per `(platform, batch)` plus the unique constraint on the source item. |
| The bucket refuses `video/mp4` or the file size (bucket settings are not visible from the repo) | The post-upload check fails the run with the status; `social.md` tells the owner which bucket setting to look at. Not provable in the sandbox. |
| The job runs before the table exists | The command catches the database error on its first query and exits 1 with `SocialPost table missing: deploy the backend so migration 0023 runs`. The job never runs `migrate`. |
| Instagram later rejects the file | Encoded to its published video specification: H.264, `yuv420p`, 30 fps, `+faststart`, AAC 48 kHz stereo (silent), 9:16. Whether a file without an audio track is accepted was not verified, so the silent track is included. |
| The sandbox cannot reach Supabase or the data host | No test or dry run opens a socket: the fixture feeds the picker, the S3 client is a fake, the URL check is patched. Done-check 2 of the card is reported as not verified. |
| The posting hours rest on blog-level sources | `social.md` lists each source with its date and says what is measured and what is a vendor's claim; ticket 4 replaces the slots with the account's own insights. |
| The schedule never fires | A scheduled workflow runs only from the default branch: it starts after the owner promotes. Stated in `social.md`. |

## 5. Test plan

Gate 1 (unchanged commands): `npm run lint`, `npx next typegen && npx tsc --noEmit`, `npm run build`,
`DATABASE_URL="" python manage.py check && python manage.py test users trivia`, plus
`python manage.py makemigrations --check --dry-run` (must report no changes).

New tests the engine adds (all under `backend/trivia/tests/`, all offline):

- `test_social_model.py`: defaults (`platform=instagram`, `status=draft`); the six statuses are the choices; a
  second row with the same `(platform, source_game, source_qid)` raises `IntegrityError`.
- `test_social_sources.py`: with the fixture loaded into `Mvp` / `PlayoffSeries`, `pick_items(4, set(), "2026-W52")`
  returns 4 items alternating kinds and is identical on a second call; a `used` pair is never returned; with empty
  tables the bundled pool file is read; rows with an empty winner are skipped; no `logo` key survives.
- `test_social_script.py`: `mvp` has 4 distinct options, `series-winner` has 2; the answer is present exactly once;
  every label exists in the rows; `link_for` ends in `?s=ig` and its route is a folder under `src/app/`; the caption
  contains the link and not the answer, and is at most 2200 characters; 5 to 8 hashtags, each matching `^#\w+$`.
- `test_social_schedule.py`: `suggest_times("2026-W52", 5)` gives 5 distinct aware UTC datetimes inside that ISO
  week; the same slot is 17:30 UTC in January and 16:30 UTC in July; `target_week` of a Friday is the next week.
- `test_social_render.py`: frame tests without `ffmpeg` (size 1080x1920; no "good" colour on an option before the
  reveal; the correct option's box carries it after; the accented-glyph check; the countdown digit region differs
  between `t=4.5` and `t=8.5`). With `ffmpeg` and `ffprobe` on the path (`skipUnless`): `render_video(script, path,
  fps=5)` then `probe` gives 1080x1920, `h264`, `yuv420p`, an audio stream, duration between 14 and 30 s.
- `test_social_batch.py`: fake S3 client (records `put_object`, answers `list_objects_v2`), `batch._http_check`
  patched, `render_video` patched to write a small file and `probe` patched to a valid result: a run creates 4
  `draft` rows with a `video_url` under the public base and uploads 4 objects as `video/mp4` plus `batch.json`
  last; a second run creates none; `--count 9` is clamped to 5; a listing over the budget uploads nothing and
  raises `CommandError`; a failed URL check creates no row for that draft; `--dry-run` makes no client call and
  no row.

Gate 2 QA assertions: none. The card changes no route and no component, and the game routes cannot load their
data in the cloud sandbox (RETRO 2026-10-25 to 2026-12-14), so a game-route assertion would fail for the
environment and prove nothing.

```json
[]
```

Not provable in the sandbox, reported as not verified: the card's second done-check (a `workflow_dispatch` run
with 3 or more draft rows whose URLs answer 200 `video/mp4`). It is proven by the owner's first dispatch after
the promote; the job log carries the `DRAFT …` lines.

## Implementation plan

1. `[sonnet]` **Model.** Add `SocialPost` to `backend/trivia/models.py` exactly as in section 2 (docstring names
   the dashboard and publisher tickets as readers); run `python manage.py makemigrations trivia` and keep the
   generated file; add the `socialpost` entry to `DB_SOURCES` in `backend/trivia/admin_api.py`; write
   `test_social_model.py`. Done: `DATABASE_URL="" python manage.py makemigrations --check --dry-run` reports no
   changes and `python manage.py test trivia.tests.test_social_model trivia.tests.test_admin_api` passes.
2. `[sonnet]` **Fixture and picker.** Copy 12 rows from `backend/trivia/data/mvps.json` (consecutive seasons, at
   least 6 distinct MVP names, include a Jokić season) and 12 from `playoff.json` (one with an empty `winner` set
   by hand in the fixture) into `tests/fixtures/social_fixture.json`. Write `social/sources.py`: `load_rows` reuses
   the DB-first, bundled-file-second reader the classic views already use in `trivia/views.py` (do not write a
   second file reader if one is importable); drop every key containing `logo`. Done: `test_social_sources.py`
   passes.
3. `[sonnet]` **Script, caption, link.** Write `social/script.py` as in section 2. MVP distractors: the three
   nearest seasons (by distance in the sorted season list, earlier season first on a tie) whose MVP differs from
   the answer and from each other; option order shuffled with `random.Random(f"{seed}:{qid}")`. Captions: three
   fixed hook templates per kind, chosen by the same seeded generator. Before writing `link_for`, read
   `src/views/Trivia/MiniGame.tsx` around line 208 and `src/utils/shareResult.ts::shareUrl`: if the `s` value is
   checked against a list, report it in `assumed` and change nothing under `src/`. Done: `test_social_script.py`
   passes.
4. `[opus]` **Audience hours.** Research when a US and European audience is on Instagram (at least three dated
   sources; prefer Meta's own material, then studies that publish their sample; note for each whether it is
   measured or a vendor's claim). Write `docs/marketing/social.md` with the sources, the reasoning and the chosen
   slots, and no handle, token or account metric. Write `social/schedule.py`; keep the section 2 slots (midday US
   Eastern is evening in Central Europe) unless the sources point elsewhere, and say which in the doc. If the
   sandbox cannot open the sources, keep the section 2 slots, mark them "from the time-zone overlap, sources not
   read" in `social.md` and say so in `assumed`. Done: `test_social_schedule.py` passes.
5. `[sonnet]` **Theme.** Write `social/theme.py`: colours copied from the dark theme's tokens (`--surface`,
   `--surface2`, the text, accent, good and bad tokens; find the file with `grep -rn -- "--surface2:" src/`), each
   constant commented with its token name; fonts loaded from `<repo>/public/fonts/` (raise
   `ImproperlyConfigured` when the folder is missing), `PIL` imported inside the functions; `draw_text` with the
   latin / latin-ext run split. Write `social/team_colors.json` for the 30 current teams from the table that
   `teamColorsFor` in `src/utils/teamNameGradient.ts` reads, and a test in `test_social_render.py` that parses
   that TypeScript table with a regular expression and fails when a colour differs; if the table is computed and
   cannot be parsed, drop that one test and say so in `assumed`. Done: the accented-glyph test and the colour test
   pass.
6. `[opus]` **Renderer.** Write `social/render.py`. `render_frame(script, t)` draws, on the dark surface: the
   wordmark "Swish Quest" and the game title (intro, eased in over 0.4 s); the question; the options as cards
   that come in 0.15 s apart (`mvp`: four stacked cards with the name; `series-winner`: two cards, each a round
   badge in the team's colours with the abbreviation and the full name under it); a countdown ring that empties
   from 5 to 1 with the digit inside; at the reveal the correct card takes the good colour, the others dim to
   40 %, and `reveal_line` appears; then the call to action with `swishquest.com`. Text that is wider than its
   box shrinks in 4 px steps down to 60 % of its size, then wraps to two lines. Cache the static layers per scene.
   `render_video` pipes raw RGB frames to
   `ffmpeg -f rawvideo -pix_fmt rgb24 -s 1080x1920 -r <fps> -i - -f lavfi -i anullsrc=r=48000:cl=stereo -shortest -c:v libx264 -crf 23 -preset medium -pix_fmt yuv420p -r 30 -c:a aac -b:a 96k -movflags +faststart`.
   `probe` wraps `ffprobe -of json`. Done: `test_social_render.py` passes, and one full render of the fixture's
   Jokić script at 30 fps is 1080x1920, 15 s and under `MAX_VIDEO_BYTES` (paste the `probe` result in the report).
7. `[sonnet]` **Batch and command.** Write `social/batch.py` and `management/commands/social_drafts.py` as in
   section 2: order of work per draft, top-up count, budget guard, the `upload_plan` call with `batch.json` last,
   `_http_check(url)` (a `requests.get` with `stream=True`, 30 s timeout, status and `content-type` only), the
   `DRAFT …` lines, the exit codes, the missing-table message, and `--dry-run`. Storage comes from
   `StorageConfig.from_env()`, `s3_client` and `public_url` in `trivia/questions/storage.py`; nothing in them is
   copied. Done: `test_social_batch.py` passes.
8. `[sonnet]` **Workflow.** Write `.github/workflows/social-drafts.yml` as in section 2, modelled on
   `maintain-questions.yml` (same action versions, same secret names). `dry_run: true` adds `--dry-run` and needs
   no storage secret. Done: the file parses (`python -c "import yaml,sys; yaml.safe_load(open(sys.argv[1]))" …`),
   it has both triggers, `permissions: contents: read`, and no secret value or account name in it.
9. `[sonnet]` **Docs.** Add to `docs/marketing/social.md` the sections "How the weekly job runs" (the command, the
   dry run, the schedule starting only after the promote, the bucket settings to check if the upload is refused)
   and "Storage budget" (the two limits, and Supabase's free-tier figures with the page and date they were read
   from, or "not read" if unreachable); update the D6 bullet in `docs/marketing/README.md`; add the workflow to
   `docs/DEPLOYMENT.md`; add the `backend/trivia/social/` entry to `docs/team/CODE_MAP.md`. Done: `grep -rn "@"
   docs/marketing/social.md` shows no handle, and every path named in the docs exists.
10. `[sonnet]` **Offline proof and report.** Run `DATABASE_URL="" python manage.py social_drafts --dry-run --count 3
    --out <scratch dir>` in the worktree: three MP4s rendered from the bundled pools, three `DRAFT … dry-run`
    lines, each 1080x1920 and at most 30 s. Then the full `python manage.py test users trivia`. Write
    `build-report.json`: the dry-run lines under `did`; under `assumed`: done-check 2 not verified (sandbox),
    the schedule starts after the promote, old videos are not deleted (publisher ticket), the review dashboard,
    posting, insights, TikTok and Shorts are follow-ups, script and caption are code templates with no model
    call, and two quiz kinds ship in this ticket.

Coverage: draft model and migration (1) · renderer with countdown and reveal, site fonts and colours (5, 6) ·
scheduled job with dispatch (8) · free public storage (7, 9) · item picking, script, caption, hashtags, `?s=ig`
link (2, 3) · suggested time and the research note (4) · 3 to 5 drafts a week (7) · tests for the record and the
batch (1, 7) · no logo or photo, no invented fact, nothing private (2, 3, 6, 9).

Readings picked where the card allows two: "published game data" means the store the live site serves (the
`Mvp` and `PlayoffSeries` tables, with the bundled pool as fallback), not a download from the data host;
"the agent step … writes the script and caption" means code templates inside the scheduled job, not a model
call; "3-5 drafts" means the job tops the week up to 4 by default.
