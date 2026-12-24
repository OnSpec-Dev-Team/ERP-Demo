/* ERP Demo – browser app. Plain JavaScript, no build step.
   All rules live on the server; this file only shows data and sends actions. */
(function () {
  'use strict';

  const S = { master: null, user: localStorage.getItem('erp-user') || null, pages: [], filter: 'all', detail: null, boqView: null };
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = (v) => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // History: a link to the file uploaded with this event (uploads are optional; when there is one, open it from here).
  const histFile = (e, base) => (e.doc_id ? ' <a class="small" href="' + base + '/documents/' + e.doc_id + '?as=' + S.user + '">📎 ' + e.doc_id + '</a>' : '');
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
      rules: ['Consultant, scope description and at least one discipline.', 'BOQ from the Excel template; every line needs item no., description, discipline, unit and quantity > 0.', 'Hand-over locks the BOQ revision. Any later change (client addendum or BD correction) = new revision.'],
      next: ['Cost estimation: Procurement, notified at hand-over.'],
    },
    estimation: {
      needs: ['A locked BOQ revision.'],
      rules: ['Procurement and BD only. Technical has no part in tenders.', 'One sheet: every item has a group (master list) and a unit price.', 'Every group has one vendor (from the vendor list) and the currency of its prices.', 'An exchange rate for every foreign currency; it is frozen with the date the estimate is sent to BD.', 'Procurement sets overhead, contingency and margin. No approval step.', 'Procurement sends the estimate to BD, or returns the tender to BD with a comment. Either way it leaves Procurement\'s list.'],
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

  // ---------- layout (UI redesign: ink top bar, blueprint hero, cards overlapping the hero) ----------
  const ROLE_INFO = {
    BD: ['BD', 'Tenders, BOQs, bids and results'], PROC: ['PR', 'Estimates, CBE results, POs'], TECH: ['TE', 'Technical review of vendor offers'],
    PM: ['PM', 'Projects, packages, PO release, client approval'], PC: ['PC', 'Oversight and PO approval'], CPO: ['CP', 'Final PO approval'],
  };
  const DEPT_NAME = { BD: 'Business Development', PROC: 'Procurement', TECH: 'Technical', PM: 'Project Manager', PC: 'Project Control', CPO: 'CPO', SYSTEM: 'System' };
  const ini = (d) => (ROLE_INFO[d] || [d])[0];
  const ICON = {
    bell: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
    out: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/></svg>',
    chev: '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 6l6 6-6 6"/></svg>',
    down: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M6 9l6 6 6-6"/></svg>',
    warn: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
    ok: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="10"/><path d="M8 12l3 3 5-6"/></svg>',
    info: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>',
    search: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
    logo: '<svg width="20" height="18" viewBox="0 0 20 18" aria-hidden="true"><path d="M0 0h9l11 9-11 9H0z" fill="#fff"/><path d="M4 4h4l6 5-6 5H4z" fill="#0F213E"/></svg>',
  };
  const EPC_SVG = '<svg class="epc" viewBox="0 0 900 300" aria-hidden="true" fill="none" stroke="#A3BFEB" stroke-width="1.4" stroke-linecap="square">' +
    '<circle class="sun" cx="600" cy="290" r="54" stroke="#E7A58F" fill="rgba(231,165,143,0.14)"/><path class="sun" d="M520 262H680M500 276H700" stroke="#E7A58F" stroke-opacity="0.5"/>' +
    '<path class="dw d0" pathLength="1" d="M0 290H900"/>' +
    '<path class="dw d1" pathLength="1" d="M150 290V40M170 290V40M150 40H170M150 290L170 260L150 230L170 200L150 170L170 140L150 110L170 80L150 50"/>' +
    '<path class="dw d2" pathLength="1" d="M110 40H380M110 52H380M120 40L132 52L144 40L156 52M170 40L182 52L194 40L206 52L218 40L230 52L242 40L254 52L266 40L278 52L290 40L302 52L314 40L326 52L338 40L350 52L362 40L374 52M160 40V18L110 40M160 18L380 40"/>' +
    '<path class="dw d3" pathLength="1" d="M330 52V150M318 150H342V162H318Z"/>' +
    '<path class="dw d2" pathLength="1" d="M40 222H390M40 240H390M60 222V290M110 222V290M160 222V290M210 222V290M260 222V290M310 222V290M360 222V290M40 214H390"/>' +
    '<path class="dw d3" pathLength="1" d="M420 290V74Q438 52 456 74V290M420 110H456M420 150H456M420 190H456M420 230H456M412 110H420M412 150H420M412 190H420M462 130V270M470 130V270M462 145H470M462 160H470M462 175H470M462 190H470M462 205H470M462 220H470M462 235H470M462 250H470"/>' +
    '<path class="dw d4" pathLength="1" d="M484 290V120Q497 104 510 120V290M484 160H510M484 205H510M484 250H510M456 100H484M510 140H546V210"/>' +
    '<path class="dw d4" pathLength="1" d="M540 290V218Q590 196 640 218V290M540 236H640M540 256H640M650 290V228Q692 210 734 228V290M650 248H734M640 270H650"/>' +
    '<path class="dw d5" pathLength="1" d="M780 290V70M772 290V70M772 70H780M776 70L740 290M776 70L812 290M776 140L756 290M776 140L796 290"/>' +
    '<path class="fl" d="M776 66C770 56 772 48 776 38C780 48 784 54 778 66Z" stroke="#E7A58F" fill="rgba(231,165,143,0.15)"/>' +
    '<path class="dw d5" pathLength="1" d="M858 290L862 290L861 98H859Z"/>' +
    '<g class="rot"><path class="dw d6" pathLength="1" d="M860 96L860 34M860 96L913 127M860 96L807 127"/><circle cx="860" cy="96" r="4"/></g>' +
    '<path d="M0 296H120M200 296H260M520 296H600M680 296H900" stroke-dasharray="2 6" stroke-opacity="0.6"/></svg>';
  const heroBg = () => '<div class="hero-grid" aria-hidden="true"></div><div class="dawn" aria-hidden="true"></div>' + EPC_SVG + '<div class="hero-scan" aria-hidden="true"></div><div class="hero-ticks" aria-hidden="true">' + 'ABCDEFGHJKLMN'.split('').map((c) => '<span>' + c + '</span>').join('') + '</div><span class="hc tl" aria-hidden="true">+</span><span class="hc tr" aria-hidden="true">+</span><span class="hc bl" aria-hidden="true">+</span><span class="hc br" aria-hidden="true">+</span>';
  // hero({ eyebrow, title, lead, stats:[[label, value, sub]], cta:'html', crumbs:[[label, href]], short })
  function hero(o) {
    const crumbs = o.crumbs ? '<div class="crumbs">' + o.crumbs.map(([l, h]) => (h ? '<a href="' + h + '">' + esc(l) + '</a>' : esc(l))).join(' &nbsp;/&nbsp; ') + '</div>' : '';
    const top = (o.eyebrow ? '<span class="eyebrow">' + o.eyebrow + '</span>' : '') + (o.title ? '<h1' + (o.mid ? ' class="mid"' : '') + '>' + o.title + '</h1>' : '');
    return '<section class="hero">' + heroBg() + '<div class="hero-in' + (o.short ? ' short' : '') + (o.wide ? ' wide' : '') + '">' + (o.wide ? '<div class="hero-l" style="flex-basis:100%">' + top + '</div>' : '') + '<div class="hero-l">' + crumbs + (o.wide ? '' : top) +
      (o.lead ? '<p class="lead">' + o.lead + '</p>' : '') + (o.extra || '') + (o.cta || '') + '</div>' +
      (o.side || '') + (o.stats ? statsDl(o.stats) : '') + '</div></section>';
  }
  const statsDl = (stats) => '<dl class="hstats" style="--n:' + stats.length + '">' + stats.map(([l, v, s]) => '<div><dt>' + esc(l) + '</dt><dd>' + v + '</dd>' + (s ? '<span>' + s + '</span>' : '') + '</div>').join('') + '</dl>';
  const page = (heroHtml, body, flat) => heroHtml + '<div class="main' + (flat ? ' flat' : '') + '">' + body + '</div>';
  const card = (title, right, body, cls) => '<section class="card reg ' + (cls || '') + '">' + (title ? '<div class="card-h"><h2>' + title + '</h2>' + (right ? '<span class="r">' + right + '</span>' : '') + '</div>' : '') + body + '</section>';
  const nm = (x) => String(x || '').replace(/ \(fake\)$/, '');
  const mUSD = (n) => (n / 1e6).toFixed(2);
  const kfmt = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
  const pad2 = (n) => String(n).padStart(2, '0');
  const ago = (iso) => { const d = daysBetween(iso.slice(0, 10), today()); return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : iso.slice(0, 10); };
  const clock = (iso) => (iso.slice(0, 10) === today() ? iso.slice(11, 16) : iso.slice(5, 10));

  // Each department sees only the pages of its own job; the server enforces the same rules.
  const PAGES = { dashboard: ['#/dashboard', 'Dashboard'], tenders: ['#/tenders', 'Tenders'], handoffs: ['#/handoffs', 'Ready for Award'], projects: ['#/projects', 'Projects'], cycle: ['#/cycle', 'Workflow'], files: ['#/files', 'Test files'] };
  const can = (pg) => pg === 'dashboard' || pg === 'notifications' || pg === 'files' || S.pages.includes(pg);
  const home = () => '#/dashboard';
  async function loadMe() {
    const r = await api('GET', '/api/me');
    S.pages = r.pages; S.waiting = r.waiting; S.unread = r.unread;
  }
  function renderFoot() {
    const foot = $('#foot');
    foot.hidden = !S.user || location.hash === '#/welcome';
    if (foot.hidden) return;
    const live = M().stages.filter((x) => x.status === 'live').length;
    foot.innerHTML = '<div><span class="fb"><img src="/brand/onspec-light.png" alt="OnSpec"><b>EPC ERP</b></span>' +
      '<span class="tag">Engineered to specification. Delivered on schedule.</span>' +
      '<span class="meta">Demo environment · fake data · ' + M().stages.length + ' stages · ' + live + ' live</span></div>';
  }
  function renderTop(active) {
    renderFoot();
    const top = $('#top');
    if (!S.user) { top.innerHTML = ''; top.hidden = true; return; }
    top.hidden = false;
    const nav = ['dashboard'].concat(S.pages.filter((k) => PAGES[k]), ['files']).map((k) => { const n = (S.waiting || {})[k]; return '<a href="' + PAGES[k][0] + '"' + (k === active ? ' class="on" aria-current="page"' : '') + '>' + PAGES[k][1] + (n ? '<span class="nb">' + n + '</span>' : '') + '</a>'; }).join('');
    top.innerHTML = '<div class="tb"><a class="brand" href="#/dashboard"><span class="logo"><img src="/brand/onspec-light.png" alt="OnSpec"></span><span class="sep"></span><span class="app">EPC ERP</span></a>' +
      '<nav class="tnav" aria-label="Main">' + nav + '</nav><div class="tright">' +
      '<a class="tic" href="#/notifications" title="Notifications" aria-label="Notifications, ' + (S.unread || 0) + ' unread">' + ICON.bell + (S.unread ? '<span class="nb">' + S.unread + '</span>' : '') + '</a>' +
      '<span class="avatar" aria-hidden="true">' + esc(ini(me().department)) + '</span>' +
      '<div style="position:relative"><button class="who" id="who" aria-haspopup="true" aria-expanded="false"><b>' + esc(me().name) + ICON.down + '</b><span>Acting as · switch role</span></button><div class="menu" id="rolemenu" hidden></div></div>' +
      '<a class="tic out" href="#/welcome" id="signout" title="Back to the welcome screen" aria-label="Sign out">' + ICON.out + '</a></div></div>';
    const btn = $('#who'); const menu = $('#rolemenu');
    btn.onclick = async (e) => {
      e.stopPropagation();
      if (!menu.hidden) { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); return; }
      const waitTxt = (id) => { const n = (S.roleWait || {})[id]; return n === undefined ? '…' : n ? n + ' waiting' : 'All clear'; };
      menu.innerHTML = '<div class="mh"><b>Switch role</b><span>The demo acts as one person per department.</span></div>' +
        M().users.map((u) => '<button class="opt" data-u="' + u.id + '"' + (u.id === S.user ? ' style="background:var(--pale2);border-left:3px solid var(--navy)"' : '') + '><span class="ini">' + esc(ini(u.department)) + '</span><span><b>' + esc(u.name) + '</b><small>' + esc(ROLE_INFO[u.department][1]) + '</small></span><span class="wait" data-w="' + u.id + '">' + waitTxt(u.id) + '</span><span>' + (u.id === S.user ? '✓' : '') + '</span></button>').join('') +
        '<a class="back" href="#/welcome">Back to the welcome screen <span>→</span></a>';
      const paint = () => menu.querySelectorAll('[data-w]').forEach((w) => { w.textContent = waitTxt(w.dataset.w); w.style.color = (S.roleWait || {})[w.dataset.w] === 0 ? 'var(--teal)' : ''; });
      paint();
      menu.hidden = false; btn.setAttribute('aria-expanded', 'true');
      menu.querySelectorAll('[data-u]').forEach((b) => (b.onclick = () => { menu.hidden = true; setUser(b.dataset.u); }));
      // Counts load in the background: the menu opens at once with the last known counts.
      api('GET', '/api/overview').then((ov) => { S.roleWait = Object.fromEntries(ov.roles.map((r) => [r.id, r.waiting])); paint(); }).catch(() => {});
    };
    document.onclick = (e) => { if (!menu.hidden && !menu.contains(e.target)) { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); } };
    document.onkeydown = (e) => { if (e.key === 'Escape' && !menu.hidden) { menu.hidden = true; btn.focus(); } };
    $('#signout').onclick = () => { S.user = null; localStorage.removeItem('erp-user'); };
  }
  async function setUser(id) {
    S.user = id; localStorage.setItem('erp-user', id); S.filter = 'all'; S.search = '';
    await loadMe();
    if (location.hash === '#/dashboard') route(); else location.hash = '#/dashboard';
  }

  // ---------- router ----------
  // Test files: fake documents to download and upload back where the demo asks for a file (every upload is optional).
  async function viewFiles(view) {
    const list = await (await fetch('/api/test-files')).json();
    const NAME = { boq: 'BOQ Excel files (tender: Extract information → Import Excel)', tenders: 'Tender invitations and addenda (BD)', offers: 'Vendor offers (Procurement: RFQ & evaluation)', tbe: 'Technical evaluations (Technical: TBE)', po: 'Client answers and sample POs', 'vendor-answers': 'Vendor letters and signed addenda (POs tab)' };
    const ORDER = ['tenders', 'boq', 'offers', 'tbe', 'po', 'vendor-answers'];
    list.sort((a, b) => (ORDER.indexOf(a.folder) + 99) % 99 - (ORDER.indexOf(b.folder) + 99) % 99);
    view.innerHTML = page(hero({ eyebrow: 'Fake data · demo only', title: 'Test files', lead: 'Download a file, then upload it where the demo asks for one. Every upload is optional; an uploaded file is listed in the record\'s History. Each file ends with the values to enter.', short: true }),
      list.map((d) => card(esc(NAME[d.folder] || d.folder), d.files.length + ' file(s)', '<div class="card-b">' + (d.intro ? '<p class="small muted" style="margin:0 0 8px">' + esc(d.intro.replace(/\*\*|`/g, '').replace(/ Rebuild with .*$/, '')) + '</p>' : '') +
        '<ul class="small" style="margin:0;padding-left:18px">' + d.files.map((f) => '<li><a href="/test-data/' + encodeURIComponent(d.folder) + '/' + encodeURIComponent(f) + '" download>' + esc(f) + '</a></li>').join('') + '</ul></div>')).join(''));
  }
  async function route() {
    const h = location.hash.replace(/^#/, '') || '/';
    const view = $('#view');
    if (!S.user && h !== '/welcome') S.user = localStorage.getItem('erp-user');
    if (S.user && !M().users.some((u) => u.id === S.user)) S.user = null;
    if (!S.user || h === '/welcome') { if (h !== '/welcome') { location.replace('#/welcome'); return; } renderTop(); return viewWelcome(view); }
    const pg = h === '/' || h === '/tenders' || h === '/new' || h.startsWith('/t/') ? 'tenders' : h.startsWith('/p/') ? 'projects' : h.slice(1);
    await loadMe().catch(() => {});
    renderTop(pg);
    if (PAGES[pg] && !can(pg)) {
      view.innerHTML = page(hero({ eyebrow: esc(me().name), title: 'No access', short: true }), card('', '', '<div class="empty"><b>' + esc(me().name) + '</b> has no access to ' + esc(PAGES[pg][1]) + '. <a href="' + home() + '">Go to your dashboard</a></div>'));
      return;
    }
    try {
      let m;
      if (h === '/dashboard') await viewDashboard(view);
      else if (h === '/notifications') await viewNotifications(view);
      else if (h === '/' || h === '/tenders') await viewList(view);
      else if (h === '/new') { await viewList(view); viewNew(view); }
      else if (h === '/handoffs') await viewHandoffs(view);
      else if (h === '/projects') await viewProjects(view);
      else if ((m = h.match(/^\/p\/(PRJ-\d{4,})(?:\/(\w+))?$/))) await viewProject(view, m[1], m[2]);
      else if (h === '/cycle') viewCycle(view);
      else if (h === '/files') await viewFiles(view);
      else if ((m = h.match(/^\/t\/(TND-\d{4}-\d{4})(?:\/(\w+))?$/))) await viewTender(view, m[1], m[2]);
      else view.innerHTML = page(hero({ title: 'Page not found', short: true }), card('', '', '<div class="empty"><a href="' + home() + '">Go to your dashboard</a></div>'));
    } catch (e) {
      console.error(e);
      view.innerHTML = page(hero({ title: 'Something went wrong', short: true }), '<div class="err">' + esc(e.message) + '</div>');
    }
  }

  // ---------- what is waiting, per department (shared by the dashboard, tenders and projects) ----------
  // item: { id, sub_id, href, todo, sub, cta, tag, tone: rust|ochre|navy, cat, rank }
  function tenderWork(list, d) {
    return list.filter((t) => (t.action_by || []).includes(d) || (d === 'BD' && t.overdue)).map((t) => {
      const late = t.overdue ? { tag: daysBetween(t.submission_deadline, today()) + ' d overdue', tone: 'rust', rank: 0 } : t.reminder ? { tag: t.days_left + ' days left', tone: 'ochre', rank: 1 } : { tag: '', tone: 'navy', rank: 3 };
      let todo; let cta; let cat;
      if (d === 'PROC') { todo = 'Cost estimation'; cta = 'Estimate'; cat = 'estimate'; }
      else if (t.overdue) { todo = 'Deadline passed: extend, hold or close'; cta = 'Decide'; cat = 'overdue'; }
      else if (t.status === 'on_hold') { todo = 'On hold: resume or close'; cta = 'Resume'; cat = 'decide'; }
      else if (t.status === 'submitted') { todo = 'Waiting for the client: record the result'; cta = 'Record result'; cat = 'decide'; }
      else if (t.step === 'received') { todo = 'Start extraction'; cta = 'Start'; cat = 'extract'; }
      else if (t.step === 'extract') { todo = 'Extract information and BOQ'; cta = 'Extract'; cat = 'extract'; }
      else { todo = 'Submit the bid'; cta = 'Submit'; cat = 'submit'; }
      return { id: t.id, href: '#/t/' + t.id, todo, sub: nm(t.name) + ' · deadline ' + t.submission_deadline, cta, cat, kind: 'tender', ...late };
    });
  }
  function handoffWork(list) {
    return list.filter((h) => !h.project_id).map((h) => { const d = daysBetween(h.date, today()); return { id: h.tender_id, href: '#/handoffs', todo: 'Open the project from the award', sub: nm(h.name) + ' · ' + money(h.value, h.currency), cta: 'Open project', tag: d <= 0 ? 'Awarded today' : d === 1 ? 'Awarded yesterday' : 'Awarded ' + h.date, tone: 'ochre', rank: 1, cat: 'open', kind: 'handoff' }; });
  }
  function projectWork(list, d) {
    const out = [];
    const add = (p, o) => out.push({ id: p.id, href: '#/p/' + p.id + (o.tab ? '/' + o.tab : ''), sub: nm(p.name) + ' · ' + nm(p.client), tone: 'navy', rank: 3, kind: 'project', ...o });
    for (const p of list) {
      if (p.status === 'on_hold' && d === 'PM') { add(p, { todo: 'On hold: resume or close', cta: 'Resume', tag: 'On hold', tone: 'ochre', rank: 2, cat: 'hold' }); continue; }
      if (p.status !== 'active') continue;
      if (d === 'PROC') {
        if (p.step === 'procurement_ack') add(p, { todo: 'Acknowledge ' + p.packages.packages + ' released package(s)', cta: 'Acknowledge', tag: 'Released', cat: 'ack' });
        if (p.rfq && p.rfq.cbe) add(p, { todo: 'Enter the CBE result for ' + p.rfq.cbe + ' package(s)', cta: 'CBE result', tab: 'rfq', tag: 'RFQ', cat: 'cbe' });
        const o = p.pos;
        if (o && o.draft) add(p, { todo: 'Complete and send ' + o.draft + ' draft PO(s) to the vendor, Project Control and the CPO', cta: 'Draft PO', tab: 'pos', tag: 'Draft', cat: 'po', rank: 2 });
        if (o && o.review_overdue) add(p, { todo: 'Vendor answer overdue on ' + o.review_overdue + ' PO(s): record it or chase the vendor', cta: 'Record answer', tab: 'pos', tag: 'Overdue', tone: 'rust', cat: 'vpo', rank: 0 });
        if (o && o.vendor - o.review_overdue > 0) add(p, { todo: 'Record the vendor\'s answer on ' + (o.vendor - o.review_overdue) + ' PO(s) sent', cta: 'Record answer', tab: 'pos', tag: 'Sent', cat: 'vpo', rank: 3 });
        if (o && o.to_ack) add(p, { todo: 'Record the vendor\'s acknowledgement on ' + o.to_ack + ' approved PO(s) (one by one)', cta: 'Record', tab: 'pos', tag: 'Approved', tone: 'ochre', cat: 'vpo', rank: 2 });
        if (o && o.ack) add(p, o.ack_overdue ? { todo: 'Acknowledgement overdue on ' + o.ack_overdue + ' PO(s): record it or chase the vendor', cta: 'Record', tab: 'pos', tag: 'Overdue', tone: 'rust', cat: 'vpo', rank: 0 } : { todo: 'Record the vendor\'s acknowledgement on ' + o.ack + ' PO(s)', cta: 'Record', tab: 'pos', tag: 'For ack.', cat: 'vpo', rank: 3 });
        if (o && o.rfv_proc) add(p, { todo: 'Draft the addendum for ' + o.rfv_proc + ' Request(s) for Variation', cta: 'Addendum', tab: 'pos', tag: 'Variation', tone: 'ochre', cat: 'rfv', rank: 2 });
      }
      if (d === 'PM' && p.pos && p.pos.to_receive) add(p, { todo: 'Acknowledge receipt of ' + p.pos.to_receive + ' binding PO(s) from Procurement (handover)', cta: 'Receive', tab: 'pos', tag: 'Handover', tone: 'navy', cat: 'rfv', rank: 2 });
      if (d === 'TECH' && p.pos && p.pos.tech) add(p, { todo: 'Make / model changed on ' + p.pos.tech + ' draft PO(s): acceptable or not', cta: 'Review', tab: 'pos', tag: 'Item change', tone: 'ochre', cat: 'vpo', rank: 1 });
      if ((d === 'PC' || d === 'CPO') && p.pos && p.pos[d.toLowerCase()]) add(p, { todo: 'Approve ' + p.pos[d.toLowerCase()] + ' PO(s) (with the vendor and ' + (d === 'PC' ? 'the CPO' : 'Project Control') + ' in parallel)', cta: 'Approve', tab: 'pos', tag: 'Waiting', cat: 'approve', rank: 2 });
      if (d === 'TECH' && p.rfq && p.rfq.tbe) add(p, { todo: 'Technical review (TBE) of ' + p.rfq.tbe + ' package(s)', cta: 'Review', tab: 'rfq', tag: 'CBE received', cat: 'tbe', rank: 2 });
      if (d === 'PM') {
        if (p.step === 'packaging') add(p, { todo: 'Group the items into packages and release them as RFQ' + (p.packages.unassigned ? ' (' + p.packages.unassigned + ' item(s) left)' : ''), cta: 'Release', tab: 'packages', tag: p.packages.unassigned ? 'Packaging' : 'Drafted', cat: 'release' });
        if (p.rfq && p.rfq.pm) add(p, { todo: 'Final approval of ' + p.rfq.pm + ' package(s)', cta: 'Approve', tab: 'rfq', tag: 'Technically accepted', cat: 'final', rank: 2 });
        const o = p.pos;
        if (o && o.client_overdue) add(p, { todo: 'Client answer overdue on ' + o.client_overdue + ' PO(s): record it or chase the consultant', cta: 'Record answer', tab: 'pos', tag: 'Overdue', tone: 'rust', rank: 0, cat: 'client' });
        if (o && o.client - o.client_overdue > 0) add(p, { todo: (o.client - o.client_overdue) + ' PO(s) with the client', cta: 'Record answer', tab: 'pos', tag: 'With the client', cat: 'client', rank: 3 });
        if (o && o.approved) add(p, { todo: o.approved + ' PO(s) approved: send to the client or mark not needed', cta: 'Client', tab: 'pos', tag: 'Approved', cat: 'client', rank: 2 });
        if (o && o.rfv_pm) add(p, { todo: 'Decide on ' + o.rfv_pm + ' variation(s): request or addendum', cta: 'Decide', tab: 'pos', tag: 'Variation', tone: 'ochre', cat: 'rfv', rank: 1 });
      }
    }
    return out;
  }
  async function myWork() {
    const d = me().department;
    const [tl2, pl, hl] = await Promise.all([can('tenders') ? api('GET', '/api/tenders') : [], can('projects') ? api('GET', '/api/projects') : [], d === 'PM' && can('handoffs') ? api('GET', '/api/handoffs/award') : []]);
    const work = tenderWork(tl2, d).concat(handoffWork(hl), projectWork(pl, d)).sort((a, b) => a.rank - b.rank);
    return { tenders: tl2, projects: pl, handoffs: hl, work };
  }
  // List rows: id | what to do + record | CTA chip or urgency tag | chevron
  function workList(items, dash) {
    if (!items.length) return '<div class="empty">Nothing waiting for you. All clear.</div>';
    return '<ul class="work' + (dash ? ' dash' : '') + '">' + items.map((w) => '<li><a href="' + w.href + '"' + (dash ? ' class="' + w.tone + '"' : '') + '>' +
      (dash ? '' : '<span class="wid">' + esc(w.id) + '</span>') + '<span class="wt">' + (dash ? '<span class="wid">' + esc(w.id) + '</span>' : '') + '<b>' + esc(w.todo) + '</b><span>' + esc(w.sub) + '</span></span>' +
      (dash ? '<span class="chip ' + (w.tone === 'rust' ? 'c-rust-s' : w.tone === 'ochre' ? 'c-ochre' : 'c-blue') + '">' + esc(w.tag || w.cta) + '</span>'
        : w.tone === 'rust' || w.tone === 'ochre' ? '<span class="due ' + (w.tone === 'rust' ? 'bad' : 'warn') + '">' + esc(w.tag) + '</span>' : '<span class="cta">' + esc(w.cta) + '</span>') +
      ICON.chev + '</a></li>').join('') + '</ul>';
  }

  // ---------- event text (tender and project history) ----------
  const NOTE_TITLE = {
    status_changed: (e) => (e.to === 'awarded' ? 'Tender awarded' : e.to === 'submitted' ? 'Bid submitted' : e.to === 'on_hold' ? 'On hold' : e.to === 'closed' ? 'Closed' : 'Resumed'),
    handed_over_to_estimation: 'Handed over for estimation', returned_to_bd: 'Returned to BD', estimate_completed: 'Estimate complete', items_estimate_completed: 'Item estimate sent', design_completed: 'Design estimate complete',
    boq_rev_created: 'New BOQ revision', deadline_changed: 'Deadline changed', tender_created: 'Tender registered', project_opened: 'Project opened',
    packages_released: 'Packages released', packages_reopened: 'Packaging reopened', procurement_acknowledged: 'Packages acknowledged',
    cbe_submitted: 'CBE result received', tbe_accepted: 'Technically accepted', tbe_rejected: 'Rejected by Technical', pm_approved: 'Package approved', pm_returned: 'Returned by the Project Manager',
    rfq_completed: 'All packages approved', po_drafts_created: 'Draft PO(s) made', po_tech_requested: 'Item change: Technical', po_tech_checked: (e) => 'Item change ' + (e.result === 'accepted' ? 'acceptable' : 'not acceptable'),
    po_sent: 'PO sent for approval', po_vendor_answer: (e) => 'Vendor answer: ' + (PO_ANS[e.result] || e.result).split(' (')[0], po_review: (e) => 'PO ' + e.result + ' by ' + (e.role === 'PC' ? 'Project Control' : 'the CPO'), po_approved_all: 'PO approved by all three', po_new_rev: 'New PO revision', po_cancelled: 'PO cancelled: back to RFQ',
    po_client_not_needed: 'Client approval not needed', po_sent_to_client: 'PO sent to the client', po_client_answer: (e) => 'Client answer: ' + (CLIENT_RESULT[e.result] || e.result), po_to_ack: 'PO ready for acknowledgement', po_sent_for_ack: 'PO sent for acknowledgement', po_binding: 'PO binding', po_received: 'PO received by the PM', pos_all_binding: 'All POs binding',
    rfv_logged: 'Request for Variation', rfv_refused: 'Variation refused', rfv_to_procurement: 'Variation: addendum to draft', addendum_submitted: 'Addendum submitted', addendum_returned: 'Addendum returned', addendum_attached: 'Addendum attached',
  };
  const noteTitle = (e) => { const t = NOTE_TITLE[e.action]; return typeof t === 'function' ? t(e) : t || e.action.replace(/_/g, ' '); };
  const eventText = (x) => (x.kind === 'tender' || x.kind === 'handoff' ? describe(x.event || x) : describeProject(x.event || x));
  const eventTab = (e) => (/^(po_|pos_|rfv_|addendum_)/.test(e.action) ? 'pos' : /^(cbe|tbe|pm_|offer|rfq)/.test(e.action) ? 'rfq' : /^packages/.test(e.action) ? 'packages' : '');
  const recordHref = (x) => (x.kind === 'handoff' ? (x.project_id && can('projects') ? '#/p/' + x.project_id : '#/handoffs') : x.kind === 'tender' ? '#/t/' + x.record : '#/p/' + x.record + (x.event && eventTab(x.event) ? '/' + eventTab(x.event) : x.deadline ? '/pos' : ''));

  // ---------- welcome (demo role picker; no sign-in) ----------
  async function viewWelcome(view) {
    const h0 = location.hash;
    const ov = await api('GET', '/api/overview').catch(() => ({ roles: [], projects: { active: 0, value: 0 }, waiting: 0 }));
    if (location.hash !== h0) return;
    if (ov.roles.length) S.roleWait = Object.fromEntries(ov.roles.map((r) => [r.id, r.waiting]));
    const live = M().stages.filter((s) => s.status === 'live').length;
    const date = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    view.innerHTML = '<div class="welcome"><section class="hero">' + heroBg() +
      '<div class="brand" style="color:#fff"><span class="logo"><img src="/brand/onspec-light.png" alt="OnSpec"></span><span class="sep"></span><span class="app">EPC ERP · Workflow simulation</span></div>' +
      '<div class="mid"><div class="flow">TENDER → AWARD → PACKAGE → RFQ → PO → APPROVALS → CLIENT → ACK → VARIATIONS</div>' +
      '<h1>Engineered to specification. Delivered on schedule.</h1><p>One workflow from tender to payment. Every department sees only its own work, and every decision is kept.</p></div>' +
      statsDl([['Workflow stages', M().stages.length + '', live + ' live'], ['Active projects', ov.projects.active + '', mUSD(ov.projects.value) + ' M ' + esc(ov.projects.currency || 'USD')], ['Waiting today', ov.waiting + '', 'across all roles']]) + '</section>' +
      '<section class="pick bgpat"><span class="caps muted">' + esc(date) + '</span><h1>Welcome back</h1><p class="muted" style="margin:0;font-size:17px">Choose the department you act as. You can switch at any time from the top bar.</p>' +
      '<div class="roles">' + M().users.map((u) => { const r = ov.roles.find((x) => x.id === u.id) || {}; return '<button class="role" data-u="' + u.id + '"><span class="ini">' + esc(ini(u.department)) + '</span><span><b>' + esc(u.name) + '</b><small>' + esc(ROLE_INFO[u.department][1]) + '</small></span><span class="chip ' + (r.waiting ? 'c-navy2' : 'c-teal') + '">' + (r.waiting ? r.waiting + ' waiting' : 'All clear') + '</span></button>'; }).join('') + '</div>' +
      '<p class="small muted" style="margin-top:18px">Demo with fake data. Each department acts as one person; the server enforces who sees and does what.</p></section></div>';
    view.querySelectorAll('[data-u]').forEach((b) => (b.onclick = () => setUser(b.dataset.u)));
  }

  // ---------- dashboard ----------
  const P_ORDER = ['open', 'packaging', 'procurement_ack', 'rfq', 'po'];
  const pStepNo = (p) => (p.step === 'shipping' ? 10 : Math.max(1, P_ORDER.indexOf(p.step === 'ready_for_rfq' ? 'rfq' : p.step) + 1));
  const T_ORDER = ['received', 'extract', 'estimation', 'submission'];
  const tStepNo = (t) => (['awarded', 'closed'].includes(t.status) ? 5 : t.status === 'submitted' ? 5 : T_ORDER.indexOf(t.step) + 1);
  const DASH_CATS = {
    BD: [['overdue', 'Overdue', 'rust'], ['extract', 'To extract', 'navy'], ['submit', 'To submit', 'navy'], ['decide', 'Client decisions', 'ochre']],
    PROC: [['estimate', 'Cost estimates', 'navy'], ['ack', 'To acknowledge', 'ochre'], ['cbe', 'CBE results', 'navy'], ['po', 'Draft POs', 'navy'], ['vpo', 'Vendor answers', 'ochre'], ['rfv', 'Addenda', 'navy']],
    TECH: [['tbe', 'Technical reviews', 'navy'], ['vpo', 'PO item changes', 'ochre']],
    PM: [['client', 'Client decisions', 'rust'], ['open', 'To open', 'ochre'], ['final', 'Final approvals', 'navy'], ['release', 'To release', 'navy'], ['rfv', 'Handover & variations', 'ochre']],
    PC: [['approve', 'PO approvals', 'navy']], CPO: [['approve', 'Final PO approvals', 'navy']],
  };
  async function viewDashboard(view) {
    const h0 = location.hash;
    const d = me().department;
    const [W, N, A] = await Promise.all([myWork(), api('GET', '/api/notifications'), api('GET', '/api/activity?limit=6')]);
    if (location.hash !== h0) return;
    const work = W.work;
    const recs = can('projects') ? W.projects.filter((p) => p.status === 'active') : W.tenders.filter((t) => ['tendering', 'submitted', 'on_hold'].includes(t.status));
    const steps = can('projects') ? 8 : 5;
    const stepOf = (r) => (can('projects') ? pStepNo(r) : tStepNo(r));
    const pct = recs.length ? Math.round((recs.reduce((a, r) => a + stepOf(r), 0) / (recs.length * steps)) * 100) : 0;
    const value = can('projects') ? recs.reduce((a, p) => a + (p.contract_value || 0), 0) : recs.reduce((a, t) => a + (t.tender_price || 0), 0);
    const top = work[0];
    const lead = work.length ? work.slice(0, 2).map((w) => esc(w.id) + ': ' + esc(w.todo.charAt(0).toLowerCase() + w.todo.slice(1)) + '.').join(' ') : 'Nothing is waiting for you. Everything you own is moving.';
    const now = new Date(); const wd = now.getUTCDay();
    const week = '<div class="week">' + ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].map((x, i) => '<div class="' + (i === wd ? 'today' : i > wd ? 'fut' : '') + '"><i></i>' + x + '</div>').join('') + '</div>';
    const C = 2 * Math.PI * 54;
    const ring = '<div class="ring" aria-label="' + pct + '% of portfolio steps done"><svg width="128" height="128"><circle cx="64" cy="64" r="54" stroke="rgba(163,191,235,.25)" stroke-width="8" fill="none"/><circle cx="64" cy="64" r="54" stroke="#fff" stroke-width="8" fill="none" stroke-dasharray="' + (C * pct / 100).toFixed(1) + ' ' + C.toFixed(1) + '"/></svg><div class="rv"><b>' + pct + '<small>%</small></b><span>' + (can('projects') ? 'portfolio' : 'tender') + '<br>steps done</span></div></div>';
    const byKind = (k) => work.filter((w) => w.kind === k).length;
    const waitSub = [byKind('tender') && byKind('tender') + ' tender' + (byKind('tender') > 1 ? 's' : ''), byKind('handoff') && byKind('handoff') + ' award', byKind('project') && byKind('project') + ' project' + (byKind('project') > 1 ? 's' : '')].filter(Boolean).join(' · ') || 'all clear';
    const stats = [['Waiting for you', work.length + '', waitSub], can('projects') ? ['Active projects', recs.length + '', W.handoffs.filter((h) => !h.project_id).length ? W.handoffs.filter((h) => !h.project_id).length + ' more ready to open' : 'you can see'] : ['Open tenders', recs.length + '', W.tenders.filter((t) => t.overdue).length + ' overdue'], [can('projects') ? 'Portfolio' : 'Tender value', mUSD(value) + '<small> M USD</small>', can('projects') ? 'Contract value' : 'Priced tenders']];
    // category tiles: the role's own work kinds, then what it can watch
    const cats = (DASH_CATS[d] || []).map(([k, l, tone]) => { const it = work.filter((w) => w.cat === k); return { l, n: it.length, tone, s: it.slice(0, 2).map((w) => w.id).join(' · ') || 'Nothing waiting', href: it[0] ? it[0].href : null }; });
    const fill = [{ l: 'New notifications', n: N.unread, tone: 'navy', s: N.unread ? 'Since your last visit' : 'All read', href: '#/notifications' }, { l: can('projects') ? 'Projects you see' : 'Tenders you see', n: can('projects') ? W.projects.length : W.tenders.length, tone: 'navy', s: can('projects') ? 'All steps' : 'All statuses', href: can('projects') ? '#/projects' : '#/tenders' }, { l: 'Overdue', n: work.filter((w) => w.tone === 'rust').length, tone: 'rust', s: 'In your work', href: null }];
    while (cats.length < 4 && fill.length) cats.push(fill.shift());
    const maxN = Math.max(1, ...cats.map((c) => c.n));
    const tiles = '<div class="grid g4">' + cats.map((c) => '<' + (c.href ? 'a href="' + c.href + '"' : 'div') + ' class="tile ' + (c.tone === 'rust' ? 'rust' : c.tone === 'ochre' ? 'ochre' : '') + '"><span class="l">' + esc(c.l) + '</span><span class="n">' + c.n + '</span><span class="bar"><i style="width:' + Math.round((c.n / maxN) * 100) + '%"></i></span><span class="s">' + esc(c.s) + '</span></' + (c.href ? 'a' : 'div') + '>').join('') + '</div>';
    const nicon = { rejected: '!', needs_action: '→', deadline: '!', update: '✓' };
    const npre = N.items.slice(0, 4);
    const notes = card('Notifications ' + (N.unread ? '<span class="nb" style="vertical-align:4px">' + N.unread + ' new</span>' : ''), '<a href="#/notifications" class="caps" style="text-decoration:none">See all →</a>',
      npre.length ? '<ul class="npre">' + npre.map((x) => '<li><a href="' + recordHref(x) + '"' + (x.read ? ' style="border-left-color:transparent"' : '') + '><span class="nic ' + x.category + '">' + nicon[x.category] + '</span><span><b>' + esc(x.deadline ? deadlineTitle(x) : noteTitle(x.event)) + '</b> ' + esc(x.record) + ': ' + esc(x.deadline ? 'due ' + x.deadline.date : shortText(eventText(x))) + '<span class="sub">' + esc(x.deadline ? 'System' : ago(x.at) + ' · ' + (DEPT_NAME[x.event.by] || x.event.by)) + '</span></span></a></li>').join('') + '</ul>' : '<div class="empty">No notifications.</div>');
    const act = '<section class="darkbox"><div class="ah">Latest across the workflow</div><ul>' + (A.length ? A.map((e) => '<li><span class="tm">' + esc(clock(e.at)) + '</span><span><b>' + esc(DEPT_NAME[e.by] || e.by) + '</b> ' + esc(shortText(eventText({ kind: e.kind, event: e }))) + ' <a href="' + recordHref({ kind: e.kind, record: e.record, event: e }) + '">' + esc(e.record) + '</a></span></li>').join('') : '<li><span></span><span>No activity yet.</span></li>') + '</ul></section>';
    const bars = card('<span class="caps" style="color:var(--navy);display:block;margin-bottom:6px">Fig. 01</span>Where each ' + (can('projects') ? 'project' : 'tender') + ' stands', '<span class="legend"><span><i class="c"></i>Done</span><span><i></i>To come</span></span>',
      '<div class="card-b"><p class="muted small" style="margin:0 0 14px">' + (can('projects') ? 'Project steps 1–8, contract value in USD' : 'Tender steps 1–5, tender price') + '</p><div class="bars">' + (recs.length ? recs.slice().sort((a, b) => stepOf(b) - stepOf(a)).map((r) => '<a class="br" style="text-decoration:none;color:inherit" href="' + (can('projects') ? '#/p/' : '#/t/') + r.id + '"><span><b>' + esc(r.id) + '</b><span>' + esc(kfmt(can('projects') ? r.contract_value : r.tender_price)) + ' · ' + esc((can('projects') ? r.step_label : r.step_label || '').toLowerCase()) + '</span></span><span class="bt"><i style="width:' + Math.round((stepOf(r) / steps) * 100) + '%"></i></span><span class="bv">' + stepOf(r) + ' / ' + steps + '</span></a>').join('') : '<div class="empty">Nothing in progress.</div>') + '</div></div>');
    const h = hero({
      eyebrow: esc(now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).toUpperCase()) + ' · ' + esc(me().name),
      title: work.length ? work.length + ' decision' + (work.length > 1 ? 's' : '') + ' waiting for you' : 'All clear today', lead, extra: week,
      cta: top ? '<a class="hbtn" href="' + top.href + '">' + esc(top.cta) + ' ' + esc(top.id) + ' →</a>' : '',
      side: ring, stats, wide: true,
    });
    view.innerHTML = page(h, tiles + '<div class="cols"><div>' + card('Your work <span class="n">· ' + work.length + '</span>', 'Most urgent first', workList(work, true), 'rule') + bars + '</div><div>' + notes + act + '</div></div>');
  }
  const shortText = (s) => { s = String(s || ''); return s.length > 140 ? s.slice(0, 137).replace(/\s+\S*$/, '') + '…' : s; };
  const deadlineTitle = (x) => (x.deadline.client ? 'Client answer overdue' : x.deadline.overdue ? 'Tender deadline passed' : 'Deadline in ' + x.deadline.days_left + ' days');

  // ---------- notifications ----------
  async function viewNotifications(view) {
    const h0 = location.hash;
    const N = await api('GET', '/api/notifications');
    if (location.hash !== h0) return;
    const f = S.nfilter || 'all';
    const CATS = [['all', 'All'], ['needs_action', 'Needs action'], ['rejected', 'Rejected'], ['deadline', 'Deadlines'], ['update', 'Updates']];
    const count = (k) => (k === 'all' ? N.items.length : N.items.filter((x) => x.category === k).length);
    const CHIP = { needs_action: ['c-navy', 'Needs action'], rejected: ['c-rust', 'Rejected'], deadline: ['c-ochre', 'Deadline'], update: ['c-teal', 'Update'] };
    const nicon = { rejected: '!', needs_action: '→', deadline: '!', update: '✓' };
    const shown = N.items.filter((x) => f === 'all' || x.category === f);
    const item = (x) => { const e = x.event || {}; const quote = e.comment || e.note || e.reason || '';
      return '<li class="' + (x.read ? '' : 'unread') + '"><span class="nic ' + x.category + '">' + nicon[x.category] + '</span><div><div class="nh"><span class="chip ' + CHIP[x.category][0] + '">' + CHIP[x.category][1] + '</span><a href="' + recordHref(x) + '">' + esc(x.record) + '</a><span class="small muted">' + esc(x.record_name.replace(/ \(fake\)$/, '')) + '</span></div>' +
        '<div class="nt">' + esc(x.deadline ? deadlineTitle(x) : noteTitle(e)) + '</div><div class="nb2">' + esc(x.deadline ? (x.deadline.client ? 'PO Rev ' + pad2(x.deadline.po_rev) + ': the client answer was expected by ' + x.deadline.date + '. Record it or chase the consultant.' : 'Submission deadline ' + x.deadline.date + '.') : eventText(x)) + '</div>' +
        (quote && !x.deadline && !eventText(x).includes(quote) ? '<div class="nb2 muted">“' + esc(quote) + '”</div>' : '') +
        '<div class="nm">' + esc(x.deadline ? 'Today · System' : ago(x.at) + ' ' + x.at.slice(11, 16) + ' · from ' + (DEPT_NAME[e.by] || e.by)) + '</div></div>' +
        '<div class="nr"><a class="btn ' + (x.category === 'needs_action' || x.category === 'deadline' ? 'primary' : '') + ' sm" data-go="' + esc(x.id) + '" href="' + recordHref(x) + '">' + (x.category === 'needs_action' || x.category === 'deadline' ? 'Open →' : 'View') + '</a>' + (x.read ? '<span class="small muted">Read</span>' : '<button class="lnk" data-read="' + esc(x.id) + '">Mark as read</button>') + '</div></li>'; };
    const P = N.prefs;
    const PREF_ROWS = [['reaches', 'Work reaches you'], ['rejected', 'Rejected or returned'], ['deadline', 'Deadlines and overdue'], ['approved', 'Approvals']];
    const side = '<section class="actionbox"><span class="ah">How you are notified</span><p>In the app: the bell in the top bar and this page. Every handoff that reaches <b>' + esc(me().name) + '</b> is listed here, with deadlines worked out every day.</p><p class="small muted">Email is simulated in the demo: nothing is sent.</p></section>' +
      card('Preferences', '', '<table class="prefs"><thead><tr><th>Event</th><th>In app</th><th>Email</th></tr></thead><tbody>' + PREF_ROWS.map(([k, l]) => '<tr><td>' + l + '</td><td><input type="checkbox" data-pref="' + k + '" data-ch="app"' + (P[k].app ? ' checked' : '') + '></td><td><input type="checkbox" data-pref="' + k + '" data-ch="email"' + (P[k].email ? ' checked' : '') + '></td></tr>').join('') + '</tbody></table>');
    const h = hero({ eyebrow: esc(me().name), title: 'Notifications <span class="acc">· ' + N.unread + ' new</span>', mid: true, lead: 'What reached you, what was sent back, and what is due. Newest first.', cta: N.unread ? '<button class="hbtn" id="n-all">Mark all as read</button>' : '' });
    view.innerHTML = page(h, '<div class="cols"><div><div class="ntabs" role="tablist">' + CATS.map(([k, l]) => '<button role="tab" data-nf="' + k + '" class="' + (k === f ? 'on' : '') + '">' + l + '<span>' + count(k) + '</span></button>').join('') + '</div>' +
      (shown.length ? '<ul class="nlist">' + shown.map(item).join('') + '</ul>' : card('', '', '<div class="empty">Nothing here.</div>')) + '</div><div>' + side + '</div></div>');
    view.querySelectorAll('[data-nf]').forEach((b) => (b.onclick = () => { S.nfilter = b.dataset.nf; route(); }));
    const mark = async (ids) => { await api('POST', '/api/notifications/read', { ids }); route(); };
    view.querySelectorAll('[data-read]').forEach((b) => (b.onclick = () => mark([b.dataset.read])));
    view.querySelectorAll('[data-go]').forEach((a) => (a.onclick = () => { api('POST', '/api/notifications/read', { ids: [a.dataset.go] }).catch(() => {}); }));
    const all = $('#n-all'); if (all) all.onclick = () => mark('all');
    view.querySelectorAll('[data-pref]').forEach((c) => (c.onchange = async () => {
      const prefs = {}; view.querySelectorAll('[data-pref]').forEach((x) => { (prefs[x.dataset.pref] = prefs[x.dataset.pref] || {})[x.dataset.ch] = x.checked; });
      await api('POST', '/api/notifications/prefs', { prefs }); toast('Preferences saved.'); route();
    }));
  }

  // ---------- tender list ----------
  async function viewList(view) {
    const h0 = location.hash;
    const list = await api('GET', '/api/tenders');
    if (location.hash !== h0) return;
    const d = me().department;
    const counts = { all: list.length, overdue: list.filter((t) => t.overdue).length };
    ['tendering', 'submitted', 'on_hold', 'closed', 'awarded'].forEach((s) => (counts[s] = list.filter((t) => t.status === s).length));
    const tiles = [['all', 'All tenders'], ['tendering', 'Tendering'], ['submitted', 'Submitted'], ['on_hold', 'On hold'], ['awarded', 'Awarded'], ['closed', 'Closed'], ['overdue', 'Overdue']];
    const q = (S.search || '').toLowerCase();
    const shown = list.filter((t) => S.filter === 'all' || (S.filter === 'overdue' ? t.overdue : t.status === S.filter))
      .filter((t) => !q || [t.id, t.name, t.client, t.client_ref].join(' ').toLowerCase().includes(q)).reverse();
    const work = tenderWork(list, d).sort((a, b) => a.rank - b.rank);
    const withWho = (t) => (t.action_by || []).length ? t.action_by.map((x) => '<span class="chip ' + (x === d ? 'c-navy' : 'c-line') + '">' + esc({ BD: 'BD', PROC: 'Procurement', TECH: 'Technical', PM: 'Project Manager' }[x] || x) + '</span>').join(' ') : '<span class="muted">–</span>';
    const sub = { PROC: 'Procurement sees a tender only while it is at cost estimation (with BD).', TECH: 'Technical sees a tender only while its design estimate is in scope at cost estimation.', PC: 'Read-only overview of every tender.' }[d] || 'Every invitation to tender, from registration to the client decision.';
    const open = list.filter((t) => ['tendering', 'submitted', 'on_hold'].includes(t.status)).length;
    const h = hero({ eyebrow: 'Stage 01 · Tender · ' + esc(me().name), title: 'Tenders', lead: esc(sub), stats: [['Open', open + '', counts.submitted + ' submitted'], ['Overdue', counts.overdue + '', counts.overdue ? 'deadline passed' : 'none'], ['Waiting for you', work.length + '', work.length ? 'most urgent first' : 'all clear']], cta: d === 'BD' ? '<a class="hbtn" href="#/new">+ Register tender</a>' : '' });
    const tilesHtml = ['PROC', 'TECH'].includes(d) ? '' : '<div class="grid g4" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">' + tiles.map(([k, l]) => '<button class="kpi' + (S.filter === k ? ' on' : '') + (k === 'overdue' && counts[k] ? ' bad' : '') + '" data-f="' + k + '"><span class="l">' + l + '</span><span class="n">' + counts[k] + '</span></button>').join('') + '</div>';
    const deadline = (t) => esc(t.submission_deadline) + (t.overdue ? ' <span class="chip c-rust-s">Overdue</span>' : t.reminder ? ' <span class="chip c-ochre">' + t.days_left + ' d left</span>' : '');
    const table = card('All tenders <span class="n2">· ' + shown.length + '</span>', '<label class="search">' + ICON.search + '<input id="tsearch" type="search" placeholder="Search id, name, client, reference" value="' + esc(S.search || '') + '"></label>',
      '<div class="tbl-wrap"><table><thead><tr><th>Tender</th><th>Name · client ref</th><th>Client</th><th>Status</th><th>Step</th><th>With</th><th>Deadline</th><th>BOQ</th><th class="num">Tender price</th></tr></thead><tbody>' +
      (shown.length ? shown.map((t) => '<tr class="click" data-id="' + t.id + '"><td class="nowrap"><a class="idl" href="#/t/' + t.id + '">' + t.id + '</a></td><td><b>' + esc(t.name.replace(/ \(fake\)$/, '')) + '</b><span class="sub">' + esc(t.client_ref) + '</span></td><td>' + esc(t.client.replace(/ \(fake\)$/, '')) + '</td><td>' + statusBadge(t.status) + '</td><td class="nowrap">' + esc(t.step_label) + '<div class="segs" style="width:110px">' + [1, 2, 3, 4, 5].map((i) => '<i class="' + (i < tStepNo(t) ? 'd' : i === tStepNo(t) && t.status === 'tendering' ? 'c' : i <= tStepNo(t) ? 'd' : '') + '"></i>').join('') + '</div></td><td class="nowrap">' + withWho(t) + '</td><td class="nowrap">' + deadline(t) + '</td><td class="nowrap">' + (t.boq_rev === null ? '–' : 'Rev ' + t.boq_rev) + '</td><td class="num">' + money(t.tender_price, t.currency) + '</td></tr>').join('')
        : '<tr><td colspan="9" class="empty">No tenders in this view.</td></tr>') + '</tbody></table></div>');
    view.innerHTML = page(h, (d === 'PC' ? '' : card('Your work <span class="n">· ' + work.length + '</span>', 'Most urgent first', workList(work), 'rule')) + tilesHtml + table);
    view.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { S.filter = b.dataset.f; route(); }));
    view.querySelectorAll('tr[data-id]').forEach((r) => (r.onclick = (e) => { if (e.target.closest('a')) return; location.hash = '#/t/' + r.dataset.id; }));
    const s = $('#tsearch');
    s.oninput = () => { S.search = s.value; clearTimeout(s._t); s._t = setTimeout(async () => { await viewList(view); const n = $('#tsearch'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); };
  }

  // ---------- register tender ----------
  function viewNew() {
    if (me().department !== 'BD') { toast('Only Business Development can register a tender.', true); location.hash = '#/tenders'; return; }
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
        { name: 'files', label: 'Tender documents (invitation first) · optional', type: 'files', help: 'The first file is saved as the invitation.' },
      ],
      onSubmit: async (v) => {
        const t = await api('POST', '/api/tenders', { name: v.name, client_id: v.client_id, client_ref: v.client_ref, submission_deadline: v.submission_deadline, currency: v.currency }, v.files.length ? v.files : []);
        location.hash = '#/t/' + t.id;
        return 'Tender ' + t.id + ' registered.';
      },
    });
    $('#dlg').addEventListener('close', () => { if (location.hash === '#/new') location.hash = '#/tenders'; }, { once: true });
  }

  // Record header card (tender and project): meta line, name, sub-line, money boxes, numbered step bar.
  function recHeader({ meta, status, title, lead, money: boxes, steps }) {
    return '<section class="rec reg"><div class="rec-top"><div style="flex:1 1 520px;min-width:0"><div class="meta">' + meta + ' ' + status + '</div><h1>' + title + '</h1>' + (lead ? '<div class="lead">' + lead + '</div>' : '') + '</div>' +
      (boxes && boxes.length ? '<div class="money2">' + boxes.map(([l, v, acc]) => '<div><div class="l">' + l + '</div><div class="v' + (acc ? ' acc' : '') + '">' + v + '</div></div>').join('') + '</div>' : '') + '</div>' +
      '<div class="steps">' + steps.map((s, i) => '<div class="step ' + s.state + '"><span class="k">' + pad2(i + 1) + ' · ' + (s.state === 'done' ? 'Done' : s.state === 'on' ? 'Now' : 'To come') + '</span><b>' + esc(s.label) + '</b><span class="who">' + esc(s.who) + '</span></div>').join('') + '</div></section>';
  }
  const moneyBig = (n, c) => (n === null || n === undefined ? '–' : money(n) + '<small>' + esc(c || '') + '</small>');
  // Banner: tone (rust|ochre|info|awarded|closed), heading, text, right-hand html
  const banner = (tone, head, text, right, id) => '<div class="alert ' + tone + '"' + (id ? ' id="' + id + '"' : '') + '><span class="ai">' + (tone === 'awarded' ? ICON.ok : tone === 'info' ? ICON.info : ICON.warn) + '</span><span class="at">' + (head ? '<span class="ah">' + head + '</span>' : '') + text + '</span>' + (right || '') + '</div>';

  // ---------- tender page ----------
  async function viewTender(view, id, tab) {
    const h0 = location.hash;
    const D = await api('GET', '/api/tenders/' + id);
    if (location.hash !== h0) return;
    S.detail = D;
    const t = D.tender;
    tab = tab || 'overview';
    if (tab === 'handoff' && !D.handoff) tab = 'overview';
    const stepsOrder = ['received', 'extract', 'estimation', 'submission'];
    const curIdx = t.step === 'handed_over' ? 4 : stepsOrder.indexOf(t.step);
    const stepWho = { received: 'Business Development', extract: 'Business Development', estimation: 'Procurement', submission: 'Business Development' };
    const steps = stepsOrder.map((s, i) => ({ label: stepLabel(s), who: stepWho[s], state: i < curIdx || (t.status !== 'tendering' && i <= curIdx) ? 'done' : i === curIdx && t.status === 'tendering' ? 'on' : '' }))
      .concat([{ label: 'Decision', who: 'Business Development', state: ['awarded', 'closed'].includes(t.status) ? 'done' : t.status === 'submitted' ? 'on' : '' }]);

    const banners = [];
    D.alerts.forEach((a) => banners.push(banner(a.level === 'overdue' ? 'overdue' : 'reminder', a.level === 'overdue' ? 'Overdue' : 'Deadline', esc(a.text))));
    if (t.status === 'on_hold') banners.push(banner('hold', 'On hold since ' + esc(t.hold.since), esc(reasonLabel('hold', t.hold.reason_code)) + ': ' + esc(t.hold.note) + '. Was at step <b>' + esc(stepLabel(t.hold.previous_step)) + '</b> (' + esc(STATUS_LABEL[t.hold.previous_status]) + ').'));
    if (t.status === 'closed') banners.push(banner('closed', 'Closed on ' + esc(t.close.date), esc(reasonLabel('close', t.close.reason_code)) + ': ' + esc(t.close.note) + '. Closed is final; a re-tender opens a new linked tender.'));
    if (t.status === 'awarded') banners.push(banner('awarded', '', '<b>Awarded on ' + esc(t.award.date) + '</b> for ' + money(t.award.value, t.award.currency) + ' on BOQ Rev ' + t.award.boq_rev + '. Handed over to the <b>Award</b> stage: <a href="#/t/' + t.id + '/handoff">see what it receives</a>.', D.handoff && D.handoff.consumed_by && can('projects') ? '<a class="caps" style="align-self:center;text-decoration:none" href="#/p/' + esc(D.handoff.consumed_by) + '">Open ' + esc(D.handoff.consumed_by) + ' →</a>' : ''));
    if (t.status === 'submitted') banners.push(banner('info', 'Submitted on ' + esc(t.submission.date), 'At ' + money(t.submission.tender_price, t.submission.currency) + '. Waiting for the client: BD records Awarded, On hold or Closed.'));
    if (D.estimate && D.estimate.status === 'returned_to_bd' && t.step === 'extract') banners.push(banner('reminder', 'Returned by Procurement', esc(D.estimate.returned.comment) + ' → create a new BOQ revision, fix it, and hand over again.'));
    if (t.linked_tender_id) banners.push(banner('info', '', 'Re-tender of <a href="#/t/' + t.linked_tender_id + '">' + t.linked_tender_id + '</a>.'));

    const tabs = [['overview', 'Overview', ''], ['boq', 'BOQ', t.boq_current_rev !== null ? 'Rev ' + t.boq_current_rev : ''], ['estimate', 'Cost estimation', ''], ['documents', 'Documents', D.documents.length], ['history', 'History', D.history.length]];
    if (D.handoff) tabs.push(['handoff', 'Handoff → Award', '']);
    const h = hero({ short: true, crumbs: [['Tenders', '#/tenders'], [t.id]], eyebrow: 'Stage 01 · Tender detail' });
    view.innerHTML = page(h,
      '<div>' + recHeader({ meta: t.id + ' · ' + esc(t.client_ref), status: statusBadge(t.status), title: esc(t.name.replace(/ \(fake\)$/, '')),
        lead: esc(company(t.client_id).replace(/ \(fake\)$/, '')) + (t.boq_current_rev !== null ? ' · BOQ Rev ' + t.boq_current_rev : '') + ' · ' + esc(t.currency) + ' · deadline ' + esc(t.dates.submission_deadline),
        money: [['Tender price', moneyBig(D.summary.tender_price, t.currency)]].concat(t.award ? [['Awarded value', moneyBig(t.award.value, t.award.currency), true]] : []), steps }) +
      banners.join('') + '<div class="actbar"><span class="lbl">Actions</span><div class="actions" id="acts"></div></div></div>' +
      '<div><div class="tabs">' + tabs.map(([k, l, n]) => '<button class="tab' + (k === tab ? ' on' : '') + '" data-tab="' + k + '">' + esc(l) + (n !== '' ? '<span class="n">' + esc(n) + '</span>' : '') + '</button>').join('') + '</div>' +
      '<div class="panel" id="tabbody"></div></div>', true);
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
      ['complete_estimate', 'Send to BD →', true, () => confirmRun('Send the estimate to BD?', 'Tender price: <b>' + money(D.estimate && D.estimate.totals.tender_price, t.currency) + '</b>.' + ' The tender goes to BD for submission and leaves your list.', () => act(t.id, 'complete_estimate').then(leaveIfGone), 'Item estimate complete.')],
      ['return_to_bd', 'Return to BD', false, () => dlgSimple('Return to BD', 'Tell BD what is missing or unclear. BD will fix it in a new BOQ revision.', [{ name: 'comment', label: 'Comment', type: 'textarea', required: true }], (v) => act(t.id, 'return_to_bd', v).then(leaveIfGone), 'Returned to BD.')],
      ['submit', 'Record submission →', true, () => dlgSimple('Record submission', 'Status becomes <b>Submitted</b>.', [{ name: 'date', label: 'Submission date', type: 'date', required: true, value: today() }, { name: 'file', label: 'Proof of submission · optional', type: 'file' }], (v) => act(t.id, 'submit', { date: v.date }, v.file), 'Bid submitted.')],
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
      : '<span class="muted small">' + (['closed', 'awarded'].includes(t.status) ? 'None. An awarded or closed tender is final' + (t.status === 'awarded' ? '; work continues in the project.' : '.') : 'None for ' + esc(me().name) + ' at this step. Switch role in the top bar to act as another department.') + '</span>';
    box.querySelectorAll('[data-i]').forEach((b) => (b.onclick = shown[b.dataset.i][3]));
  }

  async function run(promise, msg) {
    try { await promise; toast(msg); reload(); } catch (e) { toast(e.message, true); }
  }
  function confirmRun(title, intro, fn, msg) {
    openForm({ title, intro, fields: [], submitLabel: 'Confirm', onSubmit: async () => { await fn(); reload(); return msg; } });
  }
  function dlgSimple(title, intro, fields, fn, msg, submitLabel = 'Save') {
    openForm({ title, intro, fields, submitLabel, onSubmit: async (v) => { await fn(v); reload(); return msg; } });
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
      [{ name: 'cause', label: 'Cause', type: 'select', required: true, options: [['addendum', 'Client addendum / clarification'], ['correction', 'BD correction']] }, { name: 'note', label: 'What changes?', type: 'textarea', required: true }, { name: 'file', label: 'Addendum file · optional', type: 'file' }],
      async (v) => { await act(t.id, 'new_boq_rev', { cause: v.cause, note: v.note }, v.file); location.hash = '#/t/' + t.id + '/boq'; }, 'New revision created.');
  }

  function dlgAward(D) {
    const t = D.tender;
    const revs = D.revisions.filter((r) => r.estimate_status === 'complete').map((r) => [r.rev, 'Rev ' + r.rev]);
    dlgSimple('Record award', 'The tender becomes <b>Awarded</b> and is handed over to the Award stage. The award value may differ from the submitted price (' + money(t.submission.tender_price, t.submission.currency) + ') after negotiation.',
      [{ name: 'file', label: 'Letter of Award / LOA · optional', type: 'file' }, { name: 'value', label: 'Award value', type: 'number', step: '0.01', required: true, value: t.submission.tender_price },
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
        '<td>' + (r.estimate_status ? esc(r.returned ? 'Returned to BD' + (r.rev < cur ? ' → new revision' : '') : stat[r.estimate_status] || r.estimate_status) : '<span class="muted">' + (r.locked ? '–' : 'BOQ not handed over yet') + '</span>') + '</td>' +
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
    const cats = M().package_categories;
    const vendors = M().companies.filter((c) => c.roles.includes('vendor'));
    const sel = (name, opts, v, blankLabel) => '<select name="' + name + '">' + (blankLabel !== undefined ? '<option value="">' + blankLabel + '</option>' : '') + opts.map(([k, l]) => '<option value="' + k + '"' + (k === v ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select>';
    const foreign = [...new Set((E.groups || []).map((g) => g.currency))].filter((c) => c !== t.currency);
    const rateOf = (c) => (E.fx || []).find((r) => r.from === c);

    el.innerHTML =
      '<div class="row"><h2>Cost estimate · BOQ Rev ' + E.boq_rev + '</h2><span class="badge ' + (E.status === 'complete' ? 's-awarded' : 's-tendering') + '">' + esc(stat) + '</span><span class="sp"></span><span class="small muted">Tender currency ' + esc(t.currency) + '</span></div>' +
      '<p class="small" style="margin:6px 0 0">' + (E.sent ? ' · sent to BD ' + esc(fmtTime(E.sent.at)) : '') + (E.returned ? ' · returned to BD ' + esc(fmtTime(E.returned.at)) + ' by ' + esc(userName(E.returned.by)) + ': <i>' + esc(E.returned.comment) + '</i>' : '') + '</p>' +
      (edit ? '<ol class="small" style="margin:10px 0 0;padding-left:18px"><li>For each item pick its <b>group</b> and type the <b>unit price</b>.</li><li>For each group pick the <b>vendor</b> and the <b>currency</b> of its prices.</li><li>Type today\'s <b>exchange rate</b> for each foreign currency, and the <b>markups</b>.</li><li><b>Save</b> any time. When everything is filled, <b>Send to BD</b>: the rates are frozen with that date.</li></ol>' : '') +
      '<div class="grid g4" style="margin:12px 0">' + [['Cost', tot.cost], ['Overhead ' + E.markups.overhead_pct + '%', tot.overhead], ['Contingency ' + E.markups.contingency_pct + '%', tot.contingency], ['Margin ' + E.markups.margin_pct + '%', tot.margin], ['Tender price (' + t.currency + ')', tot.tender_price]]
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
      (edit ? '<div class="row" style="margin-top:14px"><span class="sp"></span><button class="btn primary" id="est-save">Save estimate</button></div>' : '') ;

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
      D.history.map((e) => '<li><span class="t"><b>' + esc(DEPT_NAME[e.by] || userName(e.by)) + '</b>' + esc(fmtTime(e.at)) + '</span><span>' + esc(describe(e)) + histFile(e, '/api/tenders/' + D.tender.id) + '</span></li>').join('') + '</ul>';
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
        ['Expected start / duration', esc(h.tender.dates.expected_start || '–') + ' / ' + (h.tender.dates.duration_months || '–') + ' months'], ['Picked up by', h.status === 'consumed' ? (h.consumed_by ? (can('projects') ? '<a href="#/p/' + esc(h.consumed_by) + '">' + esc(h.consumed_by) + '</a>' : esc(h.consumed_by)) + ' on ' + esc((h.consumed_at || '').slice(0, 10)) : 'Project Manager (no access after the award)') : '<span class="muted">not yet: waiting for the Project Manager to open the project</span>']]
        .map(([k, v]) => '<dt>' + k + '</dt><dd>' + v + '</dd>').join('') + '</dl>';
  }

  // ---------- Stage 2: Award ----------
  const P_STATUS = { active: 'Active', on_hold: 'On hold', closed: 'Closed', completed: 'Completed' };
  const pBadge = (s) => '<span class="badge ' + ({ active: 's-tendering', on_hold: 's-on_hold', closed: 's-closed', completed: 's-awarded' }[s] || '') + '">' + esc(P_STATUS[s] || s) + '</span>';

  async function viewHandoffs(view) {
    const h0 = location.hash;
    const list = await api('GET', '/api/handoffs/award');
    if (location.hash !== h0) return;
    const isPM = me().department === 'PM';
    const waiting = list.filter((h) => !h.project_id);
    const opened = list.filter((h) => h.project_id);
    const nextNo = (await api('GET', '/api/projects').catch(() => [])).length;
    const h = hero({ eyebrow: 'Stage 02 · Award · ' + esc(me().name), title: 'Ready for Award', lead: 'Awarded tenders. The Project Manager opens each one as a project with one click; everything comes from the awarded tender.' + (isPM ? '' : ' Read-only for ' + esc(me().name) + '.'),
      stats: [['Waiting', waiting.length + '', 'to open'], ['Opened', opened.length + '', 'as projects'], ['Value waiting', mUSD(waiting.reduce((a, x) => a + (x.value || 0), 0)) + '<small> M USD</small>', 'award value']] });
    const cards = waiting.length ? '<div class="grid g2">' + waiting.map((x) => '<section class="card reg rule"><div class="card-b" style="display:flex;flex-direction:column;gap:10px"><div class="meta caps" style="color:var(--navy)">' + (can('tenders') ? '<a href="#/t/' + x.tender_id + '/handoff">' + x.tender_id + '</a>' : x.tender_id) + ' · awarded ' + esc(x.date) + '</div><h2 style="font-size:26px">' + esc(x.name.replace(/ \(fake\)$/, '')) + '</h2><div class="muted">' + esc(x.client.replace(/ \(fake\)$/, '')) + '</div>' +
      '<div class="money2" style="align-self:flex-start"><div><div class="l">Award value</div><div class="v">' + moneyBig(x.value, x.currency) + '</div></div></div>' +
      '<div class="row">' + (isPM ? '<button class="btn primary" data-open="' + x.tender_id + '">Open project →</button><span class="small muted">One click · becomes PRJ-' + (2601 + nextNo) + '</span>' : '<span class="chip c-navy2">Waiting for the Project Manager</span>') + '</div></div></section>').join('') + '</div>'
      : card('', '', '<div class="empty">Nothing waiting: every awarded tender is open as a project.</div>');
    const table = card('Already opened <span class="n2">· ' + opened.length + '</span>', '', '<div class="tbl-wrap"><table><thead><tr><th>Tender</th><th>Name</th><th>Client</th><th class="num">Award value</th><th>Award date</th><th>Project</th></tr></thead><tbody>' +
      (opened.length ? opened.map((x) => '<tr><td>' + (can('tenders') ? '<a class="idl" href="#/t/' + x.tender_id + '/handoff">' + x.tender_id + '</a>' : x.tender_id) + '</td><td>' + esc(x.name) + '</td><td>' + esc(x.client) + '</td><td class="num">' + money(x.value, x.currency) + '</td><td>' + esc(x.date) + '</td><td><a class="idl" href="#/p/' + x.project_id + '">' + x.project_id + ' →</a></td></tr>').join('') : '<tr><td colspan="6" class="empty">None yet.</td></tr>') + '</tbody></table></div>');
    view.innerHTML = page(h, cards + table);
    view.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => {
      const tid = b.dataset.open;
      const x = list.find((y) => y.tender_id === tid);
      openForm({
        title: 'We have an awarded project', submitLabel: 'Open project',
        intro: '<b>' + esc(x.name) + '</b> (' + tid + '), awarded ' + esc(x.date) + ' for ' + money(x.value, x.currency) + '.<br>Everything comes from the awarded tender: client, consultant, scope, award value, LOA, final BOQ with estimated costs and documents. A project number is created and you group the items into packages. Procurement sees the project once you release the packages.',
        fields: [],
        onSubmit: async () => { const p = await api('POST', '/api/handoffs/award/' + tid + '/open'); location.hash = '#/p/' + p.id; return 'Project ' + p.id + ' opened. Next: group the items into packages.'; },
      });
    }));
  }

  async function viewProjects(view) {
    const h0 = location.hash;
    const list = await api('GET', '/api/projects');
    if (location.hash !== h0) return;
    const d = me().department;
    const work = projectWork(list, d).sort((a, b) => a.rank - b.rank);
    const active = list.filter((p) => p.status === 'active');
    const sub = { PROC: 'Projects whose packages the Project Manager has released.', TECH: 'Released projects: you review the CBE results (TBE).', PC: 'All projects. You approve every PO.', CPO: 'All projects. Your only action: the final PO approval.' }[d] || 'Opened from awarded tenders, then packaged, bought and approved.';
    const h = hero({ eyebrow: 'Stages 02–08 · Award to PO issue · ' + esc(me().name), title: 'Projects', lead: esc(sub), stats: [['Active', active.length + '', list.length - active.length ? (list.length - active.length) + ' on hold or closed' : 'all moving'], ['Waiting for you', work.length + '', work.length ? 'most urgent first' : 'all clear'], ['Portfolio', mUSD(active.reduce((a, p) => a + (p.contract_value || 0), 0)) + '<small> M USD</small>', 'contract value']] });
    const withChips = (p) => (p.action_by || []).length ? p.action_by.map((x) => '<span class="chip ' + (x === d ? 'c-navy' : 'c-line') + '">' + esc(DEPT_NAME[x] || x) + '</span>').join(' ') : '<span class="muted">–</span>';
    const segs = (p) => { const n = pStepNo(p); return '<div class="segs">' + [1, 2, 3, 4, 5, 6, 7, 8].map((i) => '<i class="' + (i < n ? 'd' : i === n && p.status === 'active' ? 'c' : '') + '"></i>').join('') + '</div>'; };
    const table = card('All projects <span class="n2">· ' + list.length + '</span>', '<span class="legend"><span><i class="d"></i>Done</span><span><i class="c"></i>Current step</span><span><i></i>To come</span></span>',
      '<div class="tbl-wrap"><table><thead><tr><th>Project</th><th>Name · client</th><th>Status</th><th>Step</th><th>With</th><th class="num">Contract value</th><th>Awarded</th></tr></thead><tbody>' +
      (list.length ? list.slice().reverse().map((p) => '<tr class="click" data-id="' + p.id + '"><td><a class="idl" href="#/p/' + p.id + '">' + p.id + '</a></td><td><b>' + esc(p.name.replace(/ \(fake\)$/, '')) + '</b><span class="sub">' + esc(p.client.replace(/ \(fake\)$/, '')) + ' · ' + p.tender_id + '</span></td><td>' + pBadge(p.status) + '</td><td style="min-width:200px">' + pad2(pStepNo(p)) + ' · ' + esc(p.step_label) + segs(p) + '</td><td>' + withChips(p) + '</td><td class="num">' + money(p.contract_value, p.currency) + '</td><td class="nowrap">' + esc(p.award_date) + '</td></tr>').join('')
        : '<tr><td colspan="7" class="empty">' + (can('handoffs') ? 'No projects yet. Open one from <a href="#/handoffs">Ready for Award</a>.' : 'No projects for you yet: they appear when the Project Manager releases the packages.') + '</td></tr>') + '</tbody></table></div>');
    view.innerHTML = page(h, (work.length || ['PM', 'PROC', 'TECH'].includes(d) ? card('Your work <span class="n">· ' + work.length + '</span>', 'Most urgent first', workList(work), 'rule') : '') + table);
    view.querySelectorAll('tr[data-id]').forEach((r) => (r.onclick = (e) => { if (e.target.closest('a')) return; location.hash = '#/p/' + r.dataset.id; }));
  }

  const P_STEP_INFO = {
    packaging: {
      needs: ['The project, opened by the Project Manager from the awarded tender: award value, LOA, final BOQ with estimated costs, documents.'],
      rules: ['Project Manager only.', 'Each package is a category from the master list, used once per project.', 'Each item goes whole into exactly one package (no splitting).', 'All packages are released together, only when no item is left without a package.', 'Procurement and Technical have no access to the project before release.', 'Not possible while the project is on hold.'],
      next: ['Release: packages get a revision (Rev 0 first time) and are locked; Procurement and Technical get access.', 'Procurement acknowledgement.'],
    },
    procurement_ack: {
      needs: ['All packages released by the Project Manager.'],
      rules: ['Procurement only.', 'Procurement must acknowledge the released packages before the RFQ.', 'Project Manager can still reopen packaging (reason + note).', 'Not possible while the project is on hold.'],
      next: ['Ready for RFQ (Stage 4, Procurement).'],
    },
    rfq: {
      needs: ['Packages released by the Project Manager and acknowledged by Procurement: one RFQ per package.'],
      rules: ['Vendor communication (RFQs, offers, negotiation) happens outside the demo.', 'Procurement enters the CBE result per package: a vendor, unit price and currency per item (items can be split across vendors) and, per vendor, offer ref, date and file, delivery, payment terms, incoterm, origin, validity; an exchange rate per foreign currency.', 'Technical reviews each revision (TBE): accept, or reject with comments.', 'Project Manager gives the final approval, or returns it with a comment.', 'A rejection or a return opens the next revision (Rev 1, 2…) from the last one; all revisions are kept.', 'PM can reopen packaging only until Procurement sends its first CBE result.'],
      next: ['Each package the Project Manager approves gets its draft PO(s) at once: one per vendor (Stage 5, Procurement).'],
    },
    po: {
      needs: ['A package approved by the Project Manager in RFQ: its draft PO(s) are made at once, one per vendor of the package.'],
      rules: ['One PO per package and vendor: PO-<project no.>-<package>-<vendor code>-R<rev>, e.g. PO-2605-VLV-EVG-R00.', 'Procurement completes the PO data and may change unit prices and terms; items and quantities come from RFQ. A make / model change needs Technical first.', 'Each revision is sent (its own PDF, reference checked) to the vendor, Project Control and the CPO at once; approved only when all three approve it.', 'Any change before the vendor acknowledges = a new revision for all three again; the open one is closed as superseded.', 'Vendor refuses, or a vendor / technical reason (incl. the client\'s vendor list): the PO is cancelled and its package goes back to RFQ.', 'Client approval (Project Manager, per PO): not needed (reason) or sent; a rejection is the PM\'s request to Procurement, routed by reason.', 'Vendor acknowledgement is mandatory: the signed PO makes it binding.', 'After that, changes only as a Request for Variation: PM logs it → Procurement drafts the addendum with the vendor\'s signed file → PM approves (-A01, -A02…). No item changes.'],
      next: ['When every PO of every package is binding: ready for shipping (Stage 10).'],
    },
    shipping: {
      needs: ['Every PO of the project binding (vendor acknowledgement recorded).'],
      rules: ['Stage 10 (Shipping) is not built yet. Variations (RFV / addendum) stay open on binding POs.'],
      next: ['Shipping (Stage 10).'],
    },
  };
  async function viewProject(view, id, tab) {
    const h0 = location.hash;
    const D = await api('GET', '/api/projects/' + id);
    if (location.hash !== h0) return;
    const p = D.project;
    const B = D.baseline;
    tab = tab || 'overview';
    const order = [['open', 'Open project', 'Project Manager'], ['packaging', 'Packaging', 'Project Manager'], ['procurement_ack', 'Procurement ack.', 'Procurement'], ['rfq', 'RFQ & evaluation', 'Procurement → Technical → PM'], ['po', 'Purchase orders', 'Procurement · vendor · PC · CPO · PM'], ['shipping', 'Shipping', 'Stage 10']];
    const idx = { packaging: 1, procurement_ack: 2, ready_for_rfq: 3, rfq: 3, po: 4, shipping: 5 }[p.step];
    const PK = D.packages;
    const banners = [];
    if (p.status === 'on_hold') banners.push(banner('hold', 'On hold since ' + esc(p.hold.since), esc(reasonLabel('project_hold', p.hold.reason_code)) + ': ' + esc(p.hold.note)));
    if (p.status === 'closed') banners.push(banner('closed', 'Closed on ' + esc(p.close.date), esc(reasonLabel('project_close', p.close.reason_code)) + ': ' + esc(p.close.note) + '. Closed is final.'));
    if (p.step === 'procurement_ack' && p.status === 'active') banners.push(banner('reminder', 'Waiting for Procurement', PK.current.length + ' package(s) released on ' + esc(PK.released_at.slice(0, 10)) + ' (release ' + PK.release_no + '). <b>Procurement</b> acknowledges them before the RFQ.'));
    if (p.step === 'packaging' && p.status === 'active') banners.push(banner('reminder', 'Packaging · Project Manager', PK.current.length + ' package(s), <b>' + PK.unassigned.length + '</b> item(s) without a package.' + (PK.reopen ? ' Reopened: ' + esc(reasonLabel('package_reopen', PK.reopen.reason_code)) + ': ' + esc(PK.reopen.note) : '')));
    if (p.step === 'rfq' && p.status === 'active' && D.rfq) { const c = D.summary.rfq; banners.push(banner('info', 'RFQ & evaluation · ' + D.rfq.length + ' package(s)', 'With Procurement (CBE result): <b>' + c.cbe + '</b> · Technical (TBE): <b>' + c.tbe + '</b> · PM approval: <b>' + c.pm + '</b> · approved: <b>' + c.approved + '</b>.', tab !== 'rfq' ? '<a class="caps" style="align-self:center;text-decoration:none" href="#/p/' + p.id + '/rfq">Open RFQ →</a>' : '')); }
    if (D.pos && p.status === 'active') { const c = D.summary.pos; const W2 = (n, t) => (n ? '<b>' + n + '</b> ' + t + ' · ' : '');
      D.pos.filter((x) => x.status === 'cancelled' && x.cancel.why !== 'package_back_to_rfq' && (D.rfq.find((q) => q.code === x.package) || {}).status !== 'approved').forEach((x) => banners.push(banner('hold', esc(x.label) + ' cancelled', esc(nm(company(x.vendor_id))) + ': ' + esc(CANCEL_BY[x.cancel.by] || x.cancel.by) + (x.cancel.comment ? ' (“' + esc(x.cancel.comment) + '”)' : '') + '. ' + esc(x.package_name) + ' is back in RFQ (Procurement → Technical → PM); approved again, it gets its PO again.')));
      if (c.total) banners.push(banner(p.step === 'shipping' ? 'awarded' : c.review_overdue || c.client_overdue || c.ack_overdue ? 'hold' : 'info', 'Purchase orders · binding ' + c.binding + ' / ' + c.total, W2(c.draft + c.tech, 'draft') + W2(c.review, 'with vendor / PC / CPO') + W2(c.approved + c.client, 'at client step') + W2(c.to_ack + c.ack, 'for acknowledgement') + W2(c.to_receive, 'to receive by the PM') + W2(c.rfv_pm + c.rfv_proc, 'variation(s) open') + (p.step === 'shipping' ? 'All binding: ready for shipping (Stage 10, not built yet).' : 'The project is ready for shipping when every PO is binding.'), tab !== 'pos' ? '<a class="caps" style="align-self:center;text-decoration:none" href="#/p/' + p.id + '/pos">Open POs →</a>' : '')); }

    const tabs = [['overview', 'Overview', ''], ['items', 'Items', p.items.length]].concat(PK ? [['packages', 'Packages', PK.current.length]] : []).concat(D.rfq ? [['rfq', 'RFQ & evaluation', D.rfq.length]] : []).concat(D.pos ? [['pos', 'POs', D.summary.pos.binding + '/' + D.summary.pos.total]] : []).concat([['documents', 'Documents', B.documents.length + D.documents.length], ['history', 'History', D.history.length]]);
    const stage = { packaging: '03 · Package', procurement_ack: '03 · Package', ready_for_rfq: '04 · RFQ & evaluation', rfq: '04 · RFQ & evaluation', po: '05–09 · Purchase orders', shipping: '10 · Ready for shipping' }[p.step] || '02 · Award';
    const steps = order.map(([k, l, who], i) => ({ label: l, who, state: i < idx ? 'done' : i === idx && p.status === 'active' ? 'on' : '' }));
    const tabName = (tabs.find((x) => x[0] === tab) || [])[1];
    const h = hero({ short: true, crumbs: [['Projects', '#/projects'], [p.id, tab !== 'overview' ? '#/p/' + p.id : null]].concat(tab !== 'overview' && tabName ? [[tabName]] : []), eyebrow: 'Stage ' + esc(stage) });
    view.innerHTML = page(h,
      '<div>' + recHeader({ meta: p.id + ' · from ' + (can('tenders') ? '<a href="#/t/' + p.tender_id + '">' + p.tender_id + '</a>' : p.tender_id), status: pBadge(p.status), title: esc(p.name.replace(/ \(fake\)$/, '')),
        lead: esc(company(p.client_id).replace(/ \(fake\)$/, '')) + ' · contract ' + money(p.contract.value, p.contract.currency) + ' · awarded ' + esc(p.contract.award_date) + ' · estimated cost ' + money(p.estimate_totals.cost),
        money: [['Contract value', moneyBig(p.contract.value, p.contract.currency), true]].concat(D.pos && D.pos.some((x) => x.status !== 'cancelled') ? [['POs value', moneyBig(D.pos.filter((x) => x.status !== 'cancelled').reduce((a, x) => a + (x.effective ? x.effective.totals : poCur(x).totals).cost, 0), p.currency)]] : []), steps }) +
      banners.join('') + '<div class="actbar"><span class="lbl">Actions</span><div class="actions" id="acts"></div></div></div>' +
      '<div><div class="tabs">' + tabs.map(([k, l, n]) => '<button class="tab' + (k === tab ? ' on' : '') + '" data-tab="' + k + '">' + esc(l) + (n !== '' ? '<span class="n">' + esc(n) + '</span>' : '') + '</button>').join('') + '</div><div class="' + (tab === 'pos' ? '' : 'panel') + '" id="tabbody"></div></div>', true);
    view.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => (location.hash = '#/p/' + id + '/' + b.dataset.tab)));

    // actions
    const pact = (action, data) => api('POST', '/api/projects/' + id + '/actions/' + action, data || {});
    const defs = [
      ['acknowledge', 'Acknowledge packages', true, () => confirmRun('Acknowledge the released packages?', 'Procurement confirms it received the ' + PK.current.length + ' package(s) of <b>' + esc(p.name) + '</b> (release ' + PK.release_no + '). The project becomes Ready for RFQ.', () => pact('acknowledge'), 'Acknowledged.')],
      ['release_packages', 'Release packages as RFQ →', true, () => confirmRun('Release the packages as RFQ?', PK.current.length + ' package(s): ' + PK.current.map((c) => esc(c.name)).join(', ') + '.<br>This is the RFQ hand-over: packages are locked, <b>Procurement and Technical</b> get access, and once Procurement acknowledges, each package becomes one RFQ. ' + (PK.release_no ? 'Packages whose items changed get the next revision.' : 'First release: Rev 0.'), () => pact('release_packages'), 'Packages released as RFQ. Procurement and Technical notified.')],
      ['reopen_packages', 'Reopen packaging', false, () => dlgSimple('Reopen packaging', 'Packages become editable again. Procurement and Technical are notified. Reason and note are mandatory.', [{ name: 'reason_code', label: 'Reason', type: 'select', required: true, options: M().reasons.package_reopen.map((r) => [r.code, r.label]) }, { name: 'note', label: 'Note', type: 'textarea', required: true }], (v) => pact('reopen_packages', v), 'Packaging reopened.')],
      ['resume', 'Resume', true, () => dlgSimple('Resume project', 'On hold because: <b>' + esc(reasonLabel('project_hold', p.hold.reason_code)) + '</b>. The project returns to where it was.', [{ name: 'note', label: 'Resume note', type: 'textarea', required: true }], (v) => pact('resume', v), 'Project resumed.')],
      ['hold', 'Put on hold', false, () => dlgSimple('Put project on hold', 'Reason and note are mandatory.', [{ name: 'reason_code', label: 'Reason', type: 'select', required: true, options: M().reasons.project_hold.map((r) => [r.code, r.label]) }, { name: 'note', label: 'Note', type: 'textarea', required: true }], (v) => pact('hold', v), 'Project on hold.')],
      ['close', 'Close project', false, () => dlgSimple('Close project', '<b>Closed is final.</b> Reason and note are mandatory.', [{ name: 'reason_code', label: 'Reason', type: 'select', required: true, options: M().reasons.project_close.map((r) => [r.code, r.label]) }, { name: 'note', label: 'Note', type: 'textarea', required: true }], (v) => pact('close', v), 'Project closed.')],
    ].filter(([k]) => D.actions.includes(k));
    const box = $('#acts');
    if (D.actions.includes('save_packages') && tab !== 'packages') defs.unshift(['save_packages', 'Group items into packages', true, () => (location.hash = '#/p/' + id + '/packages')]);
    if (['save_po_draft', 'po_tech_check', 'po_vendor_answer', 'po_review', 'po_client_not_needed', 'po_send_to_client', 'po_client_answer', 'po_send_for_ack', 'po_ack', 'log_rfv', 'rfv_decision', 'save_addendum', 'addendum_decision'].some((k) => D.actions.includes(k)) && tab !== 'pos') defs.unshift(['pos', 'Your work is in POs →', true, () => (location.hash = '#/p/' + id + '/pos')]);
    if (['save_cbe', 'tbe', 'pm_decision'].some((k) => D.actions.includes(k)) && tab !== 'rfq') defs.unshift(['rfq', 'Your work is in RFQ & evaluation →', true, () => (location.hash = '#/p/' + id + '/rfq')]);
    box.innerHTML = defs.length ? defs.map(([k, l, pr], i) => '<button class="btn' + (pr ? ' primary' : '') + (k === 'close' ? ' danger' : '') + '" data-i="' + i + '">' + esc(l) + '</button>').join('') : (D.actions.length ? '<span class="muted">Your work is in this tab, below.</span>' : '<span class="muted">None for ' + esc(me().name) + ' on this project now.</span>');
    box.querySelectorAll('[data-i]').forEach((b) => (b.onclick = defs[b.dataset.i][3]));

    const el = $('#tabbody');
    const li = (a) => '<ul>' + a.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    if (tab === 'items') {
      el.innerHTML = '<p class="small muted" style="margin-top:0">Awarded BOQ Rev ' + p.contract.boq_rev + ' with the estimated cost from the tender. Budget: to be decided with Project Control.</p><div class="tbl-wrap"><table><thead><tr><th>Item</th><th>Description</th><th>Discipline</th><th class="num">Qty</th><th>Unit</th><th class="num">Est. unit cost</th><th class="num">Est. total</th></tr></thead><tbody>' +
        p.items.map((l) => '<tr><td class="mono">' + esc(l.item_no) + '</td><td>' + esc(l.description) + '</td><td>' + esc(label('disciplines', l.discipline)) + '</td><td class="num">' + qtyFmt(l.qty) + '</td><td>' + esc(l.unit) + '</td><td class="num">' + money(l.est_unit_cost) + '</td><td class="num">' + money(l.est_total_cost) + '</td></tr>').join('') +
        '</tbody><tfoot><tr><td colspan="6">Items</td><td class="num">' + money(p.estimate_totals.items_cost) + '</td></tr>' + (p.design ? '<tr><td colspan="6">Engineering design (' + p.design.lines.length + ' line(s))</td><td class="num">' + money(p.design.total) + '</td></tr>' : '') + '<tr><td colspan="6">Estimated cost</td><td class="num">' + money(p.estimate_totals.cost, p.currency) + '</td></tr></tfoot></table></div>';
    } else if (tab === 'pos' && D.pos) {
      posTab(el, p, D, pact);
    } else if (tab === 'rfq' && D.rfq) {
      rfqTab(el, p, D, pact);
    } else if (tab === 'packages' && PK) {
      packagesTab(el, p, PK, D.actions.includes('save_packages'), pact);
    } else if (tab === 'documents') {
      el.innerHTML = '<h2>Project documents</h2>' + (D.documents.length ? '<div class="tbl-wrap"><table style="margin-top:8px"><thead><tr><th>Doc</th><th>Type</th><th>Name</th><th>For</th><th>Uploaded by</th><th>When</th></tr></thead><tbody>' +
        D.documents.map((d) => '<tr><td class="mono">' + d.id + '</td><td>' + esc({ vendor_offer: 'Vendor offer', tbe: 'TBE', po_sent: 'PO sent (vendor, PC, CPO)', po_vendor_answer: 'Vendor answer', po_client: 'PO sent to client', client_answer: 'Client answer', po_for_ack: 'PO sent for acknowledgement', po_ack: 'Vendor acknowledgement', rfv: 'Request for Variation', addendum: 'Signed addendum' }[d.type] || d.type) + '</td><td><a href="/api/projects/' + p.id + '/documents/' + d.id + '?as=' + S.user + '">' + esc(d.name) + '</a></td><td class="small">' + (d.package ? esc(pkgName(d.package)) + ' · Rev ' + d.rev + (d.vendor_id ? ' · ' + esc(company(d.vendor_id)) : '') : d.po_rev !== undefined ? (D.po ? esc(D.po.number) + ' ' : 'PO ') + 'Rev ' + String(d.po_rev).padStart(2, '0') + (d.ref_check === 'matched' ? ' · reference ✓' : d.ref_check === 'not_found' ? ' · reference not found' : '') : '<span class="muted">–</span>') + '</td><td>' + esc(userName(d.uploaded_by)) + '</td><td class="nowrap">' + esc(fmtTime(d.uploaded_at)) + '</td></tr>').join('') + '</tbody></table></div>' : '<p class="muted small">None yet (vendor offers and TBE files are added in RFQ & evaluation).</p>') +
        '<h2 style="margin-top:18px">From the tender (read-only)</h2><div class="tbl-wrap"><table style="margin-top:8px"><thead><tr><th>Doc</th><th>Type</th><th>Name</th></tr></thead><tbody>' +
        B.documents.map((d) => '<tr><td class="mono">' + d.id + '</td><td>' + esc(d.type) + '</td><td><a href="/api/tenders/' + p.tender_id + '/documents/' + d.id + '?as=' + S.user + '">' + esc(d.name) + '</a></td></tr>').join('') + '</tbody></table></div>';
    } else if (tab === 'history') {
      el.innerHTML = '<ul class="hist">' + D.history.map((e) => '<li><span class="t"><b>' + esc(DEPT_NAME[e.by] || userName(e.by)) + '</b>' + esc(fmtTime(e.at)) + '</span><span>' + esc(describeProject(e)) + histFile(e, '/api/projects/' + p.id) + '</span></li>').join('') + '</ul>';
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


  function describeProject(e) {
    return ({
        project_opened: 'Project opened from ' + e.tender_id + ' (contract ' + money(e.contract_value, e.currency) + ').',
        procurement_acknowledged: 'Procurement acknowledged the released packages' + (e.release_no ? ' (release ' + e.release_no + ')' : '') + '. RFQ & evaluation opened: one RFQ per package.',
        cbe_saved: 'CBE result saved: ' + pkgName(e.package) + ' Rev ' + e.rev + ' (draft).',
        offer_uploaded: 'Vendor offer uploaded for ' + pkgName(e.package) + ' Rev ' + e.rev + ': ' + company(e.vendor_id) + ' (' + e.name + ').',
        cbe_submitted: 'CBE result ' + pkgName(e.package) + ' Rev ' + e.rev + ' sent to Technical: ' + (e.vendors || []).map((x) => company(x)).join(', ') + ', cost ' + money(e.cost, e.currency) + ' (estimate ' + money(e.est_cost) + ').',
        tbe_accepted: 'Technical accepted ' + pkgName(e.package) + ' Rev ' + e.rev + ' (TBE)' + (e.comment ? ': ' + e.comment.replace(/\.$/, '') : '') + '. Sent to Project Manager.',
        tbe_rejected: 'Technical rejected ' + pkgName(e.package) + ' Rev ' + e.rev + ': ' + e.comment + '. Back to Procurement.',
        pm_approved: 'Project Manager approved ' + pkgName(e.package) + ' Rev ' + e.rev + (e.comment ? ': ' + e.comment.replace(/\.$/, '') : '') + '.',
        pm_returned: 'Project Manager returned ' + pkgName(e.package) + ' Rev ' + e.rev + ' to Procurement: ' + e.comment,
        rfq_completed: 'All ' + e.packages + ' package(s) approved: every package has its PO(s).',
        po_drafts_created: 'Draft PO(s) for ' + pkgName(e.package) + ' to Procurement: ' + (Array.isArray(e.pos) ? e.pos : []).map((x) => x.label + ' (' + nm(company(x.vendor_id)) + ')').join(', ') + '.',
        po_tech_requested: e.po + ': make / model changed (' + (Array.isArray(e.items) ? e.items : []).map((x) => 'item ' + x.item_no + ' → ' + x.model).join(', ') + '). Technical checks it before sending.',
        po_tech_checked: 'Technical on the make / model change of ' + e.po + ': ' + (e.result === 'accepted' ? 'acceptable' : 'not acceptable') + (e.comment ? ': ' + e.comment.replace(/\.$/, '') : '') + '.',
        po_sent: e.po + ' sent on ' + e.sent_date + ' to ' + nm(company(e.vendor_id)) + ', Project Control and the CPO' + (e.doc_id ? ' (' + e.doc_id + ')' : ' (no file)') + ', vendor answer expected by ' + e.expected_by + '.',
        po_vendor_answer: 'Vendor answer on ' + e.po + ' (' + e.date + (e.doc_id ? ', ' + e.doc_id : ', no file') + '): ' + (PO_ANS[e.result] || e.result) + (Array.isArray(e.deviations) ? ' [' + e.deviations.map(devName).join(', ') + ']' : '') + (e.reason_code ? ': ' + reasonLabel('vendor_reject', e.reason_code) : '') + (e.comment ? ': ' + e.comment.replace(/\.$/, '') : '') + '.',
        po_review: e.po + ' ' + e.result + ' by ' + PO_WHO[e.role] + (e.reason_code ? ': ' + reasonLabel('po_reject', e.reason_code) : '') + (e.comment ? ': ' + e.comment.replace(/\.$/, '') : '') + (e.next ? '. Next revision ' + e.next + ' for Procurement' : '') + '.',
        po_approved_all: e.po + ' approved by the vendor, Project Control and the CPO. The Project Manager decides on client approval.',
        po_new_rev: e.po + ' closed; ' + e.next + ' for Procurement (' + (PO_WHY[e.why] || e.why) + (e.reason_code ? ': ' + reasonLabel('po_reject', e.reason_code) : '') + (e.comment ? ': ' + e.comment.replace(/\.$/, '') : '') + '). It goes to all three again.',
        po_cancelled: e.po + ' cancelled: ' + (CANCEL_BY[e.by] || e.by) + (e.reason_code ? ' (' + reasonLabel(e.by === 'VENDOR' ? 'vendor_reject' : 'po_reject', e.reason_code) + ')' : '') + (e.comment ? ': ' + e.comment.replace(/\.$/, '') : '') + '. ' + pkgName(e.package) + ' back to RFQ' + (Array.isArray(e.pos) && e.pos.length > 1 ? '; also cancelled: ' + e.pos.filter((x) => x !== e.po).join(', ') : '') + '.',
        po_client_not_needed: e.po + ': client approval not needed: ' + reasonLabel('client_not_needed', e.reason_code) + (e.note ? ': ' + e.note.replace(/\.$/, '') : '') + '. To Procurement for the vendor\'s acknowledgement.',
        po_sent_to_client: e.po + ' sent to the client on ' + e.sent_date + (e.doc_id ? ' (' + e.doc_id + ')' : ' (no file)') + ', answer expected by ' + e.expected_by + '.',
        po_client_answer: 'Client answer on ' + e.po + ' (' + e.date + (e.doc_id ? ', ' + e.doc_id : ', no file') + '): ' + CLIENT_RESULT[e.result] + (e.reason_code ? ': ' + reasonLabel('po_reject', e.reason_code) : '') + (e.comment ? ': ' + e.comment.replace(/\.$/, '') : '') + '.',
        po_to_ack: e.po + ' approved and signed: Procurement sends it for the vendor\'s acknowledgement.',
        po_sent_for_ack: e.po + ' sent to ' + nm(company(e.vendor_id)) + ' for acknowledgement on ' + e.sent_date + (e.doc_id ? ' (' + e.doc_id + ')' : ' (no file)') + ', expected by ' + e.expected_by + '.',
        po_binding: e.po + ' acknowledged and signed by ' + nm(company(e.vendor_id)) + ' on ' + e.date + (e.doc_id ? ' (' + e.doc_id + ')' : ' (no file)') + ': binding, handed over to the Project Manager.',
        po_received: 'The Project Manager acknowledged receipt of ' + e.po + ' from Procurement' + (e.note ? ': ' + e.note : '') + '. From now on the PM deals with ' + nm(company(e.vendor_id)) + '.',
        pos_all_binding: 'Every PO is binding: ready for shipping (Stage 10).',
        rfv_logged: 'Request for Variation RFV-' + pad2(e.rfv) + ' on ' + e.po + ' (' + (e.changes || []).map(devName).join(', ') + '): ' + e.comment,
        rfv_refused: 'RFV-' + pad2(e.rfv) + ' on ' + e.po + ' refused: ' + reasonLabel('rfv_refuse', e.reason_code) + ': ' + e.comment,
        rfv_to_procurement: 'RFV-' + pad2(e.rfv) + ' on ' + e.po + ' sent to Procurement for an addendum' + (e.comment ? ': ' + e.comment.replace(/\.$/, '') : '') + '.',
        addendum_submitted: 'Addendum for RFV-' + pad2(e.rfv) + ' on ' + e.po + ' submitted' + (e.doc_id ? ' with the vendor\'s signed file (' + e.doc_id + ').' : ' (no file).'),
        addendum_returned: 'Addendum for RFV-' + pad2(e.rfv) + ' on ' + e.po + ' returned to Procurement: ' + e.comment,
        addendum_attached: e.addendum + ' attached (RFV-' + pad2(e.rfv) + '): ' + Object.entries(e.value_before || {}).map(([c2, n]) => money(n, c2)).join(' + ') + ' → ' + Object.entries(e.value_after || {}).map(([c2, n]) => money(n, c2)).join(' + ') + (e.comment ? '. ' + e.comment : '') + '.',
        packages_saved: Array.isArray(e.changes) && 'Packages updated: ' + e.changes.map((c) => 'item ' + c.item_no + ' ' + (c.from ? pkgName(c.from) : '(none)') + ' → ' + (c.to ? pkgName(c.to) : '(none)')).join('; ') + '.',
        packages_released: Array.isArray(e.packages) && 'Release ' + e.release_no + ': ' + e.packages.map((x) => pkgName(x.code) + (x.change === 'cancelled' ? ' cancelled' : ' Rev ' + x.rev + ' (' + x.change + ', ' + x.items + ' item(s))')).join('; ') + '. Procurement and Technical notified.',
        packages_reopened: 'Packaging reopened: ' + reasonLabel('package_reopen', e.reason_code) + ': ' + e.note + '. Procurement and Technical notified.',
      }[e.action] || (e.action === 'status_changed' ? (e.to === 'on_hold' ? 'On hold: ' + reasonLabel('project_hold', e.reason_code) + ': ' + e.note : e.to === 'closed' ? 'Closed: ' + reasonLabel('project_close', e.reason_code) + ': ' + e.note : 'Resumed after ' + e.hold_days + ' day(s): ' + e.note) : e.action));
  }

  // ---------- Stages 5–9: purchase orders, one per package and vendor (server/workflow/pos.js) ----------
  // Draft (Procurement) → vendor + Project Control + CPO in parallel → client (PM, optional) →
  // vendor acknowledgement (mandatory) → binding → Request for Variation → addendum (PM approves).
  const PO_ANS = { accepted: 'Accepted', comments: 'Comments: changes asked (new revision)', refused: 'Refused to supply (package back to RFQ)' };
  const DEVS = [['price', 'Price'], ['quantity', 'Quantity'], ['delivery', 'Delivery'], ['payment', 'Payment terms'], ['incoterm', 'Incoterm'], ['item', 'Item / model'], ['data', 'PO data'], ['other', 'Other']];
  const RFV_CH = DEVS.filter((x) => ['price', 'quantity', 'delivery', 'payment', 'incoterm'].includes(x[0]));
  const devName = (c) => (DEVS.find((x) => x[0] === c) || [c, c])[1];
  const PO_WHY = { approved: 'made when the PM approved the package', re_approved: 'package approved again in RFQ', vendor_comments: 'vendor comments', pc_rejected: 'rejected by Project Control', cpo_rejected: 'rejected by the CPO', client_rejected: 'rejected by the client', ack_edit: 'vendor asked for an edit before acknowledging' };
  const RFV_ST = { logged: 'Logged: PM decides', proc: 'Procurement drafts the addendum', pm_review: 'Addendum: PM approves', refused: 'Refused', attached: 'Addendum attached' };
  const CANCEL_BY = { VENDOR: 'the vendor refused it', PC: 'Project Control rejected it', CPO: 'the CPO rejected it', CLIENT: 'the client rejected it' };
  function pkgName(code) { return label('package_categories', code); }
  const poCur = (s) => s.revisions[s.revisions.length - 1];
  const openRfv = (s) => (s.rfv || []).find((v) => !['refused', 'attached'].includes(v.status));
  // Departments a PO waits on now.
  function poWaits(s) {
    if (s.status === 'cancelled') return [];
    const r = poCur(s);
    if (r.status === 'draft') return [r.tech_check && !r.tech_check.result ? 'TECH' : 'PROC'];
    if (r.status === 'review') return [!r.vendor && 'PROC', !r.pc && 'PC', !r.cpo && 'CPO'].filter(Boolean);
    if (['approved', 'client'].includes(r.status)) return ['PM'];
    if (['to_ack', 'ack'].includes(r.status)) return ['PROC'];
    const v = openRfv(s);
    return v ? [v.status === 'proc' ? 'PROC' : 'PM'] : [];
  }
  const routeTxt = (x) => x.label + (x.route === 'rfq' ? '  → package back to RFQ' : '  → new revision');

  function posTab(el, p, D, pact) {
    const all = D.pos;
    const d = me().department;
    if (!S.po || S.po.id !== p.id || !all.some((x) => x.number === S.po.number)) S.po = { id: p.id, number: (all.find((x) => poWaits(x).includes(d)) || all.find((x) => x.status !== 'cancelled') || all[0]).number, rev: null };
    const s = all.find((x) => x.number === S.po.number);
    const R = poCur(s);
    const v = (S.po.rev === null ? R : s.revisions.find((r) => r.rev === S.po.rev)) || R;
    const isCur = v === R && s.status !== 'cancelled';
    const prev = v.from_rev !== undefined ? s.revisions.find((r) => r.rev === v.from_rev) : null;
    const lab = (r) => s.number + '-R' + pad2(r.rev);
    const pdfUrl = (rev) => '/api/projects/' + p.id + '/po.pdf?number=' + encodeURIComponent(s.number) + '&rev=' + rev + '&as=' + S.user;
    const docUrl = (id) => '/api/projects/' + p.id + '/documents/' + id + '?as=' + S.user;
    const docA = (id) => (id ? '<a href="' + docUrl(id) + '">' + id + '</a>' : '<span class="muted">no file</span>');
    const tot = (t) => Object.entries(t.by_currency).map(([c2, n]) => money(n, c2)).join(' + ');
    const chip = (x) => '<span class="chip ' + ({ binding: 'c-teal', cancelled: 'c-rust-s', draft: 'c-ochre', review: 'c-blue', approved: 'c-navy2', client: 'c-blue', to_ack: 'c-ochre', ack: 'c-blue' }[x.status] || 'c-line') + '">' + esc((x.overdue ? 'Overdue · ' : '') + x.status_label) + '</span>';
    const who = (codes) => codes.map((c2) => (c2 === 'PROC' && poCur(s).status === 'review' ? 'Vendor (Procurement records)' : DEPT_NAME[c2])).join(', ');
    const c = D.summary.pos;
    const mineN = all.filter((x) => poWaits(x).includes(d)).length;

    const head = '<section class="rec reg"><div class="rec-top"><div style="flex:1 1 420px;min-width:0"><div class="meta">' + esc(p.id) + ' · Stages 05–09 · Purchase orders</div><h1>Purchase orders</h1><div class="lead">One PO per package and vendor: <span class="mono">PO-&lt;project&gt;-&lt;package&gt;-&lt;vendor&gt;-R&lt;rev&gt;</span>. Any change before the vendor acknowledges is a new revision; after it, only a Request for Variation (addendum).</div></div>' +
      '<div class="money2"><div><div class="l">Binding</div><div class="v acc">' + c.binding + '<small>/ ' + c.total + '</small></div></div><div><div class="l">Waiting on you</div><div class="v">' + mineN + '</div></div></div></div></section>';

    const list = '<section class="card reg"><div class="card-h"><h2>All POs <span class="n2">· ' + all.length + '</span></h2><span class="r">Click one to see it</span></div><div class="tbl-wrap"><table id="po-list"><thead><tr><th>PO</th><th>Package</th><th>Vendor</th><th class="num">Value</th><th>Waiting on</th><th>Status</th></tr></thead><tbody>' +
      all.map((x) => '<tr class="click' + (x === s ? ' sel' : '') + '" data-n="' + esc(x.number) + '"' + (x === s ? ' style="background:var(--pale2)"' : x.status === 'cancelled' ? ' style="opacity:.65"' : '') + '><td class="mono nowrap"><b>' + esc(x.label) + '</b>' + (x.addenda.length ? '<span class="sub">+ ' + x.addenda.length + ' addendum</span>' : '') + '</td><td>' + esc(x.package_name) + '</td><td>' + esc(nm(company(x.vendor_id))) + '</td><td class="num nowrap">' + tot(x.effective ? x.effective.totals : poCur(x).totals) + '</td><td class="small">' + esc(poWaits(x).map((c2) => DEPT_NAME[c2]).join(', ') || '–') + '</td><td>' + chip(x) + '</td></tr>').join('') + '</tbody></table></div></section>';

    // Flow of the selected PO (current revision).
    const FLOW = [['draft', 'Draft', 'Procurement'], ['review', 'Vendor · PC · CPO', 'in parallel'], ['client', 'Client', 'Project Manager'], ['ack', 'Acknowledgement', 'Procurement ↔ vendor'], ['binding', 'Handover', 'PM acknowledges receipt'], ['recv', 'With the PM', 'PM ↔ vendor: RFV → addendum']];
    const at = { draft: 0, review: 1, approved: 2, client: 2, to_ack: 3, ack: 3, binding: s.received ? 5 : 4 }[R.status];
    const cancelAt = s.status === 'cancelled' ? ({ VENDOR: 1, PC: 1, CPO: 1, CLIENT: 2 }[s.cancel.by] ?? 1) : -1;
    const flow = '<div class="steps" style="margin-top:0" id="po-flow">' + FLOW.map(([, l, w], i) => { const st = s.status === 'cancelled' ? (i < cancelAt ? 'done' : i === cancelAt ? 'rej' : '') : i < at || (R.status === 'binding' && s.received) ? 'done' : i === at ? 'on' : '';
      return '<div class="step ' + (st === 'rej' ? '' : st) + '"' + (st === 'rej' ? ' style="border-top-color:var(--rust);background:var(--rust-bg)"' : '') + '><span class="k">' + pad2(i + 1) + ' · ' + (st === 'done' ? 'Done' : st === 'on' ? 'Now' : st === 'rej' ? 'Cancelled' : 'To come') + '</span><b>' + l + '</b><span class="who">' + w + '</span></div>'; }).join('') + '</div>';
    const revChips = '<div class="row" id="po-revs" style="gap:6px;flex-wrap:wrap;margin:10px 0 0">' + s.revisions.map((r) => '<button class="btn sm' + (r === v ? ' primary' : '') + '" data-rev="' + r.rev + '">R' + pad2(r.rev) + ' · ' + esc(r.status_label.split(':')[0]) + '</button>').join('') + '</div>';
    const detailHead = '<section class="rec reg"><div class="rec-top"><div style="flex:1 1 420px;min-width:0"><div class="meta">' + esc(nm(company(s.vendor_id))) + ' · ' + esc(s.package_name) + ' · ' + chip(s) + '</div><h1 class="mono" style="font-size:26px" id="po-label">' + esc(lab(v)) + '</h1><div class="lead">' + (v === R ? '' : '<b>Older revision (read-only).</b> ') + 'Made ' + esc(fmtTime(v.created_at)) + ': ' + esc(PO_WHY[v.why] || v.why) + (prev ? ' (from R' + pad2(prev.rev) + ')' : '') + ' · CBE Rev ' + v.cbe_rev + ' · <a target="_blank" id="po-pdf" href="' + pdfUrl(v.rev) + '">PDF</a></div></div>' +
      '<div class="money2"><div><div class="l">PO value</div><div class="v acc" style="font-size:24px">' + tot(v.totals) + '</div></div>' + (s.effective && s.addenda.length && v === R ? '<div><div class="l">With addenda</div><div class="v" style="font-size:24px">' + tot(s.effective.totals) + '</div></div>' : '') + '</div></div>' + flow + revChips + '</section>';

    const canEdit = isCur && v.status === 'draft' && D.actions.includes('save_po_draft');
    // Unchanged / changed against the revision it came from.
    const was = (now, old) => (prev && String(now ?? '') !== String(old ?? '') ? ' <s class="muted">' + esc(old ?? '–') + '</s>' : '');
    const pl = (lid) => prev && prev.lines.find((x) => x.line_id === lid);
    const lines = '<section class="card reg"><div class="card-h"><h2>Items</h2><span class="r">' + (canEdit ? 'You can change unit prices and the make / model' : 'From the approved CBE result') + '</span></div><div class="tbl-wrap"><table id="po-lines"><thead><tr><th>Item</th><th>Description · make / model</th><th class="num">Qty</th><th class="num">Unit price</th><th>Cur.</th><th class="num">Total</th></tr></thead><tbody>' +
      v.lines.map((l) => { const o = pl(l.line_id) || {};
        return '<tr><td class="mono">' + esc(l.item_no) + '</td><td>' + esc(l.description) + (l.offered && l.offered.as === 'alternative' ? '<div class="small" style="color:var(--ochre-d)">Alternative: ' + esc(l.offered.description) + '</div>' : '') +
          '<div class="small">' + (canEdit ? 'Make / model <input data-md="' + l.line_id + '" style="width:220px" value="' + esc(l.model || '') + '">' : (l.model ? 'Make / model: <b>' + esc(l.model) + '</b>' : '') + was(l.model || '', o.model || '')) + '</div></td>' +
          '<td class="num nowrap">' + qtyFmt(l.qty) + ' ' + esc(l.unit) + '</td><td class="num">' + (canEdit ? '<input data-up="' + l.line_id + '" type="number" min="0" step="0.01" style="width:110px;text-align:right" value="' + l.unit_price + '">' : money(l.unit_price) + was(money(l.unit_price), o.unit_price !== undefined ? money(o.unit_price) : undefined)) + '</td><td>' + esc(l.currency) + '</td><td class="num">' + money(l.total) + '</td></tr>'; }).join('') +
      '</tbody><tfoot><tr><td colspan="5">PO value</td><td class="num">' + tot(v.totals) + '</td></tr></tfoot></table></div>' +
      (v.tech_check ? '<div class="alert ' + (v.tech_check.result === 'accepted' ? 'awarded' : v.tech_check.result ? 'hold' : 'reminder') + '" id="po-tech" style="margin:12px">' + '<b>Item / model change · Technical: ' + (v.tech_check.result === 'accepted' ? 'acceptable' : v.tech_check.result ? 'not acceptable' : 'waiting') + '</b>' + v.tech_check.items.map((x) => '<div>Item ' + esc(x.item_no) + ': ' + esc(x.was || '(as approved)') + ' → <b>' + esc(x.model || '(as approved)') + '</b></div>').join('') + (v.tech_check.comment ? '<div class="muted">“' + esc(v.tech_check.comment) + '”</div>' : '') + '</div>' : '') + '</section>';

    const T = v.terms; const PT = prev ? prev.terms : {};
    const dl = T.delivery || {};
    const terms = '<section class="card reg"><div class="card-h"><h2>Terms</h2><span class="r">' + esc(T.offer_ref || '') + ' · ' + esc(T.offer_date || '') + '</span></div><div class="card-b"><dl class="stack" id="po-terms">' + (canEdit
      ? '<div><dt>Delivery</dt><dd><input name="dqty" type="number" min="1" max="104" step="1" style="width:62px" value="' + esc(dl.from === 'ex_stock' ? '' : dl.qty ?? '') + '"> <select name="dunit" style="width:92px">' + M().terms.delivery_units.map((x) => '<option value="' + x.code + '"' + (x.code === (dl.unit || 'weeks') ? ' selected' : '') + '>' + x.label + '</option>').join('') + '</select> <select name="dfrom" style="width:170px">' + M().terms.delivery_from.map((x) => '<option value="' + x.code + '"' + (x.code === dl.from ? ' selected' : '') + '>' + esc(x.label) + '</option>').join('') + '</select></dd></div>' +
        '<div><dt>Payment</dt><dd>' + esc(paymentText(T.payment_terms) || '–') + ' <button type="button" class="btn sm" id="po-pay">Change</button></dd></div>' +
        '<div><dt>Incoterm</dt><dd><select name="incoterm">' + M().incoterms.map((x) => '<option value="' + x.code + '"' + (x.code === T.incoterm ? ' selected' : '') + '>' + x.code + ' – ' + esc(x.label) + '</option>').join('') + '</select></dd></div>' +
        '<div><dt>Origin</dt><dd><select name="origin">' + M().terms.countries.map((x) => '<option' + (x === T.origin ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select></dd></div>' +
        '<div><dt>Valid until</dt><dd><input type="date" name="validity" value="' + esc(T.validity || '') + '"></dd></div>'
      : [['Delivery', deliveryText(T.delivery), deliveryText(PT.delivery)], ['Payment', paymentText(T.payment_terms), paymentText(PT.payment_terms)], ['Incoterm', T.incoterm, PT.incoterm], ['Origin', T.origin, PT.origin], ['Valid until', T.validity, PT.validity]]
        .map(([k, a, b]) => '<div' + (prev && String(a || '') !== String(b || '') ? ' class="chg"' : '') + '><dt>' + k + '</dt><dd>' + esc(a || '–') + (prev ? was(a || '', b || '') : '') + '</dd></div>').join('')) + '</dl></div></section>';

    const F = v.fields; const PF = prev ? prev.fields : {};
    const fsel = (name, list, val) => '<select data-f="' + name + '"><option value="">– select –</option>' + M()[list].map((x) => '<option value="' + x.code + '"' + (x.code === val ? ' selected' : '') + '>' + esc(x.label) + '</option>').join('') + '</select>';
    const FROWS = [['type', 'PO type', 'po_types'], ['site', 'Delivery site', 'delivery_sites'], ['care_of', 'Care of', 'care_of'], ['client_contract_no', 'Client contract / order no.', null], ['vat', 'VAT', 'vat']];
    const fv = (k, list, val) => (list ? (val ? label(list, val) : '–') : val || '–');
    const fields = '<section class="card reg"><div class="card-h"><h2>PO data</h2>' + (canEdit ? '<span class="r">You complete these</span>' : '') + '</div><div class="card-b" id="po-fields">' + (canEdit
      ? '<div style="display:flex;flex-direction:column;gap:12px">' + FROWS.map(([k, l, list]) => '<label class="field"><span>' + l + '</span>' + (list ? fsel(k, list, F[k]) : '<input data-f="' + k + '" maxlength="60" placeholder="the client\'s own reference, e.g. NWA-C-2026-045" value="' + esc(F[k] || '') + '">') + '</label>').join('') + '</div>'
      : '<dl class="stack">' + FROWS.map(([k, l, list]) => '<div' + (prev && F[k] !== PF[k] ? ' class="chg"' : '') + '><dt>' + l + '</dt><dd>' + esc(fv(k, list, F[k])) + (prev && F[k] !== PF[k] ? ' <s class="muted">' + esc(fv(k, list, PF[k])) + '</s>' : '') + '</dd></div>').join('') + '</dl>') + '</div></section>';

    // Approvals of the revision sent: three answers, in parallel.
    const dec = (o, waiting, list = 'po_reject') => (o ? '<b style="color:' + (['approved', 'accepted'].includes(o.result) ? 'var(--ok)' : 'var(--warn)') + '">' + esc(o.result === 'comments' ? 'Comments' : o.result) + '</b> ' + esc(o.date || fmtTime(o.at)) + (o.doc_id !== undefined ? ' · ' + docA(o.doc_id) : '') + (o.deviations ? '<div>' + o.deviations.map((x) => '<span class="chip c-ochre">' + esc(devName(x)) + '</span>').join(' ') + '</div>' : '') + (o.reason_code ? '<div><b>' + esc(reasonLabel(list, o.reason_code)) + '</b></div>' : '') + (o.comment ? '<div class="muted">“' + esc(o.comment) + '”</div>' : '') : '<span class="muted">' + waiting + '</span>');
    const late = v.status === 'review' && !v.vendor && v.sent.expected_by < today();
    const approvals = v.sent ? '<section class="card reg"><div class="card-h"><h2>Approvals of R' + pad2(v.rev) + '</h2><span class="r">All three must approve the same revision</span></div><div class="vcards" id="po-approvals" style="border:0">' +
      '<div><h4>Vendor</h4>' + dec(v.vendor, 'waiting · answer by ' + esc(v.sent.expected_by) + (late ? ' <span class="badge a-overdue">Overdue</span>' : ''), 'vendor_reject') + '</div>' +
      '<div><h4>Project Control</h4>' + dec(v.pc, 'waiting') + '</div><div><h4>CPO</h4>' + dec(v.cpo, 'waiting') + '</div></div></section>' : '';

    const rows = [];
    if (v.sent) rows.push(['Sent', esc(v.sent.date) + ' · ' + docA(v.sent.doc_id) + (v.sent.ref_check === 'matched' ? ' <span class="badge s-awarded">✓ reference</span>' : ' <span class="badge a-overdue">reference not found</span>') + '<div class="muted">to the vendor, Project Control and the CPO' + (v.sent.note ? ' · ' + esc(v.sent.note) : '') + '</div>']);
    if (v.client) { const k = v.client; const a = k.answer;
      rows.push(['Client', !k.needed ? 'Not needed: ' + esc(reasonLabel('client_not_needed', k.reason_code)) + (k.note ? '<div class="muted">' + esc(k.note) + '</div>' : '')
        : 'Sent ' + esc(k.sent_date) + ' · ' + docA(k.doc_id) + '<div class="muted">answer expected by ' + esc(k.expected_by) + (!a && k.expected_by < today() ? ' <span class="badge a-overdue">Overdue</span>' : '') + '</div>' + (a ? '<div><b style="color:' + (a.result === 'rejected' ? 'var(--warn)' : 'var(--ok)') + '">' + esc(CLIENT_RESULT[a.result]) + '</b> ' + esc(a.date) + ' · ' + docA(a.doc_id) + (a.reason_code ? ' · <b>' + esc(reasonLabel('po_reject', a.reason_code)) + '</b>' : '') + (a.comment ? '<div class="muted">“' + esc(a.comment) + '”</div>' : '') + '</div>' : '')]); }
    if (v.sent && v.signatures) rows.push(['Signatures (demo)', '<div id="po-sigs">' + v.signatures.map((g) => '<div>' + (g.date ? '<b style="color:var(--ok)">✓ Signed</b> ' + esc(g.date) : '<span class="muted">Not signed yet</span>') + ' · <b>' + esc(g.side) + '</b> <span class="muted">' + esc(g.signer) + '</span></div>').join('') + '</div>']);
    if (v.ack_sent) rows.push(['Sent for acknowledgement', esc(v.ack_sent.date) + ' · ' + docA(v.ack_sent.doc_id) + '<div class="muted">expected by ' + esc(v.ack_sent.expected_by) + (v.status === 'ack' && v.ack_sent.expected_by < today() ? ' <span class="badge a-overdue">Overdue</span>' : '') + '</div>']);
    if (v.ack) rows.push(['Vendor acknowledgement', '<b style="color:' + (v.ack.result === 'acknowledged' ? 'var(--ok)' : 'var(--warn)') + '">' + (v.ack.result === 'acknowledged' ? 'Acknowledged: binding' : 'Edit asked: new revision') + '</b> ' + esc(v.ack.date) + ' · ' + docA(v.ack.doc_id) + (v.ack.comment ? '<div class="muted">“' + esc(v.ack.comment) + '”</div>' : '')]);
    if (v === R && s.received) rows.push(['Received by the PM', esc(fmtTime(s.received.at)) + (s.received.note ? '<div class="muted">' + esc(s.received.note) + '</div>' : '')]);
    if (v.closed_at) rows.push(['Closed', esc(v.status_label) + ' · ' + esc(fmtTime(v.closed_at))]);
    if (s.cancel && v === R) rows.push(['Cancelled', esc(fmtTime(s.cancel.at)) + ': ' + esc(s.cancel.why === 'package_back_to_rfq' ? 'its package went back to RFQ with ' + s.cancel.by_po : CANCEL_BY[s.cancel.by] || s.cancel.by) + (s.cancel.reason_code ? ' (' + esc(reasonLabel(s.cancel.by === 'VENDOR' ? 'vendor_reject' : 'po_reject', s.cancel.reason_code)) + ')' : '') + (s.cancel.comment ? '<div class="muted">“' + esc(s.cancel.comment) + '”</div>' : '') + '<div class="muted">' + esc(s.package_name) + ' back to RFQ (Procurement → Technical → PM). Approved again, this vendor\'s PO continues with its next revision.</div>']);
    const record = '<section class="card reg"><div class="card-h"><h2>Record</h2></div><div class="card-b"><dl class="stack" id="po-record">' + (rows.length ? rows.map(([k, h]) => '<div><dt>' + k + '</dt><dd>' + h + '</dd></div>').join('') : '<div><dt>Not sent yet</dt><dd class="muted">Draft with Procurement</dd></div>') + '</dl></div></section>';

    // Variations: after the acknowledgement only.
    const rv = openRfv(s);
    const canAdd = isCur && rv && rv.status === 'proc' && D.actions.includes('save_addendum');
    const E = s.effective;
    const chTxt0 = (ch) => Object.entries(ch.lines || {}).map(([lid, x]) => { const l = R.lines.find((y) => y.line_id === lid) || {}; return 'Item ' + l.item_no + ': ' + (x.unit_price !== undefined ? 'unit price ' + money(x.unit_price) : '') + (x.unit_price !== undefined && x.qty !== undefined ? ', ' : '') + (x.qty !== undefined ? 'qty ' + qtyFmt(x.qty) : ''); })
      .concat(Object.entries(ch.terms || {}).map(([k, x]) => ({ delivery: 'Delivery ' + deliveryText(x), payment_terms: 'Payment ' + paymentText(x), incoterm: 'Incoterm ' + x }[k]))).join('; ') || 'No value change (see the signed addendum)';
    const chTxt = chTxt0;
    let addForm = '';
    if (canAdd) {
      const DR = rv.draft;
      addForm = '<div id="add-form" style="margin-top:10px"><h3>Addendum draft · RFV-' + pad2(rv.no) + '</h3>' + (rv.returns.length ? '<div class="alert reminder"><b>Returned by the PM:</b> “' + esc(rv.returns[rv.returns.length - 1].comment) + '”</div>' : '') +
        '<div class="tbl-wrap"><table><thead><tr><th>Item</th><th class="num">Now</th>' + (rv.changes.includes('price') ? '<th class="num">New unit price</th>' : '') + (rv.changes.includes('quantity') ? '<th class="num">New qty</th>' : '') + '</tr></thead><tbody>' +
        E.lines.map((l) => { const x = DR.lines[l.line_id] || {}; return '<tr><td class="mono">' + esc(l.item_no) + ' <span class="small">' + esc(l.description) + '</span></td><td class="num nowrap">' + qtyFmt(l.qty) + ' × ' + money(l.unit_price, l.currency) + '</td>' + (rv.changes.includes('price') ? '<td class="num"><input data-ap="' + l.line_id + '" type="number" min="0" step="0.01" style="width:110px;text-align:right" value="' + (x.unit_price ?? '') + '" placeholder="' + l.unit_price + '"></td>' : '') + (rv.changes.includes('quantity') ? '<td class="num"><input data-aq="' + l.line_id + '" type="number" min="0" step="any" style="width:90px;text-align:right" value="' + (x.qty ?? '') + '" placeholder="' + l.qty + '"></td>' : '') + '</tr>'; }).join('') + '</tbody></table></div>' +
        (rv.changes.includes('incoterm') ? '<label class="field"><span>New incoterm (now ' + esc(E.terms.incoterm) + ')</span><select name="aincoterm"><option value="">– no change –</option>' + M().incoterms.map((x) => '<option value="' + x.code + '"' + (x.code === (DR.terms.incoterm) ? ' selected' : '') + '>' + x.code + ' – ' + esc(x.label) + '</option>').join('') + '</select></label>' : '') +
        (rv.changes.includes('delivery') ? '<label class="field"><span>New delivery (now ' + esc(deliveryText(E.terms.delivery)) + ')</span><span><input name="adqty" type="number" min="1" max="104" step="1" style="width:62px" value="' + esc((DR.terms.delivery || {}).qty ?? '') + '"> <select name="adunit" style="width:92px">' + M().terms.delivery_units.map((x) => '<option value="' + x.code + '"' + (x.code === ((DR.terms.delivery || {}).unit || 'weeks') ? ' selected' : '') + '>' + x.label + '</option>').join('') + '</select> <select name="adfrom" style="width:170px"><option value="">– no change –</option>' + M().terms.delivery_from.map((x) => '<option value="' + x.code + '"' + (x.code === (DR.terms.delivery || {}).from ? ' selected' : '') + '>' + esc(x.label) + '</option>').join('') + '</select></span></label>' : '') +
        (rv.changes.includes('payment') ? '<div class="field"><span>New payment terms (now ' + esc(paymentText(E.terms.payment_terms)) + ')</span><span>' + esc(DR.terms.payment_terms ? paymentText(DR.terms.payment_terms) : 'no change yet') + ' <button type="button" class="btn sm" id="add-pay">Set</button></span></div>' : '') +
        '<label class="field"><span>Note</span><input name="anote" value="' + esc(DR.note || '') + '"></label></div>';
    }
    const variations = R.status === 'binding' ? '<section class="card reg"><div class="card-h"><h2>Variations <span class="n2">· ' + (s.rfv || []).length + '</span></h2><span class="r">Request for Variation → addendum (PM approves)</span></div><div class="card-b" id="po-rfv">' +
      ((s.rfv || []).length ? '<div class="tbl-wrap"><table><thead><tr><th>RFV</th><th>Asked</th><th>Vendor request</th><th>Status</th><th>Addendum</th></tr></thead><tbody>' + s.rfv.map((x) => '<tr><td class="mono">RFV-' + pad2(x.no) + '</td><td class="small nowrap">' + esc(x.date) + '<br>' + docA(x.doc_id) + '</td><td class="small">' + x.changes.map((k) => '<span class="chip c-ochre">' + esc(devName(k)) + '</span>').join(' ') + '<div>' + esc(x.comment) + '</div>' + (x.decision && x.decision.result === 'refused' ? '<div style="color:var(--warn)">Refused: ' + esc(reasonLabel('rfv_refuse', x.decision.reason_code)) + ': ' + esc(x.decision.comment) + '</div>' : '') + '</td><td class="small">' + esc(RFV_ST[x.status]) + '</td><td class="small">' + (x.status === 'attached' ? '<b class="mono">' + esc(x.addendum) + '</b><div>' + esc(chTxt(s.addenda.find((a) => a.rfv === x.no).changes)) + '</div>' : x.draft && (x.status === 'pm_review' || x.status === 'proc') ? esc(chTxt(x.draft)) + (x.submitted && x.status === 'pm_review' ? '<div>signed: ' + docA(x.submitted.doc_id) + '</div>' : '') : '–') + '</td></tr>').join('') + '</tbody></table></div>' : '<p class="muted" style="margin:0">None. The vendor asks the Project Manager; the PM logs it here.</p>') +
      (s.addenda.length ? '<p class="small" style="margin:10px 0 0">Binding value ' + tot(R.totals) + ' → with ' + s.addenda.length + ' addendum ' + '<b>' + tot(E.totals) + '</b></p>' : '') + addForm + '</div></section>' : '';

    // Your action
    const A = (k) => isCur && D.actions.includes(k);
    const btns = []; let msg = '';
    if (v.status === 'draft' && A('save_po_draft')) { btns.push('<button class="btn primary block" id="po-send">Send to vendor, Project Control and CPO →</button>', '<button class="btn block" id="po-save">Save</button>'); msg = 'Complete the PO data, adjust unit prices or terms if needed, download the PDF and send it. The vendor, Project Control and the CPO answer in parallel.'; }
    if (v.status === 'draft' && A('po_tech_check') && v.tech_check && !v.tech_check.result) { btns.push('<button class="btn primary block" id="po-tok">Technically acceptable →</button>', '<button class="btn block" id="po-tno">Not acceptable</button>'); msg = 'Procurement changed the make / model of an item. Say if it is technically acceptable before the revision is sent.'; }
    if (v.status === 'review' && !v.vendor && A('po_vendor_answer')) { btns.push('<button class="btn primary block" id="po-van">Record the vendor\'s answer</button>'); msg = 'Accepted (file required), comments (new revision for all three), or refused (package back to RFQ).'; }
    if (v.status === 'review' && ((d === 'PC' && !v.pc) || (d === 'CPO' && !v.cpo)) && A('po_review')) { btns.push('<button class="btn primary block" id="po-ok">Approve</button>', '<button class="btn block" id="po-no">Reject</button>'); msg = 'Review the PDF. Reject with a reason: vendor / technical sends the package back to RFQ; anything else makes a new revision for Procurement.'; }
    if (v.status === 'approved' && A('po_send_to_client')) { btns.push('<button class="btn primary block" id="cl-send">Send to the client →</button>', '<button class="btn block" id="cl-skip">Client approval not needed</button>'); msg = 'Approved by the vendor, Project Control and the CPO. Decide on client approval for this PO.'; }
    if (v.status === 'client' && A('po_client_answer')) { btns.push('<button class="btn primary block" id="cl-answer">Record the client\'s answer</button>'); msg = 'Approved: to Procurement for the vendor\'s acknowledgement. Rejected: your request to Procurement, routed by the reason.'; }
    if (['to_ack', 'ack'].includes(v.status) && A('po_ack')) { btns.push('<button class="btn primary block" id="ack-rec">Record the vendor\'s acknowledgement</button>'); msg = 'Approved and signed by every side. Save the vendor\'s answer: acknowledged → the PO is signed and binding (file optional); an edit asked → new revision, full round again.'; }
    if (v.status === 'binding' && !s.received && A('po_receive')) { btns.push('<button class="btn primary block" id="po-recv">Acknowledge receipt from Procurement →</button>'); msg = 'Acknowledged by the vendor: binding. Procurement hands it over to you; from now on you deal with the vendor (Requests for Variation).'; }
    if (v.status === 'binding' && s.received && !rv && A('log_rfv')) { btns.push('<button class="btn block" id="rfv-log">Log a Request for Variation</button>'); msg = 'Binding. A change asked by the vendor is a Request for Variation: price, quantity, delivery, payment or incoterm (not the item).'; }
    if (rv && rv.status === 'logged' && A('rfv_decision')) { btns.push('<button class="btn primary block" id="rfv-go">Send to Procurement for an addendum →</button>', '<button class="btn block" id="rfv-no">Refuse the request</button>'); msg = 'RFV-' + pad2(rv.no) + ': ' + rv.comment; }
    if (canAdd) { btns.push('<button class="btn primary block" id="add-submit">Submit with the signed addendum →</button>', '<button class="btn block" id="add-save">Save the draft</button>'); msg = 'Draft the addendum below (only what the request names), get it signed by the vendor, then submit it with the signed file.'; }
    if (rv && rv.status === 'pm_review' && A('addendum_decision')) { btns.push('<button class="btn primary block" id="add-ok">Approve the addendum</button>', '<button class="btn block" id="add-ret">Return to Procurement</button>'); msg = 'Addendum for RFV-' + pad2(rv.no) + ': ' + chTxt(rv.draft) + '. Approved: attached to the PO as ' + lab(R) + '-A' + pad2(s.addenda.length + 1) + '.'; }
    const waits = poWaits(s);
    const actionBox = btns.length ? '<section class="actionbox"><span class="ah">Your action · ' + esc(me().name) + '</span><p>' + esc(msg) + '</p>' + btns.join('') + '</section>'
      : '<section class="actionbox"><span class="ah">Status</span><p>' + esc(s.status_label) + (waits.length ? ' · waiting on <b>' + esc(who(waits)) + '</b>' : '') + '.</p></section>';

    el.innerHTML = '<div style="display:flex;flex-direction:column;gap:20px">' + head + list + detailHead + '<div class="cols"><div>' + approvals + lines + terms + variations + '</div><div>' + actionBox + fields + record + '</div></div></div>';
    el.querySelectorAll('#po-list tr[data-n]').forEach((tr) => (tr.onclick = () => { S.po = { id: p.id, number: tr.dataset.n, rev: null }; reload(); }));
    el.querySelectorAll('#po-revs [data-rev]').forEach((b) => (b.onclick = () => { S.po.rev = Number(b.dataset.rev) === R.rev ? null : Number(b.dataset.rev); reload(); }));
    const N = { number: s.number };
    const on = (id, fn) => { const b = $('#' + id, el); if (b) b.onclick = fn; };
    const post = (action, data, file) => api('POST', '/api/projects/' + p.id + '/actions/' + action, { ...N, ...data }, file);
    const pdfStep = (what) => '1. <a target="_blank" href="' + pdfUrl(v.rev) + '"><b>Download the PDF of ' + esc(lab(v)) + '</b></a>, sign / stamp it and send it ' + what + ' outside the demo.<br>2. Upload the file you sent (optional). If you upload it, its printed reference must be <b>' + esc(lab(v)) + '</b>: another PO or revision is refused.';

    // Draft (Procurement)
    const collect = () => {
      const lines2 = {};
      el.querySelectorAll('[data-up]').forEach((x) => { lines2[x.dataset.up] = { ...(lines2[x.dataset.up] || {}), unit_price: x.value }; });
      el.querySelectorAll('[data-md]').forEach((x) => { lines2[x.dataset.md] = { ...(lines2[x.dataset.md] || {}), model: x.value }; });
      const f2 = {}; el.querySelectorAll('[data-f]').forEach((x) => { f2[x.dataset.f] = x.value; });
      const q = (n) => el.querySelector('[name="' + n + '"]');
      const from = q('dfrom').value;
      const terms2 = { delivery: from === 'ex_stock' ? { from } : { qty: Number(q('dqty').value), unit: q('dunit').value, from }, incoterm: q('incoterm').value, origin: q('origin').value };
      if (q('validity').value) terms2.validity = q('validity').value;
      return { fields: f2, lines: lines2, terms: terms2 };
    };
    on('po-save', () => run(pact('save_po_draft', { ...N, ...collect() }), 'Saved.'));
    on('po-pay', () => dlgPayment(nm(company(s.vendor_id)), T.payment_terms, async (pt) => { await pact('save_po_draft', { ...N, ...collect(), terms: { ...collect().terms, payment_terms: pt } }); reload(); }));
    on('po-send', async () => {
      try { await pact('save_po_draft', { ...N, ...collect() }); } catch (e) { return toast(e.message, true); }
      openForm({ title: 'Send ' + lab(v), submitLabel: 'Record as sent', intro: pdfStep('to ' + esc(nm(company(s.vendor_id))) + ' (Project Control and the CPO review it in the demo at the same time)'),
        fields: [{ name: 'file', label: 'PO PDF sent · optional', type: 'file', accept: 'application/pdf,.pdf' }, { name: 'sent_date', label: 'Sent on', type: 'date', required: true, value: today() }, { name: 'expected_by', label: 'Vendor answer expected by', type: 'date', required: true }, { name: 'note', label: 'Note (how it was sent)', type: 'textarea' }],
        onSubmit: async (x) => { const { file, ...data } = x; await post('send_po', data, file); reload(); return lab(v) + ' sent to the vendor, Project Control and the CPO.'; } });
    });
    const tech = (result, req) => () => dlgSimple(result === 'accepted' ? 'Item / model acceptable' : 'Item / model not acceptable', v.tech_check.items.map((x) => 'Item ' + esc(x.item_no) + ': ' + esc(x.was || '(as approved)') + ' → <b>' + esc(x.model) + '</b>').join('<br>'), [{ name: 'comment', label: 'Comment' + (req ? '' : ' (optional)'), type: 'textarea', required: req }], (x) => pact('po_tech_check', { ...N, result, comment: x.comment }), 'Saved.');
    on('po-tok', tech('accepted', false));
    on('po-tno', tech('not_accepted', true));
    // Approvals
    on('po-van', () => openForm({ title: 'Vendor answer on ' + lab(v), submitLabel: 'Record answer', intro: 'Sent on <b>' + esc(v.sent.date) + '</b>, answer expected by <b>' + esc(v.sent.expected_by) + '</b>.<br>• <b>Accepted</b>: counts as the vendor\'s approval.<br>• <b>Comments</b>: tick what the vendor wants changed; a new revision goes to all three again (item / model change: Technical first).<br>• <b>Refused</b>: the PO is cancelled and ' + esc(s.package_name) + ' goes back to RFQ.',
      fields: [{ name: 'result', label: 'Vendor\'s answer', type: 'select', required: true, options: Object.entries(PO_ANS) }, { name: 'date', label: 'Answer date', type: 'date', required: true, value: today() }, { name: 'file', label: 'Vendor\'s answer (letter, e-mail, signed draft) · optional', type: 'file' },
        { name: 'deviations', label: 'Changes asked (comments only)', type: 'checks', options: DEVS }, { name: 'reason_code', label: 'Reason (refused only)', type: 'select', options: M().reasons.vendor_reject.map((r) => [r.code, r.label]) }, { name: 'comment', label: 'Comment (required for comments and refusal)', type: 'textarea' }],
      onSubmit: async (x) => { const { file, ...data } = x; await post('po_vendor_answer', data, file); reload(); return 'Vendor answer recorded.'; } }));
    on('po-ok', () => dlgSimple('Approve ' + lab(v), 'Review <a target="_blank" href="' + pdfUrl(v.rev) + '">the PDF of ' + esc(lab(v)) + '</a>. The revision is approved once the vendor, Project Control and the CPO all approve it.', [{ name: 'comment', label: 'Note (optional)', type: 'textarea' }], (x) => pact('po_review', { ...N, result: 'approved', comment: x.comment }), 'Approved.', 'Approve'));
    on('po-no', () => openForm({ title: 'Reject ' + lab(v), submitLabel: 'Reject', intro: 'Vendor or technical reasons send <b>' + esc(s.package_name) + '</b> back to RFQ (this PO is cancelled). Any other reason makes the next revision for Procurement, which goes to all three again.',
      fields: [{ name: 'reason_code', label: 'Reason', type: 'select', required: true, options: M().reasons.po_reject.filter((r) => !r.client_only).map((r) => [r.code, routeTxt(r)]) }, { name: 'comment', label: 'What must change', type: 'textarea', required: true }],
      onSubmit: async (x) => { await pact('po_review', { ...N, result: 'rejected', ...x }); reload(); return 'Rejected.'; } }));
    // Client (PM)
    on('cl-skip', () => dlgSimple('Client approval not needed for ' + lab(v), 'The PO goes to Procurement to send for the vendor\'s acknowledgement.', [{ name: 'reason_code', label: 'Reason', type: 'select', required: true, options: M().reasons.client_not_needed.map((r) => [r.code, r.label]) }, { name: 'note', label: 'Note', type: 'textarea' }], (x) => pact('po_client_not_needed', { ...N, ...x }), 'Recorded: client approval not needed.'));
    on('cl-send', () => openForm({ title: 'Send ' + lab(v) + ' to the client', submitLabel: 'Record as sent', intro: pdfStep('to the client / consultant'),
      fields: [{ name: 'file', label: 'PO PDF sent · optional', type: 'file', accept: 'application/pdf,.pdf' }, { name: 'sent_date', label: 'Sent on', type: 'date', required: true, value: today() }, { name: 'expected_by', label: 'Answer expected by', type: 'date', required: true }, { name: 'note', label: 'Note', type: 'textarea' }],
      onSubmit: async (x) => { const { file, ...data } = x; await post('po_send_to_client', data, file); reload(); return 'Sent to the client.'; } }));
    on('cl-answer', () => openForm({ title: 'Client answer on ' + lab(v), submitLabel: 'Record answer', intro: 'Sent on <b>' + esc(v.client.sent_date) + '</b>, expected by <b>' + esc(v.client.expected_by) + '</b>. Rejected: your request goes to Procurement by reason: vendor / technical → package back to RFQ; price, terms or PO data → new revision, full round again (vendor, Project Control, CPO, then the client).',
      fields: [{ name: 'result', label: 'Client\'s answer', type: 'select', required: true, options: Object.entries(CLIENT_RESULT) }, { name: 'date', label: 'Answer date', type: 'date', required: true, value: today() }, { name: 'file', label: 'Client\'s answer · optional', type: 'file' },
        { name: 'reason_code', label: 'Reason (rejected only)', type: 'select', options: M().reasons.po_reject.map((r) => [r.code, routeTxt(r)]) }, { name: 'comment', label: 'Comment (required unless approved)', type: 'textarea' }],
      onSubmit: async (x) => { const { file, ...data } = x; await post('po_client_answer', data, file); reload(); return 'Client answer recorded.'; } }));
    // Acknowledgement (Procurement)
    on('ack-send', () => openForm({ title: 'Send ' + lab(v) + ' for acknowledgement', submitLabel: 'Record as sent', intro: 'Signed by the vendor, Project Control and the CPO' + (v.client && v.client.needed ? ' and the client' : '') + ' (see Signatures). Send it to the vendor to sign and stamp as the acknowledgement.<br>' + pdfStep('to ' + esc(nm(company(s.vendor_id))) + ' for the acknowledgement'),
      fields: [{ name: 'file', label: 'PO PDF sent · optional', type: 'file', accept: 'application/pdf,.pdf' }, { name: 'sent_date', label: 'Sent on', type: 'date', required: true, value: today() }, { name: 'expected_by', label: 'Acknowledgement expected by', type: 'date', required: true }, { name: 'note', label: 'Note', type: 'textarea' }],
      onSubmit: async (x) => { const { file, ...data } = x; await post('po_send_for_ack', data, file); reload(); return 'Sent for acknowledgement.'; } }));
    on('ack-rec', () => openForm({ title: 'Vendor acknowledgement of ' + lab(v), submitLabel: 'Record', intro: '• <b>Acknowledged</b>: the vendor signs the PO; it is binding and handed over to the Project Manager. File optional.<br>• <b>Edit asked</b>: a new revision, full round again (vendor, Project Control, CPO, client, acknowledgement).',
      fields: [{ name: 'result', label: 'Vendor', type: 'select', required: true, options: [['acknowledged', 'Acknowledged (signed PO returned)'], ['edit', 'Asks for an edit: new revision']] }, { name: 'date', label: 'Date', type: 'date', required: true, value: today() }, { name: 'file', label: 'Signed PO / vendor\'s answer · optional', type: 'file' }, { name: 'comment', label: 'Comment (required for an edit)', type: 'textarea' }],
      onSubmit: async (x) => { const { file, ...data } = x; await post('po_ack', data, file); reload(); return 'Recorded.'; } }));
    // Variations
    on('po-recv', () => openForm({ title: 'Receive ' + lab(R) + ' from Procurement', submitLabel: 'Acknowledge receipt', intro: 'Procurement\'s part ends here. From now on you are the contact with ' + esc(nm(company(s.vendor_id))) + ': any change it asks is a Request for Variation (addendum), never a new revision.',
      fields: [{ name: 'note', label: 'Note', type: 'textarea' }],
      onSubmit: async (x) => { await post('po_receive', x); reload(); return 'Received.'; } }));
    on('rfv-log', () => openForm({ title: 'Request for Variation on ' + lab(R), submitLabel: 'Log request', intro: 'The vendor asks to change the binding PO. Price, quantity, delivery, payment or incoterm only: another item is a new PO through RFQ.',
      fields: [{ name: 'changes', label: 'What the vendor wants to change', type: 'checks', options: RFV_CH }, { name: 'date', label: 'Request date', type: 'date', required: true, value: today() }, { name: 'file', label: 'Vendor\'s request (letter or e-mail) · optional', type: 'file' }, { name: 'comment', label: 'The request', type: 'textarea', required: true }],
      onSubmit: async (x) => { const { file, ...data } = x; await post('log_rfv', data, file); reload(); return 'Request for Variation logged.'; } }));
    const R2 = rv ? { rfv: rv.no } : {};
    on('rfv-go', () => dlgSimple('Send RFV-' + pad2(rv.no) + ' to Procurement', 'Procurement drafts the addendum, gets it signed by the vendor, then you approve it.', [{ name: 'comment', label: 'Instruction (optional)', type: 'textarea' }], (x) => pact('rfv_decision', { ...N, ...R2, result: 'to_procurement', comment: x.comment }), 'Sent to Procurement.', 'Send'));
    on('rfv-no', () => dlgSimple('Refuse RFV-' + pad2(rv.no), 'The request is closed; the PO stays as it is.', [{ name: 'reason_code', label: 'Reason', type: 'select', required: true, options: M().reasons.rfv_refuse.map((r) => [r.code, r.label]) }, { name: 'comment', label: 'Comment', type: 'textarea', required: true }], (x) => pact('rfv_decision', { ...N, ...R2, result: 'refused', ...x }), 'Request refused.', 'Refuse'));
    const addCollect = () => {
      const lines2 = {};
      el.querySelectorAll('[data-ap]').forEach((x) => { if (x.value !== '') lines2[x.dataset.ap] = { ...(lines2[x.dataset.ap] || {}), unit_price: x.value }; });
      el.querySelectorAll('[data-aq]').forEach((x) => { if (x.value !== '') lines2[x.dataset.aq] = { ...(lines2[x.dataset.aq] || {}), qty: x.value }; });
      const q = (n) => el.querySelector('[name="' + n + '"]');
      const terms2 = {};
      if (q('aincoterm') && q('aincoterm').value) terms2.incoterm = q('aincoterm').value;
      if (q('adfrom') && q('adfrom').value) terms2.delivery = q('adfrom').value === 'ex_stock' ? { from: 'ex_stock' } : { qty: Number(q('adqty').value), unit: q('adunit').value, from: q('adfrom').value };
      return { lines: lines2, terms: terms2, note: q('anote') ? q('anote').value : undefined };
    };
    on('add-save', () => run(pact('save_addendum', { ...N, ...R2, ...addCollect() }), 'Addendum draft saved.'));
    on('add-pay', () => dlgPayment(nm(company(s.vendor_id)), rv.draft.terms.payment_terms || E.terms.payment_terms, async (pt) => { await pact('save_addendum', { ...N, ...R2, ...addCollect(), terms: { ...addCollect().terms, payment_terms: pt } }); reload(); }));
    on('add-submit', async () => {
      try { await pact('save_addendum', { ...N, ...R2, ...addCollect() }); } catch (e) { return toast(e.message, true); }
      openForm({ title: 'Submit the addendum for RFV-' + pad2(rv.no), submitLabel: 'Submit to the PM', intro: 'Attach the addendum signed by ' + esc(nm(company(s.vendor_id))) + ' if you have it (optional). New values entered above are applied when the Project Manager approves; with none, it is attached as "no value change".', fields: [{ name: 'file', label: 'Signed addendum · optional', type: 'file' }],
        onSubmit: async (x) => { await post('submit_addendum', R2, x.file); reload(); return 'Addendum sent to the Project Manager.'; } });
    });
    on('add-ok', () => dlgSimple('Approve the addendum', chTxt(rv.draft) + (rv.submitted ? '<br>Signed by the vendor: ' + docA(rv.submitted.doc_id) : '') + '<br>It is attached to the PO as <b>' + esc(lab(R)) + '-A' + pad2(s.addenda.length + 1) + '</b>.', [{ name: 'comment', label: 'Note (optional)', type: 'textarea' }], (x) => pact('addendum_decision', { ...N, ...R2, result: 'approved', comment: x.comment }), 'Addendum attached.', 'Approve'));
    on('add-ret', () => dlgSimple('Return the addendum to Procurement', 'Say what to change.', [{ name: 'comment', label: 'Comment', type: 'textarea', required: true }], (x) => pact('addendum_decision', { ...N, ...R2, result: 'returned', comment: x.comment }), 'Returned to Procurement.', 'Return'));
  }

  // ---------- Stage 4: RFQ & evaluation ----------
  // One RFQ per package. Vendors are handled outside the demo; Procurement enters the CBE result
  // (vendor per item + each vendor's commercial terms), Technical reviews (TBE), PM gives final approval.
  // Every submission is a revision; older revisions open read-only.
  const RFQ_WHO = { PROC: 'Procurement', TECH: 'Technical', PM: 'Project Manager' };
  const PO_WHO = { PROC: 'Procurement', PC: 'Project Control', CPO: 'CPO', PM: 'Project Manager', CLIENT: 'the client' };
  const CLIENT_RESULT = { approved: 'Approved', approved_comments: 'Approved with comments', rejected: 'Rejected' };
  // Structured commercial terms (server/workflow/terms.js): rendered as a sentence for reading.
  const tl = (list, code) => ((M().terms[list] || []).find((x) => x.code === code) || {}).label || code;
  function deliveryText(d) {
    if (!d || typeof d !== 'object') return d || '';
    if (!d.from) return '';
    return d.from === 'ex_stock' ? 'Ex-stock' : (d.qty || '?') + ' ' + (d.unit || '') + ' ' + tl('delivery_from', d.from);
  }
  function paymentText(pt) {
    if (!pt || typeof pt !== 'object') return pt || '';
    return (pt.plan || []).map((x) => x.pct + '% ' + (x.days ? x.days + ' days after ' + tl('pay_triggers', x.trigger).replace(/^(on|at|after|when|against) /, '') : tl('pay_triggers', x.trigger)) + ' by ' + tl('pay_methods', x.method)).join('; ') + (pt.guarantee && pt.guarantee !== 'none' ? ' · ' + tl('guarantees', pt.guarantee) : '');
  }
  // Payment terms editor: a common preset fills the plan; every row is percentage + when + days + method.
  function dlgPayment(vendorName, current, onSave) {
    const T = M().terms;
    let plan = current && current.plan ? current.plan.map((x) => ({ ...x })) : [];
    let guarantee = (current && current.guarantee) || '';
    let preset = (current && current.preset) || '';
    const opt = (list, v) => list.map((x) => '<option value="' + x.code + '"' + (x.code === v ? ' selected' : '') + '>' + esc(x.label) + '</option>').join('');
    const rowHtml = (x, i) => '<tr data-i="' + i + '"><td style="width:90px"><input type="number" min="1" max="100" step="1" name="pct" value="' + esc(x.pct ?? '') + '"></td><td><select name="trigger"><option value=""></option>' + opt(T.pay_triggers, x.trigger) + '</select></td><td style="width:110px"><select name="days">' + T.pay_days.map((d) => '<option value="' + d + '"' + (d === Number(x.days) ? ' selected' : '') + '>' + (d ? d + ' days after' : 'immediately') + '</option>').join('') + '</select></td><td><select name="method">' + opt(T.pay_methods, x.method || 'transfer') + '</select></td><td><button type="button" class="btn sm danger" data-del="' + i + '">✕</button></td></tr>';
    const html = '<label class="field"><span>Common terms (fills the plan below)</span><select id="pt-preset"><option value="">– custom –</option>' + T.pay_presets.map((x) => '<option value="' + x.code + '"' + (x.code === preset ? ' selected' : '') + '>' + esc(x.label) + '</option>').join('') + '</select></label>' +
      '<div class="tbl-wrap"><table><thead><tr><th>%</th><th>When</th><th>Days</th><th>Method</th><th></th></tr></thead><tbody id="pt-rows"></tbody><tfoot><tr><td id="pt-sum" colspan="5"></td></tr></tfoot></table></div>' +
      '<div class="row" style="margin:8px 0"><button type="button" class="btn sm" id="pt-add">+ Add payment</button></div>' +
      '<label class="field"><span>Bank guarantee</span><select id="pt-g"><option value=""></option>' + opt(T.guarantees, guarantee) + '</select></label>';
    openForm({ title: 'Payment terms: ' + vendorName, intro: 'Pick common terms, or build the plan row by row. Payments must add up to 100%.', wide: true, fields: [{ type: 'html', html }], submitLabel: 'Use these terms',
      onSubmit: async (v, form) => { read(form); const sum = plan.reduce((a, x) => a + (Number(x.pct) || 0), 0); if (Math.round(sum * 100) / 100 !== 100) throw new Error('Payments add up to ' + sum + '%: they must add up to 100%.'); if (plan.some((x) => !x.trigger)) throw new Error('Pick "When" for every payment.'); if (!guarantee) throw new Error('Pick the bank guarantee (or "No bank guarantee").'); await onSave({ preset: preset || null, plan: plan.map((x) => ({ pct: Number(x.pct), trigger: x.trigger, days: Number(x.days), method: x.method })), guarantee }); return 'Payment terms set.'; } });
    const form = $('#dlg-form');
    function read(f) { plan = [...f.querySelectorAll('#pt-rows tr')].map((tr) => ({ pct: tr.querySelector('[name=pct]').value, trigger: tr.querySelector('[name=trigger]').value, days: tr.querySelector('[name=days]').value, method: tr.querySelector('[name=method]').value })); guarantee = $('#pt-g', f).value; }
    function draw() {
      $('#pt-rows', form).innerHTML = plan.map(rowHtml).join('');
      const sum = plan.reduce((a, x) => a + (Number(x.pct) || 0), 0);
      $('#pt-sum', form).innerHTML = 'Total <b style="color:' + (sum === 100 ? 'var(--ok)' : 'var(--warn)') + '">' + sum + '%</b>' + (sum === 100 ? '' : ' (must be 100%)');
      form.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { read(form); plan.splice(Number(b.dataset.del), 1); preset = ''; $('#pt-preset', form).value = ''; draw(); }));
      form.querySelectorAll('#pt-rows input, #pt-rows select').forEach((x) => (x.onchange = () => { read(form); preset = ''; $('#pt-preset', form).value = ''; draw(); }));
    }
    $('#pt-preset', form).onchange = (e) => { const x = T.pay_presets.find((y) => y.code === e.target.value); preset = e.target.value; if (x) { plan = x.plan.map((y) => ({ ...y })); guarantee = x.guarantee; $('#pt-g', form).value = guarantee; } draw(); };
    $('#pt-add', form).onclick = () => { read(form); plan.push({ pct: Math.max(0, 100 - plan.reduce((a, x) => a + (Number(x.pct) || 0), 0)) || '', trigger: '', days: 0, method: 'transfer' }); preset = ''; $('#pt-preset', form).value = ''; draw(); };
    if (!plan.length) plan = [{ pct: 100, trigger: '', days: 0, method: 'transfer' }];
    draw();
  }
  function rfqTab(el, p, D, pact) {
    const R = D.rfq;
    const d = me().department;
    const mineStatus = { PROC: 'cbe', TECH: 'tbe', PM: 'pm' }[d];
    if (!S.rfqPkg || S.rfqPkg.id !== p.id || !R.some((q) => q.code === S.rfqPkg.code)) {
      const pick = R.find((q) => q.status === mineStatus) || R[0];
      S.rfqPkg = { id: p.id, code: pick.code, rev: null };
    }
    const q = R.find((x) => x.code === S.rfqPkg.code);
    const byLine = new Map(p.items.map((l) => [l.line_id, l]));
    const diffTxt = (t) => (t.lines_missing ? '<span class="muted">incomplete</span>' : '<span style="color:' + (t.diff > 0 ? 'var(--warn)' : 'var(--ok)') + '">' + (t.diff > 0 ? '+' : '') + money(t.diff) + ' (' + (t.est_cost ? (t.diff > 0 ? '+' : '') + Math.round((t.diff / t.est_cost) * 1000) / 10 + '%' : '–') + ')</span>');
    const badge = (x) => '<span class="badge ' + (x.status === 'approved' ? 's-awarded' : 's-tendering') + '">' + esc(x.status_label) + '</span>';

    const summary = '<p class="small muted" style="margin-top:0">One RFQ per released package. Procurement deals with vendors <b>outside the demo</b>, then enters the <b>CBE result</b>: a vendor and price per item (items can be split across vendors) and each vendor\'s commercial terms. <b>Technical</b> reviews it (TBE), then <b>Project Manager</b> gives the final approval. A rejection or a return opens the next revision. Costs are in ' + esc(p.currency) + '.</p>' +
      '<div class="tbl-wrap"><table id="rfq-pk"><thead><tr><th>Package</th><th class="num">Items</th><th>Status</th><th>With</th><th>Rev</th><th class="num">Estimated</th><th class="num">CBE cost</th><th class="num">vs estimate</th></tr></thead><tbody>' +
      R.map((x) => '<tr class="click" data-code="' + x.code + '"' + (x.code === q.code ? ' style="background:var(--sel,#e8f1f8)"' : '') + '><td><b>' + esc(x.name) + '</b> <span class="mono small muted">' + esc(p.id + '-' + x.code) + ' · pkg Rev ' + x.package_rev + '</span></td><td class="num">' + x.items.length + '</td><td>' + badge(x) + '</td><td>' + (x.with ? '<span class="pill">' + esc(RFQ_WHO[x.with]) + '</span>' : '<span class="muted">–</span>') + '</td><td class="mono">Rev ' + x.rev + '</td><td class="num">' + money(x.totals.est_cost) + '</td><td class="num">' + (x.totals.lines_missing ? '<span class="muted">–</span>' : money(x.totals.cost)) + '</td><td class="num">' + diffTxt(x.totals) + '</td></tr>').join('') + '</tbody></table></div>';

    const revs = q.revisions;
    const decision = (o, who) => (o ? '<b style="color:' + (['accepted', 'approved'].includes(o.result) ? 'var(--ok)' : 'var(--warn)') + '">' + esc(o.result) + '</b> ' + esc(fmtTime(o.at)) + (o.comment ? '<div class="small">' + esc(o.comment) + '</div>' : '') + (o.doc_id ? '<div class="small"><a href="/api/projects/' + p.id + '/documents/' + o.doc_id + '?as=' + S.user + '">TBE file</a></div>' : '') : '<span class="muted">' + who + '</span>');
    const revTable = '<h2 style="margin-top:18px">' + esc(q.name) + ': revisions</h2>' + (revs.length || q.status === 'cbe'
      ? '<div class="tbl-wrap"><table id="rfq-revs" style="margin-top:8px"><thead><tr><th>Rev</th><th>Sent by Procurement</th><th>Vendors</th><th class="num">Cost</th><th>Technical (TBE)</th><th>PM approval</th><th></th></tr></thead><tbody>' +
        (q.status === 'cbe' ? '<tr class="click" data-rev="draft"><td class="mono">Rev ' + q.rev + '</td><td colspan="5"><span class="muted">Being prepared by Procurement' + (revs.length ? ' (started from Rev ' + revs[revs.length - 1].rev + ')' : '') + '</span></td><td class="small">' + (S.rfqPkg.rev === null ? '<b>shown</b>' : 'view →') + '</td></tr>' : '') +
        revs.slice().reverse().map((v) => { const shown = S.rfqPkg.rev === v.rev || (S.rfqPkg.rev === null && q.status !== 'cbe' && v === revs[revs.length - 1]); return '<tr class="click" data-rev="' + v.rev + '"' + (shown ? ' style="background:var(--sel,#e8f1f8)"' : '') + '><td class="mono">Rev ' + v.rev + '</td><td class="small">' + esc(fmtTime(v.submitted_at)) + (v.note ? '<div>' + esc(v.note) + '</div>' : '') + '</td><td class="small">' + Object.keys(v.vendors).map((x) => esc(company(x))).join('<br>') + '</td><td class="num">' + money(v.totals.cost) + '</td><td class="small">' + decision(v.tbe, 'waiting') + '</td><td class="small">' + decision(v.pm, v.tbe && v.tbe.result === 'rejected' ? '–' : 'waiting') + '</td><td class="small">' + (shown ? '<b>shown</b>' : 'view →') + '</td></tr>'; }).join('') + '</tbody></table></div>'
      : '');

    // What to show below: the draft (Procurement editing), or a submitted revision.
    let data; let editable = false; let label;
    if (S.rfqPkg.rev !== null) { data = revs.find((v) => v.rev === S.rfqPkg.rev); label = 'Rev ' + data.rev + ' (sent ' + fmtTime(data.submitted_at) + ')'; }
    else if (q.status === 'cbe') { data = q.draft; editable = D.actions.includes('save_cbe'); label = 'Rev ' + q.rev + ' · ' + (editable ? 'your draft' : 'draft, being prepared by Procurement'); }
    else { data = revs[revs.length - 1]; label = 'Rev ' + data.rev + ' (sent ' + fmtTime(data.submitted_at) + ')'; }
    const latest = revs[revs.length - 1];
    const isLatest = data === latest && S.rfqPkg.rev === null;

    const vendors = M().companies.filter((c) => c.roles.includes('vendor'));
    const sel = (name, opts, v, blankLabel) => '<select name="' + name + '">' + (blankLabel !== undefined ? '<option value="">' + blankLabel + '</option>' : '') + opts.map(([k, l]) => '<option value="' + esc(k) + '"' + (k === v ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select>';
    const rateOf = (c) => (c === p.currency ? 1 : ((data.fx || []).find((x) => x.from === c) || {}).rate || null);
    const used = [...new Set(q.items.map((lid) => (data.items[lid] || {}).vendor_id).filter(Boolean))];
    const foreign = [...new Set(q.items.map((lid) => (data.items[lid] || {}).currency))].filter((c) => c && c !== p.currency);
    const vTotal = {};
    const itemsTable = '<div class="tbl-wrap"><table id="rfq-items" style="margin-top:8px"><thead><tr><th>Item</th><th>Description</th><th class="num">Qty</th><th>Unit</th><th class="num">Est. unit cost</th><th>Vendor</th><th>Unit price</th><th>Currency</th><th class="num">Total</th><th class="num">Cost (' + esc(p.currency) + ')</th></tr></thead><tbody>' +
      q.items.map((lid) => {
        const l = byLine.get(lid); const it = data.items[lid] || {};
        const r = rateOf(it.currency);
        const cost = it.unit_price && r ? it.unit_price * l.qty * r : null;
        if (cost && it.vendor_id) vTotal[it.vendor_id] = (vTotal[it.vendor_id] || 0) + cost;
        const o = it.offered; const alt = o && o.as === 'alternative';
        const offeredHtml = (o ? '<div class="small" style="margin-top:4px;' + (alt ? 'color:var(--warn)' : '') + '">' + (alt ? '<b>Alternative offered:</b> ' + esc(o.description) + '<br>' : '<b>Offered as specified</b>') + (o.make_model ? (alt ? '' : ' · ') + 'Make / model: <b>' + esc(o.make_model) + '</b>' : '') + (alt ? '<br>Different: ' + o.changes.map((c) => esc(tl('offer_changes', c))).join(', ') : '') + '</div>' : (editable ? '' : '<div class="small muted">As specified</div>')) +
          (editable ? '<button type="button" class="btn sm" style="margin-top:4px" data-offer="' + lid + '">' + (o ? 'Change offered item' : 'Offered item / alternative') + '</button>' : '');
        return '<tr data-line="' + lid + '"' + (alt ? ' style="background:#fff8e6"' : '') + '><td class="mono">' + esc(l.item_no) + '</td><td>' + esc(l.description) + offeredHtml + '</td><td class="num">' + qtyFmt(l.qty) + '</td><td>' + esc(l.unit) + '</td><td class="num">' + money(l.est_unit_cost) + '</td>' +
          '<td style="min-width:200px">' + (editable ? sel('vendor_id', vendors.map((v) => [v.id, v.name]), it.vendor_id || '', '– vendor –') : esc(it.vendor_id ? company(it.vendor_id) : '–')) + '</td>' +
          '<td style="width:120px">' + (editable ? '<input name="unit_price" type="number" step="0.01" min="0" value="' + esc(it.unit_price ?? '') + '">' : money(it.unit_price)) + '</td>' +
          '<td style="width:100px">' + (editable ? sel('currency', M().currencies.map((c) => [c.code, c.code]), it.currency) : esc(it.currency || '')) + '</td>' +
          '<td class="num">' + money(it.unit_price ? it.unit_price * l.qty : null) + '</td><td class="num">' + money(cost) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    const PH = { offer_ref: 'vendor quotation no., e.g. PI-Q-2026-118' };
    const inp = (vid, k, type, v) => '<input data-v="' + vid + '" data-k="' + k + '" type="' + type + '" value="' + esc(v || '') + '"' + (PH[k] ? ' placeholder="' + esc(PH[k]) + '" title="' + esc(PH[k]) + '"' : '') + '>';
    const vendorTable = '<h3 style="margin-top:16px">Vendors in this ' + (editable ? 'draft' : 'revision') + '</h3>' + (used.length
      ? '<div class="tbl-wrap"><table id="rfq-vendors" style="margin-top:8px"><thead><tr><th>Vendor</th><th>Offer ref</th><th>Offer date</th><th>Offer file</th><th>Delivery</th><th>Payment terms</th><th>Incoterm</th><th>Origin</th><th>Valid until</th><th class="num">Cost (' + esc(p.currency) + ')</th></tr></thead><tbody>' +
        used.map((vid) => { const v = data.vendors[vid] || {}; return '<tr><td><b>' + esc(company(vid)) + '</b></td>' +
          (editable
            ? '<td>' + inp(vid, 'offer_ref', 'text', v.offer_ref) + '</td><td>' + inp(vid, 'offer_date', 'date', v.offer_date) + '</td><td class="nowrap">' + (v.offer_doc_id ? '<a href="/api/projects/' + p.id + '/documents/' + v.offer_doc_id + '?as=' + S.user + '">' + v.offer_doc_id + '</a> ' : '') + '<button type="button" class="btn sm" data-up="' + vid + '">' + (v.offer_doc_id ? 'Replace' : 'Upload') + '</button></td>' +
              '<td class="nowrap" data-dl="' + vid + '">' + (() => { const d = v.delivery && typeof v.delivery === 'object' ? v.delivery : {}; const ex = d.from === 'ex_stock'; return '<input name="dqty" type="number" min="1" max="104" step="1" style="width:62px" value="' + esc(ex ? '' : d.qty ?? '') + '"' + (ex ? ' disabled' : '') + '> <select name="dunit" style="width:92px"' + (ex ? ' disabled' : '') + '>' + M().terms.delivery_units.map((x) => '<option value="' + x.code + '"' + (x.code === (d.unit || 'weeks') ? ' selected' : '') + '>' + x.label + '</option>').join('') + '</select><br><select name="dfrom" style="margin-top:4px;width:160px"><option value="">– counts from –</option>' + M().terms.delivery_from.map((x) => '<option value="' + x.code + '"' + (x.code === d.from ? ' selected' : '') + '>' + esc(x.label) + '</option>').join('') + '</select>'; })() + '</td>' +
              '<td style="min-width:200px"><div class="small">' + (paymentText(v.payment_terms) ? esc(paymentText(v.payment_terms)) : '<span class="muted">not set</span>') + '</div><button type="button" class="btn sm" style="margin-top:4px" data-pay="' + vid + '">' + (v.payment_terms ? 'Change' : 'Set payment terms') + '</button></td>' +
              '<td><select data-v="' + vid + '" data-k="incoterm" style="min-width:150px"><option value=""></option>' + M().incoterms.map((x) => '<option value="' + x.code + '"' + (x.code === v.incoterm ? ' selected' : '') + '>' + x.code + ' – ' + esc(x.label) + '</option>').join('') + '</select></td>' +
              '<td><select data-v="' + vid + '" data-k="origin" style="min-width:130px"><option value=""></option>' + M().terms.countries.map((x) => '<option' + (x === v.origin ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select></td><td>' + inp(vid, 'validity', 'date', v.validity) + '</td>'
            : '<td>' + esc(v.offer_ref || '–') + '</td><td>' + esc(v.offer_date || '–') + '</td><td>' + (v.offer_doc_id ? '<a href="/api/projects/' + p.id + '/documents/' + v.offer_doc_id + '?as=' + S.user + '">' + v.offer_doc_id + '</a>' : '–') + '</td><td>' + esc(deliveryText(v.delivery) || '–') + '</td><td class="small">' + esc(paymentText(v.payment_terms) || '–') + '</td><td>' + esc(v.incoterm || '–') + '</td><td>' + esc(v.origin || '–') + '</td><td>' + esc(v.validity || '–') + '</td>') +
          '<td class="num">' + money(vTotal[vid] || 0) + '</td></tr>'; }).join('') + '</tbody></table></div>'
      : '<p class="small muted">No vendor picked yet: choose a vendor on the items.</p>');
    const fxBox = foreign.length ? '<h3 style="margin-top:16px">Exchange rates</h3><table style="margin-top:6px;width:auto"><tbody>' + foreign.map((c) => { const r = (data.fx || []).find((x) => x.from === c); return '<tr><td class="nowrap">1 ' + c + ' =</td><td style="width:150px">' + (editable ? '<input data-fx="' + c + '" type="number" step="0.000001" min="0" value="' + esc(r ? r.rate : '') + '">' : esc(r ? r.rate : '–')) + '</td><td>' + esc(p.currency) + (r ? ' <span class="small muted">(' + esc(r.date) + ')</span>' : '') + '</td></tr>'; }).join('') + '</tbody></table>' : '';
    const totals = (() => { let cost = 0; let est = 0; let miss = 0; q.items.forEach((lid) => { const l = byLine.get(lid); const it = data.items[lid] || {}; const r = rateOf(it.currency); est += l.est_total_cost || 0; if (it.vendor_id && it.unit_price && r) cost += it.unit_price * l.qty * r; else miss += 1; }); return { cost, est_cost: est, diff: cost - est, lines_missing: miss }; })();
    const kpis = '<div class="grid g4" style="margin:12px 0">' + [['Estimated (tender)', money(totals.est_cost)], ['CBE cost', totals.lines_missing ? totals.lines_missing + ' item(s) incomplete' : money(totals.cost)], ['vs estimate', diffTxt(totals)], ['Vendors', String(used.length)]].map(([l, v]) => '<div class="kpi" style="cursor:default"><div class="n" style="font-size:18px">' + v + '</div><div class="l">' + esc(l) + '</div></div>').join('') + '</div>';
    const noteBox = editable ? '<label class="field" style="margin-top:12px"><span>Note to Technical / PM (what changed in this revision)</span><textarea id="rfq-note">' + esc(data.note || '') + '</textarea></label>' : (data.note ? '<p class="small" style="margin-top:10px"><b>Procurement note:</b> ' + esc(data.note) + '</p>' : '');
    const reopenTxt = (o) => (o && o.po ? '<div class="alert hold"><b>Back from ' + esc(o.po) + '</b> (' + esc(nm(company(o.vendor_id))) + '): ' + esc(CANCEL_BY[o.by] || o.by) + (o.reason_code ? ' (' + esc(reasonLabel(o.by === 'VENDOR' ? 'vendor_reject' : 'po_reject', o.reason_code)) + ')' : '') + (o.comment ? ': ' + esc(o.comment) : '') + '. Quote it again (same or another vendor); once approved, its PO(s) are made again.</div>' : '');
    const prevComment = reopenTxt(data.reopen) + (q.status === 'cbe' && latest ? (latest.pm && latest.pm.result === 'returned' ? '<div class="alert reminder"><b>Returned by the Project Manager</b> (Rev ' + latest.rev + '): ' + esc(latest.pm.comment) + '</div>' : latest.tbe && latest.tbe.result === 'rejected' ? '<div class="alert reminder"><b>Rejected by Technical</b> (Rev ' + latest.rev + '): ' + esc(latest.tbe.comment) + '</div>' : '') : '');
    const btns = [];
    if (editable) btns.push('<button class="btn" id="rfq-save">Save</button>', '<button class="btn primary" id="rfq-submit">Send to Technical →</button>');
    if (isLatest && q.status === 'tbe' && D.actions.includes('tbe')) btns.push('<button class="btn" id="tbe-no">Reject: back to Procurement</button>', '<button class="btn primary" id="tbe-ok">Technically accepted →</button>');
    if (isLatest && q.status === 'pm' && D.actions.includes('pm_decision')) btns.push('<button class="btn" id="pm-no">Return to Procurement</button>', '<button class="btn primary" id="pm-ok">Approve (final)</button>');
    if (q.status === 'pm' && latest.tbe) btns.unshift('<span class="small">TBE: <b style="color:var(--ok)">accepted</b> by Technical ' + esc(fmtTime(latest.tbe.at)) + (latest.tbe.comment ? ': ' + esc(latest.tbe.comment) : '') + '</span>');

    el.innerHTML = summary + revTable +
      '<div style="margin-top:18px">' + prevComment + (S.rfqPkg.rev !== null ? '<div class="alert reminder">History: <b>' + esc(label) + '</b> (read-only). <a href="#" id="rfq-cur">Back to the current one</a></div>' : '') +
      '<div class="row"><h2>CBE result · ' + esc(q.name) + ' · ' + esc(label) + '</h2><span class="sp"></span>' + badge(q) + '</div>' +
      (editable ? '<ol class="small" style="margin:8px 0 0;padding-left:18px"><li>For each item pick the <b>vendor</b> you settled with outside the demo, its <b>unit price</b> and <b>currency</b>. Items can go to different vendors.</li><li>For each vendor fill the <b>offer</b> details and upload the offer file (optional).</li><li>Type the <b>exchange rate</b> for each foreign currency.</li><li><b>Save</b> any time. <b>Send to Technical</b> when complete: it becomes Rev ' + q.rev + '.</li></ol>' : '') +
      kpis + itemsTable + vendorTable + fxBox + noteBox +
      (btns.length ? '<div class="row" style="margin-top:14px;gap:8px"><span class="sp"></span>' + btns.join('') + '</div>' : '') + '</div>';

    el.querySelectorAll('#rfq-pk tr[data-code]').forEach((tr) => (tr.onclick = () => { S.rfqPkg = { id: p.id, code: tr.dataset.code, rev: null }; reload(); }));
    el.querySelectorAll('#rfq-revs tr[data-rev]').forEach((tr) => (tr.onclick = () => { S.rfqPkg.rev = tr.dataset.rev === 'draft' || Number(tr.dataset.rev) === (latest && latest.rev) && q.status !== 'cbe' ? null : Number(tr.dataset.rev); reload(); }));
    const back = $('#rfq-cur', el); if (back) back.onclick = (e) => { e.preventDefault(); S.rfqPkg.rev = null; reload(); };
    const pfile = (action, data, f) => api('POST', '/api/projects/' + p.id + '/actions/' + action, data, f || undefined);

    if (editable) {
      const collect = () => {
        const items = {}; el.querySelectorAll('#rfq-items tr[data-line]').forEach((r) => { items[r.dataset.line] = { vendor_id: r.querySelector('[name=vendor_id]').value, unit_price: r.querySelector('[name=unit_price]').value, currency: r.querySelector('[name=currency]').value }; });
        const vs = {}; el.querySelectorAll('[data-v]').forEach((i) => { (vs[i.dataset.v] = vs[i.dataset.v] || {})[i.dataset.k] = i.value; });
        el.querySelectorAll('[data-dl]').forEach((td) => { const from = td.querySelector('[name=dfrom]').value; (vs[td.dataset.dl] = vs[td.dataset.dl] || {}).delivery = from ? { qty: from === 'ex_stock' ? null : (td.querySelector('[name=dqty]').value === '' ? null : Number(td.querySelector('[name=dqty]').value)), unit: from === 'ex_stock' ? null : td.querySelector('[name=dunit]').value, from } : null; });
        return { code: q.code, items, vendors: vs, fx: [...el.querySelectorAll('[data-fx]')].map((i) => ({ from: i.dataset.fx, rate: i.value })), note: ($('#rfq-note', el) || {}).value };
      };
      const save = (msg) => run(pact('save_cbe', collect()), msg);
      $('#rfq-save', el).onclick = () => save('Saved.');
      // A new vendor or currency adds rows below: save at once so they show up.
      el.querySelectorAll('#rfq-items [name=vendor_id], #rfq-items [name=currency]').forEach((x) => (x.onchange = () => save('Saved.')));
      $('#rfq-submit', el).onclick = async () => {
        try { await pact('save_cbe', collect()); } catch (e) { return toast(e.message, true); }
        confirmRun('Send Rev ' + q.rev + ' to Technical?', '<b>' + esc(q.name) + '</b>: ' + used.length + ' vendor(s), CBE cost <b>' + money(totals.cost, p.currency) + '</b> (estimate ' + money(totals.est_cost) + '). Technical reviews it (TBE), then Project Manager approves.', () => pact('submit_cbe', { code: q.code }), 'Rev ' + q.rev + ' sent to Technical.');
      };
      // "Ex stock" needs no quantity: grey the fields out here. No save and no redraw, so nothing typed meanwhile is lost.
      el.querySelectorAll('[data-dl] [name=dfrom]').forEach((x) => (x.onchange = () => { const ex = x.value === 'ex_stock'; x.closest('[data-dl]').querySelectorAll('[name=dqty],[name=dunit]').forEach((i) => { i.disabled = ex; if (ex && i.name === 'dqty') i.value = ''; }); }));
      el.querySelectorAll('[data-offer]').forEach((b) => (b.onclick = async () => {
        try { await pact('save_cbe', collect()); } catch (e) { return toast(e.message, true); }
        const lid = b.dataset.offer; const l = byLine.get(lid); const o = (data.items[lid] || {}).offered || {};
        openForm({ title: 'Offered item: ' + l.item_no, intro: 'BOQ: <b>' + esc(l.description) + '</b><br>If the vendor offers a different item that still meets the specs, choose <b>Alternative</b> and change only what differs (e.g. DN300 → DN250, PN10 → PN16, another model). Technical checks it in the TBE.', submitLabel: 'Save offered item',
          fields: [
            { name: 'as', label: 'Offered as', type: 'select', placeholder: false, value: o.as || 'specified', options: [['specified', 'As specified in the BOQ'], ['alternative', 'Alternative (vendor proposes a different item)']] },
            { name: 'make_model', label: 'Make / model', value: o.make_model || '', help: 'As on the vendor offer, e.g. AquaPump SCP 300-65. Required for an alternative.' },
            { name: 'description', label: 'Offered description (alternative only)', value: o.description || l.description, help: 'Starts as the BOQ text: edit only what differs.' },
            { name: 'changes', label: 'What is different (alternative only)', type: 'checks', value: o.changes || [], options: M().terms.offer_changes.map((x) => [x.code, x.label]) },
          ],
          onSubmit: async (v) => { await pact('save_cbe', { code: q.code, items: { [lid]: { offered: v.as === 'alternative' ? v : (v.make_model ? { as: 'specified', make_model: v.make_model } : null) } } }); reload(); return 'Offered item saved.'; } });
      }));
      el.querySelectorAll('[data-pay]').forEach((b) => (b.onclick = async () => {
        try { await pact('save_cbe', collect()); } catch (e) { return toast(e.message, true); }
        const vid = b.dataset.pay;
        dlgPayment(company(vid), (data.vendors[vid] || {}).payment_terms, (pt) => pact('save_cbe', { code: q.code, vendors: { [vid]: { payment_terms: pt } } }).then(() => reload()));
      }));
      el.querySelectorAll('[data-up]').forEach((b) => (b.onclick = async () => {
        try { await pact('save_cbe', collect()); } catch (e) { return toast(e.message, true); }
        dlgSimple('Vendor offer: ' + company(b.dataset.up), 'The offer file received from the vendor (outside the demo).', [{ name: 'file', label: 'Offer file', type: 'file', required: true }], (v) => { if (!v.file) throw new Error('Choose the offer file.'); return pfile('upload_offer', { code: q.code, vendor_id: b.dataset.up }, v.file); }, 'Offer uploaded.');
      }));
    }
    const on = (sel2, fn) => { const b = $(sel2, el); if (b) b.onclick = fn; };
    on('#tbe-ok', () => dlgSimple('Technically accepted (TBE)', '<b>' + esc(q.name) + '</b> Rev ' + latest.rev + ' meets the specs. It goes to Project Manager for final approval.', [{ name: 'comment', label: 'Comment (optional)', type: 'textarea' }, { name: 'file', label: 'TBE file (optional)', type: 'file' }], (v) => pfile('tbe', { code: q.code, result: 'accepted', comment: v.comment }, v.file), 'TBE accepted. Sent to Project Manager.'));
    on('#tbe-no', () => dlgSimple('Reject: back to Procurement', 'Procurement goes back to the vendors (outside the demo) and sends Rev ' + (latest.rev + 1) + '. Tell them what to fix.', [{ name: 'comment', label: 'Technical comments', type: 'textarea', required: true }, { name: 'file', label: 'TBE file (optional)', type: 'file' }], (v) => pfile('tbe', { code: q.code, result: 'rejected', comment: v.comment }, v.file), 'Rejected. Back to Procurement.'));
    on('#pm-ok', () => dlgSimple('Approve ' + q.name + ' (final)', 'Rev ' + latest.rev + ': ' + Object.keys(latest.vendors).map((x) => esc(company(x))).join(', ') + ', CBE cost <b>' + money(latest.totals.cost, p.currency) + '</b>. Approved packages go to PO (Stage 5).', [{ name: 'comment', label: 'Comment (optional)', type: 'textarea' }], (v) => pact('pm_decision', { code: q.code, result: 'approved', comment: v.comment }), 'Approved.'));
    on('#pm-no', () => dlgSimple('Return to Procurement', 'Procurement negotiates again (outside the demo) and sends Rev ' + (latest.rev + 1) + '.', [{ name: 'comment', label: 'What must change', type: 'textarea', required: true }], (v) => pact('pm_decision', { code: q.code, result: 'returned', comment: v.comment }), 'Returned to Procurement.'));
  }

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
  // ---------- Workflow: what the code does today, stage by stage (kept short) ----------
  // steps: [department, what it does] in order · rules: what the server checks · back: where work is sent back
  // Flow map (Workflow page): every action in order and where each result goes. [stage no, stage, [[id, who, action, [[kind, label, to]]]]]
  // kind: ok (forward), back (sent back), end. `to` is the id of the action it goes to. Keep in step with the code.
  const FLOW = [
    ['01', 'Tender', [
      ['t1', 'BD', 'Register the tender (document required)', [['ok', 'Extract', 't2']]],
      ['t2', 'BD', 'Extract info + BOQ', [['ok', 'Hand over', 't3']]],
      ['t3', 'BD', 'Hand over the BOQ (locked)', [['ok', 'Estimate', 't4']]],
      ['t4', 'PROC', 'Price the estimate, send to BD', [['ok', 'Submit', 't5'], ['back', 'Return: new BOQ rev', 't2']]],
      ['t5', 'BD', 'Submit the bid, record the result', [['ok', 'Awarded', 'a1'], ['end', 'On hold / Closed']]]]],
    ['02–03', 'Award & package', [
      ['a1', 'PM', 'Open the project (one click)', [['ok', 'Package', 'a2']]],
      ['a2', 'PM', 'Package all items, release as RFQ', [['ok', 'Acknowledge', 'a3']]],
      ['a3', 'PROC', 'Acknowledge the packages', [['ok', 'One RFQ per package', 'r1'], ['back', 'PM reopens packaging', 'a2']]]]],
    ['04', 'RFQ & evaluation', [
      ['r1', 'PROC', 'CBE result per package (offer file optional)', [['ok', 'TBE', 'r2']]],
      ['r2', 'TECH', 'Technical review (TBE)', [['ok', 'Accepted', 'r3'], ['back', 'Rejected: next rev', 'r1']]],
      ['r3', 'PM', 'Final approval of the package', [['ok', 'Approved: draft PO per vendor', 'p1'], ['back', 'Returned: next rev', 'r1']]]]],
    ['05–06', 'Draft PO & approvals', [
      ['p1', 'PROC', 'Complete the draft PO (data, prices, terms), send', [['ok', 'All three at once', 'p3'], ['ok', 'Make / model changed', 'p2']]],
      ['p2', 'TECH', 'Accept the item / model change or not', [['ok', 'Acceptable: send', 'p1'], ['back', 'Not acceptable: fix it', 'p1']]],
      ['p3', 'PROC', 'Record the vendor answer', [['ok', 'Accepted', 'p5'], ['back', 'Comments: new rev', 'p1'], ['back', 'Refused: package to RFQ', 'r1']]],
      ['p4', 'PC', 'Project Control approves (with the CPO, in parallel)', [['ok', 'Approved', 'p5'], ['back', 'Price / terms / data: new rev', 'p1'], ['back', 'Vendor / technical: RFQ', 'r1']]],
      ['p5', 'AUTO', 'Vendor, PC and CPO approved (each signs, demo)', [['ok', 'Client decision', 'c1']]]]],
    ['07', 'Client approval', [
      ['c1', 'PM', 'Client approval for this PO?', [['ok', 'Not needed', 'v2'], ['ok', 'Send to client', 'c2']]],
      ['c2', 'PM', 'Record the client answer (file if approved)', [['ok', 'Approved', 'v2'], ['back', 'Price / terms / data: new rev', 'p1'], ['back', 'Vendor list / technical: RFQ', 'r1']]]]],
    ['08', 'Vendor acknowledgement', [
      ['v2', 'PROC', 'Record the vendor\'s acknowledgement (PO signed)', [['ok', 'Binding: handed over', 'v3'], ['back', 'Edit asked: new rev, full round', 'p1']]],
      ['v3', 'PM', 'Acknowledge receipt from Procurement', [['ok', 'PM ↔ vendor from now on', 'b1']]]]],
    ['09', 'Variations', [
      ['b1', 'PM', 'Log the vendor\'s Request for Variation', [['ok', 'Send to Procurement', 'b2'], ['end', 'Refused (reason)']]],
      ['b2', 'PROC', 'Draft the addendum + vendor\'s signed file', [['ok', 'PM approves', 'b3']]],
      ['b3', 'PM', 'Approve the addendum', [['ok', 'Attached as -A01', 'b4'], ['back', 'Returned', 'b2']]],
      ['b4', 'AUTO', 'Every PO binding and received', [['end', 'Ready for shipping (Stage 10)']]]]],
  ];
  function flowMap() {
    const name = {}; FLOW.forEach(([, , acts]) => acts.forEach(([id, , what]) => (name[id] = what)));
    const num = {}; let n = 0; FLOW.forEach(([, , acts]) => acts.forEach(([id]) => (num[id] = ++n)));
    const chip = ([k, l, to]) => to
      ? '<button type="button" class="fo ' + k + '" data-go="' + to + '" title="Go to: ' + esc(name[to]) + '">' + (k === 'back' ? '↩ ' : '→ ') + esc(l) + ' <b>' + pad2(num[to]) + '</b></button>'
      : '<span class="fo end">■ ' + esc(l) + '</span>';
    return card('Flow map', 'Each action and where it goes', '<div class="fmap">' +
      '<p class="small muted" style="margin:0 0 10px"><span class="fo ok">→ forward</span> <span class="fo back">↩ sent back</span> Click a result to jump to the action it goes to. Your department is highlighted.</p>' +
      FLOW.map(([no, st, acts]) => '<div class="fst"><span class="fsn">' + esc(no) + '</span><b>' + esc(st) + '</b></div>' +
        acts.map(([id, who, what, outs]) => '<div class="frow' + (who === me().department ? ' mine' : '') + '" id="fm-' + id + '"><span class="fno">' + pad2(num[id]) + '</span><span class="fwho">' + (who === 'AUTO' ? 'Auto' : esc(ini(who))) + '</span><span class="fwhat">' + esc(what) + '</span><span class="fouts">' + outs.map(chip).join('') + '</span></div>').join('')).join('') + '</div>');
  }
  function wireFlowMap(root) {
    root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => {
      const t = $('#fm-' + b.dataset.go); if (!t) return;
      t.scrollIntoView({ behavior: 'smooth', block: 'center' });
      t.classList.remove('flash'); void t.offsetWidth; t.classList.add('flash');
    }));
  }
  const STAGE_AXES = {
    tender: {
      needs: 'An invitation to tender from the client.',
      steps: [['BD', 'Registers the tender: name, client, client ref, deadline, currency, documents'], ['BD', 'Extracts consultant, scope, disciplines, dates and the BOQ (Excel template or on screen)'], ['BD', 'Hands the BOQ over: the revision is locked'], ['PROC', 'Prices every item: group, unit price; vendor and currency per group; exchange rates; markups'], ['PROC', 'Sends the estimate to BD (rates frozen)'], ['BD', 'Records the submission (date + proof), then the result: Awarded, On hold or Closed']],
      rules: ['Deadline not in the past; reminders 7 and 2 days before, Overdue after', 'Every BOQ line: item no., description, discipline, unit, qty > 0', 'Any change after hand-over = new BOQ revision; every revision keeps its own estimate', 'Award needs the LOA, value, date and the awarded BOQ revision'],
      back: [['Procurement → BD', 'Return to BD with a comment; BD fixes it in a new BOQ revision'], ['BD', 'On hold (reason) → resume at a chosen step; Closed is final → re-tender as a new linked tender']],
      next: 'Awarded: the award snapshot waits in Ready for Award.',
    },
    award: {
      needs: 'The award snapshot: LOA, value, awarded BOQ with estimated costs, documents.',
      steps: [['PM', 'Opens the project with one click: PRJ number, everything copied from the tender']],
      rules: ['Only an awarded tender, opened once', 'Nothing is typed again; tender files never change'],
      back: [],
      next: 'Packaging.',
    },
    package: {
      needs: 'The project and its awarded items.',
      steps: [['PM', 'Puts every item in one package (category from the master list)'], ['PM', 'Releases all packages as RFQ: Rev 0, locked'], ['PROC', 'Acknowledges the released packages']],
      rules: ['Each item whole in one package; each category once per project', 'Release only when no item is left out', 'Procurement and Technical see the project only after release'],
      back: [['PM', 'Reopens packaging (reason + note) until Procurement sends its first CBE result; changed packages get the next revision']],
      next: 'One RFQ per package.',
    },
    rfq: {
      needs: 'Released and acknowledged packages.',
      steps: [['PROC', 'Enters the CBE result per package: vendor, price, currency per item (split allowed, offered item or alternative); per vendor offer ref, date, file, delivery, payment plan, incoterm, origin, validity; rates'], ['TECH', 'Technical review (TBE): accept or reject, optional TBE file'], ['PM', 'Final approval of the package']],
      rules: ['Vendors are dealt with outside the demo', 'Offer file and complete terms needed before sending; payments add up to 100%', 'Each sending is a revision (Rev 0, 1…); all are kept'],
      back: [['Technical → Procurement', 'Reject with a comment: next revision'], ['PM → Procurement', 'Return with a comment: next revision']],
      next: 'Every package approved: the PM releases the PO.',
    },
    po: {
      needs: 'A package approved by the PM in RFQ: one draft PO per vendor of the package is made at once.',
      steps: [['PROC', 'Completes the PO data (PO / Contract, site, care-of, VAT, client contract no.); may change unit prices and terms (delivery, payment, incoterm, origin, validity)'], ['TECH', 'Only if Procurement changed an item\'s make / model: acceptable or not, before sending'], ['PROC', 'Downloads the PDF of the revision and sends it: to the vendor, Project Control and the CPO at once']],
      rules: ['Name PO-<project no.>-<package>-<vendor code>-R<rev>, e.g. PO-2605-VLV-EVG-R00', 'Items and quantities come from RFQ: never added here', 'The uploaded PDF must carry this revision\'s reference', 'Every revision keeps its lines, terms, data and decisions'],
      back: [],
      next: 'Approvals in parallel: vendor, Project Control, CPO.',
    },
    approval: {
      needs: 'A PO revision sent by Procurement.',
      steps: [['PROC', 'Records the vendor\'s answer: accepted (file), comments (ticked changes) or refused (reason)'], ['PC', 'Approves or rejects (reason + comment)'], ['CPO', 'Approves or rejects (reason + comment)']],
      rules: ['No order between the three; the revision is approved only when all three approve it', 'Answer date not before the sent date, never in the future; overdue after the expected date', 'Any change = a new revision to all three again; the open one is closed as superseded'],
      back: [['Vendor comments / price, terms, PO data reason', 'New revision for Procurement → all three again (item / model change: Technical first)'], ['Vendor refuses / vendor or technical reason', 'The PO is cancelled; its package goes back to RFQ (Procurement → Technical → PM); approved again, the PO continues with its next revision']],
      next: 'The PM decides on client approval for this PO.',
    },
    client: {
      needs: 'A PO revision approved by the vendor, Project Control and the CPO.',
      steps: [['PM', 'Per PO: client approval not needed (reason), or sends the PO PDF to the client (sent date, answer expected by)'], ['PM', 'Records the client answer with its date and file']],
      rules: ['Optional, one PO at a time', 'File required unless rejected; overdue after the expected date'],
      back: [['Client rejects: the PM\'s request to Procurement, by reason', 'Price, terms, PO data → new revision, full round again (vendor, PC, CPO, client); vendor not on the client\'s list / technical → package back to RFQ']],
      next: 'Procurement records the vendor\'s acknowledgement.',
    },
    issue: {
      needs: 'The PO approved (and by the client when needed).',
      steps: [['PROC', 'Per PO, once approved (signed by the vendor, PC, CPO and the client when needed): records the vendor\'s answer. Acknowledged → the PO is signed and binding'], ['PM', 'Acknowledges receipt from Procurement (handover): from now on the PM deals with the vendor']],
      rules: ['Mandatory: a PO is binding only once acknowledged', 'Signatures are added automatically with each approval (demo)', 'Every file upload is optional; uploaded files appear in History'],
      back: [['Vendor asks for an edit', 'New revision, full round again: vendor, Project Control, CPO, client, acknowledgement']],
      next: 'Binding and received by the PM. Changes now only as a Request for Variation (addendum), never a new revision.',
    },
    variation: {
      needs: 'A binding PO received by the PM, and the vendor\'s request (letter or e-mail).',
      steps: [['PM', 'Logs the Request for Variation: what changes (price, quantity, delivery, payment, incoterm) + the vendor\'s file'], ['PM', 'Refuses it (reason + comment) or sends it to Procurement'], ['PROC', 'Drafts the addendum (only what the request names), attaches the addendum signed by the vendor'], ['PM', 'Approves it: attached to the PO as -A01, -A02…']],
      rules: ['After the acknowledgement only; one open request per PO', 'No item changes: another item is a new PO through RFQ', 'The PO revision itself never changes: addenda are applied on top'],
      back: [['PM → Procurement', 'Returns the addendum with a comment']],
      next: 'When every PO of the project is binding and received by the PM: ready for shipping (Stage 10).',
    },
    shipping: { needs: 'Every PO of the project binding. Next stage to agree.', steps: [['PROC', 'To agree: questions next']], rules: ['Not agreed yet'], back: [], next: 'Payment.' },
    payment: { needs: 'Delivered goods.', steps: [['PM', 'Planned']], rules: ['Planned'], back: [], next: 'Project close.' },
  };
  const DEPT_DOES = {
    BD: 'Registers tenders, extracts the BOQ, submits bids, records the result. No access after the award.',
    PROC: 'Prices tenders, acknowledges packages, enters CBE results, drafts and sends POs, records vendor answers and acknowledgements, drafts addenda.',
    TECH: 'Reviews every CBE result against the specs (TBE) and any make / model change on a draft PO.',
    PM: 'Opens projects, packages, gives the final package approval, decides on the client per PO, handles variations.',
    PC: 'Sees everything. Approves every PO revision (with the vendor and the CPO).',
    CPO: 'Sees projects. Approves every PO revision (with the vendor and Project Control).',
  };
  function viewCycle(view) {
    const st = M().stages;
    const sel = S.stage && st.some((s) => s.code === S.stage) ? S.stage : 'tender';
    const li = (a) => '<ul>' + a.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    const live = st.filter((x) => x.status === 'live').length;
    const h = hero({ eyebrow: 'From tender to payment · ' + esc(me().name), title: 'Workflow', lead: 'Every record moves step by step between departments. Each department acts as one person and sees only its own work; the server checks every rule. Pick a stage.', stats: [['Stages', st.length + '', 'tender to payment'], ['Live', live + '', 'built and working'], ['Departments', M().departments.length + '', 'one person each']] });
    const tiles = '<div class="stages" role="tablist">' + st.map((x) => '<button role="tab" aria-selected="' + (x.code === sel) + '" class="stage ' + x.status + (x.code === sel ? ' on' : '') + '" data-st="' + x.code + '"><span class="no">' + pad2(x.no) + '</span><span class="chip ' + x.status + '">' + esc(x.status) + '</span><span class="nm">' + esc(x.name) + '</span><span class="who">' + esc(DEPT_NAME[x.owner] || x.owner) + '</span></button>').join('') + '</div>';
    const detailOf = (code) => { const s = st.find((x) => x.code === code); const ax = STAGE_AXES[s.code]; return '<div class="sdetail" id="sdetail" role="tabpanel"><div class="dk"><span class="eyebrow">Stage ' + pad2(s.no) + ' · ' + esc(s.status) + '</span><h2>' + esc(s.name) + '</h2><p>' + esc(ax.needs) + '</p><h3 style="color:var(--pale);margin-top:16px">Who acts, in order</h3><ol class="wfsteps">' + ax.steps.map(([d, t]) => '<li><span class="ini">' + esc(ini(d)) + '</span><span>' + esc(t) + '</span></li>').join('') + '</ol></div>' +
      '<div><h3>Rules the server checks</h3>' + li(ax.rules) + '</div>' +
      '<div><h3>Sent back</h3>' + (ax.back.length ? '<ul>' + ax.back.map(([w, t]) => '<li><b>' + esc(w) + ':</b> ' + esc(t) + '</li>').join('') + '</ul>' : '<p class="muted" style="margin:0">Nothing goes back at this stage.</p>') + '</div>' +
      '<div><h3>Next</h3><p style="margin:0">' + esc(ax.next) + '</p>' + (s.hands_over ? '<p class="small muted" style="margin-top:14px">Hands over <span class="mono">' + esc(s.hands_over) + '</span></p>' : '') + '</div></div>'; };
    const detail = detailOf(sel);
    const statuses = card('Statuses', 'Who changes them', '<div class="tbl-wrap"><table><thead><tr><th>Record</th><th>Statuses</th><th>Who · how</th></tr></thead><tbody>' +
      [['Tender', 'Tendering → Submitted → Awarded · On hold · Closed (final)', 'BD only. Hold and close need a reason + note; resume picks the step; closed can be re-tendered'],
        ['Project', 'Active · On hold · Closed (final)', 'Project Manager. Nothing moves while on hold'],
        ['RFQ package', 'Procurement: CBE result → Technical review → PM approval → Approved', 'Each sending is a revision'],
        ['PO revision', 'Draft → Vendor · PC · CPO (each signs) → Approved → With the client → For acknowledgement → Binding → Received by the PM (+ addenda)', 'Any change before binding closes the revision (superseded); the next starts from it']]
        .map((r) => '<tr><td><b>' + r[0] + '</b></td><td>' + r[1] + '</td><td class="small">' + r[2] + '</td></tr>').join('') + '</tbody></table></div>');
    // Every rejection reason and the point in the flow it sends the PO to (built from the reason lists, so it stays in step).
    const RS = M().reasons;
    const goTo = (r) => r.route === 'rfq' ? '<b>RFQ</b>: PO cancelled, package back to Procurement (CBE → Technical → PM)' : '<b>New revision</b>: Procurement edits the draft, then vendor · PC · CPO again';
    const rmap = [['Vendor answer (Procurement records)', 'Comments: changes asked (' + DEVS.map((d) => d[1]).join(', ') + ')', '<b>New revision</b>: Procurement edits the draft, then vendor · PC · CPO again'],
      ...RS.vendor_reject.map((r) => ['Vendor answer: refused', r.label, '<b>RFQ</b>: PO cancelled, package back to Procurement']),
      ['Technical (make / model change)', 'Not acceptable', '<b>Same draft</b>: Procurement changes the item back or picks another model'],
      ...RS.po_reject.filter((r) => !r.client_only).map((r) => ['Project Control / CPO rejects', r.label, goTo(r)]),
      ...RS.po_reject.map((r) => ['Client rejects (PM records)', r.label, goTo(r) + (r.route === 'po' ? ', client again' : '')]),
      ['Acknowledgement', 'Vendor asks for an edit', '<b>New revision</b>: full round again (vendor · PC · CPO, client, acknowledgement)'],
      ...RS.rfv_refuse.map((r) => ['Request for Variation (PM refuses)', r.label, '<b>Closed</b>: the binding PO stays as it is']),
      ['Addendum (PM returns)', 'Comment', '<b>Procurement</b>: corrects the addendum and submits it again']];
    const reasons = card('Rejection reasons → where the PO goes', 'Purchase orders', '<div class="tbl-wrap"><table><thead><tr><th>Point in the flow</th><th>Reason</th><th>Goes to</th></tr></thead><tbody>' +
      rmap.map((r, i) => '<tr><td>' + (i && rmap[i - 1][0] === r[0] ? '' : '<b>' + esc(r[0]) + '</b>') + '</td><td>' + esc(r[1]) + '</td><td class="small">' + r[2] + '</td></tr>').join('') + '</tbody></table></div>');
    const notify = card('Notifications', 'Bell and dashboard', '<div class="card-b"><ul style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px">' +
      ['A handoff notifies the department that must act next (e.g. hand-over → Procurement, CBE sent → Technical, PO sent → Project Control).', 'A rejection or return notifies the department it goes back to.', 'Awards reach the Project Manager and Project Control.', 'Deadlines are added every day: tender deadline near or passed; vendor answer, client answer or acknowledgement overdue.', 'Each department marks its own as read and picks what it wants in the app or by email (email simulated).']
        .map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></div>');
    const depts = '<div class="depts">' + M().departments.map((x) => '<div class="' + (x.code === me().department ? 'me' : '') + '"><span class="ini" style="display:inline-flex;width:36px;height:36px;align-items:center;justify-content:center;background:var(--ink);color:#fff;font-weight:700;font-size:13px">' + esc(ini(x.code)) + '</span><b>' + esc(x.label) + '</b><span class="small muted">' + esc(DEPT_DOES[x.code] || '') + '</span></div>').join('') + '</div>';
    view.innerHTML = page(h, flowMap() + tiles + detail + reasons + '<div class="grid g2">' + statuses + notify + '</div><h2 style="margin-top:8px">Departments</h2>' + depts);
    wireFlowMap(view);
    view.querySelectorAll('[data-st]').forEach((b) => (b.onclick = () => {
      S.stage = b.dataset.st;
      view.querySelectorAll('[data-st]').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', on); });
      const d = $('#sdetail'); d.outerHTML = detailOf(S.stage); $('#sdetail').style.animation = 'none';
    }));
  }

  // ---------- boot ----------
  async function boot() {
    try {
      S.master = await api('GET', '/api/master');
    } catch (e) {
      $('#view').innerHTML = '<div class="err" style="margin:40px">Cannot reach the server: ' + esc(e.message) + '</div>';
      return;
    }
    if (S.user && !M().users.some((u) => u.id === S.user)) S.user = null;
    window.addEventListener('hashchange', () => { S.boqView = null; S.estView = null; route(); window.scrollTo(0, 0); });
    route();
  }
  boot();
})();
