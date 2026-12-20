'use strict';
// Where a record is shown and for whom. Worked out on every save and stored in the record's
// own JSON (tender.json / project.json) as:
//   "visible_to": departments that see it in their lists and can open it
//   "action_by":  departments that must do something now ("Your work")
// The server checks visible_to on every read (access.js); the screens use action_by.

const ALWAYS = ['BD', 'PC'];           // tenders: BD owns them, Project Control reads everything
const ALWAYS_PRJ = ['PM', 'PC', 'CPO']; // projects: PM owns them, Project Control and the CPO read everything

// t = tender.json, est = estimate of the current BOQ revision (or null)
function tenderPlacement(t, est) {
  const visible = [...ALWAYS];
  let action = [];
  if (t.status === 'tendering') {
    if (t.step === 'estimation') {
      // Tender to award is BD and Procurement only. Procurement has the tender until it sends
      // the estimate to BD or returns it; then it leaves Procurement's list.
      if (!est || est.items_status !== 'complete') { visible.push('PROC'); action.push('PROC'); }
    } else {
      action = ['BD'];                  // received, extract, submission
    }
  } else if (t.status === 'submitted' || t.status === 'on_hold') {
    action = ['BD'];
  }
  // awarded: the tender's work is done; Project Manager picks it up from Ready for Award.
  return { visible_to: visible, action_by: action };
}

// p = project.json, pk = packages.json (or null)
// rfqActors: departments with an RFQ waiting on them (Stage 4), from rfq.js
// poActors: who has the PO now (Stage 5/6), from po.js
// vpoActors: who must act on a vendor PO (Stage 8), from vendor-po.js; vendor POs run alongside the steps
function projectPlacement(p, pk, rfqActors = [], poActors = [], vpoActors = []) {
  const visible = [...ALWAYS_PRJ];
  if (pk && pk.release_no > 0) visible.push('PROC', 'TECH');
  let action = [];
  if (p.status === 'active') {
    action = { packaging: ['PM'], procurement_ack: ['PROC'], rfq: rfqActors, ready_for_po: ['PM'], po: poActors, client_approval: poActors, ready_for_issue: [], handover: ['PM'], shipping: [] }[p.step] || [];
    action = [...new Set([...action, ...vpoActors])];
  } else if (p.status === 'on_hold') {
    action = ['PM'];
  }
  return { visible_to: visible, action_by: action };
}

module.exports = { tenderPlacement, projectPlacement };
