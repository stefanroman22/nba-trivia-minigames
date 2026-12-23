#!/usr/bin/env node
// The pictures Stefan judges a change by (docs/team/BOARD.md "Pictures for the owner"): one per changed item or flow
// step, before and after side by side at phone width, a title over each, a thin red box around what changed.
//   node scripts/team/owner-shot.mjs <spec.json> --out <dir>
// spec.json: 1 to 4 entries
//   [{ "name": "google", "caption": "Privacy: Google sign-in, new first line", "section": "h2#google", "box": "h2#google + p",
//      "boxText": "We do not receive your Google password and we read nothing else from your Google account.",
//      "before": { "url": "http://localhost:5281/privacy" }, "after": { "url": "http://localhost:5280/privacy" } }]
//   section  what is scrolled to the top of the view · box  what gets the red box (every visible match) ·
//   boxText  the exact changed words inside `box`: the red box then goes around the lines they stand on. Give it whenever
//   only part of a paragraph, list item or table cell changed. Words that are not on the before side (a new sentence) get
//   no box there; the old wording goes in the before side's own `boxText`. A side may
//   carry its own `section`, `box`, `boxText`, `title` and `steps` ([{ "click": sel } | { "fill": sel, "value": text }], run
//   before the picture). No `before` (a new screen, or the current screen for a proposal: `"title": "Now"`) → one panel.
// Writes <dir>/<name>.png (or .jpg when the png is too big) and <dir>/images.json, the manifest hold.mjs --images takes.
// Exit 1 with the reason when a picture would not show the change, 2 on a bad spec; no manifest then.
//
// Serve the two sides first, each on its own free port, and stop them after: `after` = a dev server in the worktree
// (`VITE_BACKEND_URL=http://localhost:<api port>/api node node_modules/next/dist/bin/next dev --webpack -p 5280`; Turbopack
// refuses a symlinked node_modules), `before` = the same in the main checkout on dev (`-p 5281`). Always set that variable,
// and start a local API with test data for a screen that needs data; never `npm run dev`, which falls back to the
// deployed backend. The board is public: test accounts and test data only. So the script pictures only http pages of this
// machine, and refuses an admin page, a page that reads a deployed API, and a view that shows an email address or the
// operator's address (name another section, or give hold.mjs the reason with --no-image).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { MAX_IMAGES, MAX_IMAGE_BYTES } from "../lib/board-model.mjs";
import { launchBrowser } from "../qa-browser.mjs";

const VIEW = { width: 390, height: 844 };
const argv = process.argv.slice(2);
const outArg = argv.includes("--out") ? argv[argv.indexOf("--out") + 1] : null;
const die = (msg, code = 1) => { console.error(`owner-shot: ${msg}`); process.exit(code); };
if (!argv[0] || argv[0].startsWith("--") || !outArg) die("usage: owner-shot.mjs <spec.json> --out <dir>", 2);
const out = path.resolve(outArg);

const onThisMachine = (u) => u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
/** Why a page never goes on the public board (it is not an http page of this machine, or an admin page), or null. */
function refusal(url) {
  let u;
  try { u = new URL(url); } catch { return `${url} is not a URL`; }
  if (!onThisMachine(u)) return `${url} is not a page of this machine (http://localhost:<port>/…): only local pages with test data may be pictured`;
  let where = u.pathname;
  try { where = decodeURIComponent(where); } catch { return `${url} is not a readable URL`; }
  return /\/admin/i.test(where) ? `${url} is an admin page, which never goes on the public board` : null;
}

let spec;
try { spec = JSON.parse(readFileSync(argv[0], "utf8")); } catch (e) { die(`${argv[0]}: ${e.message}`, 2); }
if (!Array.isArray(spec) || !spec.length || spec.length > MAX_IMAGES) die(`the spec is a list of 1 to ${MAX_IMAGES} entries`, 2);
for (const [n, e] of spec.entries()) {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(e.name || "") || spec.findIndex((x) => x.name === e.name) !== n) die(`entry ${n + 1}: "name" must be unique, letters, digits and dashes`, 2);
  if (!String(e.caption || "").trim()) die(`${e.name}: no caption`, 2);
  if (!e.after?.url) die(`${e.name}: no after.url`, 2);
  for (const side of ["before", "after"]) {
    if (!e[side]) continue;
    if (!(e[side].section || e.section)) die(`${e.name}: no section`, 2);
    const no = refusal(e[side].url);
    if (no) die(`${e.name} (${side}): ${no}`, 2);
  }
  if (!(e.after.box || e.box)) die(`${e.name}: no box`, 2);
  if ([e, e.before, e.after].some((x) => x?.boxText !== undefined && !(typeof x.boxText === "string" && x.boxText.trim()))) die(`${e.name}: "boxText" is the changed words, not empty`, 2);
}

