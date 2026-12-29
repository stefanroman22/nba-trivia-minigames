// node --test scripts/team/owner-shot.test.mjs — what owner-shot.mjs refuses to picture: its output is published. The
// cases that need a browser are skipped where there is none.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launchBrowser } from "../qa-browser.mjs";

const SCRIPT = fileURLToPath(new URL("./owner-shot.mjs", import.meta.url));

/** Runs the script on one entry → { status, stderr, dir } (async: the test's own server has to answer it). */
async function shoot(dir, after, more = {}) {
  const spec = path.join(dir, "spec.json");
  writeFileSync(spec, JSON.stringify([{ name: "one", caption: "One", section: "#s", box: "#s", after, ...more }]));
  const p = spawn(process.execPath, [SCRIPT, spec, "--out", path.join(dir, "out")]);
  let stderr = "";
  p.stderr.on("data", (d) => { stderr += d; });
  const status = await new Promise((r) => p.on("close", r));
  return { status, stderr, made: existsSync(path.join(dir, "out", "images.json")) };
}

/** The red boxes in the picture made last → per panel { top, bottom, left, right } in view coordinates, or null. */
async function redBoxes(browser, dir) {
  const page = await browser.newPage();
  try {
    return await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height }), g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      return Array.from({ length: Math.round((img.width - 8) / 406) }, (_, n) => {
        const [x0, y0] = [12 + n * 406, 48], d = g.getImageData(x0, y0, 390, 844).data;
        const [xs, ys] = [[], []];
        for (let i = 0; i < d.length; i += 4) if (d[i] > 240 && d[i + 1] < 20 && d[i + 2] < 20) { xs.push((i / 4) % 390); ys.push(Math.floor(i / 4 / 390)); }
        return xs.length ? { top: ys.reduce((a, b) => Math.min(a, b)), bottom: ys.reduce((a, b) => Math.max(a, b)), left: xs.reduce((a, b) => Math.min(a, b)), right: xs.reduce((a, b) => Math.max(a, b)) } : null;
      });
    }, `data:image/png;base64,${readFileSync(path.join(dir, "out", "one.png")).toString("base64")}`);
  } finally { await page.close(); }
}

test("a url that is not http on this machine, or an admin page, is refused before a browser starts", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "owner-shot-"));
  try {
    const secret = path.join(dir, "private.env");
    writeFileSync(secret, "TOKEN=1");
    for (const url of [`file://${secret}`, "https://localhost:5280/", "http://example.com/privacy", "http://localhost.example.com/", "http://localhost@example.com/", "http://192.0.2.2:5280/", "data:text/html,x", "not a url", "http://localhost:5280/admin", "http://localhost:5280/%61dmin/users"]) {
      const r = await shoot(dir, { url });
      assert.deepEqual([r.status, r.made], [2, false], `${url}: ${r.stderr}`);
      assert.match(r.stderr, /not a page of this machine|not a URL|admin page/);
      const before = await shoot(dir, { url: "http://localhost:5280/" }, { before: { url } });
      assert.equal(before.status, 2, `before ${url}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a page that leaves this machine, reads a deployed API or shows contact data is refused; a plain one is pictured", async (t) => {
  try { await (await launchBrowser()).close(); } catch { return t.skip("no browser here"); }
  const dir = mkdtempSync(path.join(os.tmpdir(), "owner-shot-"));
  const page = (body) => `<!doctype html><body><h2 id="s">Section</h2>${body}</body>`;
  const server = http.createServer((q, res) => {
    const { port } = server.address();
    if (q.url === "/redirect") return res.writeHead(302, { location: `http://127.0.0.2:${port}/plain` }).end();
    res.setHeader("content-type", "text/html");
    res.end(page({
      "/leave": `<a id="go" href="http://127.0.0.2:${port}/plain">go</a>`,
      "/to-admin": '<a id="go" href="/admin/users">go</a>',
      "/api-read": '<script>fetch("http://api.invalid/api/leaderboard").catch(() => {})</script>',
      "/mail": '<p>Write to <a href="mailto:a@example.com">a@example.com</a></p>',
      "/mail-split": "<p>Write to a<b>@</b>example.com</p>",
      "/contact-link": '<footer><a href="mailto:a@example.com">Contact</a></footer><script>const x = "b@example.com";</script><p hidden>c@example.com</p>',
      "/operator": "<address>A name, a street</address>",
      "/mail-below": '<div style="height:2000px"></div><p>a@example.com</p><address>x</address>',
    }[q.url] || ""));
  });
  await new Promise((r) => server.listen(0, "0.0.0.0", r));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const go = { steps: [{ click: "#go" }] };
    for (const [url, says, more] of [
      ["/redirect", /127\.0\.0\.2.*not a page of this machine|ERR_/],
      ["/leave", /not a page of this machine/, go],
      ["/to-admin", /admin page/, go],
      ["/api-read", /reads http:\/\/api\.invalid\/api\/leaderboard/],
      ["/mail", /an email address or the operator's address is in view/],
      ["/mail-split", /an email address/],
      ["/operator", /operator's address is in view/],
    ]) {
      const r = await shoot(dir, { url: base + url, ...more });
      assert.deepEqual([r.status, r.made], [1, false], `${url}: ${r.stderr}`);
      assert.match(r.stderr, says, url);
    }
    for (const url of ["/plain", "/contact-link", "/mail-below"]) {
      const r = await shoot(dir, { url: base + url });
      assert.deepEqual([r.status, r.made], [0, true], `${url}: ${r.stderr}`);
    }
    assert.equal(readFileSync(path.join(dir, "out", "one.png")).subarray(1, 4).toString(), "PNG");
  } finally { server.close(); server.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); }
});

