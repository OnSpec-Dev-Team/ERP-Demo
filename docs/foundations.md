# Foundations

These are decisions that apply to every stage of the simulation.

## 1. Purpose
- Simulate the **real workflow** so domain experts can check it and suggest changes.
- Use **fake data only**. Nothing comes from the real implementation.
- Feedback from experts is collected **outside the app** (meetings, email). The app has no comment feature.

## 2. Technology
- **Server:** a small Node.js server that reads and writes the JSON files. It is the only thing allowed to write to `data/`.
- **Screens:** plain HTML and JavaScript in the browser.
- **Start:** `npm start`, then open the browser. No database to install.
- **Language:** English only.

## 3. Departments and what they own

| Department | Code | Responsibilities in the flow |
|---|---|---|
| Business Development | `BD` | Registers tenders, extracts the data, submits bids, decides the tender status |
| Procurement | `PROC` | Item cost estimation (estimate sheet: group, vendor, price), RFQ, routing offers for technical approval, PO |
| Technical | `TECH` | No part in tenders. Sees projects once packages are released; technical review later |
| Project Management | `PM` | Technical approval; Onspec's key contact with the client and consultant (their approval or rejection) |
| Project Control | `PC` | Watches the whole cycle, over/under budget, invoices, finance reports; approves every PO |
| CPO | `CPO` | One person. Sees all projects (read-only); its only action is approving POs, after Project Control |

## 4. Users in the simulation
- There is no login. A **picker** at the top of the screen sets which department you are acting as.
- **Each department is treated as one person.** There are no individual users or assignments inside a department (`data/master/users.json` has one entry per department).
- The screens show **only the actions your department is allowed to take**, so experts can see who does what.

## 5. The three axes: how every step is defined
Every step in every stage is described with the same three parts:

| Axis | Question it answers |
|---|---|
| **Needs from the previous step** | What must already exist before this step can start? |
| **Constraints** | What rules must be met to finish this step or change the status? Who is allowed to do it? |
| **Next step** | Where does the work go next, and to which department? |

The server checks the constraints on every move. A move that breaks a rule is refused with a clear message, for example "Reason is mandatory to put the tender On hold".

## 6. Rules every stage follows
1. **Every change is logged.** Each action adds one line to the record's `history.jsonl`: who, when, what, from → to, and reason. Lines are only ever added, never edited or deleted.
2. **Mandatory reasons** are picked from a fixed list, plus a written note.
3. **Revisions, not overwrites.** When a handed-over document must change, a new revision (Rev 0, Rev 1…) is created and the old one is kept.
4. **Handed-over work is locked.** Once a step hands its output to the next department, that output can't be edited, only revised.
5. **Master data is shared.** Companies (clients, consultants, vendors), units, disciplines and currencies are kept once in `data/master/` and referenced by ID, never copied into records.
6. **One server writes the files.** Writes are atomic (write to a temp file, then rename) so a file is never half-written.
