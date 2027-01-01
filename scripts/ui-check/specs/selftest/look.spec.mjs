// Selftest of the look rules (lib/detect-look.mjs, 2026-12-25): each fires on a deliberate mistake and is quiet on the
// same thing done right. Fixtures: look.html (a #bad-<rule> and a #good-<rule> section each), walk-*.html, form.html.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test, expect } from '../../lib/fixtures.mjs';
import { LOOK_RULES } from '../../lib/detect-look.mjs';
import { missingParts, oddOnes, pointsIn } from '../../lib/consistency.mjs';
import { STILL_RUNNING, colourRead, colourStart, contrast, glides, liveOnes, messageRead, messageStart, offCentre, overlap, pointsWritten, swaps, tooEarly, wrongHue } from '../../lib/moments.mjs';
import { inPage } from '../../lib/detect.mjs';
import { typeAndConfirm } from '../../games/helpers.mjs';

const FX = fileURLToPath(new URL('../../fixtures/detectors/', import.meta.url));
const open = (audit, name) => audit.goto(pathToFileURL(path.join(FX, name)).href, { waitFor: 'main' });
const rulesOf = (vs) => [...new Set(vs.map((v) => v.rule))];

/** Rule → its sections in look.html, when they are not named after the rule. */
const SECTIONS = { 'row-uneven': ['row-uneven', 'row-parts'], 'text-covered': ['text-covered', 'text-covered-after'] };

test('[ST-LOOK] every look rule fires on its deliberate mistake and is quiet on the good version', async ({ audit }) => {
  await open(audit, 'look.html');
  for (const rule of LOOK_RULES.filter((r) => r !== 'section-edge')) {
    for (const name of SECTIONS[rule] || [rule]) {
      expect.soft(rulesOf(await audit.layout({ scope: `#bad-${name}`, rules: [rule] })), `#bad-${name}`).toEqual([rule]);
      expect.soft(await audit.layout({ scope: `#good-${name}`, rules: LOOK_RULES }), `#good-${name}`).toEqual([]);
    }
  }
});

test('[ST-WALK] a walk down the page finds what a sticky part covers, text through the top bar and a section that stops short', async ({ page, audit }) => {
  await open(audit, 'walk-bad.html');
  const bad = await audit.scrollCover();
  expect(rulesOf(bad).sort()).toEqual(['see-through-bar', 'sticky-cover']);
  expect(bad.find((v) => v.rule === 'sticky-cover').selector).toContain('aside');
  expect(await page.evaluate(() => window.scrollY), 'back where it was').toBe(0);
  expect(rulesOf(await audit.layout({ rules: ['section-edge'] }))).toEqual(['section-edge']);
  // A small floating button that comes to lie on text somewhere down the page (owner: "no overlay"); in an empty margin it is fine.
  const float = async (style, cls = '') => { await page.evaluate(([style, cls]) => { document.querySelector('#fab')?.remove(); const b = document.createElement('button'); b.id = 'fab'; b.className = cls; b.textContent = '?'; b.style.cssText = `position:fixed;width:52px;height:52px;z-index:20;background:#f60;${style}`; document.body.append(b); }, [style, cls]); return (await audit.scrollCover()).filter((v) => v.selector.includes('#fab')); };
  expect(rulesOf(await float('left:30px;bottom:18px'))).toContain('sticky-cover');
  expect(await float('right:0;bottom:18px;width:12px')).toEqual([]);
  // The one floating button the owner asked for (UI-26) may pass over text on the way, never at the end of the page.
  const end = (text) => page.evaluate((text) => { document.querySelector('#end')?.remove(); const p = document.createElement('p'); p.id = 'end'; p.textContent = text; p.style.cssText = 'position:relative;margin:0;padding:0 30px;font-size:16px;line-height:26px;min-height:130px'; document.body.append(p); }, text);
  await end('The last words of this page, on many lines. '.repeat(60));
  expect(rulesOf(await float('left:30px;bottom:18px', 'po')), 'what it covers at the end stays covered').toContain('sticky-cover');
  await end('');
  expect(await float('left:30px;bottom:18px', 'po')).toEqual([]);
  expect(rulesOf(await float('left:30px;bottom:18px')), 'any other button there is still found').toContain('sticky-cover');
  await page.evaluate(() => document.querySelector('#end').remove());
  await page.evaluate(() => document.querySelector('#fab').remove());
  // The bar's background may sit on its ::before: a see-through one is still found, a blurred one is fine, half a bar is not.
  const layer = async (css) => { await page.evaluate((css) => { document.querySelector('#layer')?.remove(); const s = document.createElement('style'); s.id = 'layer'; s.textContent = `BAR{background:none!important} BAR::before{content:"";position:absolute;inset:0;z-index:-1;${css}}`.replaceAll('BAR', '[data-bar]'); document.head.append(s); }, css); return rulesOf(await audit.scrollCover()).filter((r) => r === 'see-through-bar'); };
  await page.evaluate((sel) => document.querySelector(sel).setAttribute('data-bar', ''), bad.find((v) => v.rule === 'see-through-bar').selector);
  expect(await layer('background:rgb(0 0 0 / .8)')).toEqual(['see-through-bar']);
  expect(await layer('background:rgb(0 0 0 / .8);backdrop-filter:blur(12px)')).toEqual([]);
  expect(await layer('backdrop-filter:blur(12px);bottom:50%')).toEqual(['see-through-bar']);
  expect(await layer('background:rgb(0 0 0 / .1);backdrop-filter:blur(12px)'), 'a blur under a clear bar hides nothing').toEqual(['see-through-bar']);
  expect(await layer('background:rgb(0 0 0 / .8);backdrop-filter:blur(1px)'), 'one pixel of blur hides nothing').toEqual(['see-through-bar']);
  // A badge pulled over a button far down the page: not sticky, and not on the first screen.
  await page.evaluate(() => { const d = document.createElement('div'); d.id = 'low'; d.style.cssText = 'position:relative;margin:1400px 0 200px'; d.innerHTML = '<button style="width:200px;height:44px">Play this game</button><b style="position:absolute;left:0;top:0;width:200px;height:44px;background:#f60">New</b>'; document.querySelector('main').append(d); });
  expect(rulesOf(await audit.scrollCover())).toContain('covered-part');
  await page.evaluate(() => document.querySelector('#low').remove());
  // Walking in steps of 80% of the screen misses it: that is how the rail over the Multiplayer card got through.
  expect(rulesOf(await audit.scrollCover({ step: 2000 }))).not.toContain('sticky-cover');

  await open(audit, 'walk-good.html');
  expect(await audit.scrollCover()).toEqual([]);
  expect(await audit.layout({ rules: ['section-edge'] })).toEqual([]);
});

