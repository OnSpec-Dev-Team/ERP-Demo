# Stages 5–6: PO / Contract and PO approvals

Decisions behind these rules: [next-stage.md](next-stage.md) (Stage 5 decisions 1–10, user, 15 Dec).

## Flow
```
PM approves the last package  →  PM: Release PO  →  Procurement completes the PO data  →  Project Control  →  CPO  →  waiting for client approval (Stage 7)
                                                         ↑                                     │ reject          │ reject
                                                         └──── PO data reason: Procurement edits Rev n+1 ◄────────┘
                    package / item reason: ticked packages → Procurement → Technical → PM (Stage 4) → PM releases Rev n+1
```

- **One PO per project** for now (`PO-PRJ-2604-01`), holding every package and item. It may be split per vendor later.
- **Generated, not typed:** every line comes from the **approved CBE revision** of its package: vendor, unit price, currency, rate, offered item / alternative, and each vendor's terms (offer, delivery, payment, incoterm, origin, validity). The PO value is in the project currency.
- **PM's approval is already given** through the package approvals; the internal approvals are Project Control, then the CPO.
- **Client approval is a separate stage (7)**: see [stage-07-client.md](stage-07-client.md).

## Steps and the three axes

| Step (who) | Needs from previous step | Constraints | Next |
|---|---|---|---|
| **Release PO** (PM) | Every package `approved` (Stage 4). | PM only; project active. Button shows only at `ready_for_po`. | PO Rev n made from the approved revisions; with Procurement. |
| **Complete the PO** (Procurement) | The generated PO. | PO type, delivery site, care-of, VAT **from lists**; client contract / order no. (the client's own reference, ≤ 60 chars). Partial saves allowed. All five needed to send. Data is carried into the next revision. | Project Control. |
| **Project Control approval** (PC) | A complete PO. | Approve: optional note. Reject: **reason from the list + comment**. | Approve → CPO. Reject → see routes. |
| **CPO approval** (CPO) | Approved by Project Control. | Same as Project Control. The CPO's only action in the demo. | Approve → **PO approved: waiting for client approval**. Reject → see routes. |

## Rejection routes (decided by the reason)

| Reason | Route |
|---|---|
| Price too high / over budget · Vendor not acceptable · Payment terms · Delivery time · Technical concern | **Back to RFQ.** The approver ticks the package(s) concerned. Only those open a new CBE revision with Procurement (banner: *Sent back from the PO … by …*), then Technical (TBE) and PM again. The other packages stay approved. When all are approved, PM releases **PO Rev n+1**. |
| Delivery site / care-of · Client contract no. · VAT · PO type · Other (PO data) | **Procurement edits the PO.** Rev n+1 is made at once (same lines, data carried over); Procurement fixes it and sends it to **Project Control again**. |

## Traceability
Nothing is overwritten. Each PO revision keeps its lines, vendor terms, PO data, totals, the CBE revision of every package it came from (`source`), and the Project Control and CPO decisions (result, reason, route, packages, comment, who, when). An RFQ revision opened by a PO rejection keeps the rejection in `reopen`. Every step is in the project history.

## Who sees what
- **CPO** (new role, one person): all projects read-only, no tenders, no Ready for Award. "Your work": POs waiting for the CPO.
- Project Control: unchanged (everything, read-only) plus PO approval.
- "Your work": Procurement (complete the PO), Project Control and CPO (approve), PM (release the PO).

## Files
`projects/<PRJ>/po.json` (see data-model.md). Code: `server/workflow/po.js`; tests: `test/po.test.js`.
