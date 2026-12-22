# Fake vendor letters (POs)

For the POs in the sample data (`npm run seed`). Upload in the project's **POs** tab. Each letter ends with the values to enter.

| File | PO | Letter |
|---|---|---|
| `VENDOR-01-PRJ-2605-PIL-Accepted.pdf` | PO-2605-INS-PIL-R00 | accepted |
| `VENDOR-02-PRJ-2605-CCS-Comments-price-delivery.pdf` | PO-2605-CBL-CCS-R00 | comments: Price, Delivery |
| `VENDOR-03-PRJ-2608-CCS-Acknowledged.pdf` | PO-2608-CBL-CCS-R00 | acknowledged |
| `VENDOR-04-PRJ-2607-EVG-Edit-before-ack.pdf` | PO-2607-VLV-EVG-R00 | edit asked |
| `VENDOR-05-PRJ-2609-SLP-Refused.pdf` | PO-2609-VLV-SLP-R00 | refused |
| `VENDOR-06-PRJ-2610-PIL-Request-for-variation.pdf` | PO-2610-INS-PIL-R00 | request for variation: Quantity, Delivery |

Remake: `node scripts/make-test-vendor-answers.js`