test("boxText boxes the lines of the changed words, not the paragraph they stand in", async (t) => {
  let browser;
  try { browser = await launchBrowser(); } catch { return t.skip("no browser here"); }
  const dir = mkdtempSync(path.join(os.tmpdir(), "owner-shot-"));
  const filler = (w) => Array.from({ length: 60 }, (_, i) => `${w}${i}`).join(" ");
  const para = (changed) => `<!doctype html><body style="font:16px/24px sans-serif"><h2 id="s">Section</h2><p id="p">${filler("lead")} ${changed} ${filler("tail")} again again</p></body>`;
  const server = http.createServer((q, res) => {
    res.setHeader("content-type", "text/html");
    res.end(q.url === "/new" ? para("We now keep it for <b>two\n  years</b>,<br>then <a href='#'>we delete</a> it.") : para("Kept for good."));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const base = `http://127.0.0.1:${server.address().port}`, sides = { before: { url: `${base}/old` } }, sentence = "We now keep it for two years, then we delete it.";
    const run = async (after, more) => { const r = await shoot(dir, { url: `${base}/new`, ...after }, { box: "#p", ...more }); return { ...r, boxes: r.made ? await redBoxes(browser, dir) : null }; };
    const tall = (b) => b.bottom - b.top;

    const whole = await run({}, {});
    assert.ok(tall(whole.boxes[0]) > 300, "without boxText: the whole paragraph");
    const part = await run({}, { ...sides, boxText: sentence });
    assert.equal(part.status, 0, part.stderr);
    assert.equal(part.boxes[0], null, "a new sentence has no box on the before side");
    assert.ok(tall(part.boxes[1]) > 24 && tall(part.boxes[1]) < 100, `two or three lines, got ${tall(part.boxes[1])}px`);
    assert.ok(part.boxes[1].top > whole.boxes[0].top + 60 && part.boxes[1].bottom < whole.boxes[0].bottom - 60, "in the middle of the paragraph");
    const both = await run({}, { before: { url: `${base}/old`, boxText: "Kept for good." }, boxText: "two years" });
    assert.ok(both.boxes.every((b) => b && tall(b) < 40), "each side its own words, one line");

    for (const [boxText, says] of [["We keep it for ever", /boxText "We keep it for ever" is not visible in "#p"/], ["two year", /is not visible/], ["again", /occurs 2 times/]]) {
      const r = await run({}, { boxText });
      assert.deepEqual([r.status, r.made], [1, false], boxText);
      assert.match(r.stderr, says);
    }
    assert.equal((await run({}, { boxText: " " })).status, 2);
  } finally { await browser.close(); server.close(); server.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); }
});
