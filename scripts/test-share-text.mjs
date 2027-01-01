// Node test for src/utils/shareResult.ts (the spoiler-free "Share result" text of every visible
// single-player game: the daily Wordle and Contexto, and the rounds / board / guesses families), no
// dependencies:
//   npm run test:share-text      (node --experimental-strip-types; Node >= 22.6)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  boardShareText,
  contextoShareText,
  gradeGuess,
  guessShareText,
  roundsShareText,
  SHARE_GAME_NAMES,
  shareResult,
  shareUrl,
  wordleShareText,
} from "../src/utils/shareResult.ts";
import { friendRoundQuery, readFriendRound } from "../src/utils/friendRound.ts";
import { WORDLE_MAX_GUESSES } from "../src/utils/gameScoring.ts";

const DAY = "2026-12-09";

test("the share link is exactly the approved one", () => {
  assert.equal(shareUrl("wordle"), "https://swishquest.com/wordle?s=wordle");
  assert.equal(shareUrl("contexto"), "https://swishquest.com/contexto?s=contexto");
});

test("the headers use each game's display name from the catalogue (src/utils/GameUtils.tsx)", () => {
  const src = readFileSync(new URL("../src/utils/GameUtils.tsx", import.meta.url), "utf8");
  for (const [id, name] of Object.entries(SHARE_GAME_NAMES)) {
    const m = new RegExp(`\\bid:\\s*["']${id}["'],\\s*\\n\\s*name:\\s*["']([^"']+)["']`).exec(src);
    assert.ok(m, `no catalogue entry with id "${id}" followed by its name`);
    assert.equal(name, m[1], `${id}: shareResult.ts says "${name}", the catalogue "${m[1]}"`);
  }
});

test("every visible single-player game has a share name (a new visible game without one fails here)", () => {
  const src = readFileSync(new URL("../src/utils/GameUtils.tsx", import.meta.url), "utf8");
  // Each catalogue entry starts at `id: "<id>",` followed by its `name:`; the entry runs to the next one.
  const starts = [...src.matchAll(/\bid:\s*["']([^"']+)["'],\s*\n\s*name:/g)];
  assert.ok(starts.length > 10, "the catalogue entries were not found");
  const visible = starts
    .map((m, i) => ({ id: m[1], body: src.slice(m.index, starts[i + 1]?.index ?? src.length) }))
    .filter((e) => !/\bhidden:\s*true\b/.test(e.body) && e.id !== "coming-soon")
    .map((e) => e.id);
  assert.ok(visible.includes("wordle") && visible.includes("who-would-win"), `unexpected visible list: ${visible.join(", ")}`);
  const missing = visible.filter((id) => !Object.hasOwn(SHARE_GAME_NAMES, id));
  assert.deepEqual(missing, [], `visible games without a share: ${missing.join(", ")}`);
});

test("the header's denominator is the game's guess limit", () => {
  assert.equal(WORDLE_MAX_GUESSES, 5);
});

test("grader: hit, near-miss and miss, with a repeated letter graded like the board", () => {
  // ABBEY vs BOBBY: B at 2 and Y at 4 are hits; the first B takes the one spare B (near-miss); the last B is a miss.
  assert.deepEqual(gradeGuess("BOBBY", "ABBEY"), ["present", "absent", "correct", "absent", "correct"]);
  assert.deepEqual(gradeGuess("ABBEY", "ABBEY"), Array(5).fill("correct"));
});

test("wordle: exact text of a won game", () => {
  const text = wordleShareText({ guesses: ["BOBBY", "ABBEY"], solution: "ABBEY", won: true, day: DAY });
  assert.equal(
    text,
    ["Swish Quest · NBA Wordle 2026-12-09 2/5", "", "🟨⬛🟩⬛🟩", "🟩🟩🟩🟩🟩", "", "https://swishquest.com/wordle?s=wordle"].join("\n"),
  );
});

