# Stage 8 · PO issue & vendor acknowledgement

Owner: Procurement. Starts when the project PO revision is **released** (client approved, or client approval not needed).

| Axis | Agreed |
|---|---|
| **Needs from previous step** | The released project PO revision (e.g. PO-PRJ-2605-01 Rev 01): lines, vendors, prices, terms, PO data. |
| **Constraints** | See below. |
| **Next step** | When **every** vendor PO is binding, the project goes to **Stage 9 · Handover to the Project Manager** (one handover per project, `docs/stage-09-handover.md`). Until then the project shows how many are binding (e.g. 2 / 3). |

## Constraints

1. **One PO per vendor**, generated from the released project PO: only that vendor's items, prices and terms. Nothing re-entered. A vendor supplying two packages gets one PO with both.
2. **Number:** `PO-<project no.>-<vendor code>-<package codes>`, e.g. `PO-2605-EVG-VLV Rev 00`; two packages: `PO-2605-CCS-CBL+ELP`. Vendor codes: 3 letters, kept in the master list.
3. **Issue (Procurement, per vendor):** download the vendor PO PDF (its reference on every page), sign / stamp it outside the demo, upload the file sent with the issue date and the date the answer is expected by. The reference in the file is checked (another PO or revision is refused). Vendors can be issued on different days. Overdue after the expected date.
4. **Vendor acknowledgement (Procurement records it with the date; the vendor's file is required when it accepts, with or without deviations, and optional when it rejects):**
   - **Accepted:** the vendor PO is binding.
   - **Accepted with deviations:** what deviates, from a list (delivery, price, payment, quantity, item / model, incoterm, other) + comment.
     Item / model deviations go to **Technical** first (accept or not); then the **Project Manager** decides on all deviations.
     Accepted: binding, the deviations stay recorded on the vendor PO. Not accepted: same as a rejection.
   - **Rejected:** reason from a list + comment.
5. **Rejected (or deviations not accepted):** that vendor PO is cancelled; its packages go back to **RFQ** (Procurement → Technical → PM), then a new project PO revision goes through Project Control, the CPO and the client (if needed) again, and only the new vendor's PO is issued. The other vendors' POs stay issued and untouched.
6. Every vendor PO, file, answer and decision is kept (history and documents).
7. Decided while building:
   - Technical gives its view on item / model deviations; the Project Manager always decides. To accept an item Technical did not accept, a comment is mandatory.
   - The same vendor and packages again (after a rejection): same number, next revision (`PO-2608-CCS-ELP+CBL Rev 01`). A new vendor: a new number, marked *replaces* the cancelled one.
   - A project PO revision still in approval when a vendor PO is cancelled is **withdrawn**: the next revision covers every package sent back.
   - Packages already on a live vendor PO cannot be ticked in a later Project Control / CPO / client rejection.
   - Vendor codes: `code` in `master/companies.json` (FRP, SLP, EVG, CCS, VPS, PIL, CMS, BRC, AQP, CDS).

## Where in the code
- Rules: `server/workflow/vendor-po.js` (tests: `test/vendor-po.test.js`); vendor PO PDF: `server/workflow/po-pdf.js`.
- Screen: project → **Vendor POs** tab (`vendorPoTab` in `public/app.js`).
- Data: `projects/<PRJ>/vendor-pos.json` (`docs/data-model.md`). Test steps: `docs/test-guide.md`, Scenario F.