/** Runs in the page: is an email address (as text; a "Contact" link shows none) or an <address> visible in the view? */
function contactInView() {
  const inView = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight; };
  const emails = (el) => (el.getClientRects().length ? (el.innerText || "").match(/[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/gi)?.length || 0 : 0);
  // the element an address belongs to: it holds more of them than its children do
  const owns = (el) => el.textContent.includes("@") && emails(el) > [...el.children].reduce((n, c) => n + emails(c), 0);
  return [...document.querySelectorAll("body, body *")].some((el) => (el.matches("address") || owns(el)) && inView(el));
}

/**
 * Runs in the page: what to box in the matches of `box` → { rects, times }. Without `words` each match as a whole; with
 * them the lines the words stand on, one rectangle per match that has them (`times`: the most often they occur in one).
 */
function boxesOf(els, words) {
  const box = (rs) => {
    const seen = rs.filter((r) => r.width && r.height);
    if (!seen.length) return [];
    const [x, y] = [Math.min(...seen.map((r) => r.left)), Math.min(...seen.map((r) => r.top))];
    return [{ x, y, w: Math.max(...seen.map((r) => r.right)) - x, h: Math.max(...seen.map((r) => r.bottom)) - y }];
  };
  if (!words) return { rects: els.flatMap((el) => box([el.getBoundingClientRect()])), times: 1 };
  const want = words.replace(/\s+/g, " ").trim(), letter = /[\p{L}\p{N}]/u;
  let times = 0;
  const rects = els.flatMap((el) => {
    // the text as it reads: white space is one space, and so is a line break or the edge of a block; at[i] = where char i is
    let text = "";
    const at = [];
    const add = (c, node, i) => { if (c !== " " || !text.endsWith(" ")) { text += c; at.push({ node, i }); } };
    const read = (n) => {
      if (n.nodeType === Node.TEXT_NODE) { for (let i = 0; i < n.length; i++) add(/\s/.test(n.data[i]) ? " " : n.data[i], n, i); return; }
      if (n.nodeType !== Node.ELEMENT_NODE) return;
      const css = getComputedStyle(n);
      if (css.display === "none" || css.visibility !== "visible") return;
      const edge = n.tagName === "BR" || !/^(inline|contents)/.test(css.display);
      if (edge) add(" ", null, 0);
      n.childNodes.forEach(read);
      if (edge) add(" ", null, 0);
    };
    read(el);
    const found = [];
    for (let i = text.indexOf(want); i > -1; i = text.indexOf(want, i + 1)) {
      const [before, after] = [text[i - 1] || " ", text[i + want.length] || " "];
      if (!(letter.test(before) && letter.test(want[0])) && !(letter.test(after) && letter.test(want.at(-1)))) found.push(i); // whole words
    }
    times = Math.max(times, found.length);
    if (!found.length) return [];
    const spans = new Map(); // text node → [first, last] char of the words in it
    for (const { node, i } of at.slice(found[0], found[0] + want.length)) if (node) spans.set(node, [spans.get(node)?.[0] ?? i, i]);
    return box([...spans].flatMap(([node, [from, to]]) => { const r = document.createRange(); r.setStart(node, from); r.setEnd(node, to + 1); return [...r.getClientRects()]; }));
  });
  return { rects, times };
}