test("wordle: a six-letter word has six squares a row", () => {
  const lines = wordleShareText({ guesses: ["PLANKS", "JORDAN"], solution: "JORDAN", won: true, day: DAY }).split("\n");
  assert.deepEqual(lines.slice(2, 4), ["⬛⬛🟨🟨⬛⬛", "🟩🟩🟩🟩🟩🟩"]);
});

test("wordle: a loss prints X/5 and all five rows", () => {
  const guesses = ["BOBBY", "CRANE", "HOOPS", "DUNKS", "TRAYS"];
  const text = wordleShareText({ guesses, solution: "ABBEY", won: false, day: DAY });
  const lines = text.split("\n");
  assert.equal(lines[0], "Swish Quest · NBA Wordle 2026-12-09 X/5");
  assert.equal(lines.filter((l) => /^[🟩🟨⬛]{5}$/u.test(l)).length, 5);
  assert.equal(lines.at(-1), "https://swishquest.com/wordle?s=wordle");
});

test("contexto: a win names the guess count, the day, a full bar and the link", () => {
  const text = contextoShareText({ rows: [{ rank: 1 }, { rank: 37 }, { rank: 88 }, { rank: 412 }], won: true, poolSize: 500, day: DAY });
  assert.equal(
    text,
    ["Swish Quest · LeContexto 2026-12-09", "4 guesses 🟩🟩🟩🟩🟩", "", "https://swishquest.com/contexto?s=contexto"].join("\n"),
  );
});

test("contexto: hints are counted apart from guesses and never fill the bar", () => {
  const line = (rows, won) => contextoShareText({ rows, won, poolSize: 500, day: DAY }).split("\n")[1];
  assert.equal(line([{ rank: 1 }, { rank: 12, hint: true }, { rank: 60 }], true), "2 guesses, 1 hint 🟩🟩🟩🟩🟩");
  assert.equal(line([{ rank: 2, hint: true }, { rank: 3, hint: true }, { rank: 490 }], false), "1 guess, 2 hints ⬛⬛⬛⬛⬛");
});

test("contexto: a give-up still has the count and a partial bar, never a full one", () => {
  const text = contextoShareText({ rows: [{ rank: 37 }, { rank: 412 }], won: false, poolSize: 500, day: DAY });
  assert.match(text, /2 guesses [🟩⬛]{5}\n/u);
  // A loss has the same header as a win: the bar carries the result.
  assert.equal(text.split("\n")[0], "Swish Quest · LeContexto 2026-12-09");
  assert.ok(!text.includes("🟩🟩🟩🟩🟩"));
  assert.ok(text.includes("🟩"));
  assert.equal(contextoShareText({ rows: [], won: false, poolSize: 500, day: DAY }).split("\n")[1], "0 guesses ⬛⬛⬛⬛⬛");
  assert.match(contextoShareText({ rows: [{ rank: 1 }], won: true, poolSize: 500, day: DAY }), /1 guess 🟩/u);
});

// ---- Family builders: one case per visible game ----

const link = (game) => `https://swishquest.com/${game}?s=${game}`;
const text = (...lines) => lines.join("\n");

test("series-winner: 7/10 and one square per series", () => {
  const marks = ["hit", "hit", "miss", "hit", "hit", "hit", "miss", "hit", "miss", "hit"];
  assert.equal(
    roundsShareText({ game: "series-winner", marks }),
    text("Swish Quest · Guess the Series Winner 7/10", "🟩🟩⬛🟩🟩🟩⬛🟩⬛🟩", "", link("series-winner")),
  );
});

test("name-logo: a perfect run and a blank run", () => {
  assert.equal(
    roundsShareText({ game: "name-logo", marks: Array(5).fill("hit") }),
    text("Swish Quest · Name the NBA Club 5/5", "🟩🟩🟩🟩🟩", "", link("name-logo")),
  );
  assert.equal(
    roundsShareText({ game: "name-logo", marks: Array(5).fill("miss") }),
    text("Swish Quest · Name the NBA Club 0/5", "⬛⬛⬛⬛⬛", "", link("name-logo")),
  );
});

