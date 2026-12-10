# Stage 1: Tender

Covers the tender from the moment it arrives until it is **awarded** or **closed**.

```
Tender received ──► Extract information ──► Cost estimation ──► Submission ──► Decision
     (BD)                 (BD)            (PROC items + TECH design)   (BD)           (BD)
                            ▲                     │
                            └── returned to BD ───┘
                               (comment + new Rev)
```

Onspec always bids as **main contractor**. The external parties on a tender are the **Client** (mandatory) and the **Consultant**.

---

## Two separate ideas: Step and Status

- **Step** says where the work is: `received → extract → estimation → submission`.
- **Status** says the business state of the tender:

| Status | Meaning | Final? |
|---|---|---|
| `tendering` | **Default.** The bid is being prepared (steps received to submission) | No |
| `submitted` | BD has submitted the bid and is waiting for the client | No |
| `on_hold` | Paused. A reason is mandatory | No |
| `closed` | Stopped. A reason is mandatory | **Yes, never reopened** |
| `awarded` | Won. Opens the **Award** stage | Yes (for this stage) |

### Allowed status changes (only BD can make them)

| From | To | Required |
|---|---|---|
| `tendering` | `submitted` | Estimate complete; submission date + proof of submission |
| `tendering` / `submitted` | `on_hold` | Hold reason (from list) + note |
| `on_hold` | `tendering` / `submitted` | Resume note + **the step to go back to** (chosen by BD, see below) |
| `tendering` / `submitted` / `on_hold` | `closed` | Close reason (from list) + note |
| `submitted` | `awarded` | Award letter / LOA file, award value, award date, final awarded BOQ Rev |

Any other change is refused.

**Resuming from hold:** BD picks the step to return to. It can be Tender received, Extract information, Cost estimation, or the step the tender was on before the hold. A resume note is mandatory. Going back to Extract information creates a new BOQ Rev. The history records the hold reason, how long the hold lasted, and the step it resumed at.

**Closed is final.** If the client tenders the same job again, BD opens a **new** tender and can link it to the old one, copying its data.

---

## Step 1: Tender received
**Who:** BD only.

| Axis | Definition |
|---|---|
| **Needs from previous** | Nothing. This is the entry point (an invitation from the client by email, portal or letter) |
| **Constraints** | Mandatory: tender name, client (from the company list), client's tender reference, submission deadline, at least one tender document.<br>Onspec's number is created automatically: `TND-2026-0001` (year + running number that restarts each year).<br>Status starts as `tendering`. |
| **Next step** | Extract information (BD) |

**Deadline rules**
- **Changing the deadline:** BD can change it at any time. A reason is mandatory, and the client's extension letter can be attached. Old and new dates are kept in the history.
- **Reminders:** sent to BD 7 and 2 days before the deadline. These numbers are settings that can be changed.
- **Overdue:** if the deadline passes and the tender is still `tendering`, it is flagged **Overdue**. BD must extend the deadline, put the tender on hold, or close it. Overdue is a flag, not a status.

---

## Step 2: Extract information
**Who:** BD.

| Axis | Definition |
|---|---|
| **Needs from previous** | The tender record and its documents |
| **Constraints** | Fill in:<br>• **Design in scope?** yes / no. If yes, Technical prices the engineering design in Step 3.<br>• **Scope:** a short description and at least one discipline (piping, electrical, civil, mechanical, instrumentation…)<br>• **Key dates and parties:** Consultant, site visit date, clarification deadline, project duration, expected start<br>• **BOQ:** imported from the **Excel template** (item no., description, discipline, unit, quantity), then reviewed and edited on screen. Every line needs a discipline, a unit, and a quantity greater than 0.<br>Commercial terms (bonds, retention, LDs) are **not** captured at this stage. |
| **Next step** | BD hands the BOQ over to Cost estimation. Procurement is notified, and Technical too if design is in scope. That BOQ Rev is now **locked**. |

**BOQ revisions**
- The first BOQ is **Rev 0**.
- Each client addendum or clarification that changes the BOQ creates a **new Rev**, with the addendum file attached.
- A change after handover, whether from an addendum or a BD correction, also creates a new Rev, and Procurement is notified.
- Lines are compared between revisions: added, removed, changed, or unchanged. Unchanged lines keep their pricing. Added and changed lines must be priced again.

---

## Step 3: Cost estimation
**Who:** Procurement (items) and, **in parallel**, Technical (engineering design, only when BD marked *design in scope* in Step 2).

**Technical's part (design estimate):**
- Technical enters design lines (discipline, description, amount in the tender currency) and completes them.
- The design total is added to the item cost **before** the markups.
- Technical can also return the tender to BD with a comment.
- The estimate is **complete only when both parts are complete**: items (Procurement) and design (Technical, if in scope). Whichever finishes last moves the tender to Submission.

**Procurement's part (items):**

| Axis | Definition |
|---|---|
| **Needs from previous** | A locked BOQ Rev |
| **Constraints** | **Procurement works with BD only; no technical approval.** One **estimate sheet** (decided after the first demo review, replacing per-vendor quote records):<br>• Every item gets a **group** (same master list as packages: GRP Piping, Valves, Pumps…) and a **unit price**.<br>• Every group gets **one vendor** (picked from the vendor list: just a name/reference) and the **currency** of its prices.<br>• **Exchange rate** per foreign currency, typed on the sheet. When the estimate is **sent to BD**, the rates are frozen with that date: each estimate sent keeps its own rates.<br>• **Markups:** Procurement adds overhead %, contingency % and margin % to reach the **final tender price**.<br>• **No approval step**, no minimum number of vendors.<br>• The sheet can be saved partly at any time. **Send to BD** only when every item has a group and a price, every group a vendor, and every foreign currency a rate. |
| **Next step** | Estimate complete → back to BD for Submission. |

**Returning to BD:** if the BOQ is unclear or incomplete, Procurement returns it to BD with a **mandatory comment**. BD fixes it as a **new BOQ Rev** and hands it over again. The return is logged in the history.

---

## Step 4: Submission
**Who:** BD.

| Axis | Definition |
|---|---|
| **Needs from previous** | A complete estimate on the **latest** BOQ Rev |
| **Constraints** | Submission date and proof of submission (file) are mandatory.<br>Not allowed if a newer BOQ Rev exists that has not been estimated. |
| **Next step** | Status → `submitted`. Then the decision: `awarded`, `on_hold` or `closed`. |

---

## Decision: Awarded → hands over to the Award stage
**What the Award stage receives from this stage:**
- The tender record with the client, consultant, scope and disciplines
- The **Letter of Award / LOA** file
- The **award value** and **award date**. The award value may differ from the submitted price after negotiation.
- The **final awarded BOQ Rev**, with its estimate sheet (group, vendor, price per item)

---

## Reason lists (starting set, experts can change these)

**Hold reasons:** Client revising scope · Funding / budget pending · Waiting for clarification answers · Client postponed the tender · Internal decision · Other

**Close reasons:** Lost on price · Lost on technical evaluation · Cancelled by client · Not submitted (no-go decision) · Deadline missed · Other

---

## Open points
| # | Point | Decision |
|---|---|---|
| 1 | Negotiation after submission | **Closed.** Negotiation is part of the Tender stage. The award records the final result: award value and the awarded BOQ revision. BD has no role after award. |
| 2 | Reuse tender-stage vendors and prices later in procurement | The estimate groups pre-fill the project's packages; vendor and price per item travel in the award handoff. Use in RFQ: decide in Stage 4. |
| 3 | Who receives deadline reminders | BD (departments are treated as one person each). |