/** One side at phone width → { title, png, boxes } (boxes: visible rectangles of the matches, view coordinates). */
async function capture(browser, entry, side) {
  const s = entry[side], where = `${entry.name} (${side})`;
  const section = s.section || entry.section, box = s.box || entry.box, words = s.boxText || entry.boxText || null;
  const page = await browser.newPage({ viewport: VIEW });
  let left = null, deployed = null;
  // the page (or a frame) may have moved since the spec was checked: a redirect, a step's click, a script
  const refuse = () => {
    if (left) throw new Error(`${where}: ${left}`);
    for (const f of page.frames()) {
      const no = f !== page.mainFrame() && /^(about|chrome-error):/.test(f.url()) ? null : refusal(f.url());
      if (no) throw new Error(`${where}: ${no}`);
    }
    if (deployed) throw new Error(`${where}: the page reads ${deployed}, so it can show real players; serve it with VITE_BACKEND_URL=http://localhost:<port>/api`);
  };
  try {
    await page.route("**/*", (route) => {
      const r = route.request(), u = new URL(r.url()), no = r.isNavigationRequest() && refusal(r.url());
      if (no && r.frame() === page.mainFrame()) left ||= no;
      if (!onThisMachine(u) && u.pathname.startsWith("/api/")) deployed ||= r.url();
      return no ? route.abort() : route.continue();
    });
    const res = await page.goto(s.url, { waitUntil: "load", timeout: 90_000 });
    if (res && res.status() >= 400) throw new Error(`${where}: ${s.url} answered ${res.status()}`);
    await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {}); // hydrated, so the steps' clicks land
    for (const step of s.steps || []) {
      if (step.click) await page.locator(step.click).first().click({ timeout: 15_000 });
      else if (step.fill) await page.locator(step.fill).first().fill(String(step.value ?? ""), { timeout: 15_000 });
      else throw new Error(`${where}: a step is { click } or { fill, value }`);
    }
    refuse();
    const target = page.locator(section).first();
    await target.waitFor({ state: "visible", timeout: 15_000 }).catch(() => { throw new Error(`${where}: section "${section}" is not on ${page.url()}`); });
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" }); // the dev server's own badge
    await page.waitForTimeout(1_000); // entry animations
    const header = await target.evaluate((el) => {
      const bottom = Math.max(0, document.querySelector(".nav3")?.getBoundingClientRect().height || 0);
      el.scrollIntoView({ block: "start", behavior: "instant" });
      const short = bottom + 16 - el.getBoundingClientRect().top;
      if (short > 0) window.scrollBy({ top: -short, behavior: "instant" });
      return bottom;
    });
    await page.waitForTimeout(300);
    const { rects, times } = box ? await page.locator(box).evaluateAll(boxesOf, words) : { rects: [], times: 0 };
    if (words && times > 1) throw new Error(`${where}: boxText "${words}" occurs ${times} times in "${box}"; give more of the changed sentence`);
    const shown = (r) => Math.min(r.y + r.h, VIEW.height) - Math.max(r.y, header);
    if (side === "after") {
      if (!rects.length && words) throw new Error(`${where}: boxText "${words}" is not visible in "${box}"; give the exact words of the page`);
      if (!rects.length) throw new Error(`${where}: box "${box}" matches nothing visible`);
      // a match taller than the view can only be shown in part; anything else must be in view as a whole
      const outside = rects.filter((r) => shown(r) < Math.min(r.h, (VIEW.height - header) / 2) - 1 || r.x < -1 || r.x + r.w > VIEW.width + 1);
      if (outside.length) throw new Error(`${where}: ${outside.length} of ${rects.length} matches of box "${box}" fall outside the view; name a closer section or a narrower box`);
    }
    if (await page.evaluate(contactInView)) throw new Error(`${where}: an email address or the operator's address is in view, which never goes on the public board; name another section`);
    const png = await page.screenshot({ animations: "disabled" });
    refuse();
    return { title: s.title || (side === "before" ? "Before" : "After"), png, boxes: rects.filter((r) => shown(r) > 0) };
  } finally { await page.close(); }
}

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const PAD = 5; // px between the changed thing and its red line
function sheet(panels) {
  const redBox = (r) => {
    const [l, t] = [Math.max(0, r.x - PAD), Math.max(0, r.y - PAD)];
    const [w, h] = [Math.min(VIEW.width, r.x + r.w + PAD) - l, Math.min(VIEW.height, r.y + r.h + PAD) - t];
    return `<i style="left:${l}px;top:${t}px;width:${w}px;height:${h}px"></i>`;
  };
  return `<!doctype html><style>
    body { margin: 0; } #sheet { display: inline-flex; gap: 16px; padding: 12px; background: #fff; }
    h1 { margin: 0 0 8px; font: 600 20px/28px system-ui, sans-serif; color: #111; text-align: center; }
    div div { position: relative; width: ${VIEW.width}px; height: ${VIEW.height}px; outline: 1px solid #bbb; }
    img { display: block; width: 100%; height: 100%; } i { position: absolute; box-sizing: border-box; border: 2px solid #f00; border-radius: 4px; }
  </style><div id="sheet">${panels.map((p) => `<section><h1>${esc(p.title)}</h1><div><img src="data:image/png;base64,${p.png.toString("base64")}">${p.boxes.map(redBox).join("")}</div></section>`).join("")}</div>`;
}

/** The composed picture → { ext, buf }: png, else jpg at falling quality until it is under the board's limit. */
async function compose(browser, entry, panels) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 1000 } });
  try {
    await page.setContent(sheet(panels), { waitUntil: "load" });
    const el = page.locator("#sheet");
    const png = await el.screenshot();
    if (png.length < MAX_IMAGE_BYTES) return { ext: "png", buf: png };
    for (const quality of [90, 80, 70, 60, 50]) {
      const buf = await el.screenshot({ type: "jpeg", quality });
      if (buf.length < MAX_IMAGE_BYTES) return { ext: "jpg", buf };
    }
    throw new Error(`${entry.name}: the picture does not get under ${MAX_IMAGE_BYTES / 1000} KB`);
  } finally { await page.close(); }
}

const manifest = path.join(out, "images.json");
mkdirSync(out, { recursive: true });
rmSync(manifest, { force: true });
let browser;
try {
  browser = await launchBrowser();
  const images = [];
  for (const entry of spec) {
    const panels = [];
    for (const side of ["before", "after"]) if (entry[side]) panels.push(await capture(browser, entry, side));
    const { ext, buf } = await compose(browser, entry, panels);
    writeFileSync(path.join(out, `${entry.name}.${ext}`), buf);
    images.push({ file: `${entry.name}.${ext}`, caption: String(entry.caption).trim() });
  }
  writeFileSync(manifest, JSON.stringify(images, null, 2) + "\n");
  console.log(JSON.stringify({ manifest, images }, null, 2));
} catch (e) {
  console.error(`owner-shot: ${String(e.message).split("\n")[0]}`);
  process.exitCode = 1;
} finally { await browser?.close(); }
