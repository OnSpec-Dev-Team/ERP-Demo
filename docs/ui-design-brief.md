# UI/UX design brief: EPC workflow ERP (demo)

For the UI/UX designer. It explains **what the system does, who uses it and what each screen must let them do**, without code. The working demo (plain HTML, functional, not designed) is the reference for behaviour. Your job is the look, layout and interaction. All data in the demo is fake.

Deeper rules per stage, if you need them: `docs/stage-01-tender.md` … `docs/stage-05-po.md`, `docs/access.md`.

---

## 1. What the product is
An ERP for an **EPC contractor** (Engineering, Procurement, Construction). It follows one job from the **tender** (the client invites us to bid) to **paying the vendors**:

```
1 Tender → 2 Award → 3 Package → 4 RFQ & evaluation → 5 PO / Contract → 6 PO approvals → 7 Client approval → 8 PO issue & vendor ack. → 9 Handover to PM → 10 Shipping → 11 Payment
                                                                                    built ▲ up to here          planned ▶
```

The core idea: **every record moves step by step between departments**. At any moment the system knows *where* a record is (its step), *who must act now*, and *what they are allowed to do*. The UI must make those three things obvious.

## 2. Users (roles)
There is no login in the demo; a welcome screen picks the role and the role menu in the top bar ("Acting as · switch role") switches it. **Each department acts as one person.**

| Role | What they do | Sees |
|---|---|---|
| **Business Development (BD)** | Registers tenders, extracts data, imports the BOQ, submits bids, records the result (awarded / hold / closed) | All tenders. Nothing after the award |
| **Procurement (PROC)** | Prices the tender (cost estimate); after the award: acknowledges packages, enters vendor results (CBE), completes the PO | Tenders only while estimating; projects once packages are released |
| **Technical (TECH)** | Technical review of vendor offers (TBE): accept / reject | Projects once packages are released |
| **Project Manager (PM)** | Opens the project from an awarded tender, groups items into packages, gives final approval of each package, releases the PO | Ready for Award + all projects |
| **Project Control (PC)** | Watches everything; approves every PO | Everything, read-only, plus PO approval |
| **CPO** | Final internal approval of POs (its only action) | All projects, read-only (no tenders) |

**Design rule:** a role only sees the buttons it may use now. The server refuses anything else, so a hidden button is never "just disabled for style".

## 3. Global layout (current demo)
- **Top bar:** product name · main menu (Dashboard, then by role: Tenders, Ready for Award, Projects, Workflow) with a count of what waits for you on each · bell with unread notifications · role menu ("Acting as · switch role") · exit to the welcome screen.
- **Implemented design:** the demo now follows the canvas "OnSpec EPC ERP UI redesign" (Welcome, Dashboard, Notifications, Tenders, Tender detail, Ready for Award, Projects, project RFQ / PO / client approval, Workflow).
- **Stage bar** under it: the 11 stages, showing which are built (live), next and planned.
- **Workflow cycle page:** a map of all stages and their rules (no records). Visible to everyone.

## 4. Screens

### 4.1 Tenders list (BD, Procurement, Project Control)
- KPI tiles that double as filters (counts by status: tendering, submitted, on hold, awarded, closed, overdue…).
- **"Your work"** panel: only the tenders waiting for *this* role, with a one-line "what to do" (e.g. "Cost estimation: price 12 items").
- Table: number, name + client ref, client, status badge, step, **With** (who holds it now: this shows BD where the bottleneck is), deadline (with reminder / overdue badges), BOQ revision, tender price.
- BD: **+ Register tender** button.

### 4.2 Tender detail
Header: number, client, name, status badge, **step tracker** (Tender received → Extract information → Cost estimation → Submission → Decision), banners (on hold, closed, awarded, deadline reminder, returned to BD with comment).
**Action bar:** only the actions allowed now (see 5.1).
Tabs:
- **Overview:** the current step with its three axes (*needs from previous step*, *constraints*, *next step*), and tender data.
- **BOQ** (bill of quantities): lines (item no., description, discipline, unit, qty) per **revision** (Rev 0, 1, 2…). Import from Excel with a warnings report; manual add/edit before hand-over; locked after hand-over.
- **Cost estimation:** Procurement's estimate sheet: per item a group, unit price; per group a vendor and currency; exchange rates; markups (overhead, contingency, margin) → tender price. **One estimate per BOQ revision**, all kept and viewable.
- **Documents:** invitation, specs, drawings, addenda, submission receipt, award letter. Download links.
- **History:** every event, who and when, with comments.

### 4.3 Ready for Award (PM, Project Control)
Awarded tenders not yet opened as projects → **Open project** (one click).

### 4.4 Projects list (all project roles)
"Your work" panel per role (acknowledge packages, enter CBE result, technical review, final approval, release PO, complete PO, approve PO) + table: project, name, client, status, step, contract value, award date.

