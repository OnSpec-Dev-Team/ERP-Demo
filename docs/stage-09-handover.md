# Stage 9 · Handover to the Project Manager (built)

One handover per project, made automatically once every vendor PO is binding.

| Axis | Agreed |
|---|---|
| **Needs from previous step** | Every live vendor PO of the project **binding** (Stage 8): vendor PO, vendor answer and file, accepted deviations, offer, TBE. Cancelled vendor POs are listed as history only. |
| **Constraints** | 1. **Automatic:** when the last vendor PO becomes binding, the project appears in the Project Manager's *Your work* as **Acknowledge handover**. Nothing for Procurement to click.<br>2. **Project Manager only**, one click: confirms receipt of all binding vendor POs (listed with their deviations). Date and time recorded automatically; note optional.<br>3. Acknowledge only: nothing can be returned to Procurement at this stage.<br>4. Nothing else happens in Stage 9 (no kick-off, vendor documents, milestones or advance payment). |
| **Next step** | **Ready for shipping (Stage 10)**, built later. Project Manager owns the project; Procurement and Technical keep read access; nothing waits on them until Shipping is agreed. |

Changes Stage 8: binding vendor POs no longer move on one by one; the project waits until all are binding (`docs/stage-08-issue.md`).

## How it is built
- Server: `server/workflow/handover.js` (`ackHandover`), action `ack_handover`. When the last live vendor PO becomes binding, `vendor-po.js` sets the step to `handover`; `placement.js` puts the project in the Project Manager's work.
- Refused: anyone but the Project Manager; a project not at `handover`; any live vendor PO not binding. A second acknowledgement is refused (the step is then `shipping`).
- Stored in `project.json` → `handover` (who, when, note, the binding vendor POs with their deviations); history event `handover_acknowledged` notifies Procurement and Technical.
- Screens: *Your work* item **Acknowledge handover** (Project Manager, category *Handovers*); button on the project; the dialog lists every binding vendor PO with its accepted deviations; banner once acknowledged; step bar *09 Handover*.
- Tests: `test/handover.test.js`, `e2e/06-handover.spec.js`. Samples: `PRJ-2610` (waiting), `PRJ-2611` (acknowledged).
