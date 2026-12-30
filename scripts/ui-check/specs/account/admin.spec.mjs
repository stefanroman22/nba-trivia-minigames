// Account suite: the admin panel as an admin sees it (AC-PERM-01 is everybody else). A throwaway account gets admin rights
// in the checker's own database. The posts it makes are deleted again; nothing is ever sent to a posting service.
import { test, expect, L } from '../../lib/fixtures.mjs';
import { ensureAdmin, mintTokens } from '../../lib/accounts.mjs';
import { LOCAL_LOAD } from '../../lib/guest.mjs';
import { apiCall, deleteAccountApi } from '../../lib/account.mjs';
import { useFreshAccount } from '../../lib/game-driver.mjs';

/** What proves a tab shows its content and not only its frame. */
const TABS = [
  ['Games', '.admin-card'],
  ['Feedback', '.fb-tab, .fb-empty'],
  ['Users', '.au-list-label'],
  ['Divisions', '.dv-tab'],
  ['Social', '.so-stack'],
];

/** The panel counts every question and every rating on opening: a second or two on the checker's own small server, and only the owner waits for it. */
const ADMIN_LOAD = [...LOCAL_LOAD, /^slow GET \S+\/api\/admin\//];

/** Where the panel is used: one computer, one phone. Its layout is measured on the computer; on the phone only that it works. */
const SIZES = ['desktop-1366', 'phone-390'];
const layout = async (audit, vp) => { if (vp.id.startsWith('desktop')) await audit.layout(); };

async function openAsAdmin(page, audit, vp, what) {
  const name = await useFreshAccount(page, `admin|${what}|${vp.id}`);
  await ensureAdmin(name);
  await audit.goto('/admin', { waitFor: '.admin-tabs' });
  return name;
}
const openTab = async (page, name) => {
  await L(page, 'guest.adminTabs').getByRole('tab', { name: new RegExp(`^${name}`) }).click();
  await expect(L(page, 'guest.adminTabs').getByRole('tab', { name: new RegExp(`^${name}`) })).toHaveAttribute('aria-selected', 'true');
};

test('[AC-ADMIN-01] an admin opens every tab of the panel: each loads its content without an error', async ({ page, audit, vp, request }) => {
  test.skip(!SIZES.includes(vp.id), 'one computer and one phone');
  test.setTimeout(180_000);
  const name = await openAsAdmin(page, audit, vp, 'tabs');
  try {
    const failed = [];
    page.on('response', (r) => { if (/\/api\/admin\//.test(r.url()) && r.status() >= 400) failed.push(`${r.request().method()} ${new URL(r.url()).pathname} → ${r.status()}`); });
    const names = (await L(page, 'guest.adminTabs').getByRole('tab').allInnerTexts()).map((t) => t.replace(/\s*\d+$/, '').trim());
    expect(names, 'a new tab needs a line in TABS, a removed one goes').toEqual(TABS.map(([t]) => t));
    for (const [tab, content] of TABS) {
      await test.step(tab, async () => {
        await openTab(page, tab);
        await expect(page.locator(content).first(), `${tab} shows its content`).toBeVisible({ timeout: 20_000 });
        await expect(page.locator('.admin-loading')).toHaveCount(0, { timeout: 20_000 });
        await expect(page.locator('.admin-error')).toHaveCount(0);
        await page.waitForTimeout(500);
        await layout(audit, vp);
        await audit.shot(tab.toLowerCase());
      });
    }
    expect(failed, 'every admin call answers').toEqual([]);
    await audit.console({ allow: ADMIN_LOAD });
    await audit.done();
  } finally { await deleteAccountApi(request, name); }
});

test('[AC-ADMIN-02] Social: a new post, its text saved and still there after a reload, on the calendar, deleted', async ({ page, audit, vp, request }) => {
  test.skip(!SIZES.includes(vp.id), 'one computer and one phone');
  test.setTimeout(180_000);
  const name = await openAsAdmin(page, audit, vp, 'social');
  const title = `Check ${name}`, text = 'Can you name all three? #nba';
  const token = (await mintTokens([name]))[name].access;
  const mine = async () => (await apiCall(request, token, 'GET', 'admin/social/posts/')).body.posts.filter((p) => p.title === title);
  const openPost = async () => { await openTab(page, 'Social'); await page.locator('.so-list button', { hasText: title }).first().click(); };
  try {
    await openTab(page, 'Social');
    await page.getByRole('button', { name: 'New post', exact: true }).click();
    await page.getByLabel('Name', { exact: true }).fill(title);
    await layout(audit, vp);
    await audit.shot('new');
    await page.getByRole('button', { name: 'Add post', exact: true }).click();
    const box = page.locator('.so-pane textarea').first();
    await expect(box).toBeVisible({ timeout: 15_000 });
    await box.fill(text);
    await page.getByRole('button', { name: /^Save/ }).first().click();
    await expect.poll(async () => (await mine())[0]?.variants.map((v) => v.text), { message: 'the text reaches the server', timeout: 10_000 }).toContain(text);
    await layout(audit, vp);
    await audit.shot('editor');

    await audit.goto('/admin', { waitFor: '.admin-tabs' });
    await openPost();
    await expect(page.locator('.so-pane textarea').first(), 'after a reload').toHaveValue(text);
    await page.locator('.so-back').click();
    for (const view of ['Calendar', 'Statistics', 'Posts']) {
      await page.getByRole('tab', { name: view, exact: true }).click();
      await page.waitForTimeout(600);
      await expect(page.locator('.admin-error')).toHaveCount(0);
      await layout(audit, vp);
      await audit.shot(view.toLowerCase());
    }
    await openPost();
    await page.getByRole('button', { name: 'Delete post', exact: true }).first().click();
    await page.getByRole('button', { name: 'Delete post', exact: true }).last().click();
    await expect.poll(async () => (await mine()).length, { message: 'the post is gone', timeout: 10_000 }).toBe(0);
    await expect(page.locator('.so-list button', { hasText: title })).toHaveCount(0);
    await audit.console({ allow: ADMIN_LOAD });
    await audit.done();
  } finally {
    for (const p of await mine().catch(() => [])) await apiCall(request, token, 'DELETE', `admin/social/posts/${p.id}/`);
    await deleteAccountApi(request, name);
  }
});
