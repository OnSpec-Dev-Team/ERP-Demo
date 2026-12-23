'use strict';
// System lists for commercial terms (Stage 4 vendor entries): no free text.
//   delivery      = { qty, unit, from }                       e.g. 8 weeks from PO acknowledgement
//   payment_terms = { plan: [{ pct, trigger, days, method }], guarantee }
//                   e.g. 30% on PO signing by bank transfer + 70% 30 days after delivery; advance payment guarantee
// Shared with the screens through /api/master (key "terms").

const { RuleError } = require('./errors');

const L = (a) => a.map(([code, label]) => ({ code, label }));

const DELIVERY_UNITS = L([['days', 'days'], ['weeks', 'weeks'], ['months', 'months']]);
const DELIVERY_FROM = L([
  ['po', 'from PO date'],
  ['po_ack', 'from PO acknowledgement'],
  ['advance', 'from receipt of advance payment'],
  ['lc', 'from LC opening'],
  ['drawings', 'from approval of drawings / documents'],
  ['ex_stock', 'ex-stock (ready now)'],
]);
const PAY_TRIGGERS = L([
  ['order', 'on PO signing (advance)'],
  ['drawings', 'on approval of drawings'],
  ['ready', 'when goods are ready for shipment'],
  ['shipping_docs', 'against shipping documents'],
  ['delivery', 'on delivery to site'],
  ['installation', 'after installation'],
  ['commissioning', 'after commissioning / acceptance'],
  ['warranty', 'at end of warranty (retention)'],
  ['progress', 'monthly, against progress invoices'],
]);
const PAY_DAYS = [0, 7, 15, 30, 45, 60, 90, 120, 180];
const PAY_METHODS = L([['transfer', 'bank transfer'], ['lc_sight', 'LC at sight'], ['lc_deferred', 'deferred LC'], ['cad', 'cash against documents'], ['cheque', 'cheque']]);
const GUARANTEES = L([['none', 'No bank guarantee'], ['apg', 'Advance payment guarantee'], ['pb', 'Performance bond'], ['apg_pb', 'Advance payment guarantee + performance bond']]);

// Common terms: picking one fills the plan; Procurement can still change any row.
const row = (pct, trigger, days = 0, method = 'transfer') => ({ pct, trigger, days, method });
const PAY_PRESETS = [
  { code: 'adv100', label: '100% advance', plan: [row(100, 'order')], guarantee: 'apg' },
  { code: 'cod', label: '100% on delivery', plan: [row(100, 'delivery')], guarantee: 'none' },
  { code: 'net30', label: '100% 30 days after delivery', plan: [row(100, 'delivery', 30)], guarantee: 'none' },
  { code: 'net60', label: '100% 60 days after delivery', plan: [row(100, 'delivery', 60)], guarantee: 'none' },
  { code: 'net90', label: '100% 90 days after delivery', plan: [row(100, 'delivery', 90)], guarantee: 'none' },
  { code: '30_70', label: '30% advance, 70% on delivery', plan: [row(30, 'order'), row(70, 'delivery')], guarantee: 'apg' },
  { code: '30_70_30', label: '30% advance, 70% 30 days after delivery', plan: [row(30, 'order'), row(70, 'delivery', 30)], guarantee: 'apg' },
  { code: '50_50', label: '50% advance, 50% before shipment', plan: [row(50, 'order'), row(50, 'ready')], guarantee: 'apg' },
  { code: '30_60_10', label: '30% advance, 60% on delivery, 10% after commissioning', plan: [row(30, 'order'), row(60, 'delivery'), row(10, 'commissioning')], guarantee: 'apg_pb' },
  { code: '20_70_10', label: '20% advance, 70% on delivery, 10% retention to end of warranty', plan: [row(20, 'order'), row(70, 'delivery'), row(10, 'warranty')], guarantee: 'apg' },
  { code: 'lc_sight', label: '100% LC at sight against shipping documents', plan: [row(100, 'shipping_docs', 0, 'lc_sight')], guarantee: 'none' },
  { code: 'lc_90', label: '100% deferred LC, 90 days after shipping documents', plan: [row(100, 'shipping_docs', 90, 'lc_deferred')], guarantee: 'none' },
  { code: 'cad', label: '100% cash against documents', plan: [row(100, 'shipping_docs', 0, 'cad')], guarantee: 'none' },
  { code: 'progress', label: 'Monthly progress payments, 30 days after invoice', plan: [row(100, 'progress', 30)], guarantee: 'pb' },
];

const COUNTRIES = ['Egypt', 'Saudi Arabia', 'United Arab Emirates', 'Qatar', 'Kuwait', 'Oman', 'Bahrain', 'Jordan', 'Turkey', 'Germany', 'Italy', 'France', 'Spain', 'United Kingdom',
  'Netherlands', 'Belgium', 'Switzerland', 'Austria', 'Sweden', 'Denmark', 'Finland', 'Norway', 'Poland', 'Czech Republic', 'Portugal', 'Greece', 'United States', 'Canada', 'Mexico', 'Brazil',
  'China', 'India', 'Japan', 'South Korea', 'Taiwan', 'Singapore', 'Malaysia', 'Thailand', 'Vietnam', 'Indonesia', 'Australia', 'South Africa', 'Morocco', 'Tunisia', 'Israel', 'Pakistan', 'Iran', 'Russia', 'Ukraine'].sort();

const has = (list, code) => list.some((x) => x.code === code);
const label = (list, code) => (list.find((x) => x.code === code) || {}).label || code;

