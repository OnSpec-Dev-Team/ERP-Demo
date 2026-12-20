// Script 06 · Stage 9 handover to the Project Manager
// Uses PRJ-2610 (every vendor PO binding, one with an accepted delivery deviation: waiting for the PM)
// and PRJ-2611 (handover already acknowledged: ready for shipping).
//
// How it finds bugs:
//  - automatic: the project reaches the PM's work by itself, nothing for Procurement to click;
//  - access: only the Project Manager has the Acknowledge button; the server refuses everyone else;
//  - content: the dialog lists every binding vendor PO with its accepted deviations;
//  - one handover per project: a second acknowledgement is refused;
//  - next step: ready for shipping; Procurement and Technical can still read the project.
const { test, expect, actAs, open, dialog, submit, expectDone, action } = require('./helpers');

test.describe.configure({ mode: 'serial' });

const ID = 'PRJ-2610';
const ack = (page, role) => page.request.post('/api/projects/' + ID + '/actions/ack_handover', { headers: { 'X-User-Id': role }, data: {} });

test('the handover reaches the Project Manager\'s work by itself', async ({ page }) => {
  await actAs(page, 'PM');
  await expect(page.locator(`#view a[href^="#/p/${ID}"]`).filter({ hasText: 'acknowledge the handover' })).toBeVisible();
});

test('Procurement and Technical see the project but cannot acknowledge (the server refuses too)', async ({ page }) => {
  for (const role of ['PROC', 'TECH']) {
    await actAs(page, role, '#/p/' + ID);
    await expect(page.locator('.rec h1')).toBeVisible();
    await expect(action(page, 'Acknowledge handover')).toHaveCount(0);
    expect((await ack(page, role)).status()).toBe(403);
  }
});

test('the PM acknowledges in one click: every binding vendor PO is listed with its deviations, note optional', async ({ page }) => {
  await actAs(page, 'PM', '#/p/' + ID);
  await action(page, 'Acknowledge handover').click();
  const rows = dialog(page).locator('#ho-list tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: 'PIL-INS' })).toContainText('Delivery');
  await expect(rows.filter({ hasText: 'SLP-VLV' })).toContainText('none');
  await submit(page);
  await expectDone(page, 'Handover acknowledged');
  await expect(page.locator('#view')).toContainText('Handover acknowledged');
  await expect(action(page, 'Acknowledge handover')).toHaveCount(0);
});

test('one handover per project: a second acknowledgement is refused', async ({ page }) => {
  await actAs(page, 'PM');
  const r = await ack(page, 'PM');
  expect(r.status()).toBeGreaterThanOrEqual(400);
  expect((await r.json()).error).toMatch(/not waiting for a handover/);
  await expect(page.locator(`#view a[href^="#/p/${ID}"]`).filter({ hasText: 'acknowledge the handover' })).toHaveCount(0);
});

test('next: ready for shipping; Procurement still reads it and sees the acknowledgement in History', async ({ page }) => {
  await actAs(page, 'PROC', '#/p/' + ID + '/history');
  await expect(page.locator('.hist')).toContainText('acknowledged the handover of 2 binding vendor PO(s)');
  await open(page, '#/p/PRJ-2611');
  await expect(page.locator('#view')).toContainText('Ready for shipping');
});