### 4.5 Project detail
Header: project number, client, source tender, status badge, **project step tracker** (Open project → Packaging → Procurement acknowledgement → RFQ & evaluation → Release PO → PO & approvals → Client approval), banners, action bar.
Tabs:
- **Overview:** current step (three axes) + project data (contract value, award date, letter of award, awarded BOQ, estimated cost, scope).
- **Items:** the awarded BOQ with estimated costs.
- **Packages (PM):** assign every item to a package (category from a master list: GRP piping, valves, pumps, cables…). Shows package totals and items without a package. Released packages get a revision and are locked.
- **RFQ & evaluation:** see 4.6.
- **PO:** see 4.7.
- **Documents:** project documents (vendor offers, TBE files) with **For** = package · revision · vendor; plus the tender's documents read-only.
- **History.**

### 4.6 RFQ & evaluation tab (Procurement → Technical → PM)
One RFQ per package. Vendors are contacted **outside the system**; Procurement enters the agreed result.
- **Package summary table:** package, items, status (with Procurement / Technical / PM / approved), who has it, revision, estimated cost, CBE cost, difference vs estimate (green below, orange above).
- **Revisions table** of the selected package: Rev, sent date + Procurement note, vendors, cost, Technical decision (with comment and file), PM decision. Any old revision opens **read-only**.
- **CBE result sheet** (Procurement edits; others read):
  - KPI cards: estimated, CBE cost, vs estimate, number of vendors.
  - **Items:** per item vendor (list), unit price, currency, total, cost in project currency. Items can be **split across vendors**. Under each item: **Offered item / alternative** (as specified, or an alternative with make/model, changed description and *what is different*: size, rating, material… shown highlighted in amber for reviewers).
  - **Vendors in this revision:** per vendor offer ref, offer date, offer file (upload), **delivery** (number + unit + "counts from" list, or ex-stock), **payment terms** (dialog: common presets or a plan of % + when + days + method rows adding to 100%, plus bank guarantee; shown as a sentence), incoterm (list), country of origin (list), valid until.
  - Exchange rate per foreign currency, note to Technical / PM.
  - Buttons: Save · **Send to Technical →**. Technical: **Reject** (comment required, file optional) / **Technically accepted →**. PM: **Return to Procurement** (comment required) / **Approve (final)**.
- A rejection or return reopens the package as the **next revision** for Procurement, with the comment shown in a coloured banner.

