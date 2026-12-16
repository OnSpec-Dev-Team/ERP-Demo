# Stage 5 (PO / Contract): input from the user and decisions — built (rules: [stage-05-po.md](stage-05-po.md))

Stage 4 is built and merged ([stage-04-rfq.md](stage-04-rfq.md), decisions in [stage-04-decisions.md](stage-04-decisions.md)). A project whose packages are all approved is at `step: "ready_for_po"`.

## Already in place
- **Approved CBE result per package:** `projects/<PRJ>/rfq.json` → last revision of each package with status `approved`: vendor, unit price and currency per item (items can be split across vendors), offered item / alternative, and each vendor's terms (offer ref, date, file, delivery, payment terms, incoterm, origin, validity), exchange rates, TBE and PM decisions.
- **Reference:** [reference-flow.md](reference-flow.md) steps 7–10 and the PO number pattern.

## Given by the user (15 Dec), to build
1. **Release PO button for PM.** When PM approves the **last** package of the project, a **Release PO** button shows (clickable) for PM.
2. **PO approval cycle for the whole project:** PM (already approved, through approving every package) → **Project Control** → **CPO**.
   - **New role: CPO** (one person in reality). Sees everything (read-only); its **only action is approving POs**.
3. **Full traceability, tender to PO.** Every revision, every comment and every file is kept and attached to the revision it belongs to, across the whole workflow. Nothing is overwritten.
   - Checked on 15 Dec. Tender: BOQ revisions (`boq/rev-N`), an estimate per BOQ revision (`estimate/rev-N`), history events with `boq_rev` (now also on `estimate_saved`), addendum linked to its revision. Project: RFQ revisions with their TBE / PM decision, comment and file; offer and TBE files now tagged with package, revision and vendor (Documents tab → "For").
   - Every new stage keeps the same rule (PO revisions, approval comments, files per revision).

## Decided
| # | Question | Decision |
|---|---|---|
| 1 | How are POs formed? | **One PO per project**, holding all its packages and items (each item keeps its approved vendor, price and terms), **generated automatically from what Technical and PM approved**, nothing re-entered. Kept simple for now; may be split later (e.g. per vendor). If anything is rejected or commented on during approval, **the PO is edited** (new PO revision). (User, 15 Dec) |
| 2 | Rejection / approval notes on a PO | **Reason from a dropdown** (commercial, technical, …: list to finalise) **plus a comment** on rejection; an **optional note** on approval. |
| 2a | Case: rejection about the **packages / items** (price, or rarely technical) | **Back to Procurement and the Stage 4 loop again** (Procurement → Technical TBE → PM): every change to packages / items needs Technical and PM approval. Then the PO is regenerated as a new revision. |
| 2b | Case: rejection about the **PO itself** (delivery address / care-of, client contract no., VAT, T&C, PO vs Contract) | **Procurement edits the PO** → PO Rev n+1 → **Project Control again**, then CPO. No Technical / PM review (items unchanged). |
| 3 | One PO rejected while others approved? | Not applicable: one PO per project, approved or rejected as a whole. |
| 4 | Does Procurement add anything before approval? | **Yes.** Release PO puts the generated PO with **Procurement**, who completes the PO data (picked from lists where possible: PO or Contract, delivery site / care-of, VAT, T&C revision; client contract no.) and **sends it to Project Control**. |
| 4a | Stages renamed | **6 PO approvals** = internal only (PM already approved → Project Control → CPO). **7 Client approval** is a separate later step (client / consultant, via PM). Then 8 PO issue & vendor ack., 9 Handover to PM, 10 Shipping, 11 Payment. |
| 5 | PO fields Procurement completes | **Type** (PO = supply only / Contract = vendor also executes on site, from a list), **delivery site + care-of** (from the project's site list), **client contract / order no.** (the client's own reference) and **VAT** (from a list). Everything per item comes from the approved CBE. No T&C revision or PO date field for now. |
| 6 | PO number | **PO-PRJ-2601-01 Rev 00**: project number + running number + revision (Rev 01, 02… after each edit). |
| 7 | Rejection reasons (Project Control, CPO) | The reason decides the route. **Back to the RFQ loop** (Procurement → Technical → PM): price too high / over budget, vendor not acceptable, payment terms, delivery time, technical concern. **Procurement edits the PO** (then Project Control again): delivery site / care-of, client contract no., VAT, PO type, other. Comment always required. |
| 8 | Which packages reopen on a package/item rejection? | **The approver ticks the package(s) concerned.** Only those reopen as a new CBE revision (Procurement → Technical → PM); the others stay approved. Once all are approved again, PM releases the PO again → **PO Rev 01**. |
| 9 | CPO access | **All projects, read-only** (no tenders, no Ready for Award: the CPO's job starts after the award). "Your work" lists POs waiting for CPO approval; approving POs is its only action. |
| 10 | After the CPO approves | Project step **"PO approved: waiting for client approval"** and it stops there until Stage 7 (Client approval) is built. No PO PDF for now. |

# Stage 7 (Client approval): decisions — built (rules: [stage-07-client.md](stage-07-client.md))

| # | Question | Decision |
|---|---|---|
| 1 | Who decides whether a PO needs client approval, and when? | **The Project Manager, per PO, after the CPO approves**: *needed / not needed* (reason from a list when not needed). Matches the reference (no fixed rule, set per PO by PM). |
| 2 | Who approves on the client side? | **Not modelled** (client / consultant doesn't matter). The Project Manager only records **"Sent to client for approval"** when the project needs it. The system **generates the PO as a PDF** (any revision can be exported, like other files) and logs it with the send date: one row per sending, with the exact PDF sent. Sample PO PDFs go in `test-data/po/` in the repo. |
| 3 | How does the client's answer come back? | **The Project Manager records it with the client's file** (letter or signed PO): **Approved** / **Approved with comments** / **Rejected**. Rejected needs a reason from the list + comment, routed like internal rejections (package / item → ticked packages back to RFQ; PO data → Procurement edits the next PO revision). |
| 4 | Client rejection: routes and what follows | **Same reasons and routes as Project Control / CPO**, plus one client-only reason: **Vendor not on the client's approved vendor list** → ticked packages back to RFQ (Procurement picks another vendor → Technical → Project Manager). The new PO revision then follows the normal cycle: Procurement → **Project Control → CPO** → Project Manager sends it to the client again. |
| 5 | Chasing the client | When sending, the Project Manager enters the **sent date** and the **answer expected by** date. Every action carries its own date (sent, answer received). Lists show "with client since … · answer expected by …"; once that date passes it is flagged **Overdue** in the Project Manager's work. No automatic reminders. |
| 7 | Sending (user, 16 Dec) | The Project Manager **uploads the PO PDF that was sent** (downloaded from the PO tab). The PDF shows its references everywhere they are needed (footer on every page, references block: tender, award, packages, offers, TBE, approvals, superseded revisions); the upload is checked against the revision. |
| 6 | Client approval not needed | Project Manager picks *Not needed* with a reason from a list (e.g. not required by the contract, below the client's threshold, client waived it) → PO goes to Stage 8. |
