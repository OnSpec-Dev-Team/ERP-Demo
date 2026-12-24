# Access: who sees what

Each department sees only the records of its own job. Each department acts as one person (no individual users).
The **server enforces** these rules on every read and action (`server/workflow/access.js`); the screens only show what the server allows. A direct link outside a department's access is refused with a message explaining why.

| Department | Menu | Tenders | Ready for Award | Projects |
|---|---|---|---|---|
| **Business Development** | Tenders, Workflow | **All**: tendering, estimation, submission, status (incl. awarded / closed) | No | **No access after the award** (it doesn't even see which project picked its tender up) |
| **Procurement** | Tenders, Projects, Workflow | **Only while at cost estimation** (works with BD only, no technical approval) | No | **Only after PM releases all packages**; then acknowledges them |
| **Technical** | Projects, Workflow | **None** (no part in tender to award) | No | Only after PM releases all packages (technical approval comes in Stage 4) |
| **Project Manager** | Ready for Award, Projects, Workflow | No (only the tender documents carried into its projects) | Yes | **All** |
| **Project Control** | Everything | All, read-only | Yes, read-only | All, read-only; **approves every PO revision** (Stage 6, with the vendor and the CPO) |
| **CPO** | Projects, Workflow | No | No | All, read-only; its **only action is approving PO revisions** (in parallel with Project Control) |

- **Workflow** page (map of stages and rules, no records): everyone.
- **Dashboard** and **Notifications**: everyone, each built only from the records the department can see (`server/workflow/feed.js`). A notification reaches a department when the event's `notify` list names it; deadlines (tender deadline near or passed, client answer overdue) are added for the department that holds the record. Read marks and preferences are kept per department in `data/notifications/<DEPT>.json`.
- **Welcome screen** (`GET /api/overview`): shows each department's waiting count only, no record details.
- **Tender documents** can be downloaded with the tender, or with a project opened from that tender.
- Visibility follows the step: e.g. when Procurement completes its estimate (step moves to submission) or returns the tender to BD, the tender leaves Procurement's list.
- Home page per department: the first menu entry.

## Stored in the record: `visible_to` and `action_by`
Every `tender.json` and `project.json` carries two fields, worked out on every save from its status and step (`server/workflow/placement.js`):

- `visible_to`: departments that see it in their lists and can open it. The server checks this on every read.
- `action_by`: departments that must act now. It drives "Your work".
- Recomputed at server start too, so records saved under older rules are corrected without a reseed.

| Tender | visible_to | action_by |
|---|---|---|
| tendering · received / extract / submission | BD, PC | BD |
| tendering · estimation | BD, PC + PROC until it **sends the estimate to BD or returns the tender** | PROC |
| submitted, on hold | BD, PC | BD |
| awarded, closed | BD, PC | none (PM picks awarded ones from Ready for Award) |

| Project | visible_to | action_by |
|---|---|---|
| packaging, not yet released | PM, PC, CPO | PM |
| packages released (any later step) | PM, PC, CPO, PROC, TECH | procurement_ack: PROC · rfq: whoever has a package waiting (PROC CBE result, TECH TBE, PM approval) · po: whoever a PO waits on (PROC draft / vendor answer / acknowledgement / addendum, TECH make-model check, PC and CPO approvals, PM client, receipt of binding POs and variations); POs run alongside RFQ · shipping: none |
| on hold | as above | PM |

## Open points
| # | Point | Status |
|---|---|---|
| 1 | Should Procurement keep read-only access to tenders it estimated (to see won / lost)? | Decided **no** for now. |
| 2 | Technical's project access will gain actions in Stage 4 (technical approval with PM). | With Stage 4. |