test("guess-mvps: a partial run", () => {
  assert.equal(
    roundsShareText({ game: "guess-mvps", marks: ["hit", "miss", "hit", "hit", "miss"] }),
    text("Swish Quest · Guess the Award Winner 3/5", "🟩⬛🟩🟩⬛", "", link("guess-mvps")),
  );
});

test("who-would-win: points out of 100, with the crowd / against it / skipped", () => {
  const marks = ["hit", "hit", "near", "hit", "miss", "hit", "near", "hit", "hit", "hit"];
  assert.equal(
    roundsShareText({ game: "who-would-win", marks, scoreLabel: "80/100" }),
    text("Swish Quest · Who Would Win? 80/100", "🟩🟩🟨🟩⬛🟩🟨🟩🟩🟩", "", link("who-would-win")),
  );
});

test("starting-five: the five cards found or missed", () => {
  assert.equal(
    boardShareText({ game: "starting-five", found: [true, false, true, true, false] }),
    text("Swish Quest · Fill in the Starting 5 3/5", "🟩⬛🟩🟩⬛", "", link("starting-five")),
  );
  assert.equal(
    boardShareText({ game: "starting-five", found: Array(5).fill(true) }),
    text("Swish Quest · Fill in the Starting 5 5/5", "🟩🟩🟩🟩🟩", "", link("starting-five")),
  );
});

test("fan-favorites: one square per board answer", () => {
  assert.equal(
    boardShareText({ game: "fan-favorites", found: [true, true, false, true, false, false, true, false] }),
    text("Swish Quest · Fan Favorites 4/8", "🟩🟩⬛🟩⬛⬛🟩⬛", "", link("fan-favorites")),
  );
});

test("tictactoe: N/9 and a 3x3 grid of the cells claimed", () => {
  assert.equal(
    boardShareText({ game: "tictactoe", found: [true, false, true, true, true, false, false, true, true], columns: 3 }),
    text("Swish Quest · NBA Tic-Tac-Toe 6/9", "🟩⬛🟩", "🟩🟩⬛", "⬛🟩🟩", "", link("tictactoe")),
  );
  assert.equal(
    boardShareText({ game: "tictactoe", found: Array(9).fill(true), columns: 3 }),
    text("Swish Quest · NBA Tic-Tac-Toe 9/9", "🟩🟩🟩", "🟩🟩🟩", "🟩🟩🟩", "", link("tictactoe")),
  );
});

test("who-are-ya: guesses used on a win, X on a loss", () => {
  assert.equal(
    guessShareText({ game: "who-are-ya", wrong: 3, won: true, cap: 8 }),
    text("Swish Quest · Who Are Ya? 4/8", "⬛⬛⬛🟩", "", link("who-are-ya")),
  );
  assert.equal(
    guessShareText({ game: "who-are-ya", wrong: 0, won: true, cap: 8 }),
    text("Swish Quest · Who Are Ya? 1/8", "🟩", "", link("who-are-ya")),
  );
  assert.equal(
    guessShareText({ game: "who-are-ya", wrong: 8, won: false, cap: 8 }),
    text("Swish Quest · Who Are Ya? X/8", "⬛⬛⬛⬛⬛⬛⬛⬛", "", link("who-are-ya")),
  );
});

test("career-path: guesses out of the career's stops; a win never prints more than the cap", () => {
  assert.equal(
    guessShareText({ game: "career-path", wrong: 2, won: true, cap: 6 }),
    text("Swish Quest · Career Path Challenge 3/6", "⬛⬛🟩", "", link("career-path")),
  );
  assert.equal(
    guessShareText({ game: "career-path", wrong: 6, won: false, cap: 6 }),
    text("Swish Quest · Career Path Challenge X/6", "⬛⬛⬛⬛⬛⬛", "", link("career-path")),
  );
  assert.match(guessShareText({ game: "career-path", wrong: 9, won: true, cap: 6 }), /Challenge 6\/6\n⬛{5}🟩\n/u);
});

