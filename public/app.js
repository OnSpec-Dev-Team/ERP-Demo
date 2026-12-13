/* ERP Demo – browser app. Plain JavaScript, no build step.
   All rules live on the server; this file only shows data and sends actions. */
(function () {
  'use strict';

  const S = { master: null, user: localStorage.getItem('erp-user') || 'BD', pages: [], filter: 'all', detail: null, boqView: null };
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = (v) => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n, c) => (n === null || n === undefined ? '–' : Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (c ? ' ' + c : ''));
  const qtyFmt = (n) => (n === null || n === undefined ? '' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 }));
  const today = () => new Date().toISOString().slice(0, 10);
  const fmtTime = (iso) => iso ? iso.slice(0, 10) + ' ' + iso.slice(11, 16) : '';

  // ---------- lookups ----------
  const M = () => S.master;
  const company = (id) => (M().companies.find((c) => c.id === id) || { name: id || '–' }).name;
  const userName = (id) => { const u = M().users.find((x) => x.id === id); return u ? u.name : id; };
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
      rules: ['Consultant, scope description, at least one discipline, and whether engineering design is in scope.', 'BOQ from the Excel template; every line needs item no., description, discipline, unit and quantity > 0.', 'Hand-over locks the BOQ revision. Any later change (client addendum or BD correction) = new revision.'],
      next: ['Cost estimation: Procurement (items) and Technical (design, if in scope), both notified at hand-over.'],
    },
    estimation: {
      needs: ['A locked BOQ revision.'],
      rules: ['Procurement and BD only (no technical approval). Technical prices engineering design in parallel, only when design is in scope.', 'One sheet: every item has a group (master list) and a unit price.', 'Every group has one vendor (from the vendor list) and the currency of its prices.', 'An exchange rate for every foreign currency; it is frozen with the date the estimate is sent to BD.', 'Procurement sets overhead, contingency and margin. No approval step.', 'Procurement or Technical can return the tender to BD with a comment.', 'Complete only when items (Procurement) and design (Technical, if in scope) are both complete.'],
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
    sel.innerHTML = M().users.map((u) => '<option value="' + u.id + '"' + (u.id === S.user ? ' selected' : '') + '>' + esc(u.name) + '</option>').join('');
    sel.onchange = async () => {
      S.user = sel.value; localStorage.setItem('erp-user', S.user); S.filter = 'all';
      await loadMe();
      if (location.hash === home()) route(); else location.hash = home();
    };
  }

  // Each department sees only the pages of its own job; the server enforces the same rules.
  const PAGES = { tenders: ['#/', 'Tenders'], handoffs: ['#/handoffs', 'Ready for Award'], projects: ['#/projects', 'Projects'], cycle: ['#/cycle', 'Workflow cycle'] };
  const can = (page) => S.pages.includes(page);
  const home = () => PAGES[S.pages[0]][0];
  async function loadMe() {
    S.pages = (await api('GET', '/api/me')).pages;
    $('.topnav').innerHTML = S.pages.map((k) => '<a href="' + PAGES[k][0] + '">' + PAGES[k][1] + '</a>').join('');
  }

  // ---------- router ----------
  async function route() {
    const h = location.hash.replace(/^#/, '') || '/';
    document.querySelectorAll('.topnav a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#' + h));
    const view = $('#view');
    const page = h === '/' || h === '/new' || h.startsWith('/t/') ? 'tenders' : h.startsWith('/p/') ? 'projects' : h.slice(1);
    if (PAGES[page] && !can(page)) {
      view.innerHTML = '<div class="panel empty"><b>' + esc(me().name) + '</b> has no access to ' + esc(PAGES[page][1]) + '. <a href="' + home() + '">Go to your work</a></div>';
      return;
    }
    try {
      let m;
      if (h === '/') await viewList(view);
      else if (h === '/new') viewNew(view);
      else if (h === '/handoffs') await viewHandoffs(view);
      else if (h === '/projects') await viewProjects(view);
      else if ((m = h.match(/^\/p\/(PRJ-\d{4,})(?:\/(\w+))?$/))) await viewProject(view, m[1], m[2]);
      else if (h === '/cycle') viewCycle(view);
      else if ((m = h.match(/^\/t\/(TND-\d{4}-\d{4})(?:\/(\w+))?$/))) await viewTender(view, m[1], m[2]);
      else view.innerHTML = '<div class="panel empty">Page not found. <a href="' + home() + '">Go to your work</a></div>';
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

    // "Your work" = tenders whose action_by (stored in tender.json) names this department.
    const what = (t) => d === 'PROC' ? 'Cost estimation (items)' : d === 'TECH' ? 'Design estimate'
      : t.overdue ? 'Overdue – extend, hold or close' : t.status === 'on_hold' ? 'On hold – resume or close' : t.status === 'submitted' ? 'Waiting for client decision'
      : t.step === 'received' ? 'Start extraction' : t.step === 'extract' ? 'Extract information / BOQ' : 'Submit the bid';
    const mine = list.filter((t) => (t.action_by || []).includes(d) || (d === 'BD' && t.overdue)).map((t) => [t, what(t)]);

    const title = { PROC: ['Tenders at cost estimation', 'Procurement sees a tender only while it is at cost estimation (with BD).'], TECH: ['Tenders needing a design estimate', 'Technical sees a tender only while its design estimate is in scope at cost estimation.'], PC: ['Tenders', 'Stage 1 of the workflow cycle. Read-only overview.'] }[d] || ['Tenders', 'Stage 1 of the workflow cycle.'];
    view.innerHTML =
      '<div class="row"><div><h1>' + title[0] + '</h1><p class="muted" style="margin:2px 0 0">' + title[1] + ' Acting as <b>' + esc(me().name) + '</b>.</p></div><span class="sp"></span>' +
      (d === 'BD' ? '<a class="btn primary" href="#/new">+ Register tender</a>' : '') + '</div>' +
      (['PROC', 'TECH'].includes(d) ? '' : '<div class="grid g4">' + tiles.map(([k, l]) => '<button class="kpi' + (S.filter === k ? ' on' : '') + '" data-f="' + k + '"><div class="n">' + counts[k] + '</div><div class="l">' + l + '</div></button>').join('') + '</div>') +
      (d === 'PC' ? '' : '<div class="panel"><h2>Your work</h2>' + (mine.length
        ? '<table style="margin-top:8px"><tbody>' + mine.map(([t, what]) => '<tr class="click" data-id="' + t.id + '"><td class="mono nowrap">' + t.id + '</td><td>' + esc(t.name) + '</td><td>' + esc(what) + '</td><td class="nowrap">' + (t.overdue ? '<span class="badge a-overdue">Overdue</span>' : t.reminder ? '<span class="badge a-reminder">' + t.days_left + ' days left</span>' : '') + '</td></tr>').join('') + '</tbody></table>'
        : '<p class="muted" style="margin:6px 0 0">Nothing waiting for you.</p>') + '</div>') +
      '<div class="panel tbl-wrap"><table><thead><tr><th>Tender</th><th>Name</th><th>Client</th><th>Status</th><th>Step</th><th>Deadline</th><th>BOQ</th><th class="num">Tender price</th></tr></thead><tbody>' +
      (shown.length ? shown.map((t) => '<tr class="click" data-id="' + t.id + '"><td class="mono nowrap">' + t.id + '</td><td>' + esc(t.name) + '<div class="small muted">' + esc(t.client_ref) + '</div></td><td>' + esc(t.client) + '</td><td>' + statusBadge(t.status) + '</td><td class="nowrap">' + esc(t.step_label) + '</td><td class="nowrap">' + esc(t.submission_deadline) +
        (t.overdue ? ' <span class="badge a-overdue">Overdue</span>' : t.reminder ? ' <span class="badge a-reminder">' + t.days_left + 'd</span>' : '') + '</td><td>' + (t.boq_rev === null ? '–' : 'Rev ' + t.boq_rev) + '</td><td class="num">' + money(t.tender_price, t.currency) + '</td></tr>').join('')
        : '<tr><td colspan="8" class="empty">No tenders in this view.</td></tr>') + '</tbody></table></div>';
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
    const stepWho = { received: 'BD', extract: 'BD', estimation: 'Procurement + Technical', submission: 'BD' };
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
  // After Procurement/Technical hands the tender back, it leaves their list: return to the list.
  const leaveIfGone = (r) => { if (['PROC', 'TECH'].includes(me().department)) location.hash = home(); return r; };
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
      ['save_estimate', 'Open estimate sheet', false, () => (location.hash = '#/t/' + t.id + '/estimate')],
      ['complete_estimate', 'Send to BD →', true, () => confirmRun('Send the estimate to BD?', 'Tender price: <b>' + money(D.estimate && D.estimate.totals.tender_price, t.currency) + '</b>.' + (D.estimate && D.estimate.design && D.estimate.design.status !== 'complete' ? ' Technical has not completed the design estimate yet: the tender moves to Submission when both are complete.' : ' The tender goes back to BD for submission.'), () => act(t.id, 'complete_estimate').then(leaveIfGone), 'Item estimate complete.')],
      ['complete_design', 'Complete design estimate →', true, () => confirmRun('Complete the design estimate?', 'Design total: <b>' + money(D.estimate && D.estimate.totals.design_cost, t.currency) + '</b>.' + (D.estimate && D.estimate.items_status !== 'complete' ? ' Procurement has not completed the item estimate yet.' : ' The tender goes back to BD for submission.'), () => act(t.id, 'complete_design'), 'Design estimate complete.')],
      ['return_to_bd', 'Return to BD', false, () => dlgSimple('Return to BD', 'Tell BD what is missing or unclear. BD will fix it in a new BOQ revision.', [{ name: 'comment', label: 'Comment', type: 'textarea', required: true }], (v) => act(t.id, 'return_to_bd', v).then(leaveIfGone), 'Returned to BD.')],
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
      : '<span class="muted small">' + (['closed', 'awarded'].includes(t.status) ? 'No further actions in the Tender stage.' : 'No actions for ' + esc(me().name) + ' at this step. Switch "Acting as" to see other departments.') + '</span>';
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
        { name: 'design_in_scope', label: 'Engineering design in scope?', type: 'select', placeholder: false, value: t.scope.design_in_scope ? 'yes' : 'no', options: [['no', 'No: supply only (Procurement prices items)'], ['yes', 'Yes: Technical also prices the design']] },
        { name: 'site_visit', label: 'Site visit date', type: 'date', value: t.dates.site_visit },
        { name: 'clarification_deadline', label: 'Clarification deadline', type: 'date', value: t.dates.clarification_deadline },
        { name: 'expected_start', label: 'Expected project start', type: 'date', value: t.dates.expected_start },
        { name: 'duration_months', label: 'Project duration (months)', type: 'number', value: t.dates.duration_months },
        { name: 'currency', label: 'Tender currency', type: 'select', value: t.currency, placeholder: false, options: M().currencies.map((c) => [c.code, c.code + ' – ' + c.label]) },
      ],
      onSubmit: async (v) => {
        await act(t.id, 'update_info', { consultant_id: v.consultant_id, currency: v.currency, scope: { description: v.description, disciplines: v.disciplines, design_in_scope: v.design_in_scope === 'yes' }, dates: { site_visit: v.site_visit, clarification_deadline: v.clarification_deadline, expected_start: v.expected_start, duration_months: v.duration_months } });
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
        ['Currency', esc(t.currency)], ['Scope', t.scope.description ? esc(t.scope.description) : '<span class="muted">not set</span>'],
        ['Disciplines', t.scope.disciplines.map((d) => '<span class="pill">' + esc(label('disciplines', d)) + '</span>').join(' ') || '<span class="muted">none</span>'],
        ['Engineering design', t.scope.design_in_scope ? 'In scope (Technical prices it)' : 'Not in scope (supply only)'], ['Received', esc(t.dates.received)], ['Submission deadline', '<b>' + esc(t.dates.submission_deadline) + '</b>'], ['Site visit', esc(t.dates.site_visit || '–')], ['Clarification deadline', esc(t.dates.clarification_deadline || '–')],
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

  // Cost estimation sheet (Procurement): group per item, vendor + currency per group, unit price per item,
  // exchange rate per foreign currency, markups. One Save button; "Send to BD" freezes the rates.
  // Every BOQ revision keeps its own estimate. The table lists them all; pick one to see it.
  // The current revision is the working one; older ones are read-only history.
  async function tabEstimate(el, D) {
    const t = D.tender;
    const withEst = D.revisions.filter((r) => r.estimate_status);
    if (!withEst.length) { el.innerHTML = '<div class="empty">The estimate opens when BD hands the BOQ over to Procurement.</div>'; return; }
    const cur = t.boq_current_rev;
    const want = S.estView && S.estView.id === t.id ? S.estView.rev : (D.estimate ? cur : withEst[withEst.length - 1].rev);
    const stat = { in_progress: 'In progress', complete: 'Sent to BD', returned_to_bd: 'Returned to BD', superseded: 'Superseded by a new BOQ revision' };
    const hist = '<div class="panel" style="margin-bottom:14px"><h2>Estimate per BOQ revision</h2><div class="tbl-wrap"><table id="est-revs" style="margin-top:8px"><thead><tr><th>BOQ</th><th>Cause</th><th class="num">Lines</th><th>Estimate</th><th class="num">Tender price</th><th>Sent to BD / returned</th><th></th></tr></thead><tbody>' +
      D.revisions.slice().reverse().map((r) => '<tr' + (r.estimate_status ? ' class="click" data-rev="' + r.rev + '"' : '') + (r.rev === want ? ' style="background:var(--sel,#e8f1f8)"' : '') + '><td class="mono nowrap">Rev ' + r.rev + (r.rev === cur ? ' <span class="small muted">(current)</span>' : '') + '</td><td>' + esc(r.cause) + (r.note ? '<div class="small muted">' + esc(r.note) + '</div>' : '') + '</td><td class="num">' + r.lines + '</td>' +
        '<td>' + (r.estimate_status ? esc(r.returned ? 'Returned to BD' + (r.rev < cur ? ' → new revision' : '') : r.sent && r.estimate_status === 'in_progress' ? 'Items sent to BD · waiting for Technical (design)' : stat[r.estimate_status] || r.estimate_status) : '<span class="muted">' + (r.locked ? '–' : 'BOQ not handed over yet') + '</span>') + '</td>' +
        '<td class="num">' + (r.tender_price !== null && r.tender_price !== undefined ? money(r.tender_price, t.currency) : '–') + '</td>' +
        '<td class="small">' + (r.sent ? 'Sent ' + esc(fmtTime(r.sent.at)) : '') + (r.returned ? 'Returned ' + esc(fmtTime(r.returned.at)) + ': ' + esc(r.returned.comment) : '') + '</td>' +
        '<td>' + (r.estimate_status ? (r.rev === want ? '<b class="small">shown</b>' : '<span class="small">view →</span>') : '') + '</td></tr>').join('') + '</tbody></table></div></div>';
    let V = D;
    if (want !== cur || !D.estimate) {
      const r = await api('GET', '/api/tenders/' + t.id + '/boq/' + want);
      V = { ...D, boq: r.boq, estimate: r.estimate, actions: [] };
    }
    el.innerHTML = hist + '<div id="est-body"></div>';
    el.querySelectorAll('#est-revs tr[data-rev]').forEach((tr) => (tr.onclick = () => { S.estView = { id: t.id, rev: Number(tr.dataset.rev) }; reload(); }));
    const body = $('#est-body', el);
    if (want !== cur) body.insertAdjacentHTML('beforebegin', '<div class="alert reminder">History: estimate of <b>BOQ Rev ' + want + '</b> (read-only). The current revision is Rev ' + cur + '.</div>');
    estimateSheet(body, V);
  }

  function estimateSheet(el, D) {
    const t = D.tender;
    const E = D.estimate;
    const edit = D.actions.includes('save_estimate');
    const items = new Map(D.boq.lines.map((l) => [l.line_id, l]));
    const groups = new Map((E.groups || []).map((g) => [g.code, g]));
    const tot = E.totals || {};
    const stat = E.returned ? 'Returned to BD' : ({ in_progress: 'In progress', complete: 'Complete', returned_to_bd: 'Returned to BD', superseded: 'Superseded' }[E.status] || E.status);
    const part = (s) => (s === 'complete' ? '<span class="badge s-awarded">complete</span>' : '<span class="badge s-tendering">in progress</span>');
    const cats = M().package_categories;
    const vendors = M().companies.filter((c) => c.roles.includes('vendor'));
    const sel = (name, opts, v, blankLabel) => '<select name="' + name + '">' + (blankLabel !== undefined ? '<option value="">' + blankLabel + '</option>' : '') + opts.map(([k, l]) => '<option value="' + k + '"' + (k === v ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select>';
    const foreign = [...new Set((E.groups || []).map((g) => g.currency))].filter((c) => c !== t.currency);
    const rateOf = (c) => (E.fx || []).find((r) => r.from === c);

    el.innerHTML =
      '<div class="row"><h2>Cost estimate · BOQ Rev ' + E.boq_rev + '</h2><span class="badge ' + (E.status === 'complete' ? 's-awarded' : 's-tendering') + '">' + esc(stat) + '</span><span class="sp"></span><span class="small muted">Tender currency ' + esc(t.currency) + '</span></div>' +
      '<p class="small" style="margin:6px 0 0">Items (Procurement): ' + part(E.items_status) + (E.design ? ' · Design (Technical): ' + part(E.design.status) : ' · Engineering design not in scope') + (E.sent ? ' · sent to BD ' + esc(fmtTime(E.sent.at)) : '') + (E.returned ? ' · returned to BD ' + esc(fmtTime(E.returned.at)) + ' by ' + esc(userName(E.returned.by)) + ': <i>' + esc(E.returned.comment) + '</i>' : '') + '</p>' +
      (edit ? '<ol class="small" style="margin:10px 0 0;padding-left:18px"><li>For each item pick its <b>group</b> and type the <b>unit price</b>.</li><li>For each group pick the <b>vendor</b> and the <b>currency</b> of its prices.</li><li>Type today\'s <b>exchange rate</b> for each foreign currency, and the <b>markups</b>.</li><li><b>Save</b> any time. When everything is filled, <b>Send to BD</b>: the rates are frozen with that date.</li></ol>' : '') +
      '<div class="grid g4" style="margin:12px 0">' + [['Cost' + (E.design ? ' (items ' + money(tot.items_cost) + ' + design ' + money(tot.design_cost) + ')' : ''), tot.cost], ['Overhead ' + E.markups.overhead_pct + '%', tot.overhead], ['Contingency ' + E.markups.contingency_pct + '%', tot.contingency], ['Margin ' + E.markups.margin_pct + '%', tot.margin], ['Tender price (' + t.currency + ')', tot.tender_price]]
        .map(([l, v], i) => '<div class="kpi" style="cursor:default' + (i === 4 ? ';border-color:var(--accent)' : '') + '"><div class="n" style="font-size:18px">' + money(v) + '</div><div class="l">' + esc(l) + '</div></div>').join('') + '</div>' +
      (tot.lines_missing ? '<p class="small" style="color:var(--warn);margin:0 0 8px"><b>' + tot.lines_missing + '</b> item(s) still need a group, a unit price or an exchange rate.</p>' : '') +
      '<h2>Items</h2><div class="tbl-wrap"><table id="est-items" style="margin-top:8px"><thead><tr><th>Item</th><th>Description</th><th class="num">Qty</th><th>Unit</th><th>Group</th><th>Unit price</th><th>Currency</th><th class="num">Total</th><th class="num">Cost (' + esc(t.currency) + ')</th></tr></thead><tbody>' +
      E.lines.map((l) => {
        const b = items.get(l.line_id) || {};
        const total = l.unit_price ? l.unit_price * b.qty : null;
        return '<tr data-line="' + l.line_id + '"><td class="mono">' + esc(b.item_no) + '</td><td>' + esc(b.description) + (b.change && b.change !== 'new' && b.change !== 'unchanged' ? ' <span class="small chg-' + b.change + '">(' + b.change + ')</span>' : '') + '<div class="small muted">' + esc(label('disciplines', b.discipline)) + '</div></td><td class="num">' + qtyFmt(b.qty) + '</td><td>' + esc(b.unit) + '</td>' +
          '<td style="min-width:170px">' + (edit ? sel('group', cats.map((c) => [c.code, c.label]), l.group || '', '– group –') : esc(l.group ? label('package_categories', l.group) : '–')) + '</td>' +
          '<td style="width:130px">' + (edit ? '<input name="unit_price" type="number" step="0.01" min="0" value="' + esc(l.unit_price ?? '') + '">' : money(l.unit_price)) + '</td>' +
          '<td>' + esc(l.currency || t.currency) + '</td><td class="num">' + money(total) + '</td><td class="num">' + money(l.total_cost) + '</td></tr>';
      }).join('') + '</tbody><tfoot><tr><td colspan="8">Items cost (' + esc(t.currency) + ')</td><td class="num">' + money(tot.items_cost) + '</td></tr></tfoot></table></div>' +
      '<h2 style="margin-top:18px">Groups</h2>' + ((E.groups || []).length
        ? '<div class="tbl-wrap"><table id="est-groups" style="margin-top:8px"><thead><tr><th>Group</th><th>Vendor</th><th>Currency</th><th class="num">Items</th><th class="num">Total (group currency)</th></tr></thead><tbody>' +
          E.groups.map((g) => '<tr data-group="' + g.code + '"><td>' + esc(label('package_categories', g.code)) + '</td><td style="min-width:240px">' + (edit ? sel('vendor_id', vendors.map((v) => [v.id, v.name]), g.vendor_id || '', '– vendor –') : esc(g.vendor_id ? company(g.vendor_id) : '–')) + '</td>' +
            '<td style="width:120px">' + (edit ? sel('currency', M().currencies.map((c) => [c.code, c.code]), g.currency) : esc(g.currency)) + '</td><td class="num">' + (g.items || 0) + '</td><td class="num">' + money(g.total, g.currency) + '</td></tr>').join('') + '</tbody></table></div>'
        : '<p class="muted small">No groups yet: pick a group on the items.</p>') +
      '<div class="two" style="display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:18px"><div><h2>Exchange rates</h2>' + (foreign.length
        ? '<table style="margin-top:8px"><tbody>' + foreign.map((c) => '<tr><td class="nowrap">1 ' + c + ' =</td><td style="width:150px">' + (edit ? '<input data-fx="' + c + '" type="number" step="0.000001" min="0" value="' + esc(rateOf(c) ? rateOf(c).rate : '') + '">' : esc(rateOf(c) ? rateOf(c).rate : '–')) + '</td><td>' + esc(t.currency) + (rateOf(c) ? ' <span class="small muted">(' + esc(rateOf(c).date) + ')</span>' : '') + '</td></tr>').join('') + '</tbody></table>'
        : '<p class="muted small">All groups are priced in ' + esc(t.currency) + ': no rate needed.</p>') + '</div>' +
      '<div><h2>Markups</h2><table style="margin-top:8px"><tbody>' + [['overhead_pct', 'Overhead % (of cost)'], ['contingency_pct', 'Contingency % (of cost)'], ['margin_pct', 'Margin % (of cost + overhead + contingency)']].map(([k, l]) => '<tr><td>' + l + '</td><td style="width:120px">' + (edit ? '<input data-mk="' + k + '" type="number" step="0.1" min="0" max="100" value="' + esc(E.markups[k]) + '">' : esc(E.markups[k])) + '</td></tr>').join('') + '</tbody></table></div></div>' +
      (edit ? '<div class="row" style="margin-top:14px"><span class="sp"></span><button class="btn primary" id="est-save">Save estimate</button></div>' : '') +
      (E.design ? '<h2 style="margin-top:20px">Engineering design estimate (Technical)</h2><div id="designbox" style="margin-top:8px"></div>' : '');

    if (edit) {
      const collect = () => ({
        lines: [...el.querySelectorAll('#est-items tr[data-line]')].map((r) => ({ line_id: r.dataset.line, group: r.querySelector('[name=group]').value, unit_price: r.querySelector('[name=unit_price]').value })),
        groups: [...el.querySelectorAll('#est-groups tr[data-group]')].map((r) => ({ code: r.dataset.group, vendor_id: r.querySelector('[name=vendor_id]').value, currency: r.querySelector('[name=currency]').value })),
        fx: [...el.querySelectorAll('[data-fx]')].map((i) => ({ from: i.dataset.fx, rate: i.value })),
        markups: Object.fromEntries([...el.querySelectorAll('[data-mk]')].map((i) => [i.dataset.mk, i.value])),
      });
      const save = (msg) => run(act(t.id, 'save_estimate', collect()), msg);
      $('#est-save', el).onclick = () => save('Estimate saved.');
      // A new group or currency changes the tables below: save at once so they show up.
      el.querySelectorAll('[name=group], #est-groups [name=currency]').forEach((x) => (x.onchange = () => save('Saved.')));
    }
    if (E.design) designBox($('#designbox', el), D);
  }

  function designBox(box, D) {
    const t = D.tender;
    const E = D.estimate;
    const lines = E.design.lines;
    if (!D.actions.includes('save_design')) {
      box.innerHTML = lines.length
        ? '<div class="tbl-wrap"><table><thead><tr><th>Discipline</th><th>Description</th><th class="num">Amount</th></tr></thead><tbody>' + lines.map((l) => '<tr><td>' + esc(label('disciplines', l.discipline)) + '</td><td>' + esc(l.description) + '</td><td class="num">' + money(l.amount) + '</td></tr>').join('') + '</tbody><tfoot><tr><td colspan="2">Design total</td><td class="num">' + money(E.totals.design_cost) + '</td></tr></tfoot></table></div>'
        : '<p class="muted">Technical has not entered the design estimate yet.</p>';
      return;
    }
    const opt = (v) => '<option value=""></option>' + M().disciplines.map((x) => '<option value="' + x.code + '"' + (x.code === v ? ' selected' : '') + '>' + esc(x.label) + '</option>').join('');
    const row = (l) => '<tr><td style="width:170px"><select name="discipline">' + opt(l.discipline) + '</select></td><td><input name="description" value="' + esc(l.description) + '"></td><td style="width:150px"><input name="amount" type="number" step="0.01" value="' + esc(l.amount) + '"></td><td style="width:40px"><button type="button" class="btn sm danger" data-del>✕</button></td></tr>';
    box.innerHTML = '<p class="small muted">Amounts in ' + esc(t.currency) + ' (hours × rate, or a fixed sum). Added to the item cost before markups.</p><div class="tbl-wrap"><table><thead><tr><th>Discipline</th><th>Description</th><th class="num">Amount</th><th></th></tr></thead><tbody id="drows">' + (lines.length ? lines : [{ discipline: '', description: '', amount: '' }]).map(row).join('') + '</tbody></table></div>' +
      '<div class="row" style="margin-top:10px"><button type="button" class="btn" id="dadd">+ Add line</button><span class="sp"></span><button type="button" class="btn primary" id="dsave">Save design estimate</button></div>';
    const rows = $('#drows', box);
    const bind = () => rows.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => b.closest('tr').remove()));
    bind();
    $('#dadd', box).onclick = () => { rows.insertAdjacentHTML('beforeend', row({ discipline: '', description: '', amount: '' })); bind(); };
    $('#dsave', box).onclick = () => run(act(t.id, 'save_design', { lines: [...rows.querySelectorAll('tr')].map((r) => ({ discipline: r.querySelector('[name=discipline]').value, description: r.querySelector('[name=description]').value, amount: r.querySelector('[name=amount]').value })).filter((l) => l.discipline || l.description || l.amount) }), 'Design estimate saved.');
  }

  function tabDocs(el, D) {
    const types = { tender_invitation: 'Invitation', tender_document: 'Tender document', boq_excel: 'BOQ Excel', addendum: 'Addendum', deadline_extension: 'Deadline extension', vendor_quote: 'Vendor quote', submission_proof: 'Submission proof', loa: 'Letter of Award', other: 'Other' };
    el.innerHTML = '<div class="tbl-wrap"><table><thead><tr><th>Doc</th><th>Type</th><th>Name</th><th>Uploaded by</th><th>When</th><th class="num">Size</th></tr></thead><tbody>' +
      D.documents.map((d) => '<tr><td class="mono">' + d.id + '</td><td>' + esc(types[d.type] || d.type) + '</td><td><a href="/api/tenders/' + D.tender.id + '/documents/' + d.id + '?as=' + S.user + '">' + esc(d.name) + '</a></td><td>' + esc(userName(d.uploaded_by)) + '</td><td class="nowrap">' + esc(fmtTime(d.uploaded_at)) + '</td><td class="num">' + Math.max(1, Math.round(d.size / 1024)) + ' KB</td></tr>').join('') + '</tbody></table></div>';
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
      case 'handed_over_to_estimation': return 'BOQ Rev ' + e.boq_rev + ' locked and handed over to ' + (e.design_in_scope ? 'Procurement and Technical' : 'Procurement') + '. Lines: ' + e.changes.new + ' new, ' + e.changes.changed + ' changed, ' + e.changes.unchanged + ' unchanged, ' + e.changes.removed + ' removed.';
      case 'estimate_saved': return 'Estimate sheet saved (' + e.groups + ' group(s), items cost ' + money(e.items_cost) + (e.lines_missing ? ', ' + e.lines_missing + ' item(s) still open' : '') + ').';
      case 'design_saved': return 'Design estimate saved: ' + e.lines + ' line(s), total ' + money(e.total) + '.';
      case 'design_completed': return 'Design estimate complete (' + money(e.total) + ').' + (e.waiting_for ? ' Waiting for Procurement.' : '');
      case 'items_estimate_completed': return 'Item estimate sent to BD (' + money(e.items_cost) + ')' + (e.fx && e.fx.length ? ', rates ' + e.fx.map((r) => '1 ' + r.from + ' = ' + r.rate + ' ' + r.to).join(', ') : '') + '.' + (e.waiting_for ? ' Waiting for Technical.' : '');
      case 'project_opened': return 'Opened as project ' + e.project_id + '.';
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
    el.innerHTML = '<div class="row"><h2>What the Award stage receives</h2><span class="badge ' + (h.status === 'consumed' ? 's-awarded' : 's-submitted') + '">' + esc(h.status) + '</span></div>' +
      '<p class="muted small">Snapshot written to <span class="mono">tenders/' + esc(h.tender_id) + '/handoff/award.json</span> when the tender was awarded. The project copies it as its baseline; later stages never change tender files.</p>' +
      '<dl class="kv" style="margin-top:10px">' +
      [['Client / Consultant', esc(company(h.tender.client_id)) + ' / ' + esc(company(h.tender.consultant_id))], ['Award value', '<b>' + money(h.award.value, h.award.currency) + '</b> on ' + esc(h.award.date)],
        ['Submitted price', money(h.submitted.tender_price, h.submitted.currency)], ['Letter of Award', '<a href="/api/tenders/' + h.tender_id + '/documents/' + h.award.loa_doc_id + '?as=' + S.user + '">' + h.award.loa_doc_id + '</a>'],
        ['Awarded BOQ', 'Rev ' + h.boq.rev + ' · ' + h.boq.lines.length + ' lines'], ['Estimate', 'cost ' + money(h.estimate.totals.cost) + ' · tender price ' + money(h.estimate.totals.tender_price)],
        ['Groups / vendors', (h.estimate.groups || []).map((g) => esc(label('package_categories', g.code)) + ': ' + esc(company(g.vendor_id))).join(' · ') || '–'], ['Documents', h.documents.length], ['Scope', esc(h.tender.scope.description)],
        ['Expected start / duration', esc(h.tender.dates.expected_start || '–') + ' / ' + (h.tender.dates.duration_months || '–') + ' months'], ['Picked up by', h.status === 'consumed' ? (h.consumed_by ? (can('projects') ? '<a href="#/p/' + esc(h.consumed_by) + '">' + esc(h.consumed_by) + '</a>' : esc(h.consumed_by)) + ' on ' + esc((h.consumed_at || '').slice(0, 10)) : 'Project Management (no access after the award)') : '<span class="muted">not yet: waiting for Project Management to open the project</span>']]
        .map(([k, v]) => '<dt>' + k + '</dt><dd>' + v + '</dd>').join('') + '</dl>';
  }

  // ---------- Stage 2: Award ----------
  const P_STATUS = { active: 'Active', on_hold: 'On hold', closed: 'Closed', completed: 'Completed' };
  const pBadge = (s) => '<span class="badge ' + ({ active: 's-tendering', on_hold: 's-on_hold', closed: 's-closed', completed: 's-awarded' }[s] || '') + '">' + esc(P_STATUS[s] || s) + '</span>';

  async function viewHandoffs(view) {
    const list = await api('GET', '/api/handoffs/award');
    const isPM = me().department === 'PM';
    view.innerHTML = '<div class="panel"><h1>Ready for Award</h1><p class="muted">Awarded tenders. Project Management opens each one as a project with one click ("We have an awarded project"), then groups its items into packages.' + (isPM ? '' : ' Switch "Acting as" to Project Management to open projects.') + '</p>' +
      '<div class="tbl-wrap"><table style="margin-top:10px"><thead><tr><th>Tender</th><th>Name</th><th>Client</th><th class="num">Award value</th><th>Award date</th><th>Project</th></tr></thead><tbody>' +
      (list.length ? list.map((h) => '<tr><td class="mono">' + (can('tenders') ? '<a href="#/t/' + h.tender_id + '/handoff">' + h.tender_id + '</a>' : h.tender_id) + '</td><td>' + esc(h.name) + '</td><td>' + esc(h.client) + '</td><td class="num">' + money(h.value, h.currency) + '</td><td>' + esc(h.date) + '</td><td>' +
        (h.project_id ? '<a class="mono" href="#/p/' + h.project_id + '">' + h.project_id + '</a>' : isPM ? '<button class="btn sm primary" data-open="' + h.tender_id + '">We have an awarded project</button>' : '<span class="badge s-submitted">waiting for PM</span>') + '</td></tr>').join('')
        : '<tr><td colspan="6" class="empty">Nothing awarded yet.</td></tr>') +
      '</tbody></table></div></div>';
    view.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => {
      const tid = b.dataset.open;
      const h = list.find((x) => x.tender_id === tid);
      openForm({
        title: 'We have an awarded project', submitLabel: 'Open project',
        intro: '<b>' + esc(h.name) + '</b> (' + tid + '), awarded ' + esc(h.date) + ' for ' + money(h.value, h.currency) + '.<br>Everything comes from the awarded tender: client, consultant, scope, award value, LOA, final BOQ with estimated costs, design estimate and documents. A project number is created and you group the items into packages. Procurement sees the project once you release the packages.',
        fields: [],
        onSubmit: async () => { const p = await api('POST', '/api/handoffs/award/' + tid + '/open'); location.hash = '#/p/' + p.id; return 'Project ' + p.id + ' opened. Next: group the items into packages.'; },
      });
    }));
  }

  async function viewProjects(view) {
    const list = await api('GET', '/api/projects');
    const d = me().department;
    let mine = [];
    if (d === 'PROC') mine = list.filter((p) => p.status === 'active' && p.step === 'procurement_ack').map((p) => [p, 'Packages released (' + p.packages.packages + '): acknowledge'])
      .concat(list.filter((p) => p.status === 'active' && p.step === 'ready_for_rfq').map((p) => [p, 'Ready for RFQ (Stage 4, next to build)']));
    if (d === 'PM') mine = list.filter((p) => p.status === 'active' && p.step === 'packaging').map((p) => [p, 'Group items into packages (' + p.packages.unassigned + ' item(s) without a package)']).concat(list.filter((p) => p.status === 'on_hold').map((p) => [p, 'On hold']));
    view.innerHTML = '<div class="row"><div><h1>Projects</h1><p class="muted" style="margin:2px 0 0">' + ({ PROC: 'Projects whose packages Project Management has released.', TECH: 'Projects whose packages Project Management has released. Technical approval comes in Stage 4.', PC: 'All projects, read-only.' }[d] || 'Opened from awarded tenders (Stage 2 · Award), then packaged (Stage 3 · Package).') + ' Acting as <b>' + esc(me().name) + '</b>.</p></div></div>' +
      (mine.length ? '<div class="panel"><h2>Your work</h2><table style="margin-top:8px"><tbody>' + mine.map(([p, w]) => '<tr class="click" data-id="' + p.id + '"><td class="mono nowrap">' + p.id + '</td><td>' + esc(p.name) + '</td><td>' + esc(w) + '</td></tr>').join('') + '</tbody></table></div>' : '') +
      '<div class="panel tbl-wrap"><table><thead><tr><th>Project</th><th>Name</th><th>Client</th><th>Status</th><th>Step</th><th class="num">Contract value</th><th>Awarded</th><th>Procurement ack.</th><th>Tender</th></tr></thead><tbody>' +
      (list.length ? list.slice().reverse().map((p) => '<tr class="click" data-id="' + p.id + '"><td class="mono">' + p.id + '</td><td>' + esc(p.name) + '</td><td>' + esc(p.client) + '</td><td>' + pBadge(p.status) + '</td><td class="nowrap">' + esc(p.step_label) + '</td><td class="num">' + money(p.contract_value, p.currency) + '</td><td>' + esc(p.award_date) + '</td><td>' + (p.procurement_ack ? esc(p.procurement_ack) : p.step === 'procurement_ack' ? '<span class="badge a-reminder">pending</span>' : '<span class="muted">–</span>') + '</td><td class="mono">' + p.tender_id + '</td></tr>').join('')
        : '<tr><td colspan="9" class="empty">' + (can('handoffs') ? 'No projects yet. Open one from <a href="#/handoffs">Ready for Award</a>.' : 'No projects for you yet: they appear when Project Management releases the packages.') + '</td></tr>') + '</tbody></table></div>';
    view.querySelectorAll('tr[data-id]').forEach((r) => (r.onclick = () => (location.hash = '#/p/' + r.dataset.id)));
  }

  const P_STEP_INFO = {
    packaging: {
      needs: ['The project, opened by Project Management from the awarded tender: award value, LOA, final BOQ with estimated costs, design estimate, documents.'],
      rules: ['Project Management only.', 'Each package is a category from the master list, used once per project.', 'Each item goes whole into exactly one package (no splitting).', 'All packages are released together, only when no item is left without a package.', 'Procurement and Technical have no access to the project before release.', 'Not possible while the project is on hold.'],
      next: ['Release: packages get a revision (Rev 0 first time) and are locked; Procurement and Technical get access.', 'Procurement acknowledgement.'],
    },
    procurement_ack: {
      needs: ['All packages released by Project Management.'],
      rules: ['Procurement only.', 'Procurement must acknowledge the released packages before the RFQ.', 'Project Management can still reopen packaging (reason + note).', 'Not possible while the project is on hold.'],
      next: ['Ready for RFQ (Stage 4, Procurement).'],
    },
    ready_for_rfq: {
      needs: ['Packages released and acknowledged by Procurement.'],
      rules: ['Packages are locked.', 'Project Management can reopen packaging with a reason and note; Procurement and Technical are notified.', 'On the next release, a changed package gets the next revision; an emptied package is kept as cancelled; Procurement acknowledges again.'],
      next: ['RFQ & evaluation (Stage 4, next to build): technical approval (PM) and commercial evaluation (Procurement) in parallel.'],
    },
  };

  async function viewProject(view, id, tab) {
    const D = await api('GET', '/api/projects/' + id);
    const p = D.project;
    const B = D.baseline;
    tab = tab || 'overview';
    const order = [['open', 'Open project', 'PM'], ['packaging', 'Packaging', 'PM'], ['procurement_ack', 'Procurement acknowledgement', 'Procurement'], ['ready_for_rfq', 'RFQ (Stage 4)', 'Procurement']];
    const idx = { packaging: 1, procurement_ack: 2, ready_for_rfq: 3 }[p.step];
    const PK = D.packages;
    const banners = [];
    if (p.status === 'on_hold') banners.push('<div class="alert hold"><b>On hold</b> since ' + esc(p.hold.since) + ': ' + esc(reasonLabel('project_hold', p.hold.reason_code)) + ': ' + esc(p.hold.note) + '</div>');
    if (p.status === 'closed') banners.push('<div class="alert closed"><b>Closed</b> on ' + esc(p.close.date) + ': ' + esc(reasonLabel('project_close', p.close.reason_code)) + ': ' + esc(p.close.note) + '. Closed is final.</div>');
    if (p.step === 'procurement_ack' && p.status === 'active') banners.push('<div class="alert reminder">' + PK.current.length + ' package(s) released on ' + esc(PK.released_at.slice(0, 10)) + ' (release ' + PK.release_no + '). Waiting for <b>Procurement</b> to acknowledge.</div>');
    if (p.step === 'packaging' && p.status === 'active') banners.push('<div class="alert reminder"><b>Packaging</b> by Project Management: ' + PK.current.length + ' package(s), <b>' + PK.unassigned.length + '</b> item(s) without a package.' + (PK.reopen ? ' Reopened: ' + esc(reasonLabel('package_reopen', PK.reopen.reason_code)) + ': ' + esc(PK.reopen.note) : '') + '</div>');
    if (p.step === 'ready_for_rfq' && p.status === 'active') banners.push('<div class="alert awarded">' + PK.current.length + ' package(s) released on ' + esc(PK.released_at.slice(0, 10)) + ' (release ' + PK.release_no + '). <b>Ready for RFQ</b> (Stage 4, Procurement: next to build).</div>');

    const tabs = [['overview', 'Overview'], ['items', 'Items (' + p.items.length + ')']].concat(PK ? [['packages', 'Packages (' + PK.current.length + ')']] : []).concat([ ['documents', 'Documents (' + B.documents.length + ')'], ['history', 'History (' + D.history.length + ')']]);
    view.innerHTML =
      '<div class="panel thead"><div class="row"><div><div class="mono muted">' + p.id + ' · ' + esc(company(p.client_id)) + ' · from ' + (can('tenders') ? '<a href="#/t/' + p.tender_id + '">' + p.tender_id + '</a>' : p.tender_id) + '</div><h1>' + esc(p.name) + '</h1></div><span class="sp"></span>' + pBadge(p.status) + '</div>' +
      '<div class="steps">' + order.map(([k, l, who], i) => '<div class="step ' + (i < idx ? 'done' : i === idx && p.status === 'active' && k !== 'ready_for_rfq' ? 'on' : '') + '"><span class="muted small">' + (i + 1) + ' · ' + who + '</span><b>' + esc(l) + '</b></div>').join('') + '</div></div>' +
      banners.join('') + '<div class="actions" id="acts"></div>' +
      '<div><div class="tabs">' + tabs.map(([k, l]) => '<button class="tab' + (k === tab ? ' on' : '') + '" data-tab="' + k + '">' + esc(l) + '</button>').join('') + '</div><div class="panel" style="border-top-left-radius:0" id="tabbody"></div></div>';
    view.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => (location.hash = '#/p/' + id + '/' + b.dataset.tab)));

    // actions
    const pact = (action, data) => api('POST', '/api/projects/' + id + '/actions/' + action, data || {});
    const defs = [
      ['acknowledge', 'Acknowledge packages', true, () => confirmRun('Acknowledge the released packages?', 'Procurement confirms it received the ' + PK.current.length + ' package(s) of <b>' + esc(p.name) + '</b> (release ' + PK.release_no + '). The project becomes Ready for RFQ.', () => pact('acknowledge'), 'Acknowledged.')],
      ['release_packages', 'Release all packages →', true, () => confirmRun('Release all packages?', PK.current.length + ' package(s): ' + PK.current.map((c) => esc(c.name)).join(', ') + '.<br>Packages are locked; <b>Procurement and Technical</b> get access and Procurement must acknowledge. ' + (PK.release_no ? 'Packages whose items changed get the next revision.' : 'First release: Rev 0.'), () => pact('release_packages'), 'Packages released. Procurement notified.')],
      ['reopen_packages', 'Reopen packaging', false, () => dlgSimple('Reopen packaging', 'Packages become editable again. Procurement and Technical are notified. Reason and note are mandatory.', [{ name: 'reason_code', label: 'Reason', type: 'select', required: true, options: M().reasons.package_reopen.map((r) => [r.code, r.label]) }, { name: 'note', label: 'Note', type: 'textarea', required: true }], (v) => pact('reopen_packages', v), 'Packaging reopened.')],
      ['resume', 'Resume', true, () => dlgSimple('Resume project', 'On hold because: <b>' + esc(reasonLabel('project_hold', p.hold.reason_code)) + '</b>. The project returns to where it was.', [{ name: 'note', label: 'Resume note', type: 'textarea', required: true }], (v) => pact('resume', v), 'Project resumed.')],
      ['hold', 'Put on hold', false, () => dlgSimple('Put project on hold', 'Reason and note are mandatory.', [{ name: 'reason_code', label: 'Reason', type: 'select', required: true, options: M().reasons.project_hold.map((r) => [r.code, r.label]) }, { name: 'note', label: 'Note', type: 'textarea', required: true }], (v) => pact('hold', v), 'Project on hold.')],
      ['close', 'Close project', false, () => dlgSimple('Close project', '<b>Closed is final.</b> Reason and note are mandatory.', [{ name: 'reason_code', label: 'Reason', type: 'select', required: true, options: M().reasons.project_close.map((r) => [r.code, r.label]) }, { name: 'note', label: 'Note', type: 'textarea', required: true }], (v) => pact('close', v), 'Project closed.')],
    ].filter(([k]) => D.actions.includes(k));
    const box = $('#acts');
    if (D.actions.includes('save_packages') && tab !== 'packages') defs.unshift(['save_packages', 'Group items into packages', true, () => (location.hash = '#/p/' + id + '/packages')]);
    box.innerHTML = defs.length ? defs.map(([k, l, pr], i) => '<button class="btn' + (pr ? ' primary' : '') + (k === 'close' ? ' danger' : '') + '" data-i="' + i + '">' + esc(l) + '</button>').join('') : '<span class="muted small">No actions for ' + esc(me().name) + ' on this project now.</span>';
    box.querySelectorAll('[data-i]').forEach((b) => (b.onclick = defs[b.dataset.i][3]));

    const el = $('#tabbody');
    const li = (a) => '<ul>' + a.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    if (tab === 'items') {
      el.innerHTML = '<p class="small muted" style="margin-top:0">Awarded BOQ Rev ' + p.contract.boq_rev + ' with the estimated cost from the tender. Budget: to be decided with Project Control.</p><div class="tbl-wrap"><table><thead><tr><th>Item</th><th>Description</th><th>Discipline</th><th class="num">Qty</th><th>Unit</th><th class="num">Est. unit cost</th><th class="num">Est. total</th></tr></thead><tbody>' +
        p.items.map((l) => '<tr><td class="mono">' + esc(l.item_no) + '</td><td>' + esc(l.description) + '</td><td>' + esc(label('disciplines', l.discipline)) + '</td><td class="num">' + qtyFmt(l.qty) + '</td><td>' + esc(l.unit) + '</td><td class="num">' + money(l.est_unit_cost) + '</td><td class="num">' + money(l.est_total_cost) + '</td></tr>').join('') +
        '</tbody><tfoot><tr><td colspan="6">Items</td><td class="num">' + money(p.estimate_totals.items_cost) + '</td></tr>' + (p.design ? '<tr><td colspan="6">Engineering design (' + p.design.lines.length + ' line(s))</td><td class="num">' + money(p.design.total) + '</td></tr>' : '') + '<tr><td colspan="6">Estimated cost</td><td class="num">' + money(p.estimate_totals.cost, p.currency) + '</td></tr></tfoot></table></div>';
    } else if (tab === 'packages' && PK) {
      packagesTab(el, p, PK, D.actions.includes('save_packages'), pact);
    } else if (tab === 'documents') {
      el.innerHTML = '<p class="small muted" style="margin-top:0">Documents from the tender (read-only).</p><div class="tbl-wrap"><table><thead><tr><th>Doc</th><th>Type</th><th>Name</th></tr></thead><tbody>' +
        B.documents.map((d) => '<tr><td class="mono">' + d.id + '</td><td>' + esc(d.type) + '</td><td><a href="/api/tenders/' + p.tender_id + '/documents/' + d.id + '?as=' + S.user + '">' + esc(d.name) + '</a></td></tr>').join('') + '</tbody></table></div>';
    } else if (tab === 'history') {
      const pd = (e) => ({
        project_opened: 'Project opened from ' + e.tender_id + ' (contract ' + money(e.contract_value, e.currency) + ').',
        procurement_acknowledged: 'Procurement acknowledged the released packages' + (e.release_no ? ' (release ' + e.release_no + ')' : '') + '. Ready for RFQ.',
        packages_saved: e.changes && 'Packages updated: ' + e.changes.map((c) => 'item ' + c.item_no + ' ' + (c.from ? pkgName(c.from) : '(none)') + ' → ' + (c.to ? pkgName(c.to) : '(none)')).join('; ') + '.',
        packages_released: e.packages && 'Release ' + e.release_no + ': ' + e.packages.map((x) => pkgName(x.code) + (x.change === 'cancelled' ? ' cancelled' : ' Rev ' + x.rev + ' (' + x.change + ', ' + x.items + ' item(s))')).join('; ') + '. Procurement and Technical notified.',
        packages_reopened: 'Packaging reopened: ' + reasonLabel('package_reopen', e.reason_code) + ': ' + e.note + '. Procurement and Technical notified.',
      }[e.action] || (e.action === 'status_changed' ? (e.to === 'on_hold' ? 'On hold: ' + reasonLabel('project_hold', e.reason_code) + ': ' + e.note : e.to === 'closed' ? 'Closed: ' + reasonLabel('project_close', e.reason_code) + ': ' + e.note : 'Resumed after ' + e.hold_days + ' day(s): ' + e.note) : e.action));
      el.innerHTML = '<ul class="hist">' + D.history.map((e) => '<li><span class="mono muted">' + esc(fmtTime(e.at)) + '</span> · <b>' + esc(userName(e.by)) + '</b><br>' + esc(pd(e)) + '</li>').join('') + '</ul>';
    } else {
      const info = P_STEP_INFO[p.step];
      el.innerHTML = '<h2>Current step: ' + esc(M().project_steps[p.step]) + '</h2><div class="three" style="margin-top:10px"><div><h3>Needs from previous step</h3>' + li(info.needs) + '</div><div><h3>Constraints</h3>' + li(info.rules) + '</div><div><h3>Next step</h3>' + li(info.next) + '</div></div>' +
        '<h2 style="margin-top:20px">Project</h2><dl class="kv" style="margin-top:10px">' +
        [['Project number', '<span class="mono">' + p.id + '</span>'], ['Tender', can('tenders') ? '<a href="#/t/' + p.tender_id + '">' + p.tender_id + '</a>' : p.tender_id], ['Client', esc(company(p.client_id))], ["Client's reference", esc(p.client_ref)], ['Consultant', esc(company(p.consultant_id))],
          ['Contract value', '<b>' + money(p.contract.value, p.contract.currency) + '</b>'], ['Award date', esc(p.contract.award_date)], ['Letter of Award', '<a href="/api/tenders/' + p.tender_id + '/documents/' + p.contract.loa_doc_id + '?as=' + S.user + '">' + p.contract.loa_doc_id + '</a>'],
          ['Awarded BOQ', 'Rev ' + p.contract.boq_rev + ' · ' + p.items.length + ' items'], ['Estimated cost', money(p.estimate_totals.cost, p.currency) + (p.design ? ' (incl. design ' + money(p.design.total) + ')' : '')], ['Budget', '<span class="muted">to be decided with Project Control</span>'],
          ['Scope', esc(p.scope.description)], ['Disciplines', p.scope.disciplines.map((x) => '<span class="pill">' + esc(label('disciplines', x)) + '</span>').join(' ')], ['Opened', esc(fmtTime(p.created_at))], ['Procurement ack.', p.procurement_ack ? esc(fmtTime(p.procurement_ack.at)) : '<span class="muted">pending</span>']]
          .map(([k, v]) => '<dt>' + k + '</dt><dd>' + v + '</dd>').join('') + '</dl>';
    }
  }

  function pkgName(code) { return label('package_categories', code); }

  // Stage 3: one row per awarded item with its package; PM picks the package from the master list.
  function packagesTab(el, p, PK, editable, pact) {
    const cats = M().package_categories;
    const byLine = new Map(p.items.map((l) => [l.line_id, l]));
    const relMap = new Map((PK.released || []).map((r) => [r.code, r]));
    const state = (c) => {
      const r = relMap.get(c.code);
      if (!r || r.cancelled) return PK.release_no ? '<span class="badge a-reminder">new</span>' : '<span class="muted">not released</span>';
      const same = r.items.length === c.items.length && r.items.every((x) => c.items.includes(x));
      return 'Rev ' + r.rev + (same ? '' : ' <span class="badge a-reminder">changed: next release Rev ' + (r.rev + 1) + '</span>');
    };
    const cancelled = (PK.released || []).filter((r) => r.cancelled);
    el.innerHTML = '<p class="small muted" style="margin-top:0">A package is a group of awarded items bought together. Package names come from the master list; each is used once per project and each item goes whole into one package. Files: <span class="mono">projects/' + p.id + '/packages.json</span>.</p>' +
      '<h2>Packages</h2><div class="tbl-wrap"><table style="margin-top:8px"><thead><tr><th>Package</th><th>Name</th><th class="num">Items</th><th class="num">Est. cost</th><th>Revision</th></tr></thead><tbody>' +
      (PK.current.length ? PK.current.map((c) => '<tr><td class="mono">' + esc(c.id) + '</td><td>' + esc(c.name) + '</td><td class="num">' + c.items.length + '</td><td class="num">' + money(c.est_cost) + '</td><td>' + state(c) + '</td></tr>').join('') : '<tr><td colspan="5" class="empty">No packages yet.</td></tr>') +
      cancelled.map((r) => '<tr class="muted"><td class="mono">' + esc(p.id + '-' + r.code) + '</td><td>' + esc(r.name) + '</td><td class="num">0</td><td></td><td>Rev ' + r.rev + ' · cancelled</td></tr>').join('') +
      '</tbody><tfoot><tr><td colspan="2">Items without a package</td><td class="num">' + PK.unassigned.length + '</td><td class="num">' + money(PK.unassigned.reduce((s, x) => s + (byLine.get(x).est_total_cost || 0), 0)) + '</td><td></td></tr></tfoot></table></div>' +
      '<h2 style="margin-top:18px">Items</h2>' + (editable ? '<div class="row" style="gap:8px;margin:8px 0"><span class="small">Selected items →</span><select id="bulk"><option value="">choose package…</option>' + cats.map((c) => '<option value="' + c.code + '">' + esc(c.label) + '</option>').join('') + '<option value="-">(no package)</option></select><button class="btn sm" id="bulkgo">Apply</button><span class="sp"></span><button class="btn primary" id="pksave">Save packages</button></div>' : '') +
      '<div class="tbl-wrap"><table><thead><tr>' + (editable ? '<th><input type="checkbox" id="all"></th>' : '') + '<th>Item</th><th>Description</th><th>Discipline</th><th class="num">Qty</th><th>Unit</th><th class="num">Est. total</th><th>Package</th></tr></thead><tbody>' +
      p.items.map((l) => { const code = PK.assign[l.line_id] || ''; return '<tr>' + (editable ? '<td><input type="checkbox" data-sel="' + l.line_id + '"></td>' : '') + '<td class="mono">' + esc(l.item_no) + '</td><td>' + esc(l.description) + '</td><td>' + esc(label('disciplines', l.discipline)) + '</td><td class="num">' + qtyFmt(l.qty) + '</td><td>' + esc(l.unit) + '</td><td class="num">' + money(l.est_total_cost) + '</td><td>' +
        (editable ? '<select data-line="' + l.line_id + '"><option value="">(no package)</option>' + cats.map((c) => '<option value="' + c.code + '"' + (c.code === code ? ' selected' : '') + '>' + esc(c.label) + '</option>').join('') + '</select>' : code ? esc(pkgName(code)) : '<span class="badge a-reminder">none</span>') + '</td></tr>'; }).join('') + '</tbody></table></div>';
    if (!editable) return;
    const sels = [...el.querySelectorAll('select[data-line]')];
    $('#all').onchange = (e) => el.querySelectorAll('[data-sel]').forEach((c) => (c.checked = e.target.checked));
    $('#bulkgo').onclick = () => {
      const v = $('#bulk').value;
      if (!v) return toast('Choose a package first.', true);
      const picked = [...el.querySelectorAll('[data-sel]:checked')].map((c) => c.dataset.sel);
      if (!picked.length) return toast('Tick the items first.', true);
      sels.forEach((s) => { if (picked.includes(s.dataset.line)) s.value = v === '-' ? '' : v; });
    };
    $('#pksave').onclick = async () => {
      const assign = {};
      sels.forEach((s) => { if ((PK.assign[s.dataset.line] || '') !== s.value) assign[s.dataset.line] = s.value; });
      if (!Object.keys(assign).length) return toast('No changes to save.');
      try { await pact('save_packages', { assign }); toast('Packages saved.'); route(); } catch (e) { toast(e.message, true); }
    };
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
    await loadMe();
    window.addEventListener('hashchange', () => { S.boqView = null; S.estView = null; route(); });
    route();
  }
  boot();
})();
