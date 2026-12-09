/* ERP Demo – browser app. Plain JavaScript, no build step.
   All rules live on the server; this file only shows data and sends actions. */
(function () {
  'use strict';

  const S = { master: null, user: localStorage.getItem('erp-user') || 'USR-01', filter: 'all', detail: null, boqView: null };
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = (v) => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n, c) => (n === null || n === undefined ? '–' : Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (c ? ' ' + c : ''));
  const qtyFmt = (n) => (n === null || n === undefined ? '' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 }));
  const today = () => new Date().toISOString().slice(0, 10);
  const fmtTime = (iso) => iso ? iso.slice(0, 10) + ' ' + iso.slice(11, 16) : '';

  // ---------- lookups ----------
  const M = () => S.master;
  const company = (id) => (M().companies.find((c) => c.id === id) || { name: id || '–' }).name;
  const userName = (id) => { const u = M().users.find((x) => x.id === id); return u ? u.name + ' (' + u.department + ')' : id; };
  const me = () => M().users.find((u) => u.id === S.user) || M().users[0];
  const label = (list, code) => ((M()[list] || []).find((x) => x.code === code) || { label: code || '–' }).label;
  const reasonLabel = (kind, code) => (M().reasons[kind].find((r) => r.code === code) || { label: code }).label;
  const stepLabel = (s) => M().steps[s] || s;
  const STATUS_LABEL = { tendering: 'Tendering', submitted: 'Submitted', on_hold: 'On hold', closed: 'Closed', awarded: 'Awarded' };
  const statusBadge = (s) => '<span class="badge s-' + esc(s) + '">' + esc(STATUS_LABEL[s] || s) + '</span>';

  // ---------- API ----------
  async function api(method, url, data, files) {
    const opt = { method, headers: { 'X-User-Id': S.user } };
    if (files) {
      const fd = new FormData();
      fd.append('data', JSON.stringify(data || {}));
      (Array.isArray(files) ? files : [files]).forEach((f) => fd.append(Array.isArray(files) ? 'files' : 'file', f));
      opt.body = fd;
    } else if (data !== undefined) {
      opt.headers['Content-Type'] = 'application/json';
      opt.body = JSON.stringify(data);
    }
    const res = await fetch(url, opt);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'Request failed (' + res.status + ')');
    return json;
  }
  const act = (id, action, data, file) => api('POST', '/api/tenders/' + id + '/actions/' + action, data || {}, file || undefined);

  function toast(msg, bad) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(t._h);
    t._h = setTimeout(() => (t.className = 'toast'), bad ? 6000 : 2600);
  }

  // ---------- dialog (generic form) ----------
  // fields: [{name, label, type: text|date|number|textarea|select|file|files|checks|html, required, options:[[value,label]], value, help}]
  function openForm({ title, intro, fields, submitLabel, onSubmit, wide }) {
    const dlg = $('#dlg');
    const form = $('#dlg-form');
    dlg.style.width = wide ? 'min(1000px,96vw)' : '';
    const fieldHtml = (f) => {
      const req = f.required ? ' <i>*</i>' : '';
      const v = f.value === undefined || f.value === null ? '' : f.value;
      let input;
      if (f.type === 'html') return '<div class="field">' + (f.label ? '<span>' + esc(f.label) + req + '</span>' : '') + f.html + '</div>';
      if (f.type === 'textarea') input = '<textarea name="' + f.name + '">' + esc(v) + '</textarea>';
      else if (f.type === 'select') input = '<select name="' + f.name + '">' + (f.placeholder !== false ? '<option value="">– select –</option>' : '') + f.options.map(([val, lab]) => '<option value="' + esc(val) + '"' + (String(val) === String(v) ? ' selected' : '') + '>' + esc(lab) + '</option>').join('') + '</select>';
      else if (f.type === 'checks') input = '<div class="checks">' + f.options.map(([val, lab]) => '<label><input type="checkbox" name="' + f.name + '" value="' + esc(val) + '"' + ((v || []).includes(val) ? ' checked' : '') + '> ' + esc(lab) + '</label>').join('') + '</div>';
      else if (f.type === 'file' || f.type === 'files') input = '<input type="file" name="' + f.name + '"' + (f.type === 'files' ? ' multiple' : '') + (f.accept ? ' accept="' + f.accept + '"' : '') + '>';
      else input = '<input type="' + (f.type || 'text') + '" name="' + f.name + '" value="' + esc(v) + '"' + (f.step ? ' step="' + f.step + '"' : '') + '>';
      return '<label class="field"><span>' + esc(f.label) + req + '</span>' + input + (f.help ? '<small>' + esc(f.help) + '</small>' : '') + '</label>';
    };
    form.innerHTML = '<div class="dh"><h2>' + esc(title) + '</h2>' + (intro ? '<p class="muted small" style="margin:6px 0 0">' + intro + '</p>' : '') + '</div>' +
      '<div class="db">' + fields.map(fieldHtml).join('') + '<div class="err" hidden></div></div>' +
      '<div class="df"><button type="button" class="btn" data-x>Cancel</button><button type="submit" class="btn primary">' + esc(submitLabel || 'Save') + '</button></div>';
    form.querySelector('[data-x]').onclick = () => dlg.close();
    form.onsubmit = async (e) => {
      e.preventDefault();
      const vals = {};
      for (const f of fields) {
        if (!f.name || f.type === 'html') continue;
        if (f.type === 'checks') vals[f.name] = [...form.querySelectorAll('input[name="' + f.name + '"]:checked')].map((x) => x.value);
        else if (f.type === 'file') vals[f.name] = form.querySelector('[name="' + f.name + '"]').files[0] || null;
        else if (f.type === 'files') vals[f.name] = [...form.querySelector('[name="' + f.name + '"]').files];
        else vals[f.name] = form.querySelector('[name="' + f.name + '"]').value.trim();
      }
      const err = form.querySelector('.err');
      const btn = form.querySelector('[type=submit]');
      err.hidden = true;
      btn.disabled = true;
      try {
        const msg = await onSubmit(vals, form);
        dlg.close();
        if (msg) toast(msg);
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
      } finally { btn.disabled = false; }
    };
    dlg.showModal();
    const first = form.querySelector('.db input, .db select, .db textarea');
    if (first) first.focus();
  }

  // ---------- step definitions (the three axes, shown in the app) ----------
  const STEP_INFO = {
    received: {
      needs: ['Invitation to tender from the client (email, portal or letter).'],
      rules: ['Business Development only.', 'Mandatory: name, client, client reference, submission deadline, at least one document.', 'Deadline change needs a reason (logged with old and new date).', 'Reminder 7 and 2 days before the deadline; flagged Overdue after it.'],
      next: ['Extract information (Business Development).'],
    },
    extract: {
      needs: ['The tender record and its documents.'],
      rules: ['Consultant, scope description and at least one discipline.', 'BOQ from the Excel template; every line needs item no., description, discipline, unit and quantity > 0.', 'Hand-over locks the BOQ revision. Any later change (client addendum or BD correction) = new revision.'],
      next: ['Cost estimation (Procurement), notified at hand-over.'],
    },
    estimation: {
      needs: ['A locked BOQ revision.'],
      rules: ['Prices only from vendor indicative quotes.', 'At least 3 quotes per line, otherwise a reason.', 'A reason when the selected quote is not the lowest.', 'Exchange rate (rate + date) for every foreign currency.', 'Procurement sets overhead, contingency and margin. No approval step.', 'Procurement can return the tender to BD with a comment.'],
      next: ['Submission (Business Development).'],
    },
    submission: {
      needs: ['A complete estimate on the latest BOQ revision.'],
      rules: ['Submission date not after the deadline.', 'Proof of submission (file) is mandatory.'],
      next: ['Status → Submitted. Then BD decides: Awarded / On hold / Closed.'],
    },
    handed_over: {
      needs: ['Submitted bid.'],
      rules: ['Letter of Award (LOA) file, award value, award date and the awarded BOQ revision.'],
      next: ['Award stage receives handoff/award.json (next stage to build).'],
    },
  };

  // ---------- layout ----------
  function renderStagebar() {
    $('#stagebar').innerHTML = M().stages.map((s) => '<div class="stg ' + s.status + '" title="' + esc(s.name + ' – ' + s.status) + '"><b>' + s.no + '</b>' + esc(s.name) + '</div>').join('');
  }
  function renderUserPicker() {
    const sel = $('#user');
    sel.innerHTML = M().departments.map((d) => '<optgroup label="' + esc(d.label) + '">' + M().users.filter((u) => u.department === d.code).map((u) => '<option value="' + u.id + '"' + (u.id === S.user ? ' selected' : '') + '>' + esc(u.name) + ' – ' + esc(d.label) + '</option>').join('') + '</optgroup>').join('');
    sel.onchange = () => { S.user = sel.value; localStorage.setItem('erp-user', S.user); route(); };
  }

  // ---------- router ----------
  async function route() {
    const h = location.hash.replace(/^#/, '') || '/';
    document.querySelectorAll('.topnav a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#' + h));
    const view = $('#view');
    try {
      let m;
      if (h === '/') await viewList(view);
      else if (h === '/new') viewNew(view);
      else if (h === '/handoffs') await viewHandoffs(view);
      else if (h === '/cycle') viewCycle(view);
      else if ((m = h.match(/^\/t\/(TND-\d{4}-\d{4})(?:\/(\w+))?$/))) await viewTender(view, m[1], m[2]);
      else view.innerHTML = '<div class="panel empty">Page not found. <a href="#/">Back to tenders</a></div>';
    } catch (e) {
      view.innerHTML = '<div class="panel err">' + esc(e.message) + '</div>';
    }
  }

  // ---------- tender list ----------
  async function viewList(view) {
    const list = await api('GET', '/api/tenders');
    const d = me().department;
    const counts = { all: list.length, overdue: list.filter((t) => t.overdue).length };
    ['tendering', 'submitted', 'on_hold', 'closed', 'awarded'].forEach((s) => (counts[s] = list.filter((t) => t.status === s).length));
    const tiles = [['all', 'All tenders'], ['tendering', 'Tendering'], ['submitted', 'Submitted'], ['on_hold', 'On hold'], ['awarded', 'Awarded'], ['closed', 'Closed'], ['overdue', 'Overdue']];
    const shown = list.filter((t) => S.filter === 'all' || (S.filter === 'overdue' ? t.overdue : t.status === S.filter)).reverse();

    let mine = [];
    if (d === 'BD') {
      mine = list.filter((t) => (t.status === 'tendering' && ['received', 'extract', 'submission'].includes(t.step)) || t.status === 'submitted' || t.overdue)
        .map((t) => [t, t.overdue ? 'Overdue – extend, hold or close' : t.status === 'submitted' ? 'Waiting for client decision' : t.step === 'received' ? 'Start extraction' : t.step === 'extract' ? 'Extract information / BOQ' : 'Submit the bid']);
    } else if (d === 'PROC') {
      mine = list.filter((t) => t.status === 'tendering' && t.step === 'estimation').map((t) => [t, 'Cost estimation']);
    }

    view.innerHTML =
      '<div class="row"><div><h1>Tenders</h1><p class="muted" style="margin:2px 0 0">Stage 1 of the workflow cycle. Acting as <b>' + esc(me().name) + '</b> – ' + esc(label('departments', d)) + '.</p></div><span class="sp"></span>' +
      (d === 'BD' ? '<a class="btn primary" href="#/new">+ Register tender</a>' : '') + '</div>' +
      '<div class="grid g4">' + tiles.map(([k, l]) => '<button class="kpi' + (S.filter === k ? ' on' : '') + '" data-f="' + k + '"><div class="n">' + counts[k] + '</div><div class="l">' + l + '</div></button>').join('') + '</div>' +
      '<div class="panel"><h2>Your work</h2>' + (mine.length
        ? '<table style="margin-top:8px"><tbody>' + mine.map(([t, what]) => '<tr class="click" data-id="' + t.id + '"><td class="mono nowrap">' + t.id + '</td><td>' + esc(t.name) + '</td><td>' + esc(what) + '</td><td class="nowrap">' + (t.overdue ? '<span class="badge a-overdue">Overdue</span>' : t.reminder ? '<span class="badge a-reminder">' + t.days_left + ' days left</span>' : '') + '</td></tr>').join('') + '</tbody></table>'
        : '<p class="muted" style="margin:6px 0 0">' + (['PM', 'PC'].includes(d) ? 'Nothing to do in the Tender stage: ' + esc(label('departments', d)) + ' can view tenders. Your work starts from the Award stage.' : 'Nothing waiting for you.') + '</p>') + '</div>' +
      '<div class="panel tbl-wrap"><table><thead><tr><th>Tender</th><th>Name</th><th>Client</th><th>Status</th><th>Step</th><th>Deadline</th><th>BOQ</th><th class="num">Tender price</th><th>BD owner</th></tr></thead><tbody>' +
      (shown.length ? shown.map((t) => '<tr class="click" data-id="' + t.id + '"><td class="mono nowrap">' + t.id + '</td><td>' + esc(t.name) + '<div class="small muted">' + esc(t.client_ref) + '</div></td><td>' + esc(t.client) + '</td><td>' + statusBadge(t.status) + '</td><td class="nowrap">' + esc(t.step_label) + '</td><td class="nowrap">' + esc(t.submission_deadline) +
        (t.overdue ? ' <span class="badge a-overdue">Overdue</span>' : t.reminder ? ' <span class="badge a-reminder">' + t.days_left + 'd</span>' : '') + '</td><td>' + (t.boq_rev === null ? '–' : 'Rev ' + t.boq_rev) + '</td><td class="num">' + money(t.tender_price, t.currency) + '</td><td>' + esc(t.bd_owner) + '</td></tr>').join('')
        : '<tr><td colspan="9" class="empty">No tenders in this view.</td></tr>') + '</tbody></table></div>';
    view.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { S.filter = b.dataset.f; route(); }));
    view.querySelectorAll('tr[data-id]').forEach((r) => (r.onclick = () => (location.hash = '#/t/' + r.dataset.id)));
  }

  // ---------- register tender ----------
  function viewNew(view) {
    if (me().department !== 'BD') { view.innerHTML = '<div class="panel empty">Only Business Development can register a tender. Switch "Acting as" to a BD user.</div>'; return; }
    view.innerHTML = '<div class="panel"><h1>Register tender</h1><p class="muted">Step 1 – Tender received. Everything else is filled in during Extract information.</p><div id="nf"></div></div>';
    const clients = M().companies.filter((c) => c.roles.includes('client')).map((c) => [c.id, c.name]);
    openForm({
      title: 'Register tender', submitLabel: 'Register',
      intro: 'Mandatory fields are marked *. The Onspec number (TND-YYYY-NNNN) is created automatically and the status starts as <b>Tendering</b>.',
      fields: [
        { name: 'name', label: 'Tender / project name', required: true },
        { name: 'client_id', label: 'Client', type: 'select', options: clients, required: true },
        { name: 'client_ref', label: "Client's tender reference", required: true },
        { name: 'submission_deadline', label: 'Submission deadline', type: 'date', required: true },
        { name: 'currency', label: 'Tender currency', type: 'select', options: M().currencies.map((c) => [c.code, c.code + ' – ' + c.label]), value: M().settings.default_currency, placeholder: false },
        { name: 'files', label: 'Tender documents (invitation first)', type: 'files', required: true, help: 'At least one file. The first file is saved as the invitation.' },
      ],
      onSubmit: async (v) => {
        const t = await api('POST', '/api/tenders', { name: v.name, client_id: v.client_id, client_ref: v.client_ref, submission_deadline: v.submission_deadline, currency: v.currency }, v.files.length ? v.files : []);
        location.hash = '#/t/' + t.id;
        return 'Tender ' + t.id + ' registered.';
      },
    });
    $('#dlg').addEventListener('close', () => { if (location.hash === '#/new') location.hash = '#/'; }, { once: true });
  }

  // ---------- tender page ----------
  async function viewTender(view, id, tab) {
    const D = await api('GET', '/api/tenders/' + id);
    S.detail = D;
    const t = D.tender;
    tab = tab || 'overview';
    if (tab === 'handoff' && !D.handoff) tab = 'overview';
    const stepsOrder = ['received', 'extract', 'estimation', 'submission'];
    const curIdx = t.step === 'handed_over' ? 4 : stepsOrder.indexOf(t.step);
    const finalStep = { k: 'decision', label: 'Decision', who: 'BD' };
    const stepWho = { received: 'BD', extract: 'BD', estimation: 'Procurement', submission: 'BD' };
    const stepsHtml = stepsOrder.map((s, i) => '<div class="step ' + (i < curIdx || t.status === 'submitted' && i <= curIdx ? 'done' : i === curIdx && t.status === 'tendering' ? 'on' : '') + '"><span class="muted small">' + (i + 1) + ' · ' + stepWho[s] + '</span><b>' + esc(stepLabel(s)) + '</b></div>').join('') +
      '<div class="step ' + (['awarded', 'closed'].includes(t.status) ? 'done' : t.status === 'submitted' ? 'on' : '') + '"><span class="muted small">' + finalStep.who + '</span><b>' + finalStep.label + '</b></div>';

    const banners = [];
    D.alerts.forEach((a) => banners.push('<div class="alert ' + a.level + '">' + esc(a.text) + '</div>'));
    if (t.status === 'on_hold') banners.push('<div class="alert hold"><b>On hold</b> since ' + esc(t.hold.since) + ' – ' + esc(reasonLabel('hold', t.hold.reason_code)) + ': ' + esc(t.hold.note) + '. Was at step <b>' + esc(stepLabel(t.hold.previous_step)) + '</b> (' + esc(STATUS_LABEL[t.hold.previous_status]) + ').</div>');
    if (t.status === 'closed') banners.push('<div class="alert closed"><b>Closed</b> on ' + esc(t.close.date) + ' – ' + esc(reasonLabel('close', t.close.reason_code)) + ': ' + esc(t.close.note) + '. Closed is final; a re-tender opens a new linked tender.</div>');
    if (t.status === 'awarded') banners.push('<div class="alert awarded"><b>Awarded</b> on ' + esc(t.award.date) + ' for ' + money(t.award.value, t.award.currency) + ' (BOQ Rev ' + t.award.boq_rev + '). Handed over to the <b>Award</b> stage – <a href="#/t/' + t.id + '/handoff">see what it receives</a>.</div>');
    if (t.status === 'submitted') banners.push('<div class="alert info"><b>Submitted</b> on ' + esc(t.submission.date) + ' at ' + money(t.submission.tender_price, t.submission.currency) + '. Waiting for the client: BD records Awarded, On hold or Closed.</div>');
    if (D.estimate && D.estimate.status === 'returned_to_bd' && t.step === 'extract') banners.push('<div class="alert reminder"><b>Returned by Procurement</b> (' + esc(userName(D.estimate.returned.by)) + '): ' + esc(D.estimate.returned.comment) + ' → create a new BOQ revision, fix it, and hand over again.</div>');
    if (t.linked_tender_id) banners.push('<div class="alert info">Re-tender of <a href="#/t/' + t.linked_tender_id + '">' + t.linked_tender_id + '</a>.</div>');

    const tabs = [['overview', 'Overview'], ['boq', 'BOQ' + (t.boq_current_rev !== null ? ' · Rev ' + t.boq_current_rev : '')], ['estimate', 'Cost estimation'], ['documents', 'Documents (' + D.documents.length + ')'], ['history', 'History (' + D.history.length + ')']];
    if (D.handoff) tabs.push(['handoff', 'Handoff → Award']);

    view.innerHTML =
      '<div class="panel thead"><div class="row"><div><div class="mono muted">' + t.id + ' · ' + esc(company(t.client_id)) + ' · ref ' + esc(t.client_ref) + '</div><h1>' + esc(t.name) + '</h1></div><span class="sp"></span>' + statusBadge(t.status) + '</div>' +
      '<div class="steps">' + stepsHtml + '</div></div>' +
      banners.join('') +
      '<div class="actions" id="acts"></div>' +
      '<div><div class="tabs">' + tabs.map(([k, l]) => '<button class="tab' + (k === tab ? ' on' : '') + '" data-tab="' + k + '">' + esc(l) + '</button>').join('') + '</div>' +
      '<div class="panel" style="border-top-left-radius:0" id="tabbody"></div></div>';
    view.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => (location.hash = '#/t/' + id + '/' + b.dataset.tab)));
    renderActions(D);
    const body = $('#tabbody');
    ({ overview: tabOverview, boq: tabBoq, estimate: tabEstimate, documents: tabDocs, history: tabHistory, handoff: tabHandoff }[tab] || tabOverview)(body, D);
  }

  const reload = () => route();

  // ---------- action buttons ----------
  function renderActions(D) {
    const t = D.tender;
    const A = D.actions;
    const box = $('#acts');
    const defs = [
      ['start_extraction', 'Start extraction →', true, () => run(act(t.id, 'start_extraction'), 'Moved to Extract information.')],
      ['update_info', 'Edit information', false, () => dlgInfo(D)],
      ['import_boq', 'Import BOQ Excel', false, () => dlgImport(D)],
      ['handover', 'Hand over to Cost estimation →', true, () => confirmRun('Hand over to Procurement?', 'BOQ Rev ' + (t.boq_current_rev === null ? 0 : t.boq_current_rev) + ' will be <b>locked</b>. Any later change needs a new revision.', () => act(t.id, 'handover'), 'Handed over. Procurement notified.')],
      ['new_boq_rev', 'New BOQ revision', false, () => dlgNewRev(D)],
      ['add_quote', 'Add vendor quote', true, () => dlgQuote(D)],
      ['set_fx', 'Exchange rates', false, () => dlgFx(D)],
      ['set_markups', 'Markups', false, () => dlgMarkups(D)],
      ['complete_estimate', 'Complete estimate →', true, () => confirmRun('Complete the estimate?', 'Tender price: <b>' + money(D.estimate && D.estimate.totals.tender_price, t.currency) + '</b>. The tender goes back to BD for submission.', () => act(t.id, 'complete_estimate'), 'Estimate complete. BD notified.')],
      ['return_to_bd', 'Return to BD', false, () => dlgSimple('Return to BD', 'Tell BD what is missing or unclear. BD will fix it in a new BOQ revision.', [{ name: 'comment', label: 'Comment', type: 'textarea', required: true }], (v) => act(t.id, 'return_to_bd', v), 'Returned to BD.')],
      ['submit', 'Record submission →', true, () => dlgSimple('Record submission', 'Status becomes <b>Submitted</b>.', [{ name: 'date', label: 'Submission date', type: 'date', required: true, value: today() }, { name: 'file', label: 'Proof of submission', type: 'file', required: true }], (v) => act(t.id, 'submit', { date: v.date }, v.file), 'Bid submitted.')],
      ['award', 'Awarded', true, () => dlgAward(D)],
      ['resume', 'Resume', true, () => dlgResume(D)],
      ['hold', 'Put on hold', false, () => dlgReason(D, 'hold')],
      ['close', 'Close tender', false, () => dlgReason(D, 'close')],
      ['change_deadline', 'Change deadline', false, () => dlgSimple('Change submission deadline', 'Current deadline: <b>' + esc(t.dates.submission_deadline) + '</b>. Old and new dates are kept in the history.', [{ name: 'new_date', label: 'New deadline', type: 'date', required: true }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }, { name: 'file', label: 'Client extension letter (optional)', type: 'file' }], (v) => act(t.id, 'change_deadline', { new_date: v.new_date, reason: v.reason }, v.file), 'Deadline changed.')],
      ['upload_document', 'Upload document', false, () => dlgSimple('Upload document', '', [{ name: 'type', label: 'Type', type: 'select', options: [['tender_document', 'Tender document'], ['addendum', 'Addendum / clarification'], ['other', 'Other']], value: 'tender_document', placeholder: false }, { name: 'file', label: 'File', type: 'file', required: true }], (v) => act(t.id, 'upload_document', { type: v.type }, v.file), 'Document uploaded.')],
      ['retender', 'Re-tender (new linked tender)', true, () => dlgSimple('Re-tender', 'Creates a <b>new</b> tender linked to ' + t.id + ', copying client, consultant, scope, documents and the last BOQ. This tender stays closed.', [{ name: 'name', label: 'Name', value: t.name, required: true }, { name: 'client_ref', label: "Client's new reference", required: true }, { name: 'submission_deadline', label: 'Submission deadline', type: 'date', required: true }], async (v) => { const r = await act(t.id, 'retender', v); location.hash = '#/t/' + r.result.id; return r; }, 'New tender created.')],
    ];
    const shown = defs.filter(([k]) => A.includes(k));
    box.innerHTML = shown.length
      ? shown.map(([k, l, p], i) => '<button class="btn' + (p ? ' primary' : '') + (k === 'close' ? ' danger' : '') + '" data-i="' + i + '">' + esc(l) + '</button>').join('')
      : '<span class="muted small">' + (['closed', 'awarded'].includes(t.status) ? 'No further actions in the Tender stage.' : 'No actions for ' + esc(me().name) + ' (' + esc(label('departments', me().department)) + ') at this step. Switch "Acting as" to see other departments.') + '</span>';
    box.querySelectorAll('[data-i]').forEach((b) => (b.onclick = shown[b.dataset.i][3]));
  }

  async function run(promise, msg) {
    try { await promise; toast(msg); reload(); } catch (e) { toast(e.message, true); }
  }
  function confirmRun(title, intro, fn, msg) {
    openForm({ title, intro, fields: [], submitLabel: 'Confirm', onSubmit: async () => { await fn(); reload(); return msg; } });
  }
  function dlgSimple(title, intro, fields, fn, msg) {
    openForm({ title, intro, fields, submitLabel: 'Save', onSubmit: async (v) => { await fn(v); reload(); return msg; } });
  }

  function dlgReason(D, kind) {
    const t = D.tender;
    dlgSimple(kind === 'hold' ? 'Put tender on hold' : 'Close tender',
      kind === 'hold' ? 'Reason and note are mandatory. When you resume, you choose which step to go back to.' : '<b>Closed is final.</b> Reason and note are mandatory. If the client tenders again, use Re-tender.',
      [{ name: 'reason_code', label: 'Reason', type: 'select', required: true, options: M().reasons[kind].map((r) => [r.code, r.label]) }, { name: 'note', label: 'Note', type: 'textarea', required: true }],
      (v) => act(t.id, kind, v), kind === 'hold' ? 'Tender on hold.' : 'Tender closed.');
  }

  function dlgResume(D) {
    const t = D.tender;
    const order = ['received', 'extract', 'estimation', 'submission'];
    const upto = order.slice(0, order.indexOf(t.hold.previous_step) + 1);
    dlgSimple('Resume tender', 'On hold because: <b>' + esc(reasonLabel('hold', t.hold.reason_code)) + '</b> – ' + esc(t.hold.note) + '<br>Pick the step to continue from, based on what changed during the hold. Going back to Extract information creates a new BOQ revision.',
      [{ name: 'resume_step', label: 'Resume at step', type: 'select', required: true, value: t.hold.previous_step, placeholder: false, options: upto.map((s) => [s, stepLabel(s) + (s === t.hold.previous_step ? ' (where it was)' : '')]) }, { name: 'note', label: 'Resume note', type: 'textarea', required: true }],
      (v) => act(t.id, 'resume', v), 'Tender resumed.');
  }

  function dlgInfo(D) {
    const t = D.tender;
    openForm({
      title: 'Extract information', submitLabel: 'Save',
      intro: 'Consultant, scope description and at least one discipline are required before hand-over. Dates are recorded for planning.',
      fields: [
        { name: 'consultant_id', label: 'Consultant', type: 'select', value: t.consultant_id, options: M().companies.filter((c) => c.roles.includes('consultant')).map((c) => [c.id, c.name]) },
        { name: 'description', label: 'Scope description', type: 'textarea', value: t.scope.description },
        { name: 'disciplines', label: 'Disciplines', type: 'checks', value: t.scope.disciplines, options: M().disciplines.map((d) => [d.code, d.label]) },
        { name: 'site_visit', label: 'Site visit date', type: 'date', value: t.dates.site_visit },
        { name: 'clarification_deadline', label: 'Clarification deadline', type: 'date', value: t.dates.clarification_deadline },
        { name: 'expected_start', label: 'Expected project start', type: 'date', value: t.dates.expected_start },
        { name: 'duration_months', label: 'Project duration (months)', type: 'number', value: t.dates.duration_months },
        { name: 'currency', label: 'Tender currency', type: 'select', value: t.currency, placeholder: false, options: M().currencies.map((c) => [c.code, c.code + ' – ' + c.label]) },
      ],
      onSubmit: async (v) => {
        await act(t.id, 'update_info', { consultant_id: v.consultant_id, currency: v.currency, scope: { description: v.description, disciplines: v.disciplines }, dates: { site_visit: v.site_visit, clarification_deadline: v.clarification_deadline, expected_start: v.expected_start, duration_months: v.duration_months } });
        reload();
        return 'Information saved.';
      },
    });
  }

  function dlgImport(D) {
    openForm({
      title: 'Import BOQ from Excel', submitLabel: 'Import',
      intro: 'Use the template: <a href="/api/templates/boq.xlsx">download BOQ-template.xlsx</a>. Columns: Item No | Description | Discipline | Unit | Quantity. Importing replaces the lines of the editable revision; you can correct them on screen afterwards.',
      fields: [{ name: 'file', label: 'BOQ Excel (.xlsx)', type: 'file', required: true, accept: '.xlsx' }],
      onSubmit: async (v) => {
        const r = await act(D.tender.id, 'import_boq', {}, v.file);
        location.hash = '#/t/' + D.tender.id + '/boq';
        reload();
        return 'Imported ' + r.result.boq.lines.length + ' lines.' + (r.result.warnings.length ? '\nCheck: ' + r.result.warnings.slice(0, 3).join(' ') : '');
      },
    });
  }

  function dlgNewRev(D) {
    const t = D.tender;
    const proc = ['estimation', 'submission'].includes(t.step);
    dlgSimple('New BOQ revision (Rev ' + (t.boq_current_rev + 1) + ')',
      'Rev ' + t.boq_current_rev + ' is locked. The new revision starts as a copy you can edit.' + (proc ? ' <b>The tender goes back to Extract information</b> and Procurement is notified; unchanged lines keep their prices.' : ''),
      [{ name: 'cause', label: 'Cause', type: 'select', required: true, options: [['addendum', 'Client addendum / clarification'], ['correction', 'BD correction']] }, { name: 'note', label: 'What changes?', type: 'textarea', required: true }, { name: 'file', label: 'Addendum file (required for a client addendum)', type: 'file' }],
      async (v) => { await act(t.id, 'new_boq_rev', { cause: v.cause, note: v.note }, v.file); location.hash = '#/t/' + t.id + '/boq'; }, 'New revision created.');
  }

  function dlgAward(D) {
    const t = D.tender;
    const revs = D.revisions.filter((r) => r.estimate_status === 'complete').map((r) => [r.rev, 'Rev ' + r.rev]);
    dlgSimple('Record award', 'The tender becomes <b>Awarded</b> and is handed over to the Award stage. The award value may differ from the submitted price (' + money(t.submission.tender_price, t.submission.currency) + ') after negotiation.',
      [{ name: 'file', label: 'Letter of Award / LOA', type: 'file', required: true }, { name: 'value', label: 'Award value', type: 'number', step: '0.01', required: true, value: t.submission.tender_price },
        { name: 'currency', label: 'Currency', type: 'select', value: t.currency, placeholder: false, options: M().currencies.map((c) => [c.code, c.code]) },
        { name: 'date', label: 'Award date', type: 'date', required: true, value: today() },
        { name: 'boq_rev', label: 'Final awarded BOQ revision', type: 'select', required: true, value: t.submission.boq_rev, placeholder: false, options: revs },
        { name: 'note', label: 'Note (e.g. negotiation)', type: 'textarea' }],
      (v) => act(t.id, 'award', { value: v.value, currency: v.currency, date: v.date, boq_rev: v.boq_rev, note: v.note }, v.file), 'Awarded. Handed over to the Award stage.');
  }

  function dlgQuote(D) {
    const t = D.tender;
    const lines = D.boq.lines;
    const html = '<div class="tbl-wrap"><table><thead><tr><th>Item</th><th>Description</th><th class="num">Qty</th><th>Unit</th><th>Unit price</th></tr></thead><tbody>' +
      lines.map((l) => '<tr><td class="mono">' + esc(l.item_no) + '</td><td>' + esc(l.description) + '<div class="small muted">' + esc(label('disciplines', l.discipline)) + '</div></td><td class="num">' + qtyFmt(l.qty) + '</td><td>' + esc(l.unit) + '</td><td style="width:140px"><input type="number" step="0.01" min="0" data-line="' + l.line_id + '" placeholder="not priced"></td></tr>').join('') + '</tbody></table></div><small class="muted">Leave blank the lines this vendor did not price.</small>';
    openForm({
      title: 'Add vendor indicative quote', submitLabel: 'Add quote', wide: true,
      intro: 'Quote currency can differ from the tender currency (' + esc(t.currency) + '); add its exchange rate before comparing.',
      fields: [
        { name: 'vendor_id', label: 'Vendor', type: 'select', required: true, options: M().companies.filter((c) => c.roles.includes('vendor')).map((c) => [c.id, c.name + ' – ' + (c.disciplines || []).join(', ')]) },
        { name: 'date', label: 'Quote date', type: 'date', required: true, value: today() },
        { name: 'currency', label: 'Currency', type: 'select', required: true, value: t.currency, placeholder: false, options: M().currencies.map((c) => [c.code, c.code]) },
        { name: 'ref', label: 'Vendor quote reference' },
        { name: 'file', label: 'Quote file (optional)', type: 'file' },
        { type: 'html', label: 'Prices per BOQ line', html },
      ],
      onSubmit: async (v, form) => {
        const priced = [...form.querySelectorAll('[data-line]')].filter((i) => i.value !== '').map((i) => ({ line_id: i.dataset.line, unit_price: Number(i.value) }));
        await act(t.id, 'add_quote', { vendor_id: v.vendor_id, date: v.date, currency: v.currency, ref: v.ref, lines: priced }, v.file);
        location.hash = '#/t/' + t.id + '/estimate';
        reload();
        return 'Quote added.';
      },
    });
  }

  function dlgFx(D) {
    const t = D.tender;
    const used = [...new Set(D.quotes.map((q) => q.currency))].filter((c) => c !== t.currency);
    const others = M().currencies.map((c) => c.code).filter((c) => c !== t.currency);
    const cur = Object.fromEntries((D.estimate.fx || []).map((r) => [r.from, r]));
    const list = [...new Set([...used, ...Object.keys(cur)])];
    if (!list.length) { toast('All quotes are in ' + t.currency + '. No exchange rate needed.'); return; }
    openForm({
      title: 'Exchange rates → ' + t.currency, submitLabel: 'Save rates',
      intro: 'One rate per quote currency, with the date it was taken. Used to compare quotes and to build the tender price.',
      fields: list.flatMap((c) => [
        { name: 'rate_' + c, label: '1 ' + c + ' = ? ' + t.currency, type: 'number', step: '0.000001', required: true, value: cur[c] ? cur[c].rate : '' },
        { name: 'date_' + c, label: c + ' rate date', type: 'date', required: true, value: cur[c] ? cur[c].date : today() },
      ]),
      onSubmit: async (v) => {
        await act(t.id, 'set_fx', { rates: list.filter((c) => others.includes(c)).map((c) => ({ from: c, rate: Number(v['rate_' + c]), date: v['date_' + c] })) });
        reload();
        return 'Exchange rates saved.';
      },
    });
  }

  function dlgMarkups(D) {
    const m = D.estimate.markups;
    dlgSimple('Markups', 'Overhead and contingency are % of cost. Margin is % of (cost + overhead + contingency).',
      [{ name: 'overhead_pct', label: 'Overhead %', type: 'number', step: '0.1', value: m.overhead_pct, required: true }, { name: 'contingency_pct', label: 'Contingency %', type: 'number', step: '0.1', value: m.contingency_pct, required: true }, { name: 'margin_pct', label: 'Margin %', type: 'number', step: '0.1', value: m.margin_pct, required: true }],
      (v) => act(D.tender.id, 'set_markups', v), 'Markups saved.');
  }

  // ---------- tabs ----------
  function tabOverview(el, D) {
    const t = D.tender;
    const info = STEP_INFO[t.step];
    const li = (a) => '<ul>' + a.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    el.innerHTML =
      '<h2>Current step: ' + esc(stepLabel(t.step)) + '</h2><p class="muted small" style="margin:4px 0 10px">The three axes of this step.</p>' +
      '<div class="three"><div><h3>Needs from previous step</h3>' + li(info.needs) + '</div><div><h3>Constraints</h3>' + li(info.rules) + '</div><div><h3>Next step</h3>' + li(info.next) + '</div></div>' +
      '<h2 style="margin-top:20px">Tender information</h2><dl class="kv" style="margin-top:10px">' +
      [['Onspec number', '<span class="mono">' + t.id + '</span>'], ['Client', esc(company(t.client_id))], ["Client's reference", esc(t.client_ref)], ['Consultant', t.consultant_id ? esc(company(t.consultant_id)) : '<span class="muted">not set</span>'],
        ['BD owner', esc(userName(t.bd_owner_id))], ['Currency', esc(t.currency)], ['Scope', t.scope.description ? esc(t.scope.description) : '<span class="muted">not set</span>'],
        ['Disciplines', t.scope.disciplines.map((d) => '<span class="pill">' + esc(label('disciplines', d)) + '</span>').join(' ') || '<span class="muted">none</span>'],
        ['Received', esc(t.dates.received)], ['Submission deadline', '<b>' + esc(t.dates.submission_deadline) + '</b>'], ['Site visit', esc(t.dates.site_visit || '–')], ['Clarification deadline', esc(t.dates.clarification_deadline || '–')],
        ['Expected start', esc(t.dates.expected_start || '–')], ['Duration', t.dates.duration_months ? t.dates.duration_months + ' months' : '–'], ['Submitted', esc(t.dates.submitted || '–')],
        ['Tender price', D.summary.tender_price !== null ? '<b>' + money(D.summary.tender_price, t.currency) + '</b>' : '–']]
        .map(([k, v]) => '<dt>' + k + '</dt><dd>' + v + '</dd>').join('') + '</dl>';
  }

  async function tabBoq(el, D) {
    const t = D.tender;
    if (t.boq_current_rev === null) {
      el.innerHTML = '<div class="empty">No BOQ yet.' + (D.actions.includes('import_boq') ? ' Import it from the Excel template, or add lines manually below.' : '') + '</div>';
      if (D.actions.includes('save_boq')) editBoq(el, D, { rev: 0, lines: [], locked: false }, true);
      return;
    }
    const viewRev = S.boqView && S.boqView.id === t.id ? S.boqView.rev : t.boq_current_rev;
    const data = viewRev === t.boq_current_rev ? { boq: D.boq } : await api('GET', '/api/tenders/' + t.id + '/boq/' + viewRev);
    const boq = data.boq;
    const revSel = '<label class="small">Revision <select id="revsel">' + D.revisions.map((r) => '<option value="' + r.rev + '"' + (r.rev === viewRev ? ' selected' : '') + '>Rev ' + r.rev + ' – ' + esc(r.cause) + (r.locked ? ' (locked)' : ' (editable)') + '</option>').join('') + '</select></label>';
    const head = '<div class="row" style="margin-bottom:10px"><h2>BOQ Rev ' + boq.rev + '</h2>' + (boq.locked ? '<span class="badge s-closed">Locked</span>' : '<span class="badge s-tendering">Editable</span>') + '<span class="muted small">' + esc(boq.cause) + (boq.note ? ' – ' + esc(boq.note) : '') + '</span><span class="sp"></span>' + revSel + ' <a class="btn sm" href="/api/templates/boq.xlsx">Excel template</a></div>';
    if (!boq.locked && D.actions.includes('save_boq') && viewRev === t.boq_current_rev) {
      el.innerHTML = head;
      editBoq(el, D, boq, false);
    } else {
      el.innerHTML = head + '<div class="tbl-wrap"><table><thead><tr><th>Item</th><th>Description</th><th>Discipline</th><th>Unit</th><th class="num">Qty</th>' + (boq.locked && boq.rev > 0 ? '<th>vs Rev ' + (boq.rev - 1) + '</th>' : '') + '</tr></thead><tbody>' +
        boq.lines.map((l) => '<tr><td class="mono">' + esc(l.item_no) + '</td><td>' + esc(l.description) + '</td><td>' + esc(label('disciplines', l.discipline)) + '</td><td>' + esc(l.unit || '–') + '</td><td class="num">' + qtyFmt(l.qty) + '</td>' + (boq.locked && boq.rev > 0 ? '<td class="chg-' + l.change + '">' + esc(l.change) + '</td>' : '') + '</tr>').join('') +
        '</tbody></table></div>' + (boq.removed_line_ids && boq.removed_line_ids.length ? '<p class="small muted">Removed since previous revision: ' + boq.removed_line_ids.length + ' line(s).</p>' : '');
    }
    const rs = $('#revsel');
    if (rs) rs.onchange = () => { S.boqView = { id: t.id, rev: Number(rs.value) }; reload(); };
  }

  function editBoq(el, D, boq, fresh) {
    const t = D.tender;
    const opt = (list, v) => '<option value=""></option>' + M()[list].map((x) => '<option value="' + x.code + '"' + (x.code === v ? ' selected' : '') + '>' + esc(list === 'units' ? x.code : x.label) + '</option>').join('');
    const row = (l) => '<tr data-id="' + esc(l.line_id || '') + '"><td style="width:80px"><input name="item_no" value="' + esc(l.item_no) + '"></td><td><input name="description" value="' + esc(l.description) + '"></td>' +
      '<td style="width:150px"><select name="discipline"' + (l.discipline ? '' : ' class="bad"') + '>' + opt('disciplines', l.discipline) + '</select></td><td style="width:90px"><select name="unit"' + (l.unit ? '' : ' class="bad"') + '>' + opt('units', l.unit) + '</select></td>' +
      '<td style="width:110px"><input name="qty" type="number" step="any" value="' + esc(l.qty) + '"' + (l.qty > 0 ? '' : ' class="bad"') + '></td><td style="width:40px"><button type="button" class="btn sm danger" data-del title="Remove line">✕</button></td></tr>';
    const wrap = document.createElement('div');
    wrap.innerHTML = '<p class="small muted">Editable. Red fields must be fixed before hand-over. Saving keeps line identities so revisions can be compared.</p>' +
      '<div class="tbl-wrap"><table><thead><tr><th>Item</th><th>Description</th><th>Discipline</th><th>Unit</th><th class="num">Qty</th><th></th></tr></thead><tbody id="boqrows">' + boq.lines.map(row).join('') + '</tbody></table></div>' +
      '<div class="row" style="margin-top:10px"><button type="button" class="btn" id="addrow">+ Add line</button>' + (D.actions.includes('import_boq') ? '<button type="button" class="btn" id="imp">Import Excel</button>' : '') + '<span class="sp"></span><button type="button" class="btn primary" id="saveboq">Save BOQ</button></div>';
    el.appendChild(wrap);
    const rows = $('#boqrows', wrap);
    const bindDel = () => rows.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => b.closest('tr').remove()));
    bindDel();
    $('#addrow', wrap).onclick = () => { rows.insertAdjacentHTML('beforeend', row({ item_no: '', description: '', discipline: '', unit: '', qty: '' })); bindDel(); rows.lastElementChild.querySelector('input').focus(); };
    if ($('#imp', wrap)) $('#imp', wrap).onclick = () => dlgImport(D);
    $('#saveboq', wrap).onclick = async () => {
      const lines = [...rows.querySelectorAll('tr')].map((r) => ({ line_id: r.dataset.id || undefined, item_no: r.querySelector('[name=item_no]').value, description: r.querySelector('[name=description]').value, discipline: r.querySelector('[name=discipline]').value || null, unit: r.querySelector('[name=unit]').value || null, qty: r.querySelector('[name=qty]').value }));
      try { await act(t.id, 'save_boq', { lines }); toast('BOQ saved.'); reload(); } catch (e) { toast(e.message, true); }
    };
  }

  function tabEstimate(el, D) {
    const t = D.tender;
    const E = D.estimate;
    if (!E) { el.innerHTML = '<div class="empty">The estimate opens when BD hands the BOQ over to Procurement.</div>'; return; }
    const canSel = D.actions.includes('select_quote');
    const min = M().settings.min_quotes_per_line;
    const items = new Map(D.boq.lines.map((l) => [l.line_id, l]));
    const qById = new Map(D.quotes.map((q) => [q.id, q]));
    const tot = E.totals || {};
    const stat = { in_progress: 'In progress', complete: 'Complete', returned_to_bd: 'Returned to BD', superseded: 'Superseded' }[E.status] || E.status;
    el.innerHTML =
      '<div class="row"><h2>Estimate for BOQ Rev ' + E.boq_rev + '</h2><span class="badge ' + (E.status === 'complete' ? 's-awarded' : 's-tendering') + '">' + esc(stat) + '</span><span class="sp"></span><span class="small muted">Tender currency ' + esc(t.currency) + ' · min. ' + min + ' quotes per line</span></div>' +
      '<div class="grid g4" style="margin:12px 0">' + [['Cost', tot.cost], ['Overhead ' + E.markups.overhead_pct + '%', tot.overhead], ['Contingency ' + E.markups.contingency_pct + '%', tot.contingency], ['Margin ' + E.markups.margin_pct + '%', tot.margin], ['Tender price', tot.tender_price]]
        .map(([l, v], i) => '<div class="kpi" style="cursor:default' + (i === 4 ? ';border-color:var(--accent)' : '') + '"><div class="n" style="font-size:18px">' + money(v) + '</div><div class="l">' + esc(l) + '</div></div>').join('') + '</div>' +
      '<p class="small muted">Exchange rates: ' + ((E.fx || []).length ? E.fx.map((r) => '1 ' + r.from + ' = ' + r.rate + ' ' + r.to + ' (' + r.date + ')').join(' · ') : 'none') + (tot.lines_missing ? ' · <b style="color:var(--warn)">' + tot.lines_missing + ' line(s) not priced yet</b>' : '') + '</p>' +
      '<div class="tbl-wrap"><table><thead><tr><th>Item</th><th>Description</th><th class="num">Qty</th><th>Quotes</th><th>Selected quote (unit cost in ' + esc(t.currency) + ')</th><th class="num">Total</th><th>Reason</th></tr></thead><tbody>' +
      E.lines.map((l) => {
        const b = items.get(l.line_id) || {};
        const c = (E.candidates[l.line_id] || []).slice().sort((a, z) => (a.unit_cost === null) - (z.unit_cost === null) || a.unit_cost - z.unit_cost);
        const low = c.length && c[0].unit_cost !== null ? c[0].unit_cost : null;
        const candLabel = (x) => company(x.vendor_id) + ' · ' + (x.unit_cost === null ? x.unit_price + ' ' + x.currency + ' (no rate)' : money(x.unit_cost) + (x.currency !== t.currency ? ' (' + x.unit_price + ' ' + x.currency + ')' : '')) + (x.unit_cost !== null && x.unit_cost === low ? ' ★ lowest' : '');
        const sel = c.find((x) => x.quote_id === l.selected_quote_id);
        const cell = canSel
          ? '<select data-line="' + l.line_id + '"><option value="">– select –</option>' + c.map((x) => '<option value="' + x.quote_id + '"' + (x.quote_id === l.selected_quote_id ? ' selected' : '') + '>' + esc(candLabel(x)) + '</option>').join('') + '</select>'
          : sel ? esc(candLabel(sel)) : '<span class="muted">–</span>';
        const fewer = l.quotes_count < min;
        return '<tr><td class="mono">' + esc(b.item_no) + '</td><td>' + esc(b.description) + (b.change && b.change !== 'new' ? ' <span class="small chg-' + b.change + '">(' + b.change + ')</span>' : '') + '</td><td class="num">' + qtyFmt(b.qty) + ' ' + esc(b.unit) + '</td>' +
          '<td class="nowrap"' + (fewer ? ' style="color:var(--warn)"' : '') + '>' + l.quotes_count + ' / ' + min + '</td><td style="min-width:280px">' + cell + '</td><td class="num">' + money(l.total_cost) + '</td>' +
          '<td class="small">' + (l.selection_reason ? esc(l.selection_reason) : l.reason_needed ? '<span style="color:var(--bad)">needed: ' + esc(l.reason_needed) + '</span>' : '') + '</td></tr>';
      }).join('') + '</tbody><tfoot><tr><td colspan="5">Total cost</td><td class="num">' + money(tot.cost) + '</td><td></td></tr></tfoot></table></div>' +
      '<h2 style="margin-top:20px">Vendor quotes (' + D.quotes.length + ')</h2>' +
      (D.quotes.length ? '<div class="tbl-wrap"><table style="margin-top:8px"><thead><tr><th>Quote</th><th>Vendor</th><th>Date</th><th>Currency</th><th>Ref</th><th class="num">Lines priced</th><th>BOQ rev</th><th>File</th><th></th></tr></thead><tbody>' +
        D.quotes.map((q) => '<tr><td class="mono">' + q.id + '</td><td>' + esc(company(q.vendor_id)) + '</td><td>' + esc(q.date) + '</td><td>' + esc(q.currency) + '</td><td>' + esc(q.ref) + '</td><td class="num">' + q.lines.length + '</td><td>Rev ' + q.boq_rev + '</td><td>' + (q.doc_id ? '<a href="/api/tenders/' + t.id + '/documents/' + q.doc_id + '">' + q.doc_id + '</a>' : '–') + '</td><td>' + (D.actions.includes('delete_quote') && q.boq_rev === E.boq_rev ? '<button class="btn sm danger" data-delq="' + q.id + '">Delete</button>' : '') + '</td></tr>').join('') + '</tbody></table></div>'
        : '<p class="muted">No quotes yet.</p>');

    el.querySelectorAll('select[data-line]').forEach((s) => (s.onchange = () => {
      const lineId = s.dataset.line;
      const qid = s.value;
      if (!qid) return;
      const c = E.candidates[lineId];
      const pick = c.find((x) => x.quote_id === qid);
      const known = c.every((x) => x.unit_cost !== null);
      const low = known ? Math.min(...c.map((x) => x.unit_cost)) : null;
      const why = [];
      if (c.length < min) why.push('only ' + c.length + ' of ' + min + ' required quotes');
      if (known && pick.unit_cost > low + 0.005) why.push('not the lowest price');
      if (why.length) {
        openForm({ title: 'Reason required', intro: 'Item ' + esc(items.get(lineId).item_no) + ': ' + esc(why.join(' and ')) + '.', fields: [{ name: 'reason', label: 'Reason', type: 'textarea', required: true }], submitLabel: 'Select quote',
          onSubmit: async (v) => { await act(t.id, 'select_quote', { line_id: lineId, quote_id: qid, reason: v.reason }); reload(); return 'Quote selected.'; } });
        $('#dlg').addEventListener('close', () => reload(), { once: true });
      } else {
        run(act(t.id, 'select_quote', { line_id: lineId, quote_id: qid }), 'Quote selected.');
      }
    }));
    el.querySelectorAll('[data-delq]').forEach((b) => (b.onclick = () => run(act(t.id, 'delete_quote', { quote_id: b.dataset.delq }), 'Quote deleted.')));
    void qById;
  }

  function tabDocs(el, D) {
    const types = { tender_invitation: 'Invitation', tender_document: 'Tender document', boq_excel: 'BOQ Excel', addendum: 'Addendum', deadline_extension: 'Deadline extension', vendor_quote: 'Vendor quote', submission_proof: 'Submission proof', loa: 'Letter of Award', other: 'Other' };
    el.innerHTML = '<div class="tbl-wrap"><table><thead><tr><th>Doc</th><th>Type</th><th>Name</th><th>Uploaded by</th><th>When</th><th class="num">Size</th></tr></thead><tbody>' +
      D.documents.map((d) => '<tr><td class="mono">' + d.id + '</td><td>' + esc(types[d.type] || d.type) + '</td><td><a href="/api/tenders/' + D.tender.id + '/documents/' + d.id + '">' + esc(d.name) + '</a></td><td>' + esc(userName(d.uploaded_by)) + '</td><td class="nowrap">' + esc(fmtTime(d.uploaded_at)) + '</td><td class="num">' + Math.max(1, Math.round(d.size / 1024)) + ' KB</td></tr>').join('') + '</tbody></table></div>';
  }

  function describe(e) {
    const st = (s) => STATUS_LABEL[s] || s;
    switch (e.action) {
      case 'tender_created': return 'Tender registered with ' + e.documents + ' document(s).' + (e.linked_tender_id ? ' Re-tender of ' + e.linked_tender_id + '.' : '');
      case 'deadline_changed': return 'Deadline changed ' + e.from + ' → ' + e.to + '. Reason: ' + e.reason;
      case 'document_uploaded': return 'Document ' + e.doc_id + ' uploaded (' + e.name + ').';
      case 'step_changed': return 'Step: ' + stepLabel(e.from) + ' → ' + stepLabel(e.to) + (e.new_boq_rev !== null && e.new_boq_rev !== undefined ? ' (new BOQ Rev ' + e.new_boq_rev + ')' : '') + '.';
      case 'info_updated': return 'Information updated: ' + e.fields.join(', ') + '.';
      case 'boq_imported': return 'BOQ Rev ' + e.boq_rev + ' imported from Excel (' + e.lines + ' lines).';
      case 'boq_saved': return 'BOQ Rev ' + e.boq_rev + ' saved (' + e.lines + ' lines).';
      case 'boq_copied': return 'BOQ copied from the closed tender (' + e.lines + ' lines).';
      case 'boq_rev_created': return 'New BOQ Rev ' + e.boq_rev + ' (' + e.cause + '): ' + e.note + (e.notify && e.notify.length ? ' Procurement notified.' : '');
      case 'handed_over_to_estimation': return 'BOQ Rev ' + e.boq_rev + ' locked and handed over to Procurement. Lines: ' + e.changes.new + ' new, ' + e.changes.changed + ' changed, ' + e.changes.unchanged + ' unchanged, ' + e.changes.removed + ' removed.';
      case 'quote_added': return 'Quote ' + e.quote_id + ' from ' + company(e.vendor_id) + ' (' + e.currency + ', ' + e.lines + ' lines).';
      case 'quote_deleted': return 'Quote ' + e.quote_id + ' deleted.';
      case 'fx_set': return 'Exchange rates: ' + e.rates.map((r) => r.from + ' ' + r.rate).join(', ') + '.';
      case 'markups_set': return 'Markups: overhead ' + e.overhead_pct + '%, contingency ' + e.contingency_pct + '%, margin ' + e.margin_pct + '%.';
      case 'quote_selected': return 'Line ' + e.line_id + ': selected ' + e.quote_id + (e.reason ? ' – reason: ' + e.reason : '') + '.';
      case 'estimate_completed': return 'Estimate complete. Tender price ' + money(e.tender_price, e.currency) + '. Back to BD for submission.';
      case 'returned_to_bd': return 'Returned to BD: ' + e.comment;
      case 'retendered_as': return 'Re-tendered as ' + e.new_tender_id + '.';
      case 'status_changed':
        if (e.to === 'on_hold') return 'Status ' + st(e.from) + ' → On hold. ' + reasonLabel('hold', e.reason_code) + ': ' + e.note;
        if (e.to === 'closed') return 'Status ' + st(e.from) + ' → Closed. ' + reasonLabel('close', e.reason_code) + ': ' + e.note;
        if (e.from === 'on_hold') return 'Resumed after ' + e.hold_days + ' day(s) on hold, at step ' + stepLabel(e.resume_step) + ' (' + st(e.to) + '). ' + e.note;
        if (e.to === 'submitted') return 'Bid submitted on ' + e.date + ' at ' + money(e.tender_price) + '.';
        if (e.to === 'awarded') return 'Awarded on ' + e.date + ' for ' + money(e.value, e.currency) + ' (BOQ Rev ' + e.boq_rev + '). Handoff to Award stage created.';
        return 'Status ' + st(e.from) + ' → ' + st(e.to) + '.';
      default: return e.action;
    }
  }

  function tabHistory(el, D) {
    el.innerHTML = '<p class="small muted" style="margin-top:0">Every action, newest first. Stored in history.jsonl (append-only).</p><ul class="hist">' +
      D.history.map((e) => '<li><span class="mono muted">' + esc(fmtTime(e.at)) + '</span> · <b>' + esc(userName(e.by)) + '</b><br>' + esc(describe(e)) + '</li>').join('') + '</ul>';
  }

  function tabHandoff(el, D) {
    const h = D.handoff;
    el.innerHTML = '<div class="row"><h2>What the Award stage receives</h2><span class="badge s-submitted">' + esc(h.status) + '</span></div>' +
      '<p class="muted small">Snapshot written to <span class="mono">tenders/' + esc(h.tender_id) + '/handoff/award.json</span> when the tender was awarded. Later stages read this file; they never change tender files.</p>' +
      '<dl class="kv" style="margin-top:10px">' +
      [['Client / Consultant', esc(company(h.tender.client_id)) + ' / ' + esc(company(h.tender.consultant_id))], ['Award value', '<b>' + money(h.award.value, h.award.currency) + '</b> on ' + esc(h.award.date)],
        ['Submitted price', money(h.submitted.tender_price, h.submitted.currency)], ['Letter of Award', '<a href="/api/tenders/' + h.tender_id + '/documents/' + h.award.loa_doc_id + '">' + h.award.loa_doc_id + '</a>'],
        ['Awarded BOQ', 'Rev ' + h.boq.rev + ' · ' + h.boq.lines.length + ' lines'], ['Estimate', 'cost ' + money(h.estimate.totals.cost) + ' · tender price ' + money(h.estimate.totals.tender_price)],
        ['Vendor quotes used', h.vendor_quotes.length + ' (' + h.vendor_quotes.map((q) => company(q.vendor_id)).join(', ') + ')'], ['Documents', h.documents.length], ['Scope', esc(h.tender.scope.description)],
        ['Expected start / duration', esc(h.tender.dates.expected_start || '–') + ' / ' + (h.tender.dates.duration_months || '–') + ' months'], ['Picked up by', h.consumed_by ? esc(h.consumed_by) : '<span class="muted">not yet – Award stage is the next to build</span>']]
        .map(([k, v]) => '<dt>' + k + '</dt><dd>' + v + '</dd>').join('') + '</dl>';
  }

  // ---------- handoffs & cycle ----------
  async function viewHandoffs(view) {
    const list = await api('GET', '/api/handoffs/award');
    view.innerHTML = '<div class="panel"><h1>Ready for the Award stage</h1><p class="muted">Awarded tenders waiting to be picked up by Stage 2 (Award). This list is the entry point of the next workflow cycle.</p>' +
      '<div class="tbl-wrap"><table style="margin-top:10px"><thead><tr><th>Tender</th><th>Name</th><th>Client</th><th class="num">Award value</th><th>Award date</th><th>Handoff</th></tr></thead><tbody>' +
      (list.length ? list.map((h) => '<tr class="click" data-id="' + h.tender_id + '"><td class="mono">' + h.tender_id + '</td><td>' + esc(h.name) + '</td><td>' + esc(h.client) + '</td><td class="num">' + money(h.value, h.currency) + '</td><td>' + esc(h.date) + '</td><td><span class="badge s-submitted">' + esc(h.status) + '</span></td></tr>').join('') : '<tr><td colspan="6" class="empty">Nothing awarded yet.</td></tr>') +
      '</tbody></table></div></div>';
    view.querySelectorAll('tr[data-id]').forEach((r) => (r.onclick = () => (location.hash = '#/t/' + r.dataset.id + '/handoff')));
  }

  function viewCycle(view) {
    const li = (a) => '<ul>' + a.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    view.innerHTML = '<div class="panel"><h1>Workflow cycle</h1><p class="muted">Built one stage at a time. Each stage receives a handoff file from the previous one and writes one for the next.</p>' +
      '<div class="tbl-wrap"><table style="margin-top:10px"><thead><tr><th>#</th><th>Stage</th><th>Owner</th><th>Status</th><th>Receives</th><th>Hands over</th></tr></thead><tbody>' +
      M().stages.map((s) => '<tr><td>' + s.no + '</td><td>' + esc(s.name) + '</td><td>' + esc(label('departments', s.owner)) + '</td><td><span class="badge ' + (s.status === 'live' ? 's-awarded' : s.status === 'next' ? 's-submitted' : 's-closed') + '">' + esc(s.status) + '</span></td><td class="mono small">' + esc(s.receives || '–') + '</td><td class="mono small">' + esc(s.hands_over || '–') + '</td></tr>').join('') +
      '</tbody></table></div></div>' +
      '<div class="panel"><h2>Stage 1 · Tender – the three axes of each step</h2>' +
      ['received', 'extract', 'estimation', 'submission'].map((s, i) => '<h3 style="margin:16px 0 8px">' + (i + 1) + '. ' + esc(stepLabel(s)) + '</h3><div class="three"><div><h3>Needs from previous</h3>' + li(STEP_INFO[s].needs) + '</div><div><h3>Constraints</h3>' + li(STEP_INFO[s].rules) + '</div><div><h3>Next step</h3>' + li(STEP_INFO[s].next) + '</div></div>').join('') +
      '<h3 style="margin:16px 0 8px">Statuses (BD only)</h3><div class="tbl-wrap"><table><thead><tr><th>From</th><th>To</th><th>Required</th></tr></thead><tbody>' +
      [['Tendering', 'Submitted', 'Complete estimate, submission date ≤ deadline, proof file'], ['Tendering / Submitted', 'On hold', 'Reason from list + note'], ['On hold', 'Tendering / Submitted', 'Resume note + step to go back to (BD chooses)'], ['Tendering / Submitted / On hold', 'Closed (final)', 'Reason from list + note'], ['Submitted', 'Awarded', 'LOA file, award value, award date, awarded BOQ revision']]
        .map((r) => '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td><td>' + r[2] + '</td></tr>').join('') + '</tbody></table></div></div>';
  }

  // ---------- boot ----------
  async function boot() {
    try {
      S.master = await api('GET', '/api/master');
    } catch (e) {
      $('#view').innerHTML = '<div class="panel err">Cannot reach the server: ' + esc(e.message) + '</div>';
      return;
    }
    if (!M().users.some((u) => u.id === S.user)) S.user = M().users[0].id;
    renderUserPicker();
    renderStagebar();
    window.addEventListener('hashchange', () => { S.boqView = null; route(); });
    route();
  }
  boot();
})();
