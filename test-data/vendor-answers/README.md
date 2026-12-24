# Fake vendor letters and signed addenda (POs)

For the POs in the sample data (`npm run seed`). Upload in the project's **POs** tab. Each file ends with the values to enter. Every upload is optional; an uploaded file is listed in the project's History.

| File | PO | Letter |
|---|---|---|
| `VENDOR-01-PRJ-2605-PIL-Accepted.pdf` | PO-2605-INS-PIL-R00 | accepted |
| `VENDOR-02-PRJ-2605-CCS-Comments-price-delivery.pdf` | PO-2605-CBL-CCS-R00 | comments: Price, Delivery |
| `VENDOR-03-PRJ-2608-CCS-Acknowledged.pdf` | PO-2608-CBL-CCS-R00 | acknowledged |
| `VENDOR-04-PRJ-2607-EVG-Edit-before-ack.pdf` | PO-2607-VLV-EVG-R00 | edit asked |
| `VENDOR-05-PRJ-2609-SLP-Refused.pdf` | PO-2609-VLV-SLP-R00 | refused |
| `VENDOR-06-PRJ-2610-PIL-Request-for-variation.pdf` | PO-2610-INS-PIL-R00 | request for variation: Quantity, Delivery |
| `ADDENDUM-01-PRJ-2610-SLP-Valves-delivery.pdf` | PO-2610-VLV-SLP-R00 | addendum signed |
| `ADDENDUM-02-PRJ-2610-PIL-Instruments-qty-delivery.pdf` | PO-2610-INS-PIL-R00 | addendum signed |
| `ADDENDUM-03-PRJ-2611-CCS-Cables-price-qty.pdf` | PO-2611-CBL-CCS-R00 | addendum signed |
| `ADDENDUM-00-Any-PO-fill-in.pdf` | PO-______-R__ | addendum signed |

Remake: `node scripts/make-test-vendor-answers.js`
