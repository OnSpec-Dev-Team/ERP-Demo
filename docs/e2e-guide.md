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

Examples: removing the PDF reference check in `server/workflow/pos.js` makes script 04 fail at *not PO-2604-DOS-CDS-R00*. Removing the "unit" check in `server/workflow/tender.js` makes script 01 fail at *hand-over is refused while a BOQ line has no unit*, and the steps after it are skipped (the story cannot go on).

## Scripts
| Script | Covers |
|---|---|
| `00-pages` | Welcome screen; each department's menu (docs/access.md); every page opens without errors; pages and records of other departments are closed (screen and server); role switch. |
| `01-tender` | Stage 1, Scenario A: register (document mandatory) → Procurement can't see it → extract info + BOQ → hand-over refused for a missing unit, then BOQ locked → estimate refused with a missing price → sent to BD, leaves Procurement → submission → award → PM sees it in Ready for Award. |
| `02-award-package` | Stages 2–3: PM opens `TND-2026-0018` as a project → nobody else sees it → release refused while an item has no package → Procurement acknowledges → one RFQ per package; Technical sees it, BD never. |
| `03-rfq` | Stage 4 on `PRJ-2602` Pumps: CBE result (vendor, price, terms, payment) → refused without the offer file → Technical rejects (comment required) → Rev 1 back to Procurement with prices kept → accepted → PM approves; Rev 0 and 1 kept; Project Control read-only. |
| `04-po-approvals` | Stages 5–6 on `PRJ-2604/2605`: draft refused with PO data missing, then with another PO's PDF → make / model change waits for Technical (comment required to refuse) → PC approves, CPO rejects for price → R01 for Procurement → vendor's letter required to accept → approved once all three did → vendor comments make R01. |
| `05-client-ack` | Stages 7–8 on `PRJ-2606/2608/2609`: client rejects for the site → R01 → client not needed → vendor's acknowledgement saved in one step (file optional) → signed, binding → overdue acknowledgement recorded → vendor refuses: PO cancelled, Valves back to RFQ with the note. |
| `06-variations` | Stage 9 on `PRJ-2610/2611`: PM sends the RFV to Procurement → addendum fields only for what was asked → signed file required → PM approves: `-A01` → no "item" in a request, vendor's letter required → PM returns an addendum to Procurement. |
| `07-po-journey` | Whole journeys on `PRJ-2612`, one PO at a time, checking each department's dashboard, the PO status and the automatic signatures: Pumps CBE → TBE → PM approval → draft → sent → CPO signs, PC rejects for price → R01 → vendor, PC, CPO sign → client signs → acknowledgement → PM receives → variation → addendum `-R01-A01`; Valves → client not needed → vendor asks an edit before acknowledging → R01 full round → PM receives → project ready for shipping. Watch it: `npx playwright test e2e/07-po-journey.spec.js --headed`. |