test("spoiler: every family text, with its header name and link removed, has no letter at all", () => {
  const cases = [
    ["series-winner", roundsShareText({ game: "series-winner", marks: ["hit", "miss", "hit"] })],
    ["name-logo", roundsShareText({ game: "name-logo", marks: ["miss", "hit"] })],
    ["guess-mvps", roundsShareText({ game: "guess-mvps", marks: ["hit", "hit", "miss"] })],
    ["who-would-win", roundsShareText({ game: "who-would-win", marks: ["hit", "near", "miss"], scoreLabel: "15/100" })],
    ["starting-five", boardShareText({ game: "starting-five", found: [true, false, false, true, true] })],
    ["fan-favorites", boardShareText({ game: "fan-favorites", found: [false, true, true] })],
    ["tictactoe", boardShareText({ game: "tictactoe", found: Array.from({ length: 9 }, (_, i) => i % 2 === 0), columns: 3 })],
    ["who-are-ya", guessShareText({ game: "who-are-ya", wrong: 5, won: true, cap: 8 })],
    ["who-are-ya", guessShareText({ game: "who-are-ya", wrong: 8, won: false, cap: 8 })],
    ["career-path", guessShareText({ game: "career-path", wrong: 1, won: true, cap: 4 })],
    ["career-path", guessShareText({ game: "career-path", wrong: 4, won: false, cap: 4 })],
  ];
  const seen = new Set();
  for (const [game, t] of cases) {
    seen.add(game);
    const head = `Swish Quest · ${SHARE_GAME_NAMES[game]}`;
    assert.ok(t.startsWith(`${head} `), `${game}: header is not "${head} <score>"`);
    assert.ok(t.endsWith(`\n\n${shareUrl(game)}`), `${game}: the text does not end with a blank line and its link`);
    const rest = t.slice(head.length, t.length - shareUrl(game).length);
    assert.match(rest, /^[0-9X/ 🟩🟨⬛\n]*$/u, `${game}: something other than the score and squares: ${JSON.stringify(rest)}`);
  }
  const families = Object.keys(SHARE_GAME_NAMES).filter((g) => g !== "wordle" && g !== "contexto");
  assert.deepEqual([...seen].sort(), families.sort(), "a share game has no spoiler case");
});

// ---- Spoiler cases: these fail if the answer ever reaches the text ----

test("spoiler: a wordle text carries no letter run of the solution, in any case", () => {
  for (const solution of ["ABBEY", "CRANE", "HOOPS", "DUNKS", "TRAYS"]) {
    for (const won of [true, false]) {
      const guesses = won ? ["BOBBY", solution] : ["BOBBY", "CRANE", "HOOPS"];
      const text = wordleShareText({ guesses, solution, won, day: DAY });
      assert.ok(!text.toUpperCase().split(/[^A-Z]+/).some((w) => w === solution), `${solution} appears as a word`);
      assert.ok(!/[A-Z]{5}/.test(text), "a 5-letter uppercase run (a word) is in the text");
      assert.ok(!text.includes(solution) && !text.includes(solution.toLowerCase()), `${solution} appears in the text`);
    }
  }
});

test("spoiler: a contexto text carries no part of the secret's name and no rank number", () => {
  const secrets = ["Stephen Curry", "Giannis Antetokounmpo", "LeBron James", "Nikola Jokic"];
  for (const secret of secrets) {
    for (const won of [true, false]) {
      const rows = won ? [{ rank: 1 }, { rank: 412 }, { rank: 88 }] : [{ rank: 412 }, { rank: 88 }];
      const text = contextoShareText({ rows, won, poolSize: 500, day: DAY });
      const lower = text.toLowerCase();
      for (const part of secret.split(" ")) {
        assert.ok(!lower.includes(part.toLowerCase()), `"${part}" of ${secret} appears in the text`);
      }
      assert.ok(!text.includes("412") && !text.includes("88"), "a rank number leaked");
    }
  }
});

