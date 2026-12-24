'use strict';
// HTTP layer. Thin: it maps requests to TenderService actions.
// The acting user comes from the X-User-Id header (role picker, no passwords: simulation only).

const path = require('path');
const express = require('express');
const multer = require('multer');
const { Store } = require('./store');
const { Master } = require('./workflow/master');
const { TenderService, STEP_LABELS } = require('./workflow/tender');
const { buildTemplate, parseBoq } = require('./workflow/boq-excel');
const { STAGES } = require('./workflow/stages');
const { ProjectService, STEP_LABELS: PROJECT_STEPS } = require('./workflow/project');
const { NotFoundError } = require('./workflow/errors');
const { Access } = require('./workflow/access');
const { Feed } = require('./workflow/feed');

function createApp(opts = {}) {
  const store = new Store(opts.dataDir || path.join(__dirname, '..', 'data'));
  const master = new Master(store);
  const tenders = new TenderService(store, master, { now: opts.now });
  const projects = new ProjectService(store, master, tenders, { now: opts.now });
  tenders.refreshPlacements();
  projects.refreshPlacements();
  const access = new Access(tenders, projects);
  const feed = new Feed(store, tenders, projects, access, opts.now);
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 10 } });

  const app = express();
  // Health check for the container (always open).
  app.get('/healthz', (req, res) => res.json({ ok: true }));
  // Optional password for the whole site (online trial): set DEMO_PASSWORD (and DEMO_USER, default "onspec").
  const pass = opts.password !== undefined ? opts.password : process.env.DEMO_PASSWORD;
  if (pass) {
    const expected = 'Basic ' + Buffer.from((process.env.DEMO_USER || 'onspec') + ':' + pass).toString('base64');
    app.use((req, res, next) => {
      const got = String(req.headers.authorization || '');
      if (got.length === expected.length && require('crypto').timingSafeEqual(Buffer.from(got), Buffer.from(expected))) return next();
      res.set('WWW-Authenticate', 'Basic realm="ERP Demo"').status(401).send('Password required.');
    });
  }
  app.use(express.json({ limit: '2mb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));
  // Test files (fake): offers, letters, addenda, BOQs… for end users to download and upload back in the demo.
  const TEST = path.join(__dirname, '..', 'test-data');
  app.use('/test-data', express.static(TEST));
  app.get('/api/test-files', (req, res) => {
    const fs = require('fs');
    const dirs = fs.existsSync(TEST) ? fs.readdirSync(TEST).filter((d) => fs.statSync(path.join(TEST, d)).isDirectory()).sort() : [];
    res.json(dirs.map((d) => {
      const readme = path.join(TEST, d, 'README.md');
      const intro = fs.existsSync(readme) ? (fs.readFileSync(readme, 'utf8').split('\n').find((l) => l.trim() && !l.startsWith('#') && !l.startsWith('|')) || '') : '';
      return { folder: d, intro, files: fs.readdirSync(path.join(TEST, d)).filter((f) => f !== 'README.md').sort() };
    }));
  });

  const wrap = (fn) => (req, res, next) => Promise.resolve().then(() => fn(req, res)).catch(next);
  const who = (req) => master.user(req.get('X-User-Id'));
  // Multipart requests carry the JSON payload in a "data" field.
  const body = (req) => (req.is('multipart/form-data') ? JSON.parse(req.body.data || '{}') : req.body || {});

  app.get('/api/master', (req, res) => res.json({ ...master.all(), steps: STEP_LABELS, project_steps: PROJECT_STEPS, stages: STAGES }));
  app.get('/api/stages', (req, res) => res.json(STAGES));

  // The menu entries the acting department may open.
  app.get('/api/me', wrap((req, res) => { const u = who(req); res.json({ user: u, pages: access.pages(u), waiting: feed.waiting(u), unread: feed.notifications(u).unread }); }));
  // Welcome screen (demo role picker): waiting count per department and the portfolio.
  app.get('/api/overview', wrap((req, res) => res.json(feed.overview(master.all().users))));

  // Notifications (per department) and the latest activity across the records it can see.
  app.get('/api/notifications', wrap((req, res) => res.json(feed.notifications(who(req)))));
  app.post('/api/notifications/read', wrap((req, res) => res.json(feed.markRead(who(req), (req.body || {}).ids))));
  app.post('/api/notifications/prefs', wrap((req, res) => res.json(feed.setPrefs(who(req), (req.body || {}).prefs))));
  app.get('/api/activity', wrap((req, res) => res.json(feed.activity(who(req), Math.min(50, Number(req.query.limit) || 12)))));

  app.get('/api/tenders', wrap((req, res) => { const u = who(req); res.json(tenders.list().filter((s) => access.tenderVisible(u, s))); }));

  app.post('/api/tenders', upload.array('files', 10), wrap(async (req, res) => {
    const t = await tenders.create(who(req), body(req), req.files);
    res.status(201).json(t);
  }));

  app.get('/api/tenders/:id', wrap((req, res) => {
    const user = who(req);
    access.checkTender(user, req.params.id);
    const d = tenders.detail(req.params.id, user);
    // Business Development has no access after the award: hide which project picked the tender up.
    if (user.department === 'BD') {
      if (d.handoff) d.handoff = { ...d.handoff, consumed_by: undefined, consumed_at: undefined };
      d.history = d.history.filter((e) => e.action !== 'project_opened');
    }
    res.json(d);
  }));

  app.get('/api/tenders/:id/boq/:rev', wrap((req, res) => {
    access.checkTender(who(req), req.params.id);
    const b = tenders.boq(req.params.id, Number(req.params.rev));
    if (!b) throw new NotFoundError('Revision not found.');
    res.json({ boq: b, estimate: tenders.estimate(req.params.id, Number(req.params.rev)) });
  }));

  // Plain links (no header): the department comes from ?as=<user id>.
  app.get('/api/tenders/:id/documents/:docId', wrap((req, res) => {
    tenders.load(req.params.id);
    access.checkTenderDocument(master.user(req.get('X-User-Id') || req.query.as), req.params.id);
    const d = tenders.docs(req.params.id).find((x) => x.id === req.params.docId);
    if (!d) throw new NotFoundError('Document not found.');
    res.download(store.p(tenders.f(req.params.id, 'documents/' + d.file)), d.name);
  }));

  app.get('/api/templates/boq.xlsx', wrap(async (req, res) => {
    const buf = await buildTemplate(master.lists);
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.set('Content-Disposition', 'attachment; filename="BOQ-template.xlsx"');
    res.send(Buffer.from(buf));
  }));

  // One endpoint for every workflow action. Optional single file in field "file".
  const ACTIONS = {
    start_extraction: (u, id) => tenders.startExtraction(u, id),
    change_deadline: (u, id, d, f) => tenders.changeDeadline(u, id, d, f),
    upload_document: (u, id, d, f) => tenders.uploadDocument(u, id, d, f),
    update_info: (u, id, d) => tenders.updateInfo(u, id, d),
    import_boq: async (u, id, d, f) => {
      if (!f) throw Object.assign(new Error('Choose the BOQ Excel file.'), { status: 422 });
      return tenders.importBoq(u, id, await parseBoq(f.buffer, master.lists), f);
    },
    save_boq: (u, id, d) => tenders.saveBoq(u, id, d),
    new_boq_rev: (u, id, d, f) => tenders.newBoqRev(u, id, d, f),
    handover: (u, id) => tenders.handover(u, id),
    save_estimate: (u, id, d) => tenders.saveSheet(u, id, d),
    complete_estimate: (u, id) => tenders.completeEstimate(u, id),
    return_to_bd: (u, id, d) => tenders.returnToBd(u, id, d),
    submit: (u, id, d, f) => tenders.submit(u, id, d, f),
    hold: (u, id, d) => tenders.hold(u, id, d),
    resume: (u, id, d) => tenders.resume(u, id, d),
    close: (u, id, d) => tenders.close(u, id, d),
    award: (u, id, d, f) => tenders.award(u, id, d, f),
    retender: (u, id, d) => tenders.retender(u, id, d),
  };

  app.post('/api/tenders/:id/actions/:action', upload.single('file'), wrap(async (req, res) => {
    const fn = ACTIONS[req.params.action];
    if (!fn) throw new NotFoundError('Unknown action "' + req.params.action + '".');
    access.checkTender(who(req), req.params.id);
    const result = await fn(who(req), req.params.id, body(req), req.file);
    res.json({ ok: true, result });
  }));

  // Ready for the next workflow cycle: awarded tenders waiting for the Award stage.
  app.get('/api/handoffs/award', wrap((req, res) => { access.checkInbox(who(req)); res.json(projects.inbox()); }));

  // ---------- Stage 2: Award (projects) ----------
  app.post('/api/handoffs/award/:tenderId/open', wrap(async (req, res) => {
    res.status(201).json(await projects.open(who(req), req.params.tenderId));
  }));
  app.get('/api/projects', wrap((req, res) => {
    const u = who(req);
    res.json(projects.store.listDirs('projects').map((id) => projects.load(id)).filter((p) => access.projectVisible(u, p)).map((p) => projects.summary(p)));
  }));
  app.get('/api/projects/:id', wrap((req, res) => {
    const user = who(req);
    access.checkProject(user, req.params.id);
    res.json(projects.detail(req.params.id, user));
  }));
  const PROJECT_ACTIONS = {
    acknowledge: (u, id) => projects.acknowledge(u, id),
    hold: (u, id, d) => projects.hold(u, id, d),
    resume: (u, id, d) => projects.resume(u, id, d),
    close: (u, id, d) => projects.close(u, id, d),
    save_packages: (u, id, d) => projects.savePackages(u, id, d),
    release_packages: (u, id) => projects.releasePackages(u, id),
    reopen_packages: (u, id, d) => projects.reopenPackages(u, id, d),
    // Stage 4: RFQ & evaluation
    save_cbe: (u, id, d) => projects.saveCbe(u, id, d),
    upload_offer: (u, id, d, f) => projects.uploadOffer(u, id, d, f),
    submit_cbe: (u, id, d) => projects.submitCbe(u, id, d),
    tbe: (u, id, d, f) => projects.tbe(u, id, d, f),
    pm_decision: (u, id, d) => projects.pmDecision(u, id, d),
    // Stages 5–9: one PO per package and vendor (pos.js)
    save_po_draft: (u, id, d) => projects.savePoDraft(u, id, d),
    po_tech_check: (u, id, d) => projects.poTechCheck(u, id, d),
    send_po: (u, id, d, f) => projects.sendPo(u, id, d, f),
    po_vendor_answer: (u, id, d, f) => projects.poVendorAnswer(u, id, d, f),
    po_review: (u, id, d) => projects.poReview(u, id, d),
    po_client_not_needed: (u, id, d) => projects.poClientNotNeeded(u, id, d),
    po_send_to_client: (u, id, d, f) => projects.poSendToClient(u, id, d, f),
    po_client_answer: (u, id, d, f) => projects.poClientAnswer(u, id, d, f),
    po_send_for_ack: (u, id, d, f) => projects.poSendForAck(u, id, d, f),
    po_receive: (u, id, d) => projects.poReceive(u, id, d),
    po_ack: (u, id, d, f) => projects.poAck(u, id, d, f),
    log_rfv: (u, id, d, f) => projects.logRfv(u, id, d, f),
    rfv_decision: (u, id, d) => projects.rfvDecision(u, id, d),
    save_addendum: (u, id, d) => projects.saveAddendum(u, id, d),
    submit_addendum: (u, id, d, f) => projects.submitAddendum(u, id, d, f),
    addendum_decision: (u, id, d) => projects.addendumDecision(u, id, d),
  };
  app.post('/api/projects/:id/actions/:action', upload.single('file'), wrap(async (req, res) => {
    const fn = PROJECT_ACTIONS[req.params.action];
    if (!fn) throw new NotFoundError('Unknown action "' + req.params.action + '".');
    access.checkProject(who(req), req.params.id);
    res.json({ ok: true, result: await fn(who(req), req.params.id, body(req), req.file) });
  }));
  // A PO as a PDF: ?number=PO-2605-VLV-EVG&rev=0 (any revision). Plain links carry ?as=<user id>.
  app.get('/api/projects/:id/po.pdf', wrap(async (req, res) => {
    access.checkProject(master.user(req.get('X-User-Id') || req.query.as), req.params.id);
    const number = String(req.query.number || ''); const rev = Number(req.query.rev || 0);
    const buf = await projects.poPdf(req.params.id, number, rev);
    res.set('Content-Type', 'application/pdf').set('Content-Disposition', 'inline; filename="' + number.replace(/[^A-Z0-9-]/gi, '') + '-R' + String(rev).padStart(2, '0') + '.pdf"').send(buf);
  }));
  // Project documents (vendor offers, TBE files). Plain links carry ?as=<user id>.
  app.get('/api/projects/:id/documents/:docId', wrap((req, res) => {
    access.checkProject(master.user(req.get('X-User-Id') || req.query.as), req.params.id);
    const d = projects.pdocs(req.params.id).find((x) => x.id === req.params.docId);
    if (!d) throw new NotFoundError('Document not found.');
    res.download(store.p(projects.f(req.params.id, 'documents/' + d.file)), d.name);
  }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || (err instanceof SyntaxError ? 400 : 500);
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Unexpected server error: ' + err.message : err.message });
  });

  return { app, store, master, tenders, projects, access };
}

module.exports = { createApp };
