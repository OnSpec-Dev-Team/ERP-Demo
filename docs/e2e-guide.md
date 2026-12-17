# E2E tests (Playwright)

The browser does the work of each department, the same way you test by hand, and checks the agreed rules at each step.

## How it runs
- `npm run e2e` starts its **own** server: port **3199**, folder `data-e2e/`, fresh sample data each run. Your `data/` and a running `npm start` (port 3100) are not touched.
- The scripts are in `e2e/`, run in file order (00, 01, …), one at a time.
- Any JavaScript error on the page fails the test, even if every step passed (`e2e/helpers.js`).
- On a failure: a screenshot and a trace (each click, replayable) are saved in `test-results/`; `npm run e2e:report` opens the report.

## Windows / VS Code (one time)
```
npm install
npx playwright install chromium
```

## Run
| Command | What you get |
|---|---|
| `npm run e2e` | All scripts, browser hidden (fast). |
| `npm run e2e:headed` | All scripts, browser visible, in slow motion (600 ms per action). |
| `npx playwright test e2e/01-tender.spec.js --debug` | One action per click on *Step over*: full control. |
| `npx playwright test e2e/01-tender.spec.js --headed` | One script, visible. |
| `npx playwright test --ui` | Step-by-step runner: pick a test, watch each action, see the page before/after. Best for learning. |
| `npm run e2e:report` | Report of the last run, with screenshots of failures. |

## How a test finds a bug
Each step checks **the rule**, not only that a button works:
- **Refusal expected**: do the wrong thing (no document, a line without a unit, a missing price) and expect the form to stay open with the reason. If the server lets it through, the test fails.
- **Who sees what**: the next department must see the record after hand-over and must not see it before (screen and server, `403`).
- **Where it goes next**: step bar, status, and the record leaving or entering a department's list.

Example: removing the "unit" check in `server/workflow/tender.js` makes script 01 fail at *hand-over is refused while a BOQ line has no unit*, and the steps after it are skipped (the story cannot go on).

## Scripts
| Script | Covers |
|---|---|
| `00-pages` | Welcome screen; each department's menu (docs/access.md); every page opens without errors; pages and records of other departments are closed (screen and server); role switch. |
| `01-tender` | Stage 1, Scenario A: register (document mandatory) → Procurement can't see it → extract info + BOQ → hand-over refused for a missing unit, then BOQ locked → estimate refused with a missing price → sent to BD, leaves Procurement → submission → award → PM sees it in Ready for Award. |