test("a best rank of 37 stays out of a give-up's text", () => {
  const text = contextoShareText({ rows: [{ rank: 37 }], won: false, poolSize: 500, day: DAY });
  assert.ok(!text.includes("37"));
});

test("shareResult never throws: with no share sheet and no clipboard it resolves failed", async () => {
  assert.equal(await shareResult("hello"), "failed");
});

/** A minimal document for the legacy copy: execCommand("copy") answers `copies` (or throws when "throw") and
 *  records the textarea's value; `left` counts textareas still attached afterwards. */
function fakeDocument(copies, calls) {
  const attached = new Set();
  const doc = {
    body: { appendChild: (el) => { attached.add(el); el.parent = attached; return el; } },
    createElement: () => ({
      value: "", style: {}, attrs: {},
      setAttribute(k, v) { this.attrs[k] = v; },
      select() { doc.selected = this; },
      setSelectionRange() {},
      remove() { attached.delete(this); },
    }),
    execCommand: (cmd) => {
      if (copies === "throw") throw new Error("blocked");
      if (cmd === "copy" && copies) calls.legacy.push(doc.selected.value);
      return cmd === "copy" && copies === true;
    },
    get left() { return attached.size; },
  };
  return doc;
}

/** Runs `fn` with a fake browser: `coarse` pointer or not, an optional navigator.share / canShare, a clipboard
 *  (true, "reject" or false = missing) and, with `legacy` set, a document whose execCommand("copy") answers it. */
async function withBrowser({ coarse, share, canShare, clipboard = true, legacy }, fn) {
  const saved = Object.fromEntries(["navigator", "window", "document"].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  const calls = { shared: [], copied: [], legacy: [] };
  const nav = {};
  if (share) nav.share = async (data) => { calls.shared.push(data.text); return share(data); };
  if (canShare) nav.canShare = canShare;
  if (clipboard === "reject") nav.clipboard = { writeText: async () => { throw Object.assign(new Error("denied"), { name: "NotAllowedError" }); } };
  else if (clipboard) nav.clipboard = { writeText: async (t) => { calls.copied.push(t); } };
  Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true, writable: true });
  Object.defineProperty(globalThis, "window", { value: { matchMedia: (q) => ({ matches: q === "(pointer: coarse)" && coarse }) }, configurable: true, writable: true });
  if (legacy !== undefined) {
    calls.doc = fakeDocument(legacy, calls);
    Object.defineProperty(globalThis, "document", { value: calls.doc, configurable: true, writable: true });
  }
  try {
    return await fn(calls);
  } finally {
    for (const [k, d] of Object.entries(saved)) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
    }
  }
}
const domError = (name) => Object.assign(new Error(name), { name });

test("desktop (fine pointer) copies even where navigator.share exists, so the button shows Copied!", async () => {
  await withBrowser({ coarse: false, share: async () => {} }, async (calls) => {
    assert.equal(await shareResult("t"), "copied");
    assert.deepEqual(calls, { shared: [], copied: ["t"], legacy: [] });
  });
});

test("phone: the share sheet gets the text", async () => {
  await withBrowser({ coarse: true, share: async () => {}, canShare: () => true }, async (calls) => {
    assert.equal(await shareResult("t"), "shared");
    assert.deepEqual(calls, { shared: ["t"], copied: [], legacy: [] });
  });
});

test("phone: closing the sheet (AbortError) claims nothing and copies nothing", async () => {
  await withBrowser({ coarse: true, share: async () => { throw domError("AbortError"); } }, async (calls) => {
    assert.equal(await shareResult("t"), "failed");
    assert.deepEqual(calls.copied, []);
  });
});

test("phone: a refused sheet (NotAllowedError, TypeError) falls back to the copy", async () => {
  for (const err of [domError("NotAllowedError"), new TypeError("bad")]) {
    await withBrowser({ coarse: true, share: async () => { throw err; } }, async (calls) => {
      assert.equal(await shareResult("t"), "copied");
      assert.deepEqual(calls.copied, ["t"]);
    });
  }
});

