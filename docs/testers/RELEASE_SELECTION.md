# Which checks a release runs

`scripts/release-select/select.mjs` reads what a release changes and prints the checks it has to run, each with its
reason. A small, isolated release runs the checks its changes can affect. A big or unclear one runs everything, and so
does anything the script cannot work out. Numbers and lists, each with its reason: `scripts/release-select/config.mjs`.

The checks side by side use it at a release (`PARALLEL_CHECKS.md`). The Sunday run is not touched: it stays complete.

## Use

```
node scripts/release-select/select.mjs --base origin/main --head origin/dev --out selection.json
node scripts/release-select/select.mjs --base origin/main --head <hotfix branch>
node scripts/release-select/select.mjs holes --selection selection.json --failed AC-PROFILE-01,LC-AUTH-01
node --test "scripts/release-select/*.test.mjs"
```

- **Hotfix**: the same command with the hotfix branch as `--head`. The branch is cut from `main`, so the range is the fix.
- **After a release**: use the `selection.json` made before it. Afterwards `main..candidate` is empty, which is a full run.
- Check out the candidate with its whole history (`fetch-depth: 0`). A shallow clone is a full run, and so is a checkout
  whose game list or `CHECKS.md` differs from the candidate's.
- A flag with an empty or blank value (an unset shell variable: `--head "$SHA"`) is a full run, never the default range.
- The exit code is 0 whatever is chosen (1 only when `--out` cannot be written). The last line is the summary, also added
  to `$GITHUB_STEP_SUMMARY`: `release-select: small|full — why — left out: …`.

## What decides

1. **Always** (`ALWAYS`): every page opens, log in and stay signed in, one game to the end.
2. **Everything**, when a changed file has no clear mapping, was removed or renamed, or is one of `SHARED`: dependencies, settings,
   migrations, workflows, shared backend code, the checkers' own files.
3. **Only the always-run set** for documentation, agent and pipeline files (`NO_CHECKS`).
4. **A group** (`GROUPS`) for shared code with a known reach: `admin` (the panel: only whether it works and who may open it), `site` (every UI check), `look` (shared styles and layout: every
   screen, online play only as pictures), `online` (the relay: every room and online check).
5. Otherwise the services the files reach. In `src/` the imports are followed up to the pages and games that use the file.
   A backend file maps by its URLs (`API`). The checks come from the `services` column of the two `CHECKS.md` files, plus those
   that look at a service (`ALSO`) or a page (`ROUTE_CHECKS`) without its tag.

**Online checks are left out unless online play is touched** (owner, 2026-12-27): a change outside the games, rooms, matchmaking
and the relay brings no `MP-` or `LC-ROOMS-` check. A file in `src/` alone brings no backend (`LC-`) check. The number of
commits, and how long ago everything last ran, do not matter: the Sunday run covers that.

In `multiplayer_server/` only `src/`, `test/` and `scripts/` are mapped. The socket protocol (`src/index.js`), the sign-in
(`src/identity.js`) and everything that decides how it is built (`Procfile`, `.railwayignore`) are a full run.

`/credits` is the one public page no check opens, so neither a small nor a full run would notice it broken.

Backend test files have no mapping, so a backend change that comes with its test is a full run.
`src/styles/FanFavorites.css` is a full run: the answer review, which every page can open, imports it directly.

## Output (`--json`, `--out`)

| Field | |
|---|---|
| `version` | 1 |
| `mode` | `small` or `full` |
| `base`, `head`, `commits` | the range |
| `reasons` | `[{ code, text, file? }]`, at least one |
| `services` | the services reached |
| `checks` | `[{ id, kind: logic\|ui, why }]` |
| `logic`, `ui` | the same ids as lists for the checkers' `--only` (`*` within an id). Never empty |
| `leftOut` | the ids not chosen; `[]` when full |
| `summary` | the one line |

A full selection lists whole families (`LC-*`, `GM-*`, …), which include the live-only and self-test rows: a caller with
its own full list runs that list.

## A hole in the mapping

A check that was left out before a release and fails after it is a hole. `holes` names each one (exit 1). **Fix the
mapping in the same ticket as the failure**: add the missing link in `config.mjs` and a case in `select.test.mjs`.

Two kinds of failed id are named apart, because the mapping is not at fault:

- **Never runs before a release**: the live-site suite (`LC-LIVE-*`), the checkers' self-tests, a game's stand-in row. The
  failure still needs its own ticket. Exit 0 when there is nothing else.
- **Unknown**: in neither `CHECKS.md`, so probably misspelled. Exit 2 when there is no hole.
