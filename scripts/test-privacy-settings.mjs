/**
 * Footer "Privacy and cookie settings" — browser test (card t-20261208-footer-privacy-and-cookie-settings).
 *
 * Proves, with every Google request aborted (no real Google traffic leaves the box):
 *   ads ON  (NEXT_PUBLIC_ADS_ENABLED=true, dummy NEXT_PUBLIC_ADSENSE_PUB_ID=ca-pub-0000000000000000):
 *     - /privacy loads no Google script until the button is clicked; the click requests the AdSense tag
 *       (which carries Google's privacy message), adds exactly one #sq-adsbygoogle and queues one
 *       callback that calls showRevocationMessage;
 *     - on / (AdsLoader already added the tag) the click adds no second script element;
 *     - the button's box at 360x640 and 390x844 is printed and screenshotted (.team/qa/footer-privacy-and-cookie/).
 *   ads OFF (both vars unset): / and /privacy render no button and make no request to a Google ads or
 *     funding-choices host.
 *
 * Usage:
 *   node scripts/test-privacy-settings.mjs                       driver: builds twice (ads on, ads off), starts
 *                                                                `next start` on a free port for each, runs both
 *                                                                phases, stops its servers. Slow (two builds), so
 *                                                                it is not part of CI, lint or npm test.
 *   node scripts/test-privacy-settings.mjs --base <url> --ads on|off
 *                                                                only asserts against a server already running
 *                                                                with the matching env.
 * NEXT_PUBLIC_* values are inlined at build time, hence the two builds. The driver builds in place in .next and
 * moves an existing .next aside first (restored at the end), so a normal build is not lost.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, renameSync, rmSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser, waitForServer, openApp, shot } from './qa-browser.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DUMMY_PUB = 'ca-pub-0000000000000000';
const BLOCKED_HOSTS = [
  'googlesyndication.com',
  'googleadservices.com',
  'doubleclick.net',
  'fundingchoicesmessages.google.com',
  'googletagservices.com',
];
const TAG_URL = `pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${DUMMY_PUB}`;
const BUTTON = 'Privacy and cookie settings';
const SLUG = 'footer-privacy-and-cookie';
const VIEWPORTS = [{ width: 360, height: 640 }, { width: 390, height: 844 }];

const USAGE = 'usage: node scripts/test-privacy-settings.mjs [--base <url> --ads on|off]';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if ((a === '--base' || a === '--ads') && argv[i + 1] !== undefined) out[a.slice(2)] = argv[++i];
    else return null;
  }
  if (out.ads !== undefined && out.ads !== 'on' && out.ads !== 'off') return null;
  if ((out.base === undefined) !== (out.ads === undefined)) return null;
  return out;
}

const isBlocked = (url) => {
  try {
    const host = new URL(url).hostname;
    return BLOCKED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
};

/** A page whose every request is logged, and whose Google requests are aborted. */
async function newPage(browser, viewport = { width: 1100, height: 900 }) {
  const page = await browser.newPage({ viewport });
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.route('**/*', (route) => (isBlocked(route.request().url()) ? route.abort() : route.continue()));
  return { page, requests };
}

const settle = (page, ms = 2500) => page.waitForTimeout(ms);
const scriptCount = (page) => page.locator('#sq-adsbygoogle').count();
const button = (page) => page.getByRole('button', { name: BUTTON });

async function runOn(base) {
  const failures = [];
  const check = (ok, msg) => { if (!ok) failures.push(msg); };
  const browser = await launchBrowser();
  try {
    // /privacy: no ad code until the click.
    {
      const { page, requests } = await newPage(browser);
      await openApp(page, base, '/privacy');
      await settle(page);
      check((await button(page).count()) === 1, '/privacy: the footer button is missing');
      check(requests.filter(isBlocked).length === 0, `/privacy: Google requested before the click: ${requests.filter(isBlocked).join(', ')}`);
      check((await scriptCount(page)) === 0, '/privacy: #sq-adsbygoogle exists before the click');
      await button(page).click();
      await settle(page, 1000);
      const tagRequests = requests.filter((u) => u.includes(TAG_URL));
      check(tagRequests.length === 1, `/privacy: expected 1 request to ${TAG_URL} after the click, got ${tagRequests.length}`);
      check((await scriptCount(page)) === 1, `/privacy: expected exactly one #sq-adsbygoogle, got ${await scriptCount(page)}`);
      const queue = await page.evaluate(() => {
        const q = window.googlefc?.callbackQueue;
        if (!Array.isArray(q)) return { len: -1, calls: 0, npa: window.adsbygoogle?.requestNonPersonalizedAds };
        let calls = 0;
        window.googlefc.showRevocationMessage = () => { calls++; };
        const len = q.length;
        q.forEach((fn) => fn());
        return { len, calls, npa: window.adsbygoogle?.requestNonPersonalizedAds };
      });
      check(queue.len === 1, `/privacy: expected 1 queued googlefc callback, got ${queue.len}`);
      check(queue.calls === 1, `/privacy: the queued callback called showRevocationMessage ${queue.calls} times, expected 1`);
      check(queue.npa === 1, `/privacy: requestNonPersonalizedAds is ${queue.npa}, expected 1`);
      await page.close();
    }
    // /: AdsLoader already added the tag; the click must not add a second one.
    {
      const { page } = await newPage(browser);
      await openApp(page, base, '/');
      await settle(page);
      check((await scriptCount(page)) === 1, `/: expected AdsLoader's one #sq-adsbygoogle before the click, got ${await scriptCount(page)}`);
      await button(page).click();
      await settle(page, 1000);
      check((await scriptCount(page)) === 1, `/: expected still one #sq-adsbygoogle after the click, got ${await scriptCount(page)}`);
      await page.close();
    }
    // Footer button box at the two phone viewports (evidence for the visual no-change check).
    for (const vp of VIEWPORTS) {
      const { page } = await newPage(browser, vp);
      await openApp(page, base, '/privacy');
      await settle(page, 1000);
      const btn = button(page);
      await btn.scrollIntoViewIfNeeded();
      const box = await page.evaluate(() => {
        const el = [...document.querySelectorAll('button.site-footer-btn')][0];
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height };
      });
      console.log(`  button box ${vp.width}x${vp.height}: ${JSON.stringify(box)}`);
      check(box !== null, `/privacy ${vp.width}x${vp.height}: no button.site-footer-btn`);
      await shot(page, SLUG, `footer-${vp.width}x${vp.height}`, page.locator('footer.site-footer'));
      await page.close();
    }
  } finally {
    await browser.close();
  }
  return failures;
}