test("copy: writeText rejects -> the hidden-textarea execCommand copy is used", async () => {
  await withBrowser({ coarse: false, clipboard: "reject", legacy: true }, async (calls) => {
    assert.equal(await shareResult("t"), "copied");
    assert.deepEqual(calls.legacy, ["t"]);
    assert.equal(calls.doc.left, 0, "the textarea is removed");
  });
});

test("copy: no Clipboard API -> the legacy copy is used", async () => {
  await withBrowser({ coarse: false, clipboard: false, legacy: true }, async (calls) => {
    assert.equal(await shareResult("t"), "copied");
    assert.deepEqual(calls.legacy, ["t"]);
    assert.equal(calls.doc.left, 0);
  });
});

test("copy: when the legacy copy fails too, failed (and the textarea is still removed)", async () => {
  for (const legacy of [false, "throw"]) {
    await withBrowser({ coarse: false, clipboard: "reject", legacy }, async (calls) => {
      assert.equal(await shareResult("t"), "failed");
      assert.equal(calls.doc.left, 0);
    });
  }
});

test("phone: a text canShare refuses is copied instead", async () => {
  await withBrowser({ coarse: true, share: async () => {}, canShare: () => false }, async (calls) => {
    assert.equal(await shareResult("t"), "copied");
    assert.deepEqual(calls, { shared: [], copied: ["t"], legacy: [] });
  });
});

const ROUND = [
  "1946-47-1610610032-1610610036", "1980-81-1610612741-1610612752", "1999-00-1610612747-1610612754",
  "2015-16-1610612739-1610612744", "2025-26-1610612737-1610612766",
];

test("a friend's round: the link names the round and the claim, and reads back exactly", () => {
  const query = friendRoundQuery({ ids: ROUND, hits: 4 });
  assert.match(query, /^r=[0-9a-z]{30}&b=4$/);
  assert.deepEqual(readFriendRound(`?s=series-winner&${query}`), { ids: ROUND, hits: 4 });
  const text = roundsShareText({ game: "series-winner", marks: ["hit", "miss", "hit", "hit", "hit"], round: query });
  assert.equal(text, `Swish Quest · Guess the Series Winner 4/5\n🟩⬛🟩🟩🟩\n\nhttps://swishquest.com/series-winner?s=series-winner&${query}`);
});

test("a friend's round: every series in the data can be named, and its id never says who won", () => {
  const rows = JSON.parse(readFileSync(new URL("../backend/trivia/data/playoff.json", import.meta.url), "utf8"));
  assert.ok(rows.length > 500);
  for (let i = 0; i + 5 <= rows.length; i++) {
    const ids = rows.slice(i, i + 5).map((r) => r.match_id);
    assert.deepEqual(readFriendRound(friendRoundQuery({ ids, hits: 0 }))?.ids, ids);
  }
  for (const r of rows) {
    const [a, b] = r.match_id.split("-").slice(2);
    assert.ok(a < b, `${r.match_id}: teams must be in id order, never winner first`);
  }
});

test("a friend's round: a damaged or edited link is ignored", () => {
  const { r } = Object.fromEntries(new URLSearchParams(friendRoundQuery({ ids: ROUND, hits: 4 })));
  for (const q of ["", "?s=series-winner", `r=${r}`, `r=${r}&b=6`, `r=${r}&b=-1`, `r=${r.slice(1)}&b=4`, `r=${r}0&b=4`,
    `r=${r.slice(0, 29)}!&b=4`, `r=${r.slice(0, 6).repeat(5)}&b=4`]) assert.equal(readFriendRound(q), null, q);
  assert.equal(friendRoundQuery({ ids: ROUND.slice(1), hits: 4 }), "");
  assert.equal(friendRoundQuery({ ids: [...ROUND.slice(1), "nonsense"], hits: 4 }), "");
});
