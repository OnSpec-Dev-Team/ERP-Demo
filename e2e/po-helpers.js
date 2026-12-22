// Helpers for the PO scripts (04–06): pick a PO in the POs tab, download its PDF, attach a letter.
const fs = require('fs');
const path = require('path');
const { expect, dialog, submit } = require('./helpers');

// The row of one PO in "All POs" (by its number, without -Rnn).
const row = (page, number) => page.locator(`#po-list tr[data-n="${number}"]`);
// Click a PO in the list (unless it is already the one shown) and wait until the page has drawn it.
async function pick(page, number) {
  await expect(row(page, number)).toBeVisible();
  if (!(await row(page, number).evaluate((tr) => tr.classList.contains('sel')))) await row(page, number).click();
  await expect(row(page, number)).toHaveClass(/sel/);
  await expect(page.locator('#po-label')).toContainText(number);
}
// The PDF of a PO revision, as the person downloads it (saved in e2e/files/).
async function poPdf(page, prj, number, rev) {
  const r = await page.request.get('/api/projects/' + prj + '/po.pdf?number=' + encodeURIComponent(number) + '&rev=' + rev, { headers: { 'X-User-Id': 'PROC' } });
  const f = path.join(__dirname, 'files', number + '-R' + String(rev).padStart(2, '0') + '.pdf');
  fs.writeFileSync(f, await r.body());
  return f;
}
// A fake vendor letter from test-data/vendor-answers/.
const LETTER = (f) => path.join(__dirname, '..', 'test-data', 'vendor-answers', f);
// Submit the open form and expect it to close.
const ok = async (page) => { await submit(page); await expect(dialog(page)).not.toBeVisible(); };

module.exports = { row, pick, poPdf, LETTER, ok };
