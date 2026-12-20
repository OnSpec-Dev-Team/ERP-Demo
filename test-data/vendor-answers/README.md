# Fake vendor answers (Stage 8)

For the vendor POs in the sample data (`npm run seed`). Upload with **Vendor POs → Record the vendor's answer**. Each letter ends with the values to enter.

| File | Vendor PO | Answer |
|---|---|---|
| `VENDOR-01-PRJ-2607-EVG-Accepted.pdf` | PO-2607-EVG-VLV Rev 00 | accepted |
| `VENDOR-02-PRJ-2607-CCS-Deviation-delivery.pdf` | PO-2607-CCS-CBL Rev 00 | accepted with deviations: Delivery |
| `VENDOR-03-PRJ-2608-CCS-Deviation-price-payment.pdf` | PO-2608-CCS-ELP+CBL Rev 00 | accepted with deviations: Price, Payment terms |
| `VENDOR-04-PRJ-2608-PIL-Accepted-with-comment.pdf` | PO-2608-PIL-INS Rev 00 | accepted |
| `VENDOR-05-PRJ-2609-SLP-Deviation-item-incoterm.pdf` | PO-2609-SLP-VLV Rev 00 | accepted with deviations: Item / model, Incoterm |

Remake: `node scripts/make-test-vendor-answers.js`
