// Script 00 · Every page, every department (smoke test + access rules)
//
// What it does: signs in as each department from the welcome screen, checks the menu
// it gets, and clicks every page in that menu.
//
// How it finds bugs:
//  - a page that crashes (JavaScript error) or shows "Something went wrong" fails the test;
//  - a department that gets a menu entry it must not have (e.g. BD with Projects) fails it;
//  - a department that can open another department's record by typing its link fails it
//    (the server must refuse, docs/access.md).
const { test, expect, actAs, open } = require('./helpers');

// The agreed menu per department (docs/access.md). Dashboard is always first.
const MENU = {
  BD: ['Dashboard', 'Tenders', 'Workflow', 'Test files'],
  PROC: ['Dashboard', 'Tenders', 'Projects', 'Workflow', 'Test files'],
  TECH: ['Dashboard', 'Projects', 'Workflow', 'Test files'],
  PM: ['Dashboard', 'Ready for Award', 'Projects', 'Workflow', 'Test files'],
  PC: ['Dashboard', 'Tenders', 'Ready for Award', 'Projects', 'Workflow', 'Test files'],
  CPO: ['Dashboard', 'Projects', 'Workflow', 'Test files'],
};
const NAME = { BD: 'Business Development', PROC: 'Procurement', TECH: 'Technical', PM: 'Project Manager', PC: 'Project Control', CPO: 'CPO' };

test('welcome screen: pick a department and land on its dashboard', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/#\/welcome/);
  await page.locator('.roles [data-u="PM"]').click();
  await expect(page).toHaveURL(/#\/dashboard/);
  await expect(page.locator('#who')).toContainText('Project Manager');
});

for (const role of Object.keys(MENU)) {
  test(`${role}: gets its own menu and every page opens`, async ({ page }) => {
    await actAs(page, role);
    const nav = page.locator('.tnav a');
    // Menu text as written in the code (the CSS shows it in capitals), without the waiting-count badges
    const labels = (await nav.allTextContents()).map((t) => t.replace(/\d+$/, '').trim());
    expect(labels).toEqual(MENU[role]);

    for (const label of MENU[role]) {
      await nav.filter({ hasText: label }).click();
      await expect(nav.filter({ hasText: label })).toHaveClass(/on/);
      await expect(page.locator('#view h1').first()).toBeVisible();
      await expect(page.locator('#view')).not.toContainText('Something went wrong');
    }
    // The bell
    await page.locator('a.tic[href="#/notifications"]').click();
    await expect(page.locator('#view h1').first()).toContainText('Notifications');
  });
}

test('pages outside the menu are closed', async ({ page }) => {
  await actAs(page, 'BD');
  await open(page, '#/projects');
  await expect(page.locator('#view')).toContainText('has no access to Projects');
  await actAs(page, 'CPO');
  await open(page, '#/tenders');
  await expect(page.locator('#view')).toContainText('has no access to Tenders');
});

test('a record of another department cannot be opened by its link', async ({ page }) => {
  // BD has no access to projects after the award
  await actAs(page, 'BD');
  await open(page, '#/p/PRJ-2601');
  await expect(page.locator('#view')).toContainText('no access');
  // Technical has no part in tenders
  await actAs(page, 'TECH');
  await open(page, '#/t/TND-2026-0001');
  await expect(page.locator('#view')).toContainText('no access');
  // The server refuses too, not only the screen
  const r = await page.request.get('/api/projects/PRJ-2601', { headers: { 'X-User-Id': 'BD' } });
  expect(r.status()).toBe(403);
});

test('switch role from the top-right menu', async ({ page }) => {
  await actAs(page, 'BD');
  await page.locator('#who').click();
  await page.locator('#rolemenu [data-u="PROC"]').click();
  await expect(page.locator('#who')).toContainText(NAME.PROC);
});