### 4.7 PO tab (Procurement → Project Control → CPO)
One PO per project, generated from the approved packages: `PO-PRJ-2604-01 Rev 00`.
- **Revisions table:** Rev, how it was made (released by PM from packages X Rev n… / edit of Rev n), sent date, value, Project Control decision, CPO decision (result, reason, comment, route), status. Old revisions open read-only.
- **PO data** (Procurement fills, all from lists except the client's reference): PO type (PO / Contract), delivery site, care-of, client contract no., VAT.
- KPI cards: PO value, vs tender estimate, contract value, left from contract value.
- **Items grouped by package** (with the approved CBE revision each came from), alternatives highlighted.
- **Vendor terms** per package and vendor, with offer file links.
- Buttons: Procurement Save · **Send to Project Control →**. Project Control: Reject / **Approve: send to the CPO →**. CPO: Reject / **Approve (final)**.
- **Reject dialog:** reason (list) + comment (required) + package checkboxes. The reason decides the route:
  - price / vendor / payment / delivery / technical → ticked packages go back to RFQ (Procurement → Technical → PM), then PM releases the next PO revision;
  - site / care-of / client contract no. / VAT / PO type / other → Procurement edits the next PO revision, which goes to Project Control again.

### 4.8 Client approval (Project Manager, in the PO tab)
- **Download PDF** of any PO revision (the PO as the client sees it; references block + PO reference in the footer of every page); a PDF link on each revision row and in the approval dialogs.
- **Client** column in the revisions table and a *Client approval* block: not needed (reason) / sent date + PO PDF link + answer expected by (**Overdue** flag) / answer, date, client's file, reason and route.
- Buttons after the CPO approves: **Client approval not needed** · **Send to the client for approval →**. While with the client: **Record the client's answer**.
- Answer dialog: result (Approved / Approved with comments / Rejected), date, file, reason (rejected), packages (package / item reasons), comment.

## 5. Actions and what they require
Every status change has the same pattern: **button → dialog → required inputs → confirmation toast → history entry**.

### 5.1 Tender (BD unless noted)
| Action | Required |
|---|---|
| Register tender | Name, client (list), client's reference, deadline, currency, ≥ 1 document |
| Edit information | Consultant (list), scope text, disciplines (checkboxes), dates |
| Import BOQ Excel | File (shows warnings: rows skipped/fixed) |
| Hand over to Cost estimation | BOQ valid (every line complete) |
| New BOQ revision | Cause (client addendum…), note, optional file |
| Send to BD (Procurement) | Every item priced, every group has a vendor, exchange rates |
| Return to BD (Procurement) | Comment |
| Record submission | Date (not after deadline) + proof file |
| Awarded | Value, date, award letter file, awarded BOQ revision |
| Put on hold / Close | Reason (list) + note. Closed is final |
| Resume | Note + step to go back to |
| Change deadline | New date + reason (+ optional client letter) |
| Re-tender | Creates a new tender linked to a closed one |

### 5.2 Project
| Action | Who | Required |
|---|---|---|
| Open project | PM | — (one click) |
| Save packages / Release packages as RFQ | PM | Every item in a package |
| Reopen packaging | PM | Reason + note (only before Procurement's first CBE) |
| Acknowledge packages | Procurement | — |
| Save CBE / Upload offer / Send to Technical | Procurement | To send: every item has vendor + price + currency; every vendor has all terms + offer file; offer date not future; validity not expired; rates |
| TBE accept / reject | Technical | Comment when rejecting; optional file |
| Approve / Return | PM | Comment when returning |
| Release PO | PM | All packages approved |
| Save PO / Send to Project Control | Procurement | All PO data filled |
| Approve / Reject PO | Project Control, then CPO | Optional note / reason + comment (+ packages for package reasons) |
| Client approval not needed | PM | Reason from the list |
| Send to the client | PM | Upload of the PO PDF sent (must be this revision), sent date (not future), answer expected by |
| Record the client's answer | PM | Result, date, client's file; comment unless approved; reason (+ packages) when rejected |
| Put on hold / Resume / Close project | PM | Reason + note |

## 6. Statuses and badges to design
- **Tender status:** Tendering · Submitted · On hold · Awarded · Closed. Flags: **Overdue**, deadline reminder (days left).
- **Tender step:** Tender received · Extract information · Cost estimation · Submission.
- **Project status:** Active · On hold · Closed.
- **Project step:** Packaging · Procurement acknowledgement · RFQ & evaluation · Ready for PO · PO & approvals · Client approval · Ready for PO issue.
- **RFQ package status:** Procurement: CBE result · Technical review (TBE) · PM final approval · Approved.
- **PO revision status:** Procurement: complete the PO · Project Control approval · CPO approval · Approved (PM to decide on client approval) · With the client · Ready for PO issue · Rejected.
- **Decisions:** accepted / approved (green) · rejected / returned (orange) · waiting (grey).
- **Money:** green when below estimate, orange when above; always show the currency.

## 7. Principles the design must keep
1. **"Who has it now" everywhere.** Lists show a *With* column; detail pages show a banner and highlight the current step.
2. **"Your work" first.** Each role lands on what is waiting for them.
3. **Only allowed actions** are shown; the main forward action is the primary button (→).
4. **Minimise free text.** Use lists, pickers and presets wherever possible (vendors, currencies, delivery, payment terms, incoterms, countries, reasons, sites, VAT). Free text is only for: references printed on other parties' documents (offer ref, client contract no.), notes and comments.
5. **Every rejection carries a reason and a comment**, and the comment is shown prominently to whoever must fix it.
6. **Nothing is ever overwritten.** BOQ, estimates, CBE results and POs are **revisioned** (Rev 0, 1, 2…); every revision, decision, comment and file stays viewable and tied to its revision. Revision tables + read-only history views are a core pattern.
7. **Three axes per step** (needs from previous step, constraints, next step) are shown on the Overview tab so domain experts can comment on the process.
8. Dense tables are normal (BOQs have dozens of lines; real vendor lists are ~7,000 entries): plan for search, sticky headers and wide tables.

## 8. Not built yet (design can anticipate)
Stage 8 PO issue & vendor acknowledgement · 9 Handover to PM (invoiced vs received, variations) · 10 Shipping (documents, customs, delivery to site) · 11 Payment (vendor payments by payment terms; warning at 90% of contract value). Real login and notifications are also out of the demo.

## 9. How to see it running
Ask the team for the link on the office network, or run it locally (`npm run seed`, `npm start`, then open http://localhost:3100). Switch roles with **Acting as**. Good sample records:
- `TND-2026-0001`: a tender taken all the way to award (with a BOQ revision from a client addendum).
- `PRJ-2601`: RFQ in every state (approved after a rejection, waiting for Technical, waiting for PM, returned).
- `PRJ-2604`: all packages approved, ready to release the PO.
- `PRJ-2605`: a PO rejected once and fixed, waiting for Project Control.
- `PRJ-2606`: PO with the client, answer overdue.
- `PRJ-2607`: client approval not needed, ready for PO issue.
- `docs/test-guide.md`: step-by-step scenarios.