test('[ST-FORM] form rules: 14 px text, a field with only a hint, a password without autocomplete; what comes next is in view or not', async ({ audit }) => {
  await open(audit, 'form.html');
  expect((await audit.form({ scope: '#bad' })).map((v) => v.rule).sort()).toEqual(['field-autocomplete', 'field-name', 'field-zoom']);
  expect(await audit.form({ scope: '#good' })).toEqual([]);
  expect(await audit.inView('at the start', [{ selector: '#near', what: 'the near button' }])).toEqual([]);
  const far = await audit.inView('at the start', [{ selector: '#far', what: 'the far button' }, { selector: '#none', what: 'a missing button' }]);
  expect(far.map((v) => v.rule)).toEqual(['out-of-view', 'out-of-view']);
  expect(far[1].measured).toContain('is not there');
});

test('[ST-PERSON] a suggestion list that stays open after the submit is reported, and one that closes is not', async ({ page, audit }) => {
  await open(audit, 'form.html');
  const build = (closes) => page.evaluate((closes) => {
    document.querySelector('main').innerHTML = '<input id="q"><button id="go">Confirm</button><ul role="listbox" hidden style="margin-top:20px"><li role="option">Kevin Durant</li></ul>';
    const list = document.querySelector('ul');
    document.querySelector('#q').addEventListener('input', () => { list.hidden = false; });
    document.querySelector('#q').addEventListener('keydown', (e) => { if (e.key === 'Escape') list.hidden = true; });
    if (closes) document.querySelector('#go').addEventListener('click', () => { list.hidden = true; });
  }, closes);
  const type = () => typeAndConfirm(page, 'Kevin', { input: page.locator('#q'), confirm: page.locator('#go') });
  await build(true);
  await type();
  expect(audit.violations).toEqual([]);
  await build(false);
  await type();
  expect(rulesOf(audit.violations)).toEqual(['list-stays-open']);
});

test('[ST-PERSON-2] an open list over the submit button, and one with no whole suggestion on the screen, are reported', async ({ page, audit }) => {
  test.setTimeout(60_000);
  await open(audit, 'form.html');
  const build = (style) => page.evaluate((style) => {
    document.querySelector('main').innerHTML = `<input id="q"><button id="go">Confirm</button><ul role="listbox" hidden style="${style}"><li role="option">Kevin Durant</li></ul>`;
    const list = document.querySelector('ul');
    document.querySelector('#q').addEventListener('input', () => { list.hidden = false; });
    document.querySelector('#q').addEventListener('keydown', (e) => { if (e.key === 'Escape') list.hidden = true; });
    document.querySelector('#go').addEventListener('click', () => { list.hidden = true; });
  }, style);
  await build('position:fixed;inset:0;margin:0;background:#fff');
  await typeAndConfirm(page, 'Kevin', { input: page.locator('#q'), confirm: page.locator('#go') });
  expect(rulesOf(audit.violations)).toEqual(['list-covers']);
  await build('position:absolute;top:3000px');
  await typeAndConfirm(page, 'Kevin', { input: page.locator('#q'), confirm: page.locator('#go') });
  expect(rulesOf(audit.violations).sort()).toEqual(['list-covers', 'list-out-of-view']);
});

