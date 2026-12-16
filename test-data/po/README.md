# Sample POs and client answers (fake data, PDF)

Rebuild with `node scripts/make-test-po.js` (seeds a temporary copy of the sample data and exports every PO revision with the app's own PDF renderer, then writes the client letters).

| File | What |
|---|---|
| `PO-PRJ-2605-01_Rev_00_rejected.pdf` / `_Rev_01_pc.pdf` | PO rejected by Project Control (client contract no.), then the fixed revision |
| `PO-PRJ-2606-01_Rev_00_client.pdf` | PO with the client |
| `PO-PRJ-2607-01_Rev_00_released.pdf` | Client approval not needed: ready for PO issue |
| `CLIENT-01-Approved.pdf` | Upload with **Record the client's answer → Approved** |
| `CLIENT-02-Approved-with-comments.pdf` | **Approved with comments** (FAT procedure, calibration certificates) |
| `CLIENT-03-Rejected-vendor-not-on-list.pdf` | **Rejected**, reason *Vendor not on the client's approved vendor list*, tick Instrumentation |
| `CLIENT-04-Rejected-VAT.pdf` | **Rejected**, reason *VAT* (Procurement edits the next revision) |
