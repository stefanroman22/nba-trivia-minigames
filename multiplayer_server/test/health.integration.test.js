// End to end: a real multiplayer server process. /health carries the deployed commit when the deploy left one, and
// answers ok without it.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const SHA = "8099a09b0c1d2e3f405162738495a6b7c8d9e0f1";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "relay-health-"));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const freePort = () => new Promise((resolve) => {
  const s = http.createServer().listen(0, () => { const p = s.address().port; s.close(() => resolve(p)); });
});

/** /health of a relay started with `content` in its commit file (null: no file). */
async function healthWith(content) {
  const file = path.join(dir, "commit.txt");
  fs.rmSync(file, { force: true });
  if (content !== null) fs.writeFileSync(file, content);
  const port = await freePort();
  const server = spawn(process.execPath, [path.join(__dirname, "..", "src", "index.js")], {
    env: { ...process.env, PORT: String(port), API_BASE_URL: "http://127.0.0.1:9/api", CORS_ORIGINS: "http://localhost:5173", RELAY_COMMIT_FILE: file },
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    await new Promise((resolve, reject) => {
      server.stdout.on("data", (d) => String(d).includes("Multiplayer server on") && resolve());
      server.once("exit", () => reject(new Error("server exited early")));
      setTimeout(() => reject(new Error("the relay did not start within 15 s")), 15_000).unref();
    });
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(res.status, 200);
    return await res.json();
  } finally {
    server.kill();
  }
}

test("/health reports the commit the deploy left", async () => {
  const h = await healthWith(`${SHA}\n`);
  assert.equal(h.ok, true);
  assert.equal(h.commit, SHA);
});

test("/health is ok and has no commit without the file, or with something else in it", async () => {
  for (const content of [null, "", "not a commit\n", `${SHA}\n${SHA}\n`]) {
    const h = await healthWith(content);
    assert.equal(h.ok, true);
    assert.equal("commit" in h, false, JSON.stringify(content));
    assert.ok(Number.isFinite(h.uptimeS));
  }
});