async function runOff(base) {
  const failures = [];
  const browser = await launchBrowser();
  try {
    for (const route of ['/privacy', '/']) {
      const { page, requests } = await newPage(browser);
      await openApp(page, base, route);
      await settle(page, 4000);
      if ((await button(page).count()) !== 0) failures.push(`${route}: the button is rendered with ads off`);
      if ((await scriptCount(page)) !== 0) failures.push(`${route}: #sq-adsbygoogle exists with ads off`);
      const google = requests.filter(isBlocked);
      if (google.length) failures.push(`${route}: Google requests with ads off: ${google.join(', ')}`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
  return failures;
}

async function assertPhase(base, ads) {
  await waitForServer(base);
  console.log(`[privacy-settings] ads ${ads} against ${base}`);
  const failures = ads === 'on' ? await runOn(base) : await runOff(base);
  if (failures.length) {
    for (const f of failures) console.error(`  FAIL ${f}`);
    return false;
  }
  console.log(`  PASS ads ${ads}`);
  return true;
}

// ---- driver ----------------------------------------------------------------------------------------

const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.unref();
  srv.on('error', reject);
  srv.listen(0, () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
});

const NEXT_BIN = path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');

function adsEnv(on) {
  const env = { ...process.env };
  delete env.NEXT_PUBLIC_ADS_ENABLED;
  delete env.NEXT_PUBLIC_ADSENSE_PUB_ID;
  if (on) {
    env.NEXT_PUBLIC_ADS_ENABLED = 'true';
    env.NEXT_PUBLIC_ADSENSE_PUB_ID = DUMMY_PUB;
  }
  return env;
}

async function buildAndRun(ads) {
  const env = adsEnv(ads === 'on');
  console.log(`[privacy-settings] building with ads ${ads} ...`);
  const build = spawnSync(process.execPath, [NEXT_BIN, 'build'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  if (build.status !== 0) {
    console.error(build.stdout?.slice(-4000), build.stderr?.slice(-4000));
    throw new Error(`next build (ads ${ads}) failed with exit ${build.status}`);
  }
  const port = await freePort();
  const server = spawn(process.execPath, [NEXT_BIN, 'start', '-p', String(port)], { cwd: ROOT, env, stdio: 'ignore' });
  try {
    return await assertPhase(`http://localhost:${port}`, ads);
  } finally {
    server.kill();
  }
}

async function driver() {
  const dist = path.join(ROOT, '.next');
  const backup = path.join(ROOT, '.next.privacy-test-backup');
  const hadBuild = existsSync(dist) && !existsSync(backup);
  if (hadBuild) renameSync(dist, backup);
  spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'copy-data.mjs')], { cwd: ROOT, stdio: 'inherit' });
  let ok = false;
  try {
    const on = await buildAndRun('on');
    const off = await buildAndRun('off');
    ok = on && off;
  } finally {
    if (hadBuild) {
      rmSync(dist, { recursive: true, force: true });
      renameSync(backup, dist);
    }
  }
  return ok;
}

const args = parseArgs(process.argv.slice(2));
if (!args) {
  console.error(USAGE);
  process.exit(2);
}
try {
  const ok = args.base ? await assertPhase(args.base.replace(/\/$/, ''), args.ads) : await driver();
  console.log(ok ? '[privacy-settings] all checks passed' : '[privacy-settings] FAILED');
  process.exit(ok ? 0 : 1);
} catch (err) {
  console.error(`[privacy-settings] error: ${err?.stack || err}`);
  process.exit(1);
}
