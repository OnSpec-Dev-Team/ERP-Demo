// Shared helpers for every E2E script.
// Read this file first: every test uses `test` and `expect` from here, not straight from Playwright.
const path = require('path');
const fs = require('fs');
const base = require('@playwright/test');

// A fake PDF to attach wherever the app asks for a file.
const PDF = path.join(__dirname, 'files', 'fake.pdf');
fs.mkdirSync(path.dirname(PDF), { recursive: true });
if (!fs.existsSync(PDF)) fs.writeFileSync(PDF, '%PDF-1.4\n% fake file for the E2E tests\n%%EOF\n');

// `test` = Playwright's test + one automatic check:
// any JavaScript error on the page (a crash in app.js) fails the test, even if every step looked fine.
const test = base.test.extend({
  page: async ({ page }, use) => {
    const crashes = [];
    page.on('pageerror', (e) => crashes.push(e.message));
    page.on('dialog', (d) => d.accept()); // browser confirm() boxes: answer OK
    await use(page);
    base.expect(crashes, 'JavaScript errors on the page').toEqual([]);
  },
});
const { expect } = base;

// Act as a department (BD, PROC, TECH, PM, PC, CPO), the same as picking it on the welcome screen.
async function actAs(page, role, hash = '#/dashboard') {
  await page.goto('/');
  await page.evaluate((r) => localStorage.setItem('erp-user', r), role);
  await page.goto('/' + hash);
  await page.reload(); // a fresh start, as if the person opened the app as this department
  await expect(page.locator('#who')).toContainText(DEPT[role]);
}
const DEPT = { BD: 'Business Development', PROC: 'Procurement', TECH: 'Technical', PM: 'Project Manager', PC: 'Project Control', CPO: 'CPO' };

// Go to a page of the app (hash route) and wait until it has drawn.
async function open(page, hash) {
  await page.goto('/' + hash);
  await expect(page.locator('#view')).not.toBeEmpty();
}

// The pop-up form (dialog). `submit()` presses its main button.
const dialog = (page) => page.locator('#dlg');
async function submit(page) {
  await dialog(page).locator('button[type=submit]').click();
}
// The form must stay open and show this refusal (the server said no).
async function expectRefused(page, text) {
  await expect(dialog(page).locator('.err')).toBeVisible();
  await expect(dialog(page).locator('.err')).toContainText(text);
}
// The form closed and the green message says this.
async function expectDone(page, text) {
  await expect(dialog(page)).not.toBeVisible();
  await expect(page.locator('#toast')).toContainText(text);
}

// A button in the record's action bar.
const action = (page, name) => page.locator('#acts').getByRole('button', { name });

// The "Now" step on the record's step bar.
const currentStep = (page) => page.locator('.steps').first().locator('.step.on');

// Date as yyyy-mm-dd, n days from today.
const day = (n = 0) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

module.exports = { test, expect, PDF, actAs, open, dialog, submit, expectRefused, expectDone, action, currentStep, day };
