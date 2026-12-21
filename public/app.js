/* ERP Demo – browser app. Plain JavaScript, no build step.
   All rules live on the server; this file only shows data and sends actions. */
(function () {
  'use strict';

  const S = { master: null, user: localStorage.getItem('erp-user') || null, pages: [], filter: 'all', detail: null, boqView: null };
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
  const PAGES = { dashboard: ['#/dashboard', 'Dashboard'], tenders: ['#/tenders', 'Tenders'], handoffs: ['#/handoffs', 'Ready for Award'], projects: ['#/projects', 'Projects'], cycle: ['#/cycle', 'Workflow'] };
  const can = (pg) => pg === 'dashboard' || pg === 'notifications' || S.pages.includes(pg);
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
    const nav = ['dashboard'].concat(S.pages).map((k) => { const n = (S.waiting || {})[k]; return '<a href="' + PAGES[k][0] + '"' + (k === active ? ' class="on" aria-current="page"' : '') + '>' + PAGES[k][1] + (n ? '<span class="nb">' + n + '</span>' : '') + '</a>'; }).join('');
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
      else if ((m = h.match(/^\/t\/(TND-\d{4}-\d{4})(?:\/(\w+))?$/))) await viewTender(view, m[1], m[2]);
      else view.innerHTML = page(hero({ title: 'Page not found', short: true }), card('', '', '<div class="empty"><a href="' + home() + '">Go to your dashboard</a></div>'));
    } catch (e) {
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
    const rv = (p) => 'PO Rev ' + pad2(p.po.rev);
    const add = (p, o) => out.push({ id: p.id, href: '#/p/' + p.id + (o.tab ? '/' + o.tab : ''), sub: nm(p.name) + ' · ' + nm(p.client), tone: 'navy', rank: 3, kind: 'project', ...o });
    for (const p of list) {
      if (p.status === 'on_hold' && d === 'PM') { add(p, { todo: 'On hold: resume or close', cta: 'Resume', tag: 'On hold', tone: 'ochre', rank: 2, cat: 'hold' }); continue; }
      if (p.status !== 'active') continue;
      if (d === 'PROC') {
        if (p.step === 'procurement_ack') add(p, { todo: 'Acknowledge ' + p.packages.packages + ' released package(s)', cta: 'Acknowledge', tag: 'Released', cat: 'ack' });
        if (p.rfq && p.rfq.cbe) add(p, { todo: 'Enter the CBE result for ' + p.rfq.cbe + ' package(s)', cta: 'CBE result', tab: 'rfq', tag: 'RFQ', cat: 'cbe' });
        if (p.step === 'po' && p.po && p.po.status === 'proc') add(p, { todo: 'Complete ' + rv(p) + ' and send it to Project Control', cta: 'Complete PO', tab: 'po', tag: rv(p), cat: 'po', rank: 2 });
        if (p.vpo && p.vpo.to_issue) add(p, { todo: 'Issue ' + p.vpo.to_issue + ' vendor PO(s): upload the signed PDF sent', cta: 'Issue', tab: 'vpo', tag: 'To issue', tone: 'ochre', cat: 'vpo', rank: 2 });
        if (p.vpo && p.vpo.overdue) add(p, { todo: 'Vendor answer overdue on ' + p.vpo.overdue + ' PO(s): record it or chase the vendor', cta: 'Record answer', tab: 'vpo', tag: 'Overdue', tone: 'rust', cat: 'vpo', rank: 0 });
        if (p.vpo && p.vpo.issued - p.vpo.overdue > 0) add(p, { todo: 'Record the vendor answer on ' + (p.vpo.issued - p.vpo.overdue) + ' issued PO(s)', cta: 'Record answer', tab: 'vpo', tag: 'Issued', cat: 'vpo', rank: 3 });
      }
      if (d === 'TECH' && p.vpo && p.vpo.tech) add(p, { todo: 'Vendor offers another item / model on ' + p.vpo.tech + ' PO(s): accept or not', cta: 'Review', tab: 'vpo', tag: 'Deviation', tone: 'ochre', cat: 'vpo', rank: 1 });
      if (d === 'PM' && p.vpo && p.vpo.pm) add(p, { todo: 'Decide on vendor deviations (' + p.vpo.pm + ' PO(s))', cta: 'Decide', tab: 'vpo', tag: 'Deviation', tone: 'ochre', cat: 'vpo', rank: 1 });
      if ((d === 'PC' || d === 'CPO') && p.step === 'po' && p.po && p.po.status === d.toLowerCase()) add(p, { todo: 'Approve ' + rv(p) + (d === 'CPO' ? ' (final)' : ''), cta: 'Approve', tab: 'po', tag: 'Waiting', cat: 'approve', rank: 2 });
      if (d === 'TECH' && p.rfq && p.rfq.tbe) add(p, { todo: 'Technical review (TBE) of ' + p.rfq.tbe + ' package(s)', cta: 'Review', tab: 'rfq', tag: 'CBE received', cat: 'tbe', rank: 2 });
      if (d === 'PM') {
        if (p.step === 'packaging') add(p, { todo: 'Group the items into packages and release them as RFQ' + (p.packages.unassigned ? ' (' + p.packages.unassigned + ' item(s) left)' : ''), cta: 'Release', tab: 'packages', tag: p.packages.unassigned ? 'Packaging' : 'Drafted', cat: 'release' });
        if (p.rfq && p.rfq.pm) add(p, { todo: 'Final approval of ' + p.rfq.pm + ' package(s)', cta: 'Approve', tab: 'rfq', tag: 'Technically accepted', cat: 'final', rank: 2 });
        if (p.step === 'handover') add(p, { todo: 'All ' + ((p.vpo && p.vpo.binding) || '') + ' vendor POs binding: acknowledge the handover', cta: 'Acknowledge', tag: 'Handover', tone: 'ochre', cat: 'handover', rank: 1 });
        if (p.step === 'ready_for_po') add(p, { todo: 'All packages approved: release the PO', cta: 'Release PO', tag: 'Ready', cat: 'release', rank: 2 });
        if (p.step === 'client_approval' && p.po) {
          if (p.po.status === 'client') add(p, p.po.overdue ? { todo: 'Client answer overdue: record it or chase the consultant', cta: 'Record answer', tab: 'po', tag: daysBetween(p.po.expected_by, today()) + ' d overdue', tone: 'rust', rank: 0, cat: 'client' } : { todo: rv(p) + ' with the client: answer expected by ' + p.po.expected_by, cta: 'Record answer', tab: 'po', tag: 'With the client', cat: 'client', rank: 3 });
          else add(p, { todo: rv(p) + ' approved: send it to the client or mark not needed', cta: 'Send to client', tab: 'po', tag: 'Approved', cat: 'client', rank: 2 });
        }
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
    rfq_completed: 'All packages approved', po_released: 'PO released', po_submitted: 'PO sent for approval', po_approved: 'PO approved', po_completed: 'PO approved (final)', po_rejected: 'PO rejected',
    client_not_needed: 'Client approval not needed', po_sent_to_client: 'PO sent to the client', client_answer: (e) => 'Client answer: ' + (CLIENT_RESULT[e.result] || e.result), po_ready_for_issue: 'Ready for PO issue',
    handover_acknowledged: 'Handover acknowledged', vendor_pos_all_binding: 'Vendor POs binding: handover', vendor_pos_created: 'Vendor POs created', vendor_po_issued: 'Vendor PO issued', vendor_ack: (e) => 'Vendor answer: ' + (VPO_ACK[e.result] || e.result), vendor_tech: 'Technical on vendor deviations', vendor_pm: (e) => 'Deviations ' + (e.result === 'accepted' ? 'accepted' : 'not accepted'), vendor_po_binding: 'Vendor PO binding', vendor_pos_all_binding: 'All vendor POs binding', vendor_po_cancelled: 'Vendor PO cancelled',
  };
  const noteTitle = (e) => { const t = NOTE_TITLE[e.action]; return typeof t === 'function' ? t(e) : t || e.action.replace(/_/g, ' '); };
  const eventText = (x) => (x.kind === 'tender' || x.kind === 'handoff' ? describe(x.event || x) : describeProject(x.event || x));
  const eventTab = (e) => (/^vendor_/.test(e.action) ? 'vpo' : /^(cbe|tbe|pm_|offer|rfq)/.test(e.action) ? 'rfq' : /^(po_|client)/.test(e.action) ? 'po' : /^packages/.test(e.action) ? 'packages' : '');
  const recordHref = (x) => (x.kind === 'handoff' ? (x.project_id && can('projects') ? '#/p/' + x.project_id : '#/handoffs') : x.kind === 'tender' ? '#/t/' + x.record : '#/p/' + x.record + (x.event && eventTab(x.event) ? '/' + eventTab(x.event) : x.deadline ? '/po' : ''));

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
      '<div class="mid"><div class="flow">TENDER → AWARD → PACKAGE → RFQ → PO → APPROVALS → CLIENT → ISSUE</div>' +
      '<h1>Engineered to specification. Delivered on schedule.</h1><p>One workflow from tender to payment. Every department sees only its own work, and every decision is kept.</p></div>' +
      statsDl([['Workflow stages', M().stages.length + '', live + ' live'], ['Active projects', ov.projects.active + '', mUSD(ov.projects.value) + ' M ' + esc(ov.projects.currency || 'USD')], ['Waiting today', ov.waiting + '', 'across all roles']]) + '</section>' +
      '<section class="pick bgpat"><span class="caps muted">' + esc(date) + '</span><h1>Welcome back</h1><p class="muted" style="margin:0;font-size:17px">Choose the department you act as. You can switch at any time from the top bar.</p>' +
      '<div class="roles">' + M().users.map((u) => { const r = ov.roles.find((x) => x.id === u.id) || {}; return '<button class="role" data-u="' + u.id + '"><span class="ini">' + esc(ini(u.department)) + '</span><span><b>' + esc(u.name) + '</b><small>' + esc(ROLE_INFO[u.department][1]) + '</small></span><span class="chip ' + (r.waiting ? 'c-navy2' : 'c-teal') + '">' + (r.waiting ? r.waiting + ' waiting' : 'All clear') + '</span></button>'; }).join('') + '</div>' +
      '<p class="small muted" style="margin-top:18px">Demo with fake data. Each department acts as one person; the server enforces who sees and does what.</p></section></div>';
    view.querySelectorAll('[data-u]').forEach((b) => (b.onclick = () => setUser(b.dataset.u)));
  }

  // ---------- dashboard ----------
  const P_ORDER = ['open', 'packaging', 'procurement_ack', 'rfq', 'ready_for_po', 'po', 'client_approval', 'ready_for_issue'];
  const pStepNo = (p) => (p.step === 'shipping' ? 10 : p.step === 'handover' ? 9 : p.step === 'ready_for_issue' ? 8 : Math.max(1, P_ORDER.indexOf(p.step === 'ready_for_rfq' ? 'rfq' : p.step) + 1));
  const T_ORDER = ['received', 'extract', 'estimation', 'submission'];
  const tStepNo = (t) => (['awarded', 'closed'].includes(t.status) ? 5 : t.status === 'submitted' ? 5 : T_ORDER.indexOf(t.step) + 1);
  const DASH_CATS = {
    BD: [['overdue', 'Overdue', 'rust'], ['extract', 'To extract', 'navy'], ['submit', 'To submit', 'navy'], ['decide', 'Client decisions', 'ochre']],
    PROC: [['estimate', 'Cost estimates', 'navy'], ['ack', 'To acknowledge', 'ochre'], ['cbe', 'CBE results', 'navy'], ['po', 'PO data', 'navy'], ['vpo', 'Vendor POs', 'ochre']],
    TECH: [['tbe', 'Technical reviews', 'navy'], ['vpo', 'Vendor deviations', 'ochre']],
    PM: [['client', 'Client answers', 'rust'], ['open', 'To open', 'ochre'], ['final', 'Final approvals', 'navy'], ['release', 'To release', 'navy'], ['vpo', 'Vendor deviations', 'ochre'], ['handover', 'Handovers', 'ochre']],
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
        { name: 'files', label: 'Tender documents (invitation first)', type: 'files', required: true, help: 'At least one file. The first file is saved as the invitation.' },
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
      D.history.map((e) => '<li><span class="t"><b>' + esc(DEPT_NAME[e.by] || userName(e.by)) + '</b>' + esc(fmtTime(e.at)) + '</span><span>' + esc(describe(e)) + '</span></li>').join('') + '</ul>';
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
      next: ['When every package is approved: Ready for PO (Stage 5, Procurement).'],
    },
    ready_for_po: {
      needs: ['Every package approved by the Project Manager (TBE accepted by Technical).'],
      rules: ['Project Manager only: Release PO.', 'One PO for the whole project, generated from the approved revision of every package (vendor, price, currency, offered item per item; each vendor\'s terms). Nothing is re-entered.', 'Numbered PO-<project>-01 Rev 00; a new revision after every rejection.'],
      next: ['Procurement completes the PO data (Stage 5).'],
    },
    po: {
      needs: ['The PO generated from the approved packages, released by the Project Manager.'],
      rules: ['Procurement completes the PO data from lists: PO or Contract, delivery site, care-of, VAT; and the client contract no.', 'Then Project Control approves, then the CPO (the Project Manager already approved through the packages).', 'Approve: optional note. Reject: reason from the list + comment.', 'Reason about packages / items (price, vendor, payment, delivery, technical): the approver ticks the packages; only those go back to Procurement → Technical → PM; then PM releases the next PO revision.', 'Reason about the PO data (site, care-of, client contract no., VAT, type, other): Procurement edits the next PO revision, which goes to Project Control again.', 'Every PO revision keeps its lines, terms, data and decisions.'],
      next: ['Approved by the CPO: the Project Manager decides on client approval (Stage 7).'],
    },
    client_approval: {
      needs: ['The PO approved by Project Control and the CPO.'],
      rules: ['Project Manager only, per PO: client approval not needed (reason from the list), or sent to the client.', 'Sending: sent date (not in the future) and the date the answer is expected by. The PO PDF of that revision is generated and kept as the document sent. Overdue once the expected date passes.', 'The Project Manager records the client\'s answer with its date and the client\'s file: approved, approved with comments (comment required) or rejected (reason + comment).', 'Rejected: same routes as Project Control / CPO. Package / item reasons (incl. vendor not on the client\'s list) → ticked packages back to RFQ; PO data reasons → Procurement edits the next revision. The new revision goes through Project Control and the CPO again.'],
      next: ['Ready for PO issue & vendor acknowledgement (Stage 8).'],
    },
    ready_for_issue: {
      needs: ['The released project PO revision (approved internally, and by the client when needed).'],
      rules: ['One PO per vendor, made from the released revision: only that vendor\'s items, prices and terms. Number PO-<project no.>-<vendor code>-<packages>.', 'Procurement issues each one: download its PDF, sign / stamp it, upload the file sent with the issue date and the answer expected by. Another PO\'s file is refused. Overdue after the expected date.', 'Procurement records the vendor\'s answer (file required unless it rejects): accepted (binding), accepted with deviations, or rejected (reason).', 'Deviations: item / model to Technical first; then the Project Manager decides on all. Not accepted = rejected.', 'Rejected: that vendor PO is cancelled, its packages go back to RFQ, then a new PO revision through Project Control, the CPO and the client; only the new vendor PO is issued. The others stay as they are.'],
      next: ['When every vendor PO is binding: handover to the Project Manager (Stage 9).'],
    },
    handover: {
      needs: ['Every vendor PO of the project binding (Stage 8). Made automatically: nothing for Procurement to click.'],
      rules: ['Project Manager only: one click confirms receipt of every binding vendor PO, with its deviations. Date and time recorded; note optional.', 'Acknowledge only: nothing goes back to Procurement at this stage.'],
      next: ['Ready for shipping (Stage 10, built later). Procurement and Technical keep read access.'],
    },
    shipping: {
      needs: ['The handover acknowledged by the Project Manager (Stage 9).'],
      rules: ['Stage 10 (Shipping) is not built yet: nothing waits on anyone.'],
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
    const order = [['open', 'Open project', 'Project Manager'], ['packaging', 'Packaging', 'Project Manager'], ['procurement_ack', 'Procurement ack.', 'Procurement'], ['rfq', 'RFQ & evaluation', 'Procurement → Technical → PM'], ['ready_for_po', 'Release PO', 'Project Manager'], ['po', 'PO & approvals', 'Procurement → PC → CPO'], ['client_approval', 'Client approval', 'Project Manager'], ['ready_for_issue', 'Vendor POs', 'Procurement → vendor'], ['handover', 'Handover', 'Project Manager']];
    const idx = { packaging: 1, procurement_ack: 2, ready_for_rfq: 3, rfq: 3, ready_for_po: 4, po: 5, client_approval: 6, ready_for_issue: 7, handover: 8, shipping: 9 }[p.step];
    const PK = D.packages;
    const banners = [];
    if (p.status === 'on_hold') banners.push(banner('hold', 'On hold since ' + esc(p.hold.since), esc(reasonLabel('project_hold', p.hold.reason_code)) + ': ' + esc(p.hold.note)));
    if (p.status === 'closed') banners.push(banner('closed', 'Closed on ' + esc(p.close.date), esc(reasonLabel('project_close', p.close.reason_code)) + ': ' + esc(p.close.note) + '. Closed is final.'));
    if (p.step === 'procurement_ack' && p.status === 'active') banners.push(banner('reminder', 'Waiting for Procurement', PK.current.length + ' package(s) released on ' + esc(PK.released_at.slice(0, 10)) + ' (release ' + PK.release_no + '). <b>Procurement</b> acknowledges them before the RFQ.'));
    if (p.step === 'packaging' && p.status === 'active') banners.push(banner('reminder', 'Packaging · Project Manager', PK.current.length + ' package(s), <b>' + PK.unassigned.length + '</b> item(s) without a package.' + (PK.reopen ? ' Reopened: ' + esc(reasonLabel('package_reopen', PK.reopen.reason_code)) + ': ' + esc(PK.reopen.note) : '')));
    if (p.step === 'rfq' && p.status === 'active' && D.rfq) { const c = D.summary.rfq; banners.push(banner('info', 'RFQ & evaluation · ' + D.rfq.length + ' package(s)', 'With Procurement (CBE result): <b>' + c.cbe + '</b> · Technical (TBE): <b>' + c.tbe + '</b> · PM approval: <b>' + c.pm + '</b> · approved: <b>' + c.approved + '</b>.', tab !== 'rfq' ? '<a class="caps" style="align-self:center;text-decoration:none" href="#/p/' + p.id + '/rfq">Open RFQ →</a>' : '')); }
    if (p.step === 'ready_for_po' && p.status === 'active') banners.push(banner('awarded', 'All ' + D.rfq.length + ' package(s) approved', 'Waiting for the <b>Project Manager</b> to <b>release the PO</b>' + (D.po ? ' (next: ' + esc(D.po.number) + ' Rev ' + pad2(D.po.revisions.length) + ')' : '') + '.'));
    if (p.step === 'po' && p.status === 'active' && D.po) banners.push(banner('info', esc(D.po.current.label), esc(D.po.current.status_label) + '. With <b>' + esc(PO_WHO[D.po.current.with]) + '</b>.', tab !== 'po' ? '<a class="caps" style="align-self:center;text-decoration:none" href="#/p/' + p.id + '/po">Open PO →</a>' : ''));
    if (p.step === 'client_approval' && D.po) { const c = D.po.current; const late = c.status === 'client' && c.client.expected_by < today(); banners.push(c.status === 'client'
      ? banner(late ? 'hold' : 'reminder', late ? 'Client answer overdue · ' + esc(c.label) : 'With the client · ' + esc(c.label), 'Sent to the client on <b>' + esc(c.client.sent_date) + '</b>, answer expected by <b>' + esc(c.client.expected_by) + '</b>' + (late ? ' <span class="badge a-overdue">Overdue</span>' : '') + '. The <b>Project Manager</b> records the answer.', late ? '<span class="big">+' + daysBetween(c.client.expected_by, today()) + ' d</span>' : '')
      : banner('reminder', esc(c.label) + ' approved internally', 'Approved by Project Control and the CPO. The <b>Project Manager</b> decides: send it to the client for approval, or not needed.')); }
    if (D.vendor_pos && p.status === 'active') { const c = D.summary.vpo; const gone = D.vendor_pos.filter((x) => x.status === 'cancelled' && !x.replaced_by);
      gone.forEach((x) => banners.push(banner('hold', esc(x.label) + ' cancelled', esc(nm(company(x.vendor_id)))+ ' ' + (x.cancel.why === 'rejected' ? 'rejected it (' + esc(reasonLabel('vendor_reject', x.cancel.reason_code)) + ')' : 'sent deviations the Project Manager did not accept') + ': “' + esc(x.cancel.comment) + '” ' + x.packages.map((k) => esc(pkgName(k))).join(', ') + ' went back to RFQ; the next PO revision issues only the new vendor PO.', tab !== 'vpo' ? '<a class="caps" style="align-self:center;text-decoration:none" href="#/p/' + p.id + '/vpo">Vendor POs →</a>' : '')));
      banners.push(banner(c.binding === c.total ? 'awarded' : c.overdue ? 'hold' : 'info', 'Vendor POs · binding ' + c.binding + ' / ' + c.total, (c.to_issue ? '<b>' + c.to_issue + '</b> to issue · ' : '') + (c.issued ? '<b>' + c.issued + '</b> waiting for the vendor' + (c.overdue ? ' (<b>' + c.overdue + ' overdue</b>)' : '') + ' · ' : '') + (c.deviations ? '<b>' + c.deviations + '</b> with deviations · ' : '') + (c.binding === c.total ? 'All binding: handed over to the Project Manager (Stage 9).' : 'The project waits until every vendor PO is binding, then goes to the Project Manager.'), tab !== 'vpo' ? '<a class="caps" style="align-self:center;text-decoration:none" href="#/p/' + p.id + '/vpo">Vendor POs →</a>' : '')); }
    if (p.step === 'handover' && p.status === 'active') banners.push(banner('reminder', 'Handover · Project Manager', 'Every vendor PO is binding. The <b>Project Manager</b> acknowledges the handover (one click, note optional). Nothing goes back to Procurement from here.'));
    if (p.handover) banners.push(banner('awarded', 'Handover acknowledged · ' + esc(fmtTime(p.handover.at)), p.handover.vendor_pos.length + ' binding vendor PO(s) received by the Project Manager' + (p.handover.note ? ': ' + esc(p.handover.note) : '') + '. Next: <b>Ready for shipping</b> (Stage 10, not built yet).'));
    if (p.step === 'rfq' && p.status === 'active' && D.po) { const last = D.po.current; const d = lastReject(last); if (d && d.route === 'rfq') banners.push(banner('hold', esc(last.label) + ' rejected by ' + esc(PO_WHO[d.by]), esc(reasonLabel('po_reject', d.reason_code)) + ': “' + esc(d.comment) + '” Back in RFQ: ' + d.packages.map((c) => esc(pkgName(c))).join(', ') + '.')); }

    const tabs = [['overview', 'Overview', ''], ['items', 'Items', p.items.length]].concat(PK ? [['packages', 'Packages', PK.current.length]] : []).concat(D.rfq ? [['rfq', 'RFQ & evaluation', D.rfq.length]] : []).concat(D.po ? [['po', 'PO', 'Rev ' + pad2(D.po.current.rev)]] : []).concat(D.vendor_pos ? [['vpo', 'Vendor POs', D.summary.vpo.binding + '/' + D.summary.vpo.total]] : []).concat([['documents', 'Documents', B.documents.length + D.documents.length], ['history', 'History', D.history.length]]);
    const stage = { packaging: '03 · Package', procurement_ack: '03 · Package', ready_for_rfq: '04 · RFQ & evaluation', rfq: '04 · RFQ & evaluation', ready_for_po: '05 · PO / Contract', po: '05–06 · PO & approvals', client_approval: '07 · Client approval', ready_for_issue: '08 · PO issue & vendor ack.', handover: '09 · Handover to PM', shipping: '10 · Ready for shipping' }[p.step] || '02 · Award';
    const steps = order.map(([k, l, who], i) => ({ label: l, who, state: i < idx ? 'done' : i === idx && p.status === 'active' ? 'on' : '' }));
    const tabName = (tabs.find((x) => x[0] === tab) || [])[1];
    const h = hero({ short: true, crumbs: [['Projects', '#/projects'], [p.id, tab !== 'overview' ? '#/p/' + p.id : null]].concat(tab !== 'overview' && tabName ? [[tabName]] : []), eyebrow: 'Stage ' + esc(stage) });
    view.innerHTML = page(h,
      '<div>' + recHeader({ meta: p.id + ' · from ' + (can('tenders') ? '<a href="#/t/' + p.tender_id + '">' + p.tender_id + '</a>' : p.tender_id), status: pBadge(p.status), title: esc(p.name.replace(/ \(fake\)$/, '')),
        lead: esc(company(p.client_id).replace(/ \(fake\)$/, '')) + ' · contract ' + money(p.contract.value, p.contract.currency) + ' · awarded ' + esc(p.contract.award_date) + ' · estimated cost ' + money(p.estimate_totals.cost),
        money: [['Contract value', moneyBig(p.contract.value, p.contract.currency), true]].concat(D.po ? [['PO value', moneyBig(D.po.current.totals.cost, p.currency)]] : []), steps }) +
      banners.join('') + '<div class="actbar"><span class="lbl">Actions</span><div class="actions" id="acts"></div></div></div>' +
      '<div><div class="tabs">' + tabs.map(([k, l, n]) => '<button class="tab' + (k === tab ? ' on' : '') + '" data-tab="' + k + '">' + esc(l) + (n !== '' ? '<span class="n">' + esc(n) + '</span>' : '') + '</button>').join('') + '</div><div class="' + (tab === 'po' || tab === 'vpo' ? '' : 'panel') + '" id="tabbody"></div></div>', true);
    view.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => (location.hash = '#/p/' + id + '/' + b.dataset.tab)));

    // actions
    const pact = (action, data) => api('POST', '/api/projects/' + id + '/actions/' + action, data || {});
    const defs = [
      ['acknowledge', 'Acknowledge packages', true, () => confirmRun('Acknowledge the released packages?', 'Procurement confirms it received the ' + PK.current.length + ' package(s) of <b>' + esc(p.name) + '</b> (release ' + PK.release_no + '). The project becomes Ready for RFQ.', () => pact('acknowledge'), 'Acknowledged.')],
      ['release_packages', 'Release packages as RFQ →', true, () => confirmRun('Release the packages as RFQ?', PK.current.length + ' package(s): ' + PK.current.map((c) => esc(c.name)).join(', ') + '.<br>This is the RFQ hand-over: packages are locked, <b>Procurement and Technical</b> get access, and once Procurement acknowledges, each package becomes one RFQ. ' + (PK.release_no ? 'Packages whose items changed get the next revision.' : 'First release: Rev 0.'), () => pact('release_packages'), 'Packages released as RFQ. Procurement and Technical notified.')],
      ['release_po', 'Release PO →', true, () => confirmRun('Release the PO?', 'All ' + D.rfq.length + ' package(s) of <b>' + esc(p.name) + '</b> are approved. One PO is generated for the whole project from the approved revisions' + (D.po ? ' (' + esc(D.po.number) + ' Rev ' + String(D.po.revisions.length).padStart(2, '0') + ')' : '') + '. <b>Procurement</b> completes it, then Project Control and the CPO approve.', () => pact('release_po'), 'PO released to Procurement.')],
      ['reopen_packages', 'Reopen packaging', false, () => dlgSimple('Reopen packaging', 'Packages become editable again. Procurement and Technical are notified. Reason and note are mandatory.', [{ name: 'reason_code', label: 'Reason', type: 'select', required: true, options: M().reasons.package_reopen.map((r) => [r.code, r.label]) }, { name: 'note', label: 'Note', type: 'textarea', required: true }], (v) => pact('reopen_packages', v), 'Packaging reopened.')],
      ['ack_handover', 'Acknowledge handover', true, () => { const live = (D.vendor_pos || []).filter((x) => x.status === 'binding');
        dlgSimple('Acknowledge the handover', 'You confirm you received every binding vendor PO of <b>' + esc(p.name) + '</b>. Acknowledge only: nothing goes back to Procurement.' +
          '<div class="tbl-wrap" style="margin-top:10px"><table id="ho-list"><thead><tr><th>Vendor PO</th><th>Vendor</th><th>Deviations accepted</th></tr></thead><tbody>' +
          live.map((x) => '<tr><td class="mono">' + esc(x.label) + '</td><td>' + esc(nm(company(x.vendor_id))) + '</td><td>' + (x.ack && x.ack.deviations && x.ack.deviations.length ? esc(x.ack.deviations.map(devName).join(', ')) : '<span class="muted">none</span>') + '</td></tr>').join('') + '</tbody></table></div>',
          [{ name: 'note', label: 'Note (optional)', type: 'textarea' }], (v) => pact('ack_handover', { note: v.note }), 'Handover acknowledged.', 'Acknowledge'); }],
      ['resume', 'Resume', true, () => dlgSimple('Resume project', 'On hold because: <b>' + esc(reasonLabel('project_hold', p.hold.reason_code)) + '</b>. The project returns to where it was.', [{ name: 'note', label: 'Resume note', type: 'textarea', required: true }], (v) => pact('resume', v), 'Project resumed.')],
      ['hold', 'Put on hold', false, () => dlgSimple('Put project on hold', 'Reason and note are mandatory.', [{ name: 'reason_code', label: 'Reason', type: 'select', required: true, options: M().reasons.project_hold.map((r) => [r.code, r.label]) }, { name: 'note', label: 'Note', type: 'textarea', required: true }], (v) => pact('hold', v), 'Project on hold.')],
      ['close', 'Close project', false, () => dlgSimple('Close project', '<b>Closed is final.</b> Reason and note are mandatory.', [{ name: 'reason_code', label: 'Reason', type: 'select', required: true, options: M().reasons.project_close.map((r) => [r.code, r.label]) }, { name: 'note', label: 'Note', type: 'textarea', required: true }], (v) => pact('close', v), 'Project closed.')],
    ].filter(([k]) => D.actions.includes(k));
    const box = $('#acts');
    if (D.actions.includes('save_packages') && tab !== 'packages') defs.unshift(['save_packages', 'Group items into packages', true, () => (location.hash = '#/p/' + id + '/packages')]);
    if (['save_po', 'po_decision', 'client_not_needed', 'send_to_client', 'client_answer'].some((k) => D.actions.includes(k)) && tab !== 'po') defs.unshift(['po', 'Your work is in the PO →', true, () => (location.hash = '#/p/' + id + '/po')]);
    if (['issue_vendor_po', 'vendor_ack', 'vendor_tech', 'vendor_pm'].some((k) => D.actions.includes(k)) && tab !== 'vpo') defs.unshift(['vpo', 'Your work is in Vendor POs →', true, () => (location.hash = '#/p/' + id + '/vpo')]);
    if (['save_cbe', 'tbe', 'pm_decision'].some((k) => D.actions.includes(k)) && tab !== 'rfq') defs.unshift(['rfq', 'Your work is in RFQ & evaluation →', true, () => (location.hash = '#/p/' + id + '/rfq')]);
    box.innerHTML = defs.length ? defs.map(([k, l, pr], i) => '<button class="btn' + (pr ? ' primary' : '') + (k === 'close' ? ' danger' : '') + '" data-i="' + i + '">' + esc(l) + '</button>').join('') : (D.actions.length ? '<span class="muted">Your work is in this tab, below.</span>' : '<span class="muted">None for ' + esc(me().name) + ' on this project now.</span>');
    box.querySelectorAll('[data-i]').forEach((b) => (b.onclick = defs[b.dataset.i][3]));

    const el = $('#tabbody');
    const li = (a) => '<ul>' + a.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    if (tab === 'items') {
      el.innerHTML = '<p class="small muted" style="margin-top:0">Awarded BOQ Rev ' + p.contract.boq_rev + ' with the estimated cost from the tender. Budget: to be decided with Project Control.</p><div class="tbl-wrap"><table><thead><tr><th>Item</th><th>Description</th><th>Discipline</th><th class="num">Qty</th><th>Unit</th><th class="num">Est. unit cost</th><th class="num">Est. total</th></tr></thead><tbody>' +
        p.items.map((l) => '<tr><td class="mono">' + esc(l.item_no) + '</td><td>' + esc(l.description) + '</td><td>' + esc(label('disciplines', l.discipline)) + '</td><td class="num">' + qtyFmt(l.qty) + '</td><td>' + esc(l.unit) + '</td><td class="num">' + money(l.est_unit_cost) + '</td><td class="num">' + money(l.est_total_cost) + '</td></tr>').join('') +
        '</tbody><tfoot><tr><td colspan="6">Items</td><td class="num">' + money(p.estimate_totals.items_cost) + '</td></tr>' + (p.design ? '<tr><td colspan="6">Engineering design (' + p.design.lines.length + ' line(s))</td><td class="num">' + money(p.design.total) + '</td></tr>' : '') + '<tr><td colspan="6">Estimated cost</td><td class="num">' + money(p.estimate_totals.cost, p.currency) + '</td></tr></tfoot></table></div>';
    } else if (tab === 'po' && D.po) {
      poTab(el, p, D, pact);
    } else if (tab === 'vpo' && D.vendor_pos) {
      vendorPoTab(el, p, D, pact);
    } else if (tab === 'rfq' && D.rfq) {
      rfqTab(el, p, D, pact);
    } else if (tab === 'packages' && PK) {
      packagesTab(el, p, PK, D.actions.includes('save_packages'), pact);
    } else if (tab === 'documents') {
      el.innerHTML = '<h2>Project documents</h2>' + (D.documents.length ? '<div class="tbl-wrap"><table style="margin-top:8px"><thead><tr><th>Doc</th><th>Type</th><th>Name</th><th>For</th><th>Uploaded by</th><th>When</th></tr></thead><tbody>' +
        D.documents.map((d) => '<tr><td class="mono">' + d.id + '</td><td>' + esc({ vendor_offer: 'Vendor offer', tbe: 'TBE', po_pdf: 'PO sent to client', client_answer: 'Client answer', vendor_po: 'PO sent to vendor', vendor_ack: 'Vendor answer' }[d.type] || d.type) + '</td><td><a href="/api/projects/' + p.id + '/documents/' + d.id + '?as=' + S.user + '">' + esc(d.name) + '</a></td><td class="small">' + (d.package ? esc(pkgName(d.package)) + ' · Rev ' + d.rev + (d.vendor_id ? ' · ' + esc(company(d.vendor_id)) : '') : d.po_rev !== undefined ? (D.po ? esc(D.po.number) + ' ' : 'PO ') + 'Rev ' + String(d.po_rev).padStart(2, '0') + (d.ref_check === 'matched' ? ' · reference ✓' : d.ref_check === 'not_found' ? ' · reference not found' : '') : '<span class="muted">–</span>') + '</td><td>' + esc(userName(d.uploaded_by)) + '</td><td class="nowrap">' + esc(fmtTime(d.uploaded_at)) + '</td></tr>').join('') + '</tbody></table></div>' : '<p class="muted small">None yet (vendor offers and TBE files are added in RFQ & evaluation).</p>') +
        '<h2 style="margin-top:18px">From the tender (read-only)</h2><div class="tbl-wrap"><table style="margin-top:8px"><thead><tr><th>Doc</th><th>Type</th><th>Name</th></tr></thead><tbody>' +
        B.documents.map((d) => '<tr><td class="mono">' + d.id + '</td><td>' + esc(d.type) + '</td><td><a href="/api/tenders/' + p.tender_id + '/documents/' + d.id + '?as=' + S.user + '">' + esc(d.name) + '</a></td></tr>').join('') + '</tbody></table></div>';
    } else if (tab === 'history') {
      el.innerHTML = '<ul class="hist">' + D.history.map((e) => '<li><span class="t"><b>' + esc(DEPT_NAME[e.by] || userName(e.by)) + '</b>' + esc(fmtTime(e.at)) + '</span><span>' + esc(describeProject(e)) + '</span></li>').join('') + '</ul>';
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
        rfq_completed: 'All ' + e.packages + ' package(s) approved. Ready for PO: Project Manager releases it.',
        po_released: e.po + ' Rev ' + String(e.rev).padStart(2, '0') + ' released to Procurement: ' + Object.entries(e.packages || {}).map(([k, v]) => pkgName(k) + ' Rev ' + v).join(', ') + ', value ' + money(e.cost, e.currency) + '.',
        po_submitted: e.po + ' Rev ' + String(e.rev).padStart(2, '0') + ' completed and sent to Project Control (' + money(e.cost, e.currency) + ').',
        po_approved: e.po + ' Rev ' + String(e.rev).padStart(2, '0') + ' approved by ' + PO_WHO[e.role] + (e.comment ? ': ' + e.comment.replace(/\.$/, '') : '') + (e.role === 'PC' ? '. Sent to the CPO.' : '.'),
        po_completed: e.po + ' Rev ' + String(e.rev).padStart(2, '0') + ' approved by Project Control and the CPO. The Project Manager decides on client approval.',
        client_not_needed: e.po + ' Rev ' + String(e.rev).padStart(2, '0') + ': client approval not needed: ' + reasonLabel('client_not_needed', e.reason_code) + (e.note ? ': ' + e.note.replace(/\.$/, '') : '') + '.',
        po_sent_to_client: e.po + ' Rev ' + String(e.rev).padStart(2, '0') + ' sent to the client on ' + e.sent_date + ' (PO PDF ' + e.doc_id + (e.ref_check === 'matched' ? ', reference checked' : e.ref_check === 'not_found' ? ', reference not found in the file' : '') + '), answer expected by ' + e.expected_by + (e.note ? ': ' + e.note.replace(/\.$/, '') : '') + '.',
        client_answer: 'Client answer on ' + e.po + ' Rev ' + String(e.rev).padStart(2, '0') + ' (' + e.date + (e.doc_id ? ', ' + e.doc_id : ', no file') + '): ' + CLIENT_RESULT[e.result] + (e.comment ? ': ' + e.comment.replace(/\.$/, '') : '') + '.',
        po_ready_for_issue: e.po + ' Rev ' + String(e.rev).padStart(2, '0') + ' released for PO issue (Stage 8).',
        vendor_pos_created: 'Vendor POs made from ' + e.po + ' Rev ' + String(e.rev).padStart(2, '0') + ': ' + (Array.isArray(e.vendor_pos) ? e.vendor_pos : []).map((x) => x.label + ' (' + nm(company(x.vendor_id)) + ')').join(', ') + '.',
        vendor_po_issued: e.vendor_po + ' issued to ' + nm(company(e.vendor_id)) + ' on ' + e.date + ' (' + e.doc_id + (e.ref_check === 'matched' ? ', reference checked' : ', reference not found in the file') + '), answer expected by ' + e.expected_by + '.',
        vendor_ack: 'Vendor answer on ' + e.vendor_po + ' (' + e.date + (e.doc_id ? ', ' + e.doc_id : ', no file') + '): ' + (VPO_ACK[e.result] || e.result) + (Array.isArray(e.deviations) ? ' (' + e.deviations.map(devName).join(', ') + ')' : '') + (e.reason_code ? ': ' + reasonLabel('vendor_reject', e.reason_code) : '') + (e.comment ? ': ' + e.comment.replace(/\.$/, '') : '') + '.',
        vendor_tech: 'Technical on the item / model deviation of ' + e.vendor_po + ': ' + (e.result === 'accepted' ? 'acceptable' : 'not acceptable') + (e.comment ? ': ' + e.comment.replace(/\.$/, '') : '') + '. Project Manager decides.',
        vendor_pm: 'Project Manager ' + (e.result === 'accepted' ? 'accepted' : 'did not accept') + ' the deviations on ' + e.vendor_po + (e.comment ? ': ' + e.comment.replace(/\.$/, '') : '') + '.',
        vendor_po_binding: e.vendor_po + ' is binding' + (e.deviations ? ' with deviations (' + e.deviations.map(devName).join(', ') + ')' : '') + '.',
        vendor_pos_all_binding: 'All ' + e.count + ' vendor POs are binding: handover to the Project Manager.',
        handover_acknowledged: 'Project Manager acknowledged the handover of ' + e.count + ' binding vendor PO(s)' + (Array.isArray(e.vendor_pos) ? ': ' + e.vendor_pos.join(', ') : '') + (e.note ? '. Note: ' + e.note : '') + '. Next: ready for shipping (Stage 10).',
        vendor_po_cancelled: e.vendor_po + ' cancelled (' + (e.why === 'rejected' ? 'vendor rejected it' : 'deviations not accepted') + '). Back to RFQ: ' + (Array.isArray(e.packages) ? e.packages : []).map(pkgName).join(', ') + (e.withdrawn_po_rev !== null && e.withdrawn_po_rev !== undefined ? '. PO Rev ' + String(e.withdrawn_po_rev).padStart(2, '0') + ' in progress withdrawn' : '') + '.',
        po_rejected: e.po + ' Rev ' + String(e.rev).padStart(2, '0') + ' rejected by ' + PO_WHO[e.role] + ': ' + reasonLabel('po_reject', e.reason_code) + ': ' + e.comment + (e.route === 'rfq' ? '. Back to RFQ: ' + (e.packages || []).map((c) => pkgName(c)).join(', ') + ' (Procurement → Technical → PM).' : '. Procurement edits Rev ' + String(e.next_rev).padStart(2, '0') + '.'),
        packages_saved: Array.isArray(e.changes) && 'Packages updated: ' + e.changes.map((c) => 'item ' + c.item_no + ' ' + (c.from ? pkgName(c.from) : '(none)') + ' → ' + (c.to ? pkgName(c.to) : '(none)')).join('; ') + '.',
        packages_released: Array.isArray(e.packages) && 'Release ' + e.release_no + ': ' + e.packages.map((x) => pkgName(x.code) + (x.change === 'cancelled' ? ' cancelled' : ' Rev ' + x.rev + ' (' + x.change + ', ' + x.items + ' item(s))')).join('; ') + '. Procurement and Technical notified.',
        packages_reopened: 'Packaging reopened: ' + reasonLabel('package_reopen', e.reason_code) + ': ' + e.note + '. Procurement and Technical notified.',
      }[e.action] || (e.action === 'status_changed' ? (e.to === 'on_hold' ? 'On hold: ' + reasonLabel('project_hold', e.reason_code) + ': ' + e.note : e.to === 'closed' ? 'Closed: ' + reasonLabel('project_close', e.reason_code) + ': ' + e.note : 'Resumed after ' + e.hold_days + ' day(s): ' + e.note) : e.action));
  }

  // ---------- Stage 5/6: PO / Contract and PO approvals ----------
  function poTab(el, p, D, pact) {
    const PO = D.po; const cur = PO.current;
    if (!S.poRev || S.poRev.id !== p.id) S.poRev = { id: p.id, rev: null };
    const v = (S.poRev.rev === null ? cur : PO.revisions.find((r) => r.rev === S.poRev.rev)) || cur;
    const isCur = v === cur;
    const editable = isCur && v.status === 'proc' && D.actions.includes('save_po');
    const canDecide = isCur && ['pc', 'cpo'].includes(v.status) && D.actions.includes('po_decision');
    const pad = (n) => String(n).padStart(2, '0');
    const ok = (r) => r === 'approved';
    const dec = (o, waiting) => (o ? '<b style="color:' + (ok(o.result) ? 'var(--ok)' : 'var(--warn)') + '">' + esc(o.result) + '</b> ' + esc(fmtTime(o.at)) + (o.reason_code ? '<div><b>' + esc(reasonLabel('po_reject', o.reason_code)) + '</b>: ' + esc(o.comment) + '</div>' + (o.route === 'rfq' ? '<div class="muted">Back to RFQ: ' + o.packages.map((c) => esc(pkgName(c))).join(', ') + '</div>' : '<div class="muted">Procurement edits the next revision</div>') : (o.comment ? '<div>' + esc(o.comment) + '</div>' : '')) : '<span class="muted">' + waiting + '</span>');
    const pdfUrl = (r) => '/api/projects/' + p.id + '/po.pdf?rev=' + r.rev + '&as=' + S.user;
    const docUrl = (docId) => '/api/projects/' + p.id + '/documents/' + docId + '?as=' + S.user;
    const refTxt = (c) => (c.ref_check === 'matched' ? ' <span class="badge s-awarded" title="The uploaded PDF carries the reference of this revision">✓ ' + esc(c.ref || '') + '</span>' : c.ref_check === 'not_found' ? ' <span class="badge a-overdue" title="No PO reference found in the file (e.g. a scanned copy): check it by eye">reference not found</span>' : '');
    const overdue = (c) => c && c.needed && !c.answer && c.expected_by < today();
    const clientCell = (r) => { const c = r.client;
      if (!c) return '<span class="muted">' + (r.status === 'approved' ? 'PM to decide' : '–') + '</span>';
      if (!c.needed) return 'Not needed<div class="muted">' + esc(reasonLabel('client_not_needed', c.reason_code)) + '</div>';
      const a = c.answer;
      return 'Sent ' + esc(c.sent_date) + ' · PO PDF <a href="' + docUrl(c.doc_id) + '">' + c.doc_id + '</a>' + refTxt(c) + '<div class="muted">expected by ' + esc(c.expected_by) + (overdue(c) ? ' <span class="badge a-overdue">Overdue</span>' : '') + '</div>' +
        (a ? '<div><b style="color:' + (a.result === 'rejected' ? 'var(--warn)' : 'var(--ok)') + '">' + esc(CLIENT_RESULT[a.result]) + '</b> ' + esc(a.date) + (a.doc_id ? ' · answer <a href="' + docUrl(a.doc_id) + '">' + a.doc_id + '</a>' : ' · <span class="muted">no file</span>') + '</div>' + (a.reason_code ? '<div><b>' + esc(reasonLabel('po_reject', a.reason_code)) + '</b>: ' + esc(a.comment) + '</div>' + (a.route === 'rfq' ? '<div class="muted">Back to RFQ: ' + a.packages.map((c2) => esc(pkgName(c2))).join(', ') + '</div>' : '<div class="muted">Procurement edits the next revision</div>') : (a.comment ? '<div>' + esc(a.comment) + '</div>' : '')) : '<div class="muted">waiting for the answer</div>'); };
    const badge = (r) => '<span class="badge ' + (['approved', 'released'].includes(r.status) ? 's-awarded' : r.status === 'rejected' ? 's-closed' : 's-tendering') + '">' + esc(r.status_label) + '</span>';
    const revTable = '<section class="card reg"><div class="card-h"><h2>Revisions <span class="n2">· ' + PO.revisions.length + '</span></h2><span class="r">Click a revision to see it</span></div><div class="tbl-wrap"><table id="po-revs"><thead><tr><th>Rev</th><th>Made</th><th>Sent by Procurement</th><th class="num">Value (' + esc(p.currency) + ')</th><th>Project Control</th><th>CPO</th><th>Client</th><th>Status</th><th></th></tr></thead><tbody>' +
      PO.revisions.slice().reverse().map((r) => { const shown = r === v; return '<tr class="click" data-rev="' + r.rev + '"' + (shown ? ' class="click sel"' : '') + '><td class="mono nowrap">Rev ' + pad(r.rev) + '</td><td class="small">' + esc(fmtTime(r.created_at)) + '<div class="muted">' + (r.edit_of !== undefined ? 'Edit of Rev ' + pad(r.edit_of) + ' (PO data)' : 'Released by ' + esc(userName(r.created_by)) + ': ' + Object.entries(r.source).map(([k, x]) => esc(x.name) + ' Rev ' + x.cbe_rev).join(', ')) + '</div></td><td class="small">' + (r.submitted_at ? esc(fmtTime(r.submitted_at)) : '<span class="muted">–</span>') + '</td><td class="num">' + money(r.totals.cost) + '</td><td class="small">' + dec(r.pc, r.status === 'proc' ? '–' : 'waiting') + '</td><td class="small">' + dec(r.cpo, r.status === 'cpo' ? 'waiting' : '–') + '</td><td class="small">' + clientCell(r) + '</td><td>' + badge(r) + '</td><td class="small nowrap"><a href="' + pdfUrl(r) + '" target="_blank" data-pdf="1">PDF</a> · ' + (shown ? '<b>shown</b>' : 'view →') + '</td></tr>'; }).join('') + '</tbody></table></div></section>';

    const F = v.fields;
    const fsel = (name, list, val) => '<select name="' + name + '"><option value="">– select –</option>' + M()[list].map((x) => '<option value="' + x.code + '"' + (x.code === val ? ' selected' : '') + '>' + esc(x.label) + '</option>').join('') + '</select>';
    const fieldRows = [
      ['PO type', editable ? fsel('type', 'po_types', F.type) : esc(F.type ? label('po_types', F.type) : '–')],
      ['Delivery site', editable ? fsel('site', 'delivery_sites', F.site) : esc(F.site ? label('delivery_sites', F.site) : '–')],
      ['Care of', editable ? fsel('care_of', 'care_of', F.care_of) : esc(F.care_of ? label('care_of', F.care_of) : '–')],
      ['Client contract / order no.', editable ? '<input name="client_contract_no" maxlength="60" placeholder="the client\'s own reference, e.g. NWA-C-2026-045" value="' + esc(F.client_contract_no || '') + '">' : esc(F.client_contract_no || '–')],
      ['VAT', editable ? fsel('vat', 'vat', F.vat) : esc(F.vat ? label('vat', F.vat) : '–')],
    ];
    const prevRev = PO.revisions.find((r) => r.rev === v.edit_of);
    const changed = (k) => prevRev && (prevRev.fields || {})[k] !== F[k] && v.edit_of !== undefined;
    const FKEY = ['type', 'site', 'care_of', 'client_contract_no', 'vat'];
    const fieldsBox = '<section class="card reg"><div class="card-h"><h2>PO data</h2>' + (editable ? '<span class="r">You complete these</span>' : '') + '</div><div class="card-b" id="po-fields">' + (editable
      ? '<div style="display:flex;flex-direction:column;gap:12px">' + fieldRows.map(([l, h]) => '<label class="field"><span>' + l + '</span>' + h + '</label>').join('') + '</div>'
      : '<dl class="stack">' + fieldRows.map(([l, h], i) => '<div' + (changed(FKEY[i]) ? ' class="chg"' : '') + '><dt>' + l + (changed(FKEY[i]) ? ' · changed in Rev ' + pad(v.rev) : '') + '</dt><dd>' + (changed(FKEY[i]) ? '<b>' + h + '</b> <s class="muted">' + esc(FKEY[i] === 'client_contract_no' ? prevRev.fields[FKEY[i]] || '' : prevRev.fields[FKEY[i]] ? label({ type: 'po_types', site: 'delivery_sites', care_of: 'care_of', vat: 'vat' }[FKEY[i]], prevRev.fields[FKEY[i]]) : '–') + '</s>' : h) + '</dd></div>').join('') + '</dl>') + '</div></section>';

    const T = v.totals;
    const diff = (a, b) => '<span style="color:' + (a > b ? 'var(--warn)' : 'var(--ok)') + '">' + (a > b ? '+' : '') + money(a - b) + (b ? ' (' + (a > b ? '+' : '') + Math.round(((a - b) / b) * 1000) / 10 + '%)' : '') + '</span>';
    const dv = T.cost - T.est_cost;
    const kpis = '<div class="grid g4">' +
      '<div class="kpi static dark"><span class="l">PO value</span><span class="n" style="font-size:34px">' + money(T.cost) + '<small>' + esc(p.currency) + '</small></span></div>' +
      '<div class="kpi static"><span class="l">vs tender estimate</span><span class="n" style="font-size:34px;color:' + (dv > 0 ? 'var(--rust-d)' : 'var(--teal)') + '">' + (dv > 0 ? '+' : '−') + money(Math.abs(dv)) + '<small>' + esc(p.currency) + '</small></span><span class="s">Estimate ' + money(T.est_cost, p.currency) + (T.est_cost ? ' · ' + (dv > 0 ? '+' : '') + Math.round((dv / T.est_cost) * 1000) / 10 + '%' : '') + '</span></div>' +
      '<div class="kpi static"><span class="l">Contract value</span><span class="n" style="font-size:34px">' + kfmt(T.contract_value) + '<small>' + esc(p.currency) + '</small></span></div>' +
      '<div class="kpi static"><span class="l">Left from contract value</span><span class="n" style="font-size:34px">' + money(T.contract_value - T.cost) + '<small>' + esc(p.currency) + '</small></span><span class="bar"><i style="width:' + Math.max(0, Math.min(100, Math.round(((T.contract_value - T.cost) / (T.contract_value || 1)) * 100))) + '%"></i></span></div></div>';

    const pkgs = Object.keys(v.source);
    const lines = '<section class="card reg"><div class="card-h"><h2>Items by package</h2><span class="r">Each from its approved CBE revision</span></div><div class="tbl-wrap"><table id="po-lines"><thead><tr><th>Item</th><th>Description</th><th class="num">Qty</th><th>Unit</th><th>Vendor</th><th class="num">Unit price</th><th>Cur.</th><th class="num">Total</th><th class="num">Cost (' + esc(p.currency) + ')</th></tr></thead><tbody>' +
      pkgs.map((code) => '<tr style="background:var(--tint)"><td colspan="8"><b style="color:var(--navy)">' + esc(v.source[code].name) + '</b> <span class="small muted">' + esc(p.id + '-' + code) + ' · approved CBE Rev ' + v.source[code].cbe_rev + '</span></td><td class="num"><b>' + money(T.by_package[code]) + '</b></td></tr>' +
        v.lines.filter((l) => l.package === code).map((l) => { const o = l.offered; const alt = o && o.as === 'alternative'; return '<tr' + (alt ? ' style="background:var(--ochre-bg)"' : '') + '><td class="mono">' + esc(l.item_no) + '</td><td>' + esc(l.description) + (o ? '<div class="small" style="' + (alt ? 'color:var(--warn)' : '') + '">' + (alt ? '<b>Alternative:</b> ' + esc(o.description) + '<br>' : '') + (o.make_model ? 'Make / model: <b>' + esc(o.make_model) + '</b>' : '') + '</div>' : '') + '</td><td class="num">' + qtyFmt(l.qty) + '</td><td>' + esc(l.unit) + '</td><td>' + esc(company(l.vendor_id)) + '</td><td class="num">' + money(l.unit_price) + '</td><td>' + esc(l.currency) + (l.currency !== p.currency ? '<div class="small muted">@ ' + l.rate + '</div>' : '') + '</td><td class="num">' + money(l.total) + '</td><td class="num">' + money(l.cost) + '</td></tr>'; }).join('')).join('') +
      '</tbody><tfoot><tr><td colspan="8">PO value</td><td class="num">' + money(T.cost) + '</td></tr></tfoot></table></div></section>';
    const vendors = '<section class="card reg"><div class="card-h"><h2>Vendor terms</h2><span class="r">From the approved CBE result</span></div><div class="vcards" id="po-vendors" style="border:0">' +
      v.vendors.map((x) => '<div><h4>' + esc(x.package) + ' · ' + esc(company(x.vendor_id)) + '</h4><p><b>Delivery</b> ' + esc(deliveryText(x.delivery) || '–') + '</p><p><b>Payment</b> ' + esc(paymentText(x.payment_terms) || '–') + '</p><p><b>Incoterm</b> ' + esc(x.incoterm || '–') + ' · origin ' + esc(x.origin || '–') + '</p><p><b>Valid</b> until ' + esc(x.validity || '–') + '</p><p><b>Value</b> ' + money(v.lines.filter((l) => l.package === x.package && l.vendor_id === x.vendor_id).reduce((a, l) => a + l.cost, 0), p.currency) + '</p><p>' + (x.offer_doc_id ? '<a href="/api/projects/' + p.id + '/documents/' + x.offer_doc_id + '?as=' + S.user + '">Offer ' + esc(x.offer_ref || x.offer_doc_id) + '</a>' : 'Offer ' + esc(x.offer_ref || '–')) + ' · ' + esc(x.offer_date || '') + '</p></div>').join('') + '</div></section>';
      v.vendors.map((x) => '<tr><td>' + esc(pkgName(x.package)) + '</td><td><b>' + esc(company(x.vendor_id)) + '</b></td><td class="small">' + esc(x.offer_ref || '') + ' · ' + esc(x.offer_date || '') + (x.offer_doc_id ? '<br><a href="/api/projects/' + p.id + '/documents/' + x.offer_doc_id + '?as=' + S.user + '">' + x.offer_doc_id + '</a>' : '') + '</td><td class="small">' + esc(deliveryText(x.delivery)) + '</td><td class="small">' + esc(paymentText(x.payment_terms)) + '</td><td>' + esc(x.incoterm || '') + '</td><td>' + esc(x.origin || '') + '</td><td class="nowrap">' + esc(x.validity || '') + '</td><td class="num">' + money(v.lines.filter((l) => l.package === x.package && l.vendor_id === x.vendor_id).reduce((a, l) => a + l.cost, 0)) + '</td></tr>').join('') + '</tbody></table></div>';

    const btns = [];
    if (editable) btns.push('<button class="btn primary block" id="po-submit">Send to Project Control →</button>', '<button class="btn block" id="po-save">Save</button>');
    const canNotNeeded = isCur && v.status === 'approved' && D.actions.includes('client_not_needed');
    const canSend = isCur && v.status === 'approved' && D.actions.includes('send_to_client');
    const canAnswer = isCur && v.status === 'client' && D.actions.includes('client_answer');
    if (canSend) btns.push('<button class="btn primary block" id="cl-send">Send to the client for approval →</button>');
    if (canNotNeeded) btns.push('<button class="btn block" id="cl-skip">Client approval not needed</button>');
    if (canAnswer) btns.push('<button class="btn primary block" id="cl-answer">Record the client\'s answer</button>');
    if (canDecide) btns.push('<button class="btn primary block" id="po-ok">Approve' + (v.status === 'pc' ? ': send to the CPO →' : ' (final)') + '</button>', '<button class="btn block" id="po-no">Reject</button>');
    const last = PO.revisions[PO.revisions.length - 2];
    const prevNote = isCur && v.status === 'proc' && v.edit_of !== undefined && last ? (() => { const d = lastReject(last); return d ? '<div class="alert reminder"><b>Rev ' + pad(last.rev) + ' rejected by ' + esc(PO_WHO[d.by]) + '</b>: ' + esc(reasonLabel('po_reject', d.reason_code)) + ': ' + esc(d.comment) + '. Fix the PO data and send it again.</div>' : ''; })() : '';

    // Between a package rejection and the next release, the next revision doesn't exist yet: say where it is.
    const nextNote = cur.status === 'rejected' && cur.route !== 'po' ? (() => { const d = lastReject(cur); const nx = 'Rev ' + pad(cur.rev + 1);
      if (p.step === 'ready_for_po') return '<div class="alert reminder" id="po-next"><b>Next: ' + esc(PO.number) + ' ' + nx + '.</b> The packages sent back are approved again. Waiting for the <b>Project Manager</b> to <b>Release PO →</b> (button above); then Procurement → Project Control → CPO' + (d && d.by === 'CLIENT' ? ' → Project Manager sends it to the client again' : '') + '.</div>';
      if (p.step === 'rfq' && d) return '<div class="alert hold" id="po-next"><b>' + nx + ' not made yet.</b> Rev ' + pad(cur.rev) + ' was rejected by ' + esc(PO_WHO[d.by]) + '; ' + d.packages.map((c) => esc(pkgName(c))).join(', ') + ' went back to RFQ & evaluation (Procurement → Technical → Project Manager). Once approved, the Project Manager releases ' + nx + '.</div>';
      return ''; })() : '';
    // Flow of this revision: Procurement → Project Control → CPO → Client → Approved
    const rej = lastReject(v);
    const FLOW = [['proc', 'Procurement'], ['pc', 'Project Control'], ['cpo', 'CPO'], ['client', 'Client'], ['released', 'Ready for issue']];
    const at = { proc: 0, pc: 1, cpo: 2, approved: 3, client: 3, released: 4, withdrawn: -1 }[v.status];
    const rejAt = rej ? { PC: 1, CPO: 2, CLIENT: 3 }[rej.by] : -1;
    const flow = '<div class="steps" style="margin-top:0;min-width:min(100%,560px)">' + FLOW.map(([k, l], i) => { const st = v.status === 'rejected' ? (i < rejAt ? 'done' : i === rejAt ? 'rej' : '') : i < at || v.status === 'released' ? 'done' : i === at ? 'on' : '';
      const cl = k === 'client' && v.client && !v.client.needed ? 'Not needed' : k === 'client' && v.status === 'approved' ? 'PM decides' : '';
      return '<div class="step ' + (st === 'rej' ? '' : st) + '"' + (st === 'rej' ? ' style="border-top-color:var(--rust);background:var(--rust-bg)"' : '') + '><span class="k"' + (st === 'rej' ? ' style="color:var(--rust-d)"' : '') + '>' + (st === 'done' ? 'Done' : st === 'on' ? 'Now' : st === 'rej' ? 'Rejected' : 'Next') + '</span><b>' + l + '</b>' + (cl ? '<span class="who">' + cl + '</span>' : '') + '</div>'; }).join('') + '</div>';
    const head = '<section class="rec reg"><div class="rec-top"><div style="flex:1 1 420px;min-width:0"><div class="meta">' + esc(p.id) + ' · ' + esc(p.name.replace(/ \(fake\)$/, '')) + ' · ' + esc(company(p.client_id).replace(/ \(fake\)$/, '')) + ' ' + badge(v) + '</div><h1>' + esc(PO.number) + ' <span class="acc">Rev ' + pad(v.rev) + '</span></h1><div class="lead">One PO per project, generated from the approved packages ' + pkgs.join(', ') + '. <a class="btn sm" id="po-pdf" target="_blank" href="' + pdfUrl(v) + '">Download PDF</a></div></div>' + flow + '</div></section>';
    const rejNote = rej && isCur && v.status !== 'proc' && !nextNote ? banner('hold', 'Rev ' + pad(v.rev) + ' rejected · by ' + esc(PO_WHO[rej.by]), esc(reasonLabel('po_reject', rej.reason_code)) + ': “' + esc(rej.comment) + '”') : '';
    const whoAmI = me().name;
    const actionBox = btns.length ? '<section class="actionbox"><span class="ah">Your action · ' + esc(whoAmI) + '</span><p>' + esc(editable ? (v.edit_of !== undefined ? 'Fix the PO data flagged in Rev ' + pad(v.edit_of) + ', then send it to Project Control.' : 'Complete the PO data, then send the PO to Project Control.') : canDecide ? 'Review the PO and its PDF, then approve or reject.' : canAnswer ? 'Record the client\'s answer when it arrives, with its file.' : 'Approved internally. Send it to the client for approval, or mark it not needed.') + '</p>' + btns.join('') + '</section>'
      : '<section class="actionbox"><span class="ah">Status</span><p>' + esc(v.status_label) + (v.with ? ' · with <b>' + esc(PO_WHO[v.with] || v.with) + '</b>' : '') + '.</p></section>';
    const clientBox = v.client ? '<section class="card reg' + (overdue(v.client) ? ' rule" style="border-top-color:var(--rust)' : '') + '"><div class="card-h"><h2>' + (v.client.needed ? 'Sent to the client' : 'Client approval') + '</h2>' + (overdue(v.client) ? '<span class="chip c-rust-s">+' + daysBetween(v.client.expected_by, today()) + ' d overdue</span>' : '') + '</div><div class="card-b" id="po-client">' + clientCell(v) + (v.client.note ? '<div class="muted">Note: ' + esc(v.client.note) + '</div>' : '') + '</div></section>' : '';
    const wdNote = v.status === 'withdrawn' ? banner('hold', 'Rev ' + pad(v.rev) + ' withdrawn', 'A vendor PO was cancelled (' + esc(v.withdrawn.by_vendor_po) + ') while this revision was in progress: its packages went back to RFQ. The Project Manager releases the next revision once they are approved again.') : '';
    el.innerHTML = '<div style="display:flex;flex-direction:column;gap:20px">' + head + nextNote + prevNote + rejNote + wdNote +
      (!isCur ? banner('reminder', 'History', '<b>' + esc(v.label) + '</b> (read-only). <a href="#" id="po-cur">Back to the current one</a>') : '') +
      kpis + '<div class="cols"><div>' + revTable + lines + vendors + '</div><div>' + actionBox + clientBox + fieldsBox + '</div></div></div>';

    el.querySelectorAll('#po-revs a[data-pdf]').forEach((a) => (a.onclick = (e) => e.stopPropagation()));
    el.querySelectorAll('#po-revs tr[data-rev]').forEach((tr) => (tr.onclick = () => { const r = Number(tr.dataset.rev); S.poRev.rev = r === cur.rev ? null : r; reload(); }));
    const back = $('#po-cur', el); if (back) back.onclick = (e) => { e.preventDefault(); S.poRev.rev = null; reload(); };
    if (editable) {
      const collect = () => Object.fromEntries([...el.querySelectorAll('#po-fields [name]')].map((x) => [x.name, x.value]));
      $('#po-save', el).onclick = () => run(pact('save_po', collect()), 'Saved.');
      $('#po-submit', el).onclick = async () => {
        try { await pact('save_po', collect()); } catch (e) { return toast(e.message, true); }
        confirmRun('Send ' + v.label + ' to Project Control?', 'PO value <b>' + money(T.cost, p.currency) + '</b> (' + pkgs.length + ' package(s), ' + new Set(v.lines.map((l) => l.vendor_id)).size + ' vendor(s)). Project Control approves, then the CPO.', () => pact('submit_po'), 'Sent to Project Control.');
      };
    }
    if (canDecide) {
      const who = v.status === 'pc' ? 'Project Control' : 'CPO';
      $('#po-ok', el).onclick = () => dlgSimple('Approve ' + v.label, 'Review <a target="_blank" href="' + pdfUrl(v) + '">the PDF of ' + esc(v.label) + '</a>. ' + (who === 'Project Control' ? 'It then goes to the <b>CPO</b> for the final approval.' : 'Final internal approval. The <b>Project Manager</b> then decides on client approval.'), [{ name: 'comment', label: 'Note (optional)', type: 'textarea' }], (x) => pact('po_decision', { result: 'approved', comment: x.comment }), 'Approved.');
      $('#po-no', el).onclick = () => {
        const R = M().reasons.po_reject.filter((r) => !r.client_only);
        openForm({ title: 'Reject ' + v.label, intro: 'The reason decides where the PO goes back:<br>• <b>Package / item reasons</b>: tick the package(s); only those go back to Procurement → Technical → PM, then PM releases the next PO revision.<br>• <b>PO data reasons</b>: Procurement edits the next PO revision and sends it to Project Control again.', submitLabel: 'Reject',
          fields: [
            { name: 'reason_code', label: 'Reason', type: 'select', required: true, options: R.map((r) => [r.code, r.label + (r.route === 'rfq' ? '  (package / item → back to RFQ)' : '  (PO data → Procurement edits)')]) },
            { name: 'packages', label: 'Packages concerned (package / item reasons only)', type: 'checks', options: pkgs.map((c) => [c, v.source[c].name + ' (' + money(T.by_package[c]) + ')']) },
            { name: 'comment', label: 'Comment', type: 'textarea', required: true },
          ],
          onSubmit: async (x) => { await pact('po_decision', { result: 'rejected', reason_code: x.reason_code, packages: x.packages, comment: x.comment }); reload(); return 'PO rejected.'; } });
      };
    }
    if (canNotNeeded) $('#cl-skip', el).onclick = () => dlgSimple('Client approval not needed for ' + v.label, 'The PO goes straight to <b>Ready for PO issue</b> (Stage 8). Pick why.', [{ name: 'reason_code', label: 'Reason', type: 'select', required: true, options: M().reasons.client_not_needed.map((r) => [r.code, r.label]) }, { name: 'note', label: 'Note (optional)', type: 'textarea' }], (x) => pact('client_not_needed', x), 'Ready for PO issue.');
    if (canSend) $('#cl-send', el).onclick = () => openForm({ title: 'Send ' + v.label + ' to the client', submitLabel: 'Record as sent',
      intro: '1. <a target="_blank" href="' + pdfUrl(v) + '"><b>Download the PDF of ' + esc(v.label) + '</b></a> (sign / stamp it if needed) and send it to the client outside the demo.<br>2. Upload the file you sent, with the dates. Its printed reference (<b>' + esc(v.label) + '</b>, on every page) is checked: the PDF of another revision is refused.',
      fields: [{ name: 'file', label: 'PO PDF sent to the client', type: 'file', required: true, accept: 'application/pdf,.pdf' }, { name: 'sent_date', label: 'Sent on', type: 'date', required: true, value: today() }, { name: 'expected_by', label: 'Answer expected by', type: 'date', required: true }, { name: 'note', label: 'Note (optional)', type: 'textarea' }],
      onSubmit: async (x) => { const { file, ...data } = x; await api('POST', '/api/projects/' + p.id + '/actions/send_to_client', data, file); reload(); return 'Sent to the client.'; } });
    if (canAnswer) $('#cl-answer', el).onclick = () => {
      const R = M().reasons.po_reject;
      openForm({ title: 'Client answer on ' + v.label, intro: 'Answer to <b>' + esc(v.label) + '</b>, sent as <a target="_blank" href="' + docUrl(v.client.doc_id) + '">' + v.client.doc_id + '</a> on <b>' + esc(v.client.sent_date) + '</b>, expected by <b>' + esc(v.client.expected_by) + '</b>. The client\'s answer should quote ' + esc(v.label) + '.<br>• <b>Approved</b> / <b>Approved with comments</b>: ready for PO issue.<br>• <b>Rejected</b>: the reason decides the route, as for Project Control / CPO (package / item → ticked packages back to RFQ; PO data → Procurement edits the next revision).', submitLabel: 'Record answer',
        fields: [
          { name: 'result', label: 'Client answer', type: 'select', required: true, options: Object.entries(CLIENT_RESULT) },
          { name: 'date', label: 'Answer date', type: 'date', required: true, value: today() },
          { name: 'file', label: 'Client\'s answer (file) · required unless rejected', type: 'file' },
          { name: 'reason_code', label: 'Reason (rejected only)', type: 'select', options: R.map((r) => [r.code, r.label + (r.route === 'rfq' ? '  (package / item → back to RFQ)' : '  (PO data → Procurement edits)')]) },
          { name: 'packages', label: 'Packages concerned (package / item reasons only)', type: 'checks', options: pkgs.map((c) => [c, v.source[c].name + ' (' + money(T.by_package[c]) + ')']) },
          { name: 'comment', label: 'Client comments (required unless approved)', type: 'textarea' },
        ],
        onSubmit: async (x) => { const { file, ...data } = x; await api('POST', '/api/projects/' + p.id + '/actions/client_answer', data, file); reload(); return 'Client answer recorded.'; } });
    };
  }

  function pkgName(code) { return label('package_categories', code); }

  // ---------- Stage 8: PO issue & vendor acknowledgement ----------
  // One PO per vendor, made when the project PO revision is released. Procurement issues it and records
  // the vendor's answer; deviations go to Technical (item / model) and the Project Manager.
  const VPO_ACK = { accepted: 'Accepted', deviations: 'Accepted with deviations', rejected: 'Rejected' };
  const DEVS = [['delivery', 'Delivery'], ['price', 'Price'], ['payment', 'Payment terms'], ['quantity', 'Quantity'], ['item', 'Item / model'], ['incoterm', 'Incoterm'], ['other', 'Other']];
  const devName = (c) => (DEVS.find((x) => x[0] === c) || [c, c])[1];
  function vendorPoTab(el, p, D, pact) {
    const all = D.vendor_pos;
    const key = (x) => x.number + '/' + x.rev;
    const mine = (x) => x.with === me().department;
    if (!S.vpo || S.vpo.id !== p.id || !all.some((x) => key(x) === S.vpo.key)) S.vpo = { id: p.id, key: key(all.find(mine) || all.find((x) => x.status !== 'cancelled') || all[0]) };
    const v = all.find((x) => key(x) === S.vpo.key);
    const c = D.summary.vpo;
    const pdfUrl = (x) => '/api/projects/' + p.id + '/vendor-po.pdf?number=' + encodeURIComponent(x.number) + '&rev=' + x.rev + '&as=' + S.user;
    const docUrl = (id) => '/api/projects/' + p.id + '/documents/' + id + '?as=' + S.user;
    const tot = (x) => Object.entries(x.totals).map(([cur, n]) => money(n, cur)).join(' + ');
    const chip = (x) => '<span class="chip ' + ({ binding: 'c-teal', cancelled: 'c-rust-s', to_issue: 'c-ochre', issued: x.overdue ? 'c-rust-s' : 'c-blue', tech: 'c-ochre', pm: 'c-ochre' }[x.status] || 'c-line') + '">' + esc(x.overdue ? 'Overdue' : x.status_label) + '</span>';

    const head = '<section class="rec reg"><div class="rec-top"><div style="flex:1 1 420px;min-width:0"><div class="meta">' + esc(p.id) + ' · Stage 08 · PO issue & vendor acknowledgement</div><h1>Vendor POs</h1><div class="lead">One PO per vendor, made from the released project PO. Each one is issued, acknowledged and becomes binding on its own.</div></div>' +
      '<div class="money2"><div><div class="l">Binding</div><div class="v acc">' + c.binding + '<small>/ ' + c.total + '</small></div></div><div><div class="l">Waiting for vendors</div><div class="v">' + c.issued + (c.overdue ? '<small style="color:var(--rust-d)">' + c.overdue + ' overdue</small>' : '') + '</div></div></div></div></section>';

    const list = '<section class="card reg"><div class="card-h"><h2>All vendor POs <span class="n2">· ' + all.length + '</span></h2><span class="r">Click one to see it</span></div><div class="tbl-wrap"><table id="vpo-list"><thead><tr><th>PO</th><th>Vendor</th><th>Packages</th><th class="num">Value</th><th>Issued</th><th>Vendor answer</th><th>Status</th></tr></thead><tbody>' +
      all.map((x) => '<tr class="click' + (x === v ? ' sel' : '') + '" data-k="' + esc(key(x)) + '"' + (x === v ? ' style="background:var(--pale2)"' : '') + (x.status === 'cancelled' ? ' style="opacity:.65"' : '') + '><td class="mono nowrap"><b>' + esc(x.number) + '</b> Rev ' + pad2(x.rev) + '<span class="sub">from ' + esc(x.from_po.number) + ' Rev ' + pad2(x.from_po.rev) + '</span></td><td>' + esc(nm(company(x.vendor_id))) + '</td><td>' + x.packages.map((k) => esc(pkgName(k))).join(', ') + '</td><td class="num nowrap">' + tot(x) + '</td>' +
        '<td class="nowrap small">' + (x.issue ? esc(x.issue.date) + '<span class="sub">answer by ' + esc(x.issue.expected_by) + '</span>' : '–') + '</td><td class="small">' + (x.ack ? esc(VPO_ACK[x.ack.result]) + '<span class="sub">' + esc(x.ack.date) + '</span>' : '–') + '</td><td>' + chip(x) + (x.replaced_by ? '<span class="sub">→ ' + x.replaced_by.map(esc).join(', ') + '</span>' : '') + '</td></tr>').join('') + '</tbody></table></div></section>';

    // Flow of the selected vendor PO
    const devs = v.ack && v.ack.deviations;
    const FLOW = [['to_issue', 'Issue', 'Procurement'], ['issued', 'Vendor answer', 'Procurement records']].concat(devs && devs.includes('item') ? [['tech', 'Item / model', 'Technical']] : []).concat(devs || v.status === 'pm' ? [['pm', 'Deviations', 'Project Manager']] : []).concat([['binding', 'Binding', 'Stage 9 next']]);
    const pos = FLOW.findIndex((f) => f[0] === v.status);
    const cancelAt = v.status === 'cancelled' ? (v.cancel.why === 'rejected' ? 1 : FLOW.length - 2) : -1;
    const flow = '<div class="steps" style="margin-top:0">' + FLOW.map(([k, l, who], i) => { const st = v.status === 'cancelled' ? (i < cancelAt ? 'done' : i === cancelAt ? 'rej' : '') : v.status === 'binding' || i < pos ? 'done' : i === pos ? 'on' : '';
      return '<div class="step ' + (st === 'rej' ? '' : st) + '"' + (st === 'rej' ? ' style="border-top-color:var(--rust);background:var(--rust-bg)"' : '') + '><span class="k">' + pad2(i + 1) + ' · ' + (st === 'done' ? 'Done' : st === 'on' ? 'Now' : st === 'rej' ? 'Cancelled' : 'To come') + '</span><b>' + l + '</b><span class="who">' + who + '</span></div>'; }).join('') + '</div>';
    const detailHead = '<section class="rec reg"><div class="rec-top"><div style="flex:1 1 420px;min-width:0"><div class="meta">' + esc(nm(company(v.vendor_id))) + ' · ' + chip(v) + '</div><h1 class="mono" style="font-size:26px">' + esc(v.label) + '</h1><div class="lead">' + v.packages.map((k) => esc(pkgName(k)) + ' (CBE Rev ' + v.source[k].cbe_rev + ')').join(', ') + ' · from ' + esc(v.from_po.number) + ' Rev ' + pad2(v.from_po.rev) + (v.replaces && v.replaces.length ? ' · replaces ' + v.replaces.map(esc).join(', ') : '') + ' · <a target="_blank" id="vpo-pdf" href="' + pdfUrl(v) + '">PDF</a></div></div>' +
      '<div class="money2"><div><div class="l">PO value</div><div class="v acc" style="font-size:24px">' + tot(v) + '</div></div></div></div>' + flow + '</section>';

    const lines = '<section class="card reg"><div class="card-h"><h2>Items</h2><span class="r">This vendor only</span></div><div class="tbl-wrap"><table id="vpo-lines"><thead><tr><th>Item</th><th>Description</th><th>Package</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Total</th></tr></thead><tbody>' +
      v.lines.map((l) => '<tr><td class="mono">' + esc(l.item_no) + '</td><td>' + esc(l.description) + (l.offered && l.offered.as === 'alternative' ? '<div class="small" style="color:var(--ochre-d)">Alternative: ' + esc(l.offered.description) + '</div>' : '') + '</td><td>' + esc(pkgName(l.package)) + '</td><td class="num">' + qtyFmt(l.qty) + ' ' + esc(l.unit) + '</td><td class="num">' + money(l.unit_price, l.currency) + '</td><td class="num">' + money(l.total, l.currency) + '</td></tr>').join('') + '</tbody></table></div></section>';
    const terms = '<section class="card reg"><div class="card-h"><h2>Terms</h2><span class="r">From the approved CBE result</span></div><div class="vcards" style="border:0">' +
      v.terms.map((x) => '<div><h4>' + esc(pkgName(x.package)) + '</h4><p><b>Offer</b> ' + esc(x.offer_ref || '–') + ' · ' + esc(x.offer_date || '') + '</p><p><b>Delivery</b> ' + esc(deliveryText(x.delivery) || '–') + '</p><p><b>Payment</b> ' + esc(paymentText(x.payment_terms) || '–') + '</p><p><b>Incoterm</b> ' + esc(x.incoterm || '–') + ' · <b>Origin</b> ' + esc(x.origin || '–') + '</p></div>').join('') + '</div></section>';

    const rows = [];
    if (v.issue) rows.push(['Issued', esc(v.issue.date) + ' · file <a href="' + docUrl(v.issue.doc_id) + '">' + v.issue.doc_id + '</a>' + (v.issue.ref_check === 'matched' ? ' <span class="badge s-awarded">✓ reference</span>' : ' <span class="badge a-overdue">reference not found</span>') + '<div class="muted">answer expected by ' + esc(v.issue.expected_by) + (v.overdue ? ' <span class="badge a-overdue">Overdue</span>' : '') + '</div>' + (v.issue.note ? '<div class="muted">' + esc(v.issue.note) + '</div>' : '')]);
    if (v.ack) rows.push(['Vendor answer', '<b style="color:' + (v.ack.result === 'accepted' ? 'var(--ok)' : 'var(--warn)') + '">' + esc(VPO_ACK[v.ack.result]) + '</b> ' + esc(v.ack.date) + (v.ack.doc_id ? ' · <a href="' + docUrl(v.ack.doc_id) + '">' + v.ack.doc_id + '</a>' : ' · <span class="muted">no file</span>') + (devs ? '<div>' + devs.map((d) => '<span class="chip c-ochre">' + esc(devName(d)) + '</span>').join(' ') + '</div>' : '') + (v.ack.reason_code ? '<div><b>' + esc(reasonLabel('vendor_reject', v.ack.reason_code)) + '</b></div>' : '') + (v.ack.comment ? '<div class="muted">“' + esc(v.ack.comment) + '”</div>' : '')]);
    const dec = (o) => '<b style="color:' + (o.result === 'accepted' ? 'var(--ok)' : 'var(--warn)') + '">' + (o.result === 'accepted' ? 'Accepted' : 'Not accepted') + '</b> ' + esc(fmtTime(o.at)) + (o.comment ? '<div class="muted">“' + esc(o.comment) + '”</div>' : '');
    if (v.tech) rows.push(['Technical (item / model)', dec(v.tech)]);
    if (v.pm) rows.push(['Project Manager', dec(v.pm)]);
    if (v.cancel) rows.push(['Cancelled', esc(fmtTime(v.cancel.at)) + '<div class="muted">' + v.packages.map((k) => esc(pkgName(k))).join(', ') + ' back to RFQ' + (v.replaced_by ? '; replaced by ' + v.replaced_by.map(esc).join(', ') : '') + '</div>']);
    const record = '<section class="card reg"><div class="card-h"><h2>Record</h2></div><div class="card-b"><dl class="stack" id="vpo-record">' + (rows.length ? rows.map(([k, h]) => '<div><dt>' + k + '</dt><dd>' + h + '</dd></div>').join('') : '<div><dt>Not issued yet</dt><dd class="muted">Made ' + esc(fmtTime(v.created_at)) + '</dd></div>') + '</dl></div></section>';

    const can = (a, st) => v.status === st && D.actions.includes(a);
    const btns = [];
    if (can('issue_vendor_po', 'to_issue')) btns.push('<button class="btn primary block" id="vpo-issue">Issue to the vendor →</button>');
    if (can('vendor_ack', 'issued')) btns.push('<button class="btn primary block" id="vpo-ack">Record the vendor\'s answer</button>');
    if (can('vendor_tech', 'tech')) btns.push('<button class="btn primary block" id="vpo-tok">Offered item acceptable →</button>', '<button class="btn block" id="vpo-tno">Not acceptable</button>');
    if (can('vendor_pm', 'pm')) btns.push('<button class="btn primary block" id="vpo-pok">Accept the deviations: binding</button>', '<button class="btn block danger" id="vpo-pno">Do not accept: back to RFQ</button>');
    const msg = { to_issue: 'Download the PDF, sign / stamp it, send it to the vendor, then upload the file you sent.', issued: 'Record the vendor\'s answer (its file is required unless it rejects): accepted, accepted with deviations, or rejected.', tech: 'The vendor offers another item / model. Say if it is technically acceptable; the Project Manager decides after you.', pm: 'Accept the deviations (the PO becomes binding with them recorded) or not (the PO is cancelled and its packages go back to RFQ).' }[v.status];
    const actionBox = btns.length ? '<section class="actionbox"><span class="ah">Your action · ' + esc(me().name) + '</span><p>' + esc(msg) + '</p>' + btns.join('') + '</section>'
      : '<section class="actionbox"><span class="ah">Status</span><p>' + esc(v.status_label) + (v.with ? ' · with <b>' + esc(DEPT_NAME[v.with]) + '</b>' : '') + '.</p></section>';

    el.innerHTML = '<div style="display:flex;flex-direction:column;gap:20px">' + head + list + detailHead + '<div class="cols"><div>' + lines + terms + '</div><div>' + actionBox + record + '</div></div></div>';
    el.querySelectorAll('#vpo-list tr[data-k]').forEach((tr) => (tr.onclick = () => { S.vpo.key = tr.dataset.k; reload(); }));
    const ids = { number: v.number, rev: v.rev };
    const on = (id, fn) => { const b = $('#' + id, el); if (b) b.onclick = fn; };
    on('vpo-issue', () => openForm({ title: 'Issue ' + v.label, submitLabel: 'Record as issued',
      intro: '1. <a target="_blank" href="' + pdfUrl(v) + '"><b>Download the PDF of ' + esc(v.label) + '</b></a>, sign / stamp it and send it to ' + esc(nm(company(v.vendor_id))) + ' outside the demo.<br>2. Upload the file you sent. Its printed reference must be <b>' + esc(v.label) + '</b>: another PO is refused.',
      fields: [{ name: 'file', label: 'PO PDF sent to the vendor', type: 'file', required: true, accept: 'application/pdf,.pdf' }, { name: 'issue_date', label: 'Issued on', type: 'date', required: true, value: today() }, { name: 'expected_by', label: 'Answer expected by', type: 'date', required: true }, { name: 'note', label: 'Note (how it was sent)', type: 'textarea' }],
      onSubmit: async (x) => { const { file, ...data } = x; await api('POST', '/api/projects/' + p.id + '/actions/issue_vendor_po', { ...ids, ...data }, file); reload(); return v.label + ' issued.'; } }));
    on('vpo-ack', () => openForm({ title: 'Vendor answer on ' + v.label, submitLabel: 'Record answer',
      intro: 'Issued on <b>' + esc(v.issue.date) + '</b>, answer expected by <b>' + esc(v.issue.expected_by) + '</b>.<br>• <b>Accepted</b>: the PO is binding.<br>• <b>With deviations</b>: tick them; item / model goes to Technical, then the Project Manager decides.<br>• <b>Rejected</b>: the PO is cancelled and ' + v.packages.map((k) => esc(pkgName(k))).join(', ') + ' go back to RFQ.',
      fields: [{ name: 'result', label: 'Vendor\'s answer', type: 'select', required: true, options: Object.entries(VPO_ACK) }, { name: 'date', label: 'Answer date', type: 'date', required: true, value: today() }, { name: 'file', label: 'Vendor\'s answer (signed PO, letter or e-mail) · required unless rejected', type: 'file' },
        { name: 'deviations', label: 'Deviations (with deviations only)', type: 'checks', options: DEVS }, { name: 'reason_code', label: 'Reason (rejected only)', type: 'select', options: M().reasons.vendor_reject.map((r) => [r.code, r.label]) }, { name: 'comment', label: 'Comment (required for deviations and rejection)', type: 'textarea' }],
      onSubmit: async (x) => { const { file, ...data } = x; await api('POST', '/api/projects/' + p.id + '/actions/vendor_ack', { ...ids, ...data }, file); reload(); return 'Vendor answer recorded.'; } }));
    const decide = (action, result, title, intro, req) => () => dlgSimple(title, intro, [{ name: 'comment', label: 'Comment' + (req ? '' : ' (optional)'), type: 'textarea', required: req }], (x) => pact(action, { ...ids, result, comment: x.comment }), 'Saved.');
    const devTxt = '“' + esc(v.ack && v.ack.comment) + '”';
    on('vpo-tok', decide('vendor_tech', 'accepted', 'Offered item acceptable', devTxt + '<br>The Project Manager decides next.', false));
    on('vpo-tno', decide('vendor_tech', 'not_accepted', 'Offered item not acceptable', devTxt + '<br>Say why. The Project Manager decides next.', true));
    on('vpo-pok', decide('vendor_pm', 'accepted', 'Accept the deviations on ' + v.label, devTxt + (v.tech ? '<br>Technical: <b>' + (v.tech.result === 'accepted' ? 'acceptable' : 'not acceptable') + '</b>' + (v.tech.comment ? ' (' + esc(v.tech.comment) + ')' : '') : '') + '<br>The PO becomes <b>binding</b> with the deviations recorded.', !!(v.tech && v.tech.result === 'not_accepted')));
    on('vpo-pno', decide('vendor_pm', 'not_accepted', 'Do not accept the deviations on ' + v.label, devTxt + '<br>The PO is <b>cancelled</b>; ' + v.packages.map((k) => esc(pkgName(k))).join(', ') + ' go back to RFQ (Procurement → Technical → PM), then a new PO revision.', true));
  }

  // ---------- Stage 4: RFQ & evaluation ----------
  // One RFQ per package. Vendors are handled outside the demo; Procurement enters the CBE result
  // (vendor per item + each vendor's commercial terms), Technical reviews (TBE), PM gives final approval.
  // Every submission is a revision; older revisions open read-only.
  const RFQ_WHO = { PROC: 'Procurement', TECH: 'Technical', PM: 'Project Manager' };
  const PO_WHO = { PROC: 'Procurement', PC: 'Project Control', CPO: 'CPO', PM: 'Project Manager', CLIENT: 'the client' };
  const CLIENT_RESULT = { approved: 'Approved', approved_comments: 'Approved with comments', rejected: 'Rejected' };
  const lastReject = (v) => v.client && v.client.answer && v.client.answer.result === 'rejected' ? { ...v.client.answer, by: 'CLIENT' } : v.cpo && v.cpo.result === 'rejected' ? v.cpo : v.pc && v.pc.result === 'rejected' ? v.pc : null;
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
    const reopenTxt = (o) => o && o.by === 'VENDOR' ? '<div class="alert hold"><b>Back from the vendor PO</b> ' + esc(o.vendor_po) + ': ' + esc(nm(company(o.vendor_id))) + ' ' + (o.why === 'rejected' ? 'rejected it (' + esc(reasonLabel('vendor_reject', o.reason_code)) + ')' : 'sent deviations the Project Manager did not accept') + ': ' + esc(o.comment) + '. Quote it again (same or another vendor).</div>' : o ? '<div class="alert reminder"><b>Sent back from the PO</b> (' + esc(o.po) + ' Rev ' + String(o.po_rev).padStart(2, '0') + ') by <b>' + esc(PO_WHO[o.by]) + '</b>: ' + esc(reasonLabel('po_reject', o.reason_code)) + ': ' + esc(o.comment) + '</div>' : '';
    const prevComment = reopenTxt(data.reopen) + (q.status === 'cbe' && latest ? (latest.pm && latest.pm.result === 'returned' ? '<div class="alert reminder"><b>Returned by the Project Manager</b> (Rev ' + latest.rev + '): ' + esc(latest.pm.comment) + '</div>' : latest.tbe && latest.tbe.result === 'rejected' ? '<div class="alert reminder"><b>Rejected by Technical</b> (Rev ' + latest.rev + '): ' + esc(latest.tbe.comment) + '</div>' : '') : '');
    const btns = [];
    if (editable) btns.push('<button class="btn" id="rfq-save">Save</button>', '<button class="btn primary" id="rfq-submit">Send to Technical →</button>');
    if (isLatest && q.status === 'tbe' && D.actions.includes('tbe')) btns.push('<button class="btn" id="tbe-no">Reject: back to Procurement</button>', '<button class="btn primary" id="tbe-ok">Technically accepted →</button>');
    if (isLatest && q.status === 'pm' && D.actions.includes('pm_decision')) btns.push('<button class="btn" id="pm-no">Return to Procurement</button>', '<button class="btn primary" id="pm-ok">Approve (final)</button>');
    if (q.status === 'pm' && latest.tbe) btns.unshift('<span class="small">TBE: <b style="color:var(--ok)">accepted</b> by Technical ' + esc(fmtTime(latest.tbe.at)) + (latest.tbe.comment ? ': ' + esc(latest.tbe.comment) : '') + '</span>');

    el.innerHTML = summary + revTable +
      '<div style="margin-top:18px">' + prevComment + (S.rfqPkg.rev !== null ? '<div class="alert reminder">History: <b>' + esc(label) + '</b> (read-only). <a href="#" id="rfq-cur">Back to the current one</a></div>' : '') +
      '<div class="row"><h2>CBE result · ' + esc(q.name) + ' · ' + esc(label) + '</h2><span class="sp"></span>' + badge(q) + '</div>' +
      (editable ? '<ol class="small" style="margin:8px 0 0;padding-left:18px"><li>For each item pick the <b>vendor</b> you settled with outside the demo, its <b>unit price</b> and <b>currency</b>. Items can go to different vendors.</li><li>For each vendor fill the <b>offer</b> details and upload the offer file.</li><li>Type the <b>exchange rate</b> for each foreign currency.</li><li><b>Save</b> any time. <b>Send to Technical</b> when complete: it becomes Rev ' + q.rev + '.</li></ol>' : '') +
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
      ['r1', 'PROC', 'CBE result per package (offer file)', [['ok', 'TBE', 'r2']]],
      ['r2', 'TECH', 'Technical review (TBE)', [['ok', 'Accepted', 'r3'], ['back', 'Rejected: next rev', 'r1']]],
      ['r3', 'PM', 'Final approval of the package', [['ok', 'All approved', 'p1'], ['back', 'Returned: next rev', 'r1']]]]],
    ['05–06', 'PO & approvals', [
      ['p1', 'PM', 'Release the PO (one per project)', [['ok', 'PO data', 'p2']]],
      ['p2', 'PROC', 'Complete the PO data, send', [['ok', 'Project Control', 'p3']]],
      ['p3', 'PC', 'Approve the PO', [['ok', 'CPO', 'p4'], ['back', 'Package reason: RFQ', 'r1'], ['back', 'PO data reason', 'p2']]],
      ['p4', 'CPO', 'Final PO approval', [['ok', 'Client decision', 'c1'], ['back', 'Package reason: RFQ', 'r1'], ['back', 'PO data reason', 'p2']]]]],
    ['07', 'Client approval', [
      ['c1', 'PM', 'Client approval needed?', [['ok', 'Not needed', 'v1'], ['ok', 'Send to client', 'c2']]],
      ['c2', 'PM', 'Record the client answer (file if approved)', [['ok', 'Approved', 'v1'], ['back', 'Rejected: package', 'r1'], ['back', 'Rejected: PO data', 'p2']]]]],
    ['08', 'Vendor POs', [
      ['v1', 'PROC', 'Issue each vendor PO (signed PDF)', [['ok', 'Vendor answer', 'v2']]],
      ['v2', 'PROC', 'Record the vendor answer', [['ok', 'Accepted: binding', 'h1'], ['ok', 'Item / model deviation', 'v3'], ['ok', 'Other deviation', 'v4'], ['back', 'Rejected: its packages to RFQ', 'r1']]],
      ['v3', 'TECH', 'Accept the offered item or not', [['ok', 'PM decides', 'v4']]],
      ['v4', 'PM', 'Accept the deviations or not', [['ok', 'Binding', 'h1'], ['back', 'Not accepted: packages to RFQ', 'r1']]]]],
    ['09', 'Handover', [
      ['h1', 'AUTO', 'Every vendor PO binding', [['ok', 'Handover', 'h2']]],
      ['h2', 'PM', 'Acknowledge the handover', [['ok', 'Ready for shipping', 'h3']]],
      ['h3', 'PROC', 'Shipping (Stage 10, not built yet)', [['end', 'Next to agree']]]]],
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
      needs: 'The approved revision of every package.',
      steps: [['PM', 'Releases the PO: one per project, PO-PRJ-…-01 Rev 00, generated from the packages'], ['PROC', 'Completes PO data from lists: PO / Contract, delivery site, care-of, VAT, client contract no.'], ['PROC', 'Sends it to Project Control']],
      rules: ['Lines, vendors, prices and terms come from the CBE results: not re-entered', 'Every PO revision keeps its lines, data and decisions; PDF per revision'],
      back: [],
      next: 'Internal approvals.',
    },
    approval: {
      needs: 'The PO completed by Procurement.',
      steps: [['PC', 'Approves (optional note) or rejects'], ['CPO', 'Final approval or rejects']],
      rules: ['The PM already approved through the packages', 'Reject = reason from the list + comment'],
      back: [['Package / item reason', 'Price, vendor, payment, delivery, technical: ticked packages go back to RFQ (Procurement → Technical → PM), then the PM releases the next PO revision'], ['PO data reason', 'Site, care-of, contract no., VAT, type: Procurement edits the next revision → Project Control again']],
      next: 'The PM decides on client approval.',
    },
    client: {
      needs: 'The PO approved by Project Control and the CPO.',
      steps: [['PM', 'Client approval not needed (reason) or sends the PO to the client'], ['PM', 'Sending: downloads the PO PDF, uploads the file sent, sent date and answer expected by'], ['PM', 'Records the client answer with its date and file']],
      rules: ['The uploaded PDF must carry this revision\'s reference: another revision is refused', 'Overdue once the expected date passes', 'Answer: approved, approved with comments (comment) or rejected (reason + comment)'],
      back: [['Client rejection', 'Same two routes as internal rejections, plus "vendor not on the client\'s list"; the new revision goes through Project Control and the CPO again']],
      next: 'Ready for PO issue.',
    },
    issue: {
      needs: 'The released project PO revision: one vendor PO is made per vendor (only its items, prices and terms).',
      steps: [['PROC', 'Issues one PO per vendor (e.g. PO-2605-EVG-VLV Rev 00): uploads the signed PDF sent, issue date, answer expected by'], ['PROC', 'Records the vendor answer (file required unless rejected): accepted, accepted with deviations, rejected'], ['TECH', 'Item / model deviations: accepts or not'], ['PM', 'Accepts the deviations or not']],
      rules: ['Number PO-<project no.>-<vendor code>-<packages>; same vendor and packages again = next Rev', 'The uploaded PDF must carry that vendor PO\'s reference', 'Answer date not before the issue date, never in the future; the vendor\'s file is required unless it rejects', 'Overdue after the expected date', 'Packages already on a live vendor PO cannot be sent back to RFQ from a PO rejection'],
      back: [['Vendor rejects / deviations not accepted', 'That vendor PO is cancelled; its packages go back to RFQ (a PO revision still in approval is withdrawn), then a new PO revision through Project Control, CPO and the client; only the new vendor PO is issued, the others stay as they are']],
      next: 'When every vendor PO is binding: one handover per project to the PM (Stage 9).',
    },
    handover: {
      needs: 'Every vendor PO of the project binding (Stage 8). Cancelled vendor POs are history only.',
      steps: [['PM', 'Automatic: the project appears as Acknowledge handover when the last vendor PO is binding'], ['PM', 'Acknowledges in one click (note optional): all binding vendor POs with their deviations']],
      rules: ['One handover per project, made automatically: nothing for Procurement to click', 'Refused while any live vendor PO is not binding', 'Project Manager only; date and time recorded; note optional', 'Acknowledge only: nothing goes back to Procurement', 'No kick-off, vendor documents, milestones or payment in this stage'],
      back: [],
      next: 'Ready for shipping (Stage 10). Procurement and Technical keep read access.',
    },
    shipping: { needs: 'The handover acknowledged by the Project Manager (Stage 9). Next stage to agree.', steps: [['PROC', 'To agree: questions next']], rules: ['Not agreed yet'], back: [], next: 'Payment.' },
    payment: { needs: 'Delivered goods.', steps: [['PM', 'Planned']], rules: ['Planned'], back: [], next: 'Project close.' },
  };
  const DEPT_DOES = {
    BD: 'Registers tenders, extracts the BOQ, submits bids, records the result. No access after the award.',
    PROC: 'Prices tenders at cost estimation, acknowledges packages, enters CBE results, completes the PO data.',
    TECH: 'Reviews every CBE result against the specs (TBE). Sees projects once packages are released.',
    PM: 'Opens projects, packages, gives the final package approval, releases the PO, handles the client.',
    PC: 'Sees everything. Approves every PO first.',
    CPO: 'Sees projects. Gives the final PO approval; nothing else.',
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
        ['PO revision', 'Procurement → Project Control → CPO → Approved → With the client → Released', 'A rejection closes the revision; the next one starts from it']]
        .map((r) => '<tr><td><b>' + r[0] + '</b></td><td>' + r[1] + '</td><td class="small">' + r[2] + '</td></tr>').join('') + '</tbody></table></div>');
    const notify = card('Notifications', 'Bell and dashboard', '<div class="card-b"><ul style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px">' +
      ['A handoff notifies the department that must act next (e.g. hand-over → Procurement, CBE sent → Technical, PO sent → Project Control).', 'A rejection or return notifies the department it goes back to.', 'Awards reach the Project Manager and Project Control.', 'Deadlines are added every day: tender deadline near or passed, client answer overdue.', 'Each department marks its own as read and picks what it wants in the app or by email (email simulated).']
        .map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></div>');
    const depts = '<div class="depts">' + M().departments.map((x) => '<div class="' + (x.code === me().department ? 'me' : '') + '"><span class="ini" style="display:inline-flex;width:36px;height:36px;align-items:center;justify-content:center;background:var(--ink);color:#fff;font-weight:700;font-size:13px">' + esc(ini(x.code)) + '</span><b>' + esc(x.label) + '</b><span class="small muted">' + esc(DEPT_DOES[x.code] || '') + '</span></div>').join('') + '</div>';
    view.innerHTML = page(h, flowMap() + tiles + detail + '<div class="grid g2">' + statuses + notify + '</div><h2 style="margin-top:8px">Departments</h2>' + depts);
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