test('[ST-SAME] the odd game out is named; 1 px, an approved exception and a part of two games are not', async () => {
  const rows = ['a', 'b', 'c', 'd'].map((id) => ({ id, parts: { 'playing: submit label': 'Confirm', 'playing: submit height': 46 } }));
  expect(oddOnes(rows, [])).toEqual([]);
  rows[3].parts['playing: submit label'] = 'Guess';
  rows[2].parts['playing: submit height'] = 47;
  rows[0].parts['idle: only two'] = 1; rows[1].parts['idle: only two'] = 9;
  expect(oddOnes(rows, [])).toEqual([{ part: 'playing: submit label', value: 'Guess', standard: 'Confirm', games: ['d'], share: '3 of 4 games' }]);
  // A part every game must have and one lost.
  expect(missingParts(rows, { every: ['playing: submit label'], without: [] })).toEqual([]);
  expect(missingParts([...rows, { id: 'e', parts: {} }], { every: ['playing: submit label'], without: [] })).toEqual([{ part: 'playing: submit label', games: ['e'] }]);
  expect(missingParts([{ id: 'e', parts: {} }], { every: ['x'], without: [{ game: 'e', part: 'x', why: 'y' }] })).toEqual([]);
  rows[2].parts['playing: submit height'] = 40;
  expect(oddOnes(rows, []).map((o) => o.part)).toEqual(['playing: submit label', 'playing: submit height']);
  expect(oddOnes(rows, [{ game: 'd', part: 'playing: submit label', why: 'x' }]).map((o) => o.games)).toEqual([['c']]);
});

test('[ST-MOMENT] text that snaps in, white on orange, a live field, a key before its tile, a line off the centre; quiet on the same done right', async ({ page, audit }) => {
  await open(audit, 'moments.html');
  const count = (rule) => audit.violations.filter((v) => v.rule === rule).length;
  await swaps(audit, 'fade', 'main', () => page.locator('#fade').click());
  expect(count('text-snap')).toBe(0);
  await swaps(audit, 'snap', 'main', () => page.locator('#snap').click());
  expect(count('text-snap')).toBe(1);
  await glides(audit, 'smooth', '#smooth', () => page.locator('#smooth').click());
  expect(count('height-jump')).toBe(0);
  await glides(audit, 'jump', '#jump', () => page.locator('#jump').click());
  expect(count('height-jump')).toBe(1);
  // Nothing to measure is said, never a pass.
  await swaps(audit, 'nothing', 'main', async () => {});
  await glides(audit, 'no box', '#none', async () => {});
  await contrast(audit, '#none');
  expect(count('not-measured')).toBe(3);
  expect((await contrast(audit, '#pale')).map((v) => v.rule)).toEqual(['contrast']);
  expect(await contrast(audit, '#dark')).toEqual([]);
  expect(await page.evaluate(liveOnes, ['#on input', '#on button', '#off input', '#off button'])).toEqual(['#on input', '#on button']);
  await page.evaluate(inPage(colourStart, { tiles: '.t', keys: '.k', pairs: [{ name: 'A', tile: 0, key: 0 }, { name: 'B', tile: 1, key: 1 }] }));
  await page.locator('#tiles').click();
  await page.waitForTimeout(1100);
  expect(tooEarly(await page.evaluate(colourRead)).map((r) => r.name)).toEqual(['A']);
  // "Correct!" 300 ms before the last tile turns, and the other way round.
  for (const [message, tile] of [[100, 400], [400, 100]]) {
    await page.evaluate(() => { document.querySelector('#row')?.remove(); const d = document.createElement('div'); d.id = 'row'; d.innerHTML = '<i class="rt">A</i><i class="rt">B</i><p class="rm"></p>'; document.querySelector('main').append(d); });
    await page.evaluate(messageStart, { tiles: '.rt', message: '.rm' });
    await page.evaluate(([m, t]) => { setTimeout(() => { document.querySelector('.rm').textContent = 'Correct! +20'; }, m); setTimeout(() => { document.querySelector('.rt:nth-child(2)').style.background = 'green'; }, t); }, [message, tile]);
    await page.waitForTimeout(700);
    const when = await page.evaluate(messageRead);
    expect(when.message < when.tile - 50, JSON.stringify(when)).toBe(message < tile);
  }
  expect(await page.evaluate(offCentre, { part: '#mid', box: '.card' })).toBeLessThanOrEqual(2);
  expect(await page.evaluate(offCentre, { part: '#left', box: '.card' })).toBeGreaterThan(2);
  expect(await page.evaluate(overlap, { part: '#under', other: '#over' })).toBeGreaterThan(0.4);
  expect(await page.evaluate(overlap, { part: '#mid', other: '#over' })).toBe(0);
  for (const [selector, want, n] of [['.got', 'green', 1], ['.missed', 'red', 1]]) expect(await page.evaluate(wrongHue, { selector, want })).toBe(n);
  const written = await page.evaluate(inPage(pointsWritten, { value: 12345 }));
  expect([written.good, written.bad.map((b) => b.written)]).toEqual([1, ['12345', '12.345']]);
  expect(['Correct! +20', '+34 fans said it!', 'It was Kobe'].map(pointsIn)).toEqual(['+N', '+N fans said it!', null]);
  expect(['Private match in progress.', 'In a match', 'Play again or pick a game'].map((t) => STILL_RUNNING.test(t))).toEqual([true, true, false]);
});
