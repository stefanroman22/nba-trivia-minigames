// Node test for src/utils/shareResult.ts (the spoiler-free "Share result" text of the daily Wordle and
// Contexto), no dependencies:
//   npm run test:share-text      (node --experimental-strip-types; Node >= 22.6)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { contextoShareText, gradeGuess, SHARE_GAME_NAMES, shareResult, shareUrl, wordleShareText } from "../src/utils/shareResult.ts";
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