// Checks a delivery object; returns it cleaned. `who` names the vendor in messages.
function cleanDelivery(d, who) {
  if (!d || typeof d !== 'object') throw new RuleError(who + ': delivery must be picked from the lists.');
  if (!has(DELIVERY_FROM, d.from)) throw new RuleError(who + ': pick when delivery counts from.');
  if (d.from === 'ex_stock') return { qty: null, unit: null, from: 'ex_stock' };
  const qty = Number(d.qty);
  if (!Number.isInteger(qty) || qty < 1 || qty > 104) throw new RuleError(who + ': delivery time must be a whole number from 1 to 104.');
  if (!has(DELIVERY_UNITS, d.unit)) throw new RuleError(who + ': pick days, weeks or months for delivery.');
  return { qty, unit: d.unit, from: d.from };
}

function cleanPayment(p, who) {
  if (!p || typeof p !== 'object' || !Array.isArray(p.plan) || !p.plan.length) throw new RuleError(who + ': payment terms need at least one payment.');
  const plan = p.plan.map((r, i) => {
    const pct = Number(r.pct);
    const days = Number(r.days);
    if (!(pct > 0 && pct <= 100)) throw new RuleError(who + ': payment ' + (i + 1) + ' needs a percentage from 1 to 100.');
    if (!has(PAY_TRIGGERS, r.trigger)) throw new RuleError(who + ': payment ' + (i + 1) + ': pick when it is paid.');
    if (!PAY_DAYS.includes(days)) throw new RuleError(who + ': payment ' + (i + 1) + ': pick the days from the list.');
    if (!has(PAY_METHODS, r.method)) throw new RuleError(who + ': payment ' + (i + 1) + ': pick the payment method.');
    return { pct: Math.round(pct * 100) / 100, trigger: r.trigger, days, method: r.method };
  });
  const sum = Math.round(plan.reduce((s, r) => s + r.pct, 0) * 100) / 100;
  if (sum !== 100) throw new RuleError(who + ': payments add up to ' + sum + '%, they must add up to 100%.');
  if (!has(GUARANTEES, p.guarantee)) throw new RuleError(who + ': pick the bank guarantee (or "No bank guarantee").');
  return { preset: PAY_PRESETS.some((x) => x.code === p.preset) ? p.preset : null, plan, guarantee: p.guarantee };
}

function deliveryText(d) {
  if (!d || typeof d !== 'object') return d || '';
  return d.from === 'ex_stock' ? 'Ex-stock' : d.qty + ' ' + d.unit + ' ' + label(DELIVERY_FROM, d.from);
}
function paymentText(p) {
  if (!p || typeof p !== 'object') return p || '';
  return p.plan.map((r) => r.pct + '% ' + (r.days ? r.days + ' days after ' + label(PAY_TRIGGERS, r.trigger).replace(/^(on|at|after|when|against) /, '') : label(PAY_TRIGGERS, r.trigger)) + ' by ' + label(PAY_METHODS, r.method)).join('; ')
    + (p.guarantee && p.guarantee !== 'none' ? ' · ' + label(GUARANTEES, p.guarantee) : '');
}

// What a vendor's alternative item differs in (CBE result, per item).
const OFFER_CHANGES = [
  { code: 'size', label: 'Size / diameter' },
  { code: 'rating', label: 'Pressure / power rating' },
  { code: 'material', label: 'Material' },
  { code: 'capacity', label: 'Capacity / performance' },
  { code: 'model', label: 'Make / model' },
  { code: 'standard', label: 'Standard / code' },
  { code: 'other', label: 'Other (see description)' },
];

// item.offered: null = as specified, nothing to note. Otherwise { as: 'specified'|'alternative', make_model, description, changes: [] }.
function cleanOffered(o, boqDescription, itemNo) {
  if (o === null || o === undefined || o === '') return null;
  if (typeof o !== 'object') throw new RuleError('Item ' + itemNo + ': offered item is not valid.');
  const as = o.as === 'alternative' ? 'alternative' : 'specified';
  const make_model = String(o.make_model || '').trim().slice(0, 80);
  if (as === 'specified') return make_model ? { as, make_model, description: '', changes: [] } : null;
  const description = String(o.description || '').trim().slice(0, 200);
  if (!description) throw new RuleError('Item ' + itemNo + ': describe the alternative item the vendor offers.');
  if (description === String(boqDescription || '').trim()) throw new RuleError('Item ' + itemNo + ': the alternative has the same description as the BOQ: change what differs (e.g. DN300 → DN250), or keep it as specified.');
  if (!make_model) throw new RuleError('Item ' + itemNo + ': give the make / model of the alternative.');
  const codes = OFFER_CHANGES.map((x) => x.code);
  const changes = [...new Set(o.changes || [])].filter((c) => codes.includes(c));
  if (!changes.length) throw new RuleError('Item ' + itemNo + ': pick what is different in the alternative.');
  return { as, make_model, description, changes };
}

// Who signs a PO for us before it goes to the vendor for acknowledgement (titles only, fake company).
const PO_SIGNATORIES = [{ code: 'CPO', label: 'CPO' }, { code: 'PD', label: 'Project Director' }, { code: 'MD', label: 'Managing Director' }];

const LISTS = { po_signatories: PO_SIGNATORIES, offer_changes: OFFER_CHANGES, delivery_units: DELIVERY_UNITS, delivery_from: DELIVERY_FROM, pay_triggers: PAY_TRIGGERS, pay_days: PAY_DAYS, pay_methods: PAY_METHODS, guarantees: GUARANTEES, pay_presets: PAY_PRESETS, countries: COUNTRIES };

module.exports = { LISTS, COUNTRIES, cleanOffered, cleanDelivery, cleanPayment, deliveryText, paymentText };
