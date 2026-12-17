// Script 01 · Stage 1 Tender: register → extract → hand over → cost estimation → submission → award
// The same path as Scenario A in docs/test-guide.md, done by the browser.
//
// The tests below run in order (serial): each one continues the same tender.
// If one fails, the rest are skipped, because the story can't go on.
//
// How it finds bugs: at every step it checks the rule we agreed, not only that a button works:
//  - mandatory fields: registering without a document is refused;
//  - who sees what: Procurement must NOT see the tender before hand-over, and must see it after;
//  - locking: hand-over is refused while a BOQ line has no unit; after hand-over the BOQ is locked;
//  - completeness: "Send to BD" is refused while an item has no price;
//  - the tender leaves Procurement's list once sent back to BD;
//  - after the award the Project Manager finds it in Ready for Award.
const { test, expect, PDF, actAs, open, dialog, submit, expectRefused, expectDone, action, currentStep, day } = require('./helpers');

test.describe.configure({ mode: 'serial' });

const NAME = 'E2E Pump Station ' + Date.now().toString().slice(-5);
let id; // TND-2026-00xx, set by the first test

test('BD registers a tender (a document is mandatory)', async ({ page }) => {
  await actAs(page, 'BD', '#/tenders');
  await page.getByRole('link', { name: '+ Register tender' }).click();
  const f = dialog(page);
  await f.locator('[name=name]').fill(NAME);
  await f.locator('[name=client_id]').selectOption({ index: 1 });
  await f.locator('[name=client_ref]').fill('RFP-E2E-01');
  await f.locator('[name=submission_deadline]').fill(day(10));

  // Rule: at least one document. Without it the server must refuse.
  await submit(page);
  await expectRefused(page, 'document');

  await f.locator('[name=files]').setInputFiles(PDF);
  await submit(page);
  await expectDone(page, 'registered');

  // We land on the new tender: status Tendering, step "Tender received"
  await expect(page).toHaveURL(/#\/t\/TND-\d{4}-\d{4}/);
  id = page.url().match(/TND-\d{4}-\d{4}/)[0];
  await expect(page.locator('.rec .meta')).toContainText('Tendering');
  await expect(currentStep(page)).toContainText('Tender received');
});

test('Procurement cannot see it yet', async ({ page }) => {
  await actAs(page, 'PROC', '#/tenders');
  await expect(page.locator('#view')).not.toContainText(id);
  const r = await page.request.get('/api/tenders/' + id, { headers: { 'X-User-Id': 'PROC' } });
  expect(r.status()).toBe(403);
});

test('BD extracts the information and the BOQ', async ({ page }) => {
  await actAs(page, 'BD', '#/t/' + id);
  await action(page, 'Start extraction').click();
  await expect(currentStep(page)).toContainText('Extract information');

  await action(page, 'Edit information').click();
  const f = dialog(page);
  await f.locator('[name=consultant_id]').selectOption({ index: 1 });
  await f.locator('[name=description]').fill('Booster pump station with GRP piping');
  await f.locator('input[name=disciplines][value=piping]').check();
  await f.locator('input[name=disciplines][value=mechanical]').check();
  await submit(page);
  await expectDone(page, 'Information saved');

  // BOQ: 2 lines, the second one deliberately without a unit
  await open(page, '#/t/' + id + '/boq');
  const lines = [['1.1', 'GRP pipe DN300', 'piping', 'm', '500'], ['1.2', 'Booster pump 50 l/s', 'mechanical', '', '2']];
  for (const [i, [no, desc, disc, unit, qty]] of lines.entries()) {
    await page.locator('#addrow').click();
    const row = page.locator('#boqrows tr').nth(i);
    await row.locator('[name=item_no]').fill(no);
    await row.locator('[name=description]').fill(desc);
    await row.locator('[name=discipline]').selectOption(disc);
    if (unit) await row.locator('[name=unit]').selectOption(unit);
    await row.locator('[name=qty]').fill(qty);
  }
  await page.locator('#saveboq').click();
  await expect(page.locator('#toast')).toContainText('BOQ saved');
});

test('hand-over is refused while a BOQ line has no unit, then accepted and the BOQ is locked', async ({ page }) => {
  await actAs(page, 'BD', '#/t/' + id);
  await action(page, 'Hand over to Cost estimation').click();
  await submit(page);
  await expectRefused(page, '1.2'); // the refusal names the item
  await dialog(page).locator('[data-x]').click();

  // Fix the unit, save, hand over again
  await open(page, '#/t/' + id + '/boq');
  await page.locator('#boqrows tr').nth(1).locator('[name=unit]').selectOption('nos');
  await page.locator('#saveboq').click();
  await expect(page.locator('#toast')).toContainText('BOQ saved');
  await action(page, 'Hand over to Cost estimation').click();
  await submit(page);
  await expectDone(page, 'Handed over');
  await expect(currentStep(page)).toContainText('Cost estimation');

  await open(page, '#/t/' + id + '/boq');
  await expect(page.locator('#tabbody')).toContainText('Locked');
  await expect(page.locator('#saveboq')).toHaveCount(0); // no editing a locked revision
});

test('Procurement now sees it and cannot send it to BD with a missing price', async ({ page }) => {
  await actAs(page, 'PROC', '#/tenders');
  await expect(page.locator('#view')).toContainText(id);

  await open(page, '#/t/' + id + '/estimate');
  const items = page.locator('#est-items tr[data-line]');
  await expect(items).toHaveCount(2);
  // Group on both items (each change saves at once), price on the first item only
  await items.nth(0).locator('[name=group]').selectOption('GRP');
  await expect(page.locator('#est-groups')).toBeVisible();
  await page.locator('#est-items tr[data-line]').nth(1).locator('[name=group]').selectOption('PMP');
  await expect(page.locator('#est-groups tr[data-group="PMP"]')).toBeVisible();
  await page.locator('#est-items tr[data-line]').nth(0).locator('[name=unit_price]').fill('120');
  await page.locator('#est-save').click();
  await expect(page.locator('#toast')).toContainText('Estimate saved');

  await action(page, 'Send to BD').click();
  await submit(page);
  await expectRefused(page, '1.2'); // the missing item is named
  await dialog(page).locator('[data-x]').click();
});

test('Procurement completes the estimate and sends it to BD; it leaves Procurement\'s list', async ({ page }) => {
  await actAs(page, 'PROC', '#/t/' + id + '/estimate');
  await page.locator('#est-items tr[data-line]').nth(1).locator('[name=unit_price]').fill('25000');
  for (const g of ['GRP', 'PMP']) {
    await page.locator(`#est-groups tr[data-group="${g}"] [name=vendor_id]`).selectOption({ index: 1 });
  }
  await page.locator('[data-mk=overhead_pct]').fill('8');
  await page.locator('[data-mk=margin_pct]').fill('12');
  await page.locator('#est-save').click();
  await expect(page.locator('#toast')).toContainText('Estimate saved');

  await action(page, 'Send to BD').click();
  await submit(page);
  await expectDone(page, 'estimate complete');
  await open(page, '#/tenders');
  await expect(page.locator('#view')).not.toContainText(id);
});

test('BD records the submission and the award', async ({ page }) => {
  await actAs(page, 'BD', '#/t/' + id);
  await expect(currentStep(page)).toContainText('Submission');

  await action(page, 'Record submission').click();
  await dialog(page).locator('[name=file]').setInputFiles(PDF);
  await submit(page);
  await expectDone(page, 'submitted');
  await expect(page.locator('.rec .meta')).toContainText('Submitted');

  await action(page, 'Awarded').click();
  await dialog(page).locator('[name=file]').setInputFiles(PDF);
  await submit(page);
  await expectDone(page, 'Awarded');
  await expect(page.locator('.rec .meta')).toContainText('Awarded');
});

test('the Project Manager finds it in Ready for Award', async ({ page }) => {
  await actAs(page, 'PM', '#/handoffs');
  await expect(page.locator('#view')).toContainText(NAME);
});
