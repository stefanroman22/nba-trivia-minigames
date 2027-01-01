// Players for a game review: each is its own browser with its own login, screen and connection. Import it from a script in the run dir.
//   const ana = await openPlayer({ name: 'ana', out: 'shots' });                       a guest on a 390 px phone
//   const bob = await openPlayer({ name: 'bob', account: 'testuser2', size: '1366x768', video: true });   a local test account
//   await ana.goto('/series-winner'); await ana.shot('G01-now', '.stage-shell'); await ana.cut(3000); await ana.close();
// `ana` is the player object scripts/ui-check/lib/mp.mjs expects ({ page, cap, label, username }), and `ana.solo('partial')` gives the
// context for an adapter of scripts/ui-check/games/ (game-driver.mjs playTurns).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { formatPorts } from '../check-core/lib/ports.mjs';
import { capture } from '../ui-check/lib/capture.mjs';
import { fiberReader } from '../ui-check/lib/fiber.mjs';
import { newCtx } from '../ui-check/lib/game-driver.mjs';
import { closeMinter, ensureAccounts, mintTokens } from '../ui-check/lib/accounts.mjs';
import { seedContext } from '../ui-check/lib/fixtures.mjs';
import { networkSwitch } from '../ui-check/lib/mp.mjs';

let browser = null;
const open = new Set();
// The repository may pin a newer Playwright than the browser on this machine: GAME_GAPS_CHROME, or the cloud container's own.
const executablePath = process.env.GAME_GAPS_CHROME || (process.platform === 'linux' ? '/opt/pw-browsers/chromium' : undefined);

export async function openPlayer({ name, account = null, size = '390x844', out = 'shots', base = process.env.BASE || 'http://localhost:5173', video = false, reducedMotion = false }) {
  const [width, height] = size.split('x').map(Number);
  const phone = Math.min(width, height) < 700;
  browser ??= await chromium.launch({ executablePath });
  mkdirSync(out, { recursive: true });
  const rec = path.join(out, `.video-${name}`);
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone,
    reducedMotion: reducedMotion ? 'reduce' : 'no-preference',
    ...(video && { recordVideo: { dir: rec, size: { width, height } } }),
  });
  if (account) {
    const web = Number(new URL(base).port), { django, socket } = JSON.parse(readFileSync(new URL(`../../.game-gaps/stack-${web}.json`, import.meta.url), 'utf8'));
    process.env.UI_CHECK_PORTS = formatPorts({ django, socket, web });
    await ensureAccounts();
    await seedContext(context, base, (await mintTokens([account]))[account]);
  }
  // Next's own dev button is not part of the site.
  await context.addInitScript(() => { const s = new CSSStyleSheet(); s.replaceSync('nextjs-portal { display: none !important; }'); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; });
  const page = await context.newPage();
  const cap = capture(page), problems = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message.slice(0, 200)}`));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
  const player = {
    page, cap, context, problems, label: name, username: account || name,
    goto: async (route) => { await page.goto(base + route); await page.waitForTimeout(1500); },
    shot: (file, selector) => (selector ? page.locator(selector).first() : page).screenshot({ path: path.join(out, `${file}.png`) }),
    solo: (scenario = 'partial') => newCtx({ cap, fiber: fiberReader(page) }, scenario),
    /** No network for `ms`, open sockets included. */
    cut: async (ms) => { await net.down(); await page.waitForTimeout(ms); await net.up(); },
    /** Closes the player; with `video`, writes <out>/<file>.mp4, small enough for a phone. `from`, `to`: seconds to keep. */
    close: async ({ file = name, from = 0, to = null } = {}) => {
      await context.close();
      open.delete(player);
      if (video) {
        execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', String(from), ...(to ? ['-to', String(to)] : []), '-i', path.join(rec, readdirSync(rec)[0]),
          '-vf', 'scale=540:-2,fps=24', '-c:v', 'libx264', '-profile:v', 'main', '-crf', '30', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(out, `${file}.mp4`)]);
        rmSync(rec, { recursive: true });
      }
      if (!open.size) { await browser.close(); browser = null; closeMinter(); }
    },
  };
  const net = await networkSwitch(player);
  open.add(player);
  return player;
}
