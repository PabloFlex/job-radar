// Job Radar — serveur local : http://localhost:4242
const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const config = require('./config');
const { Store } = require('./store');
const { classify, norm } = require('./classify');
const { GmailWatcher } = require('./gmail');
const { FranceTravail } = require('./sources/francetravail');
const { Adzuna } = require('./sources/adzuna');
const { WebWatch } = require('./sources/websearch');
const search = require('./search');
const google = require('./google');
const { Updater, markHealthy } = require('./updater');
const ai = require('./ai');
const { RecruiterAgent } = require('./agent');
const { notify } = require('./notify');
const assets = require('./assets');
const autostart = require('./autostart');
const { setupAgent, needsUpdate } = require('./agent-setup');

// Appli empaquetée : pas de terminal, on écrit le journal dans data/job-radar.log
if (config.PACKAGED && !process.stdout.isTTY) {
  try {
    fs.mkdirSync(config.DATA_DIR, { recursive: true });
    const logFile = path.join(config.DATA_DIR, 'job-radar.log');
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 5e6) fs.renameSync(logFile, logFile + '.old');
    const out = fs.createWriteStream(logFile, { flags: 'a' });
    const w = (lvl) => (...a) => out.write(`[${new Date().toISOString()}] ${lvl}${a.map((x) => (x instanceof Error ? x.stack : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}\n`);
    console.log = w(''); console.error = w('ERREUR ');
  } catch {}
}

const cfg = config.load();
const store = new Store();
const clients = new Set();
let gmailStatus = { status: 'démarrage' };


const URL_BASE = `http://localhost:${cfg.port}`;
const VERSION = require('../package.json').version;

function broadcast(type, data) {
  const payload = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(payload);
}

function openUrl(url) {
  const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, { windowsHide: true }, () => {});
}

function desktopNotify(title, message, url) {
  if (!cfg.desktopNotifications) return;
  notify(title, message, () => openUrl(url || URL_BASE));
}

// ---------- Offres : tri selon tes préférences + notifications ----------
async function ingestOffers(offers, { source, live, mail, quiet }) {
  const p = search.prefs(cfg);
  const filtering = search.hasPrefs(p);
  const scored = [];
  for (const o of offers) {
    const r = await search.evaluate(o, p).catch(() => ({ match: false, score: 0, reasons: [] }));
    scored.push({ ...o, match: filtering ? r.match : false, score: r.score, reasons: r.reasons, distanceKm: r.distanceKm, salaryYear: r.salaryYear });
  }
  const meta = { date: Date.now(), subject: mail ? mail.subject : source, url: mail ? mail.url : null };
  if (mail) meta.date = mail.date;
  const added = store.addOffers(scored, meta, { live });
  if (!added.length) return [];
  const wanted = filtering && p.notifyOnlyMatches ? added.filter((o) => o.match) : added;
  const feed = {
    id: (mail ? mail.id : 'src-' + source + '-') + Date.now().toString(36), type: 'offers', date: meta.date,
    subject: mail ? mail.subject : `Nouvelles offres · ${source}`, count: added.length, matches: added.filter((o) => o.match).length, source,
    top: (wanted.length ? wanted : added).slice(0, 3).map((o) => `${o.title}${o.company ? ' @ ' + o.company : ''}`), url: meta.url, live, read: !live || !wanted.length
  };
  if (live && (wanted.length || !filtering)) store.pushFeed(feed);
  store.save();
  if (!live) return added;
  broadcast('offers', { offers: added, feed });
  if (quiet) {
    if (wanted.length) desktopNotify(`🎯 ${wanted.length} offre${wanted.length > 1 ? 's' : ''} pour toi (${source})`, wanted.slice(0, 3).map((o) => o.title).join(' · '), URL_BASE + '/#offres');
    return added;
  }
  // une notification par offre qui correspond (au-delà de 3 d'un coup : un résumé)
  const best = [...wanted].sort((x, y) => y.score - x.score);
  best.slice(0, 3).forEach((o, i) => setTimeout(() => desktopNotify(
    `🎯 ${o.title}`,
    [o.company, o.location, o.salary, o.reasons && o.reasons.filter((x) => !x.startsWith('«')).join(' · ')].filter(Boolean).join(' · ') + ` (${source})`,
    o.url || URL_BASE + '/#offres'), i * 1500));
  if (best.length > 3) setTimeout(() => desktopNotify(`🎯 +${best.length - 3} autres offres pour toi`, source, URL_BASE + '/#offres'), 4500);
  return added;
}

const EMOJI = { interview: '📅', rejection: '❌', offer: '🎉', viewed: '👀', message: '💬', confirmation: '📨', application: '📤' };
const LABEL = { interview: 'Entretien / échange proposé', rejection: 'Refus', offer: 'Proposition !', viewed: 'Candidature vue', message: 'Nouveau message', confirmation: 'Candidature reçue', application: 'Candidature envoyée' };

// ---------- Traitement des mails ----------
function handleMessage(m, { live }) {
  if (store.isSeen(m.id)) return;
  store.markSeen(m.id);
  const inThread = !!store.threadApp(m.threadId);
  const c = classify({ ...m, inThread });
  if (c.kind === 'ignore' || c.kind === 'sent_reply') {
    if (c.kind === 'sent_reply' && inThread) {
      // je réponds à un recruteur : on garde la trace sans changer le statut
      const app = store.threadApp(m.threadId);
      app.events.push({ id: m.id, kind: 'my_reply', date: m.date, subject: m.subject, from: 'moi', snippet: m.snippet.slice(0, 200), url: m.url });
      app.updatedAt = Math.max(app.updatedAt, m.date);
      if (live) broadcast('app', app);
    }
    return;
  }

  if (c.kind === 'offer_alert') {
    ingestOffers((c.offers || []).map((o) => ({ ...o, source: o.source || c.platform })), { source: c.platform, live, mail: m }).catch((e) => console.error('[offres]', e.message));
    return;
  }

  const r = store.applyMessage(m, c, { live });
  store.save();
  if (r && live) {
    broadcast('app', r.app);
    broadcast('feed', r.feed);
    desktopNotify(`${EMOJI[c.kind] || '🔔'} ${LABEL[c.kind] || 'Mise à jour'} — ${r.app.company}`, `${r.app.title}\n${m.subject}`, URL_BASE + '/#app-' + r.app.id);
  }
}

// ---------- Agent recruteur ----------
const agent = new RecruiterAgent(cfg, store, (type, data) => broadcast(type, data));

// ---------- Sources ----------
const gmail = new GmailWatcher(cfg, store);
gmail.on('message', handleMessage);
gmail.on('status', (s) => { gmailStatus = s; console.log('[gmail]', s.status, s.error || '', s.progress ? `${s.progress}/${s.total}` : ''); broadcast('status', s); });
gmail.on('reauth', () => desktopNotify('🔑 Reconnecte-toi avec Google', 'Job Radar ne peut plus lire tes mails : ouvre les Réglages et clique « Se connecter avec Google ».', URL_BASE + '/#settings'));
gmail.on('backfill_done', ({ count }) => { console.log(`[gmail] rattrapage terminé (${count} mails analysés)`); store.restoreEdits(); broadcast('reload', {}); });

// Plateformes interrogées en direct (API officielles + veille web)
const ft = new FranceTravail(cfg);
const sources = { francetravail: ft, adzuna: new Adzuna(cfg), webwatch: new WebWatch(cfg) };
for (const src of Object.values(sources)) {
  // 1er passage après (re)configuration : on récupère l'existant sans 50 notifications d'un coup
  src.on('offers', (offers) => {
    const quiet = !src.warm;
    src.warm = true;
    ingestOffers(offers, { source: src.name, live: true, quiet }).catch((e) => console.error('[offres]', e.message));
  });
  src.on('state', () => broadcast('sources', sourcesState()));
}
// ---------- Mises à jour ----------
const updater = new Updater(cfg, VERSION);
updater.on('available', (info) => {
  broadcast('update', info);
  desktopNotify('⬆️ Mise à jour de Job Radar disponible', `Version ${info.available.version}${info.available.notes ? ' : ' + info.available.notes : ''}`, URL_BASE + '/#update');
});
updater.on('state', (info) => broadcast('update', info));

function sourcesState() {
  return Object.fromEntries(Object.entries(sources).map(([k, s]) => [k, { name: s.name, enabled: s.enabled(), everyMin: Math.round(s.intervalMs() / 60000), ...s.state }]));
}
function restartSources() { for (const s of Object.values(sources)) { s.warm = false; s.restart(); } }

function aiError(e) {
  if (e && (e.status === 401 || /Could not resolve authentication|api key|apiKey/i.test(e.message || ''))) return 'Pas de connexion à l’API Claude : ajoute ta clé API dans ⚙️ Réglages.';
  if (e && e.status === 429) return 'Limite de débit de l’API atteinte, réessaie dans une minute.';
  return (e && e.message) || String(e);
}

// ---------- Réglages (depuis la page, sans terminal) ----------
function publicConfig() {
  return {
    configured: !!(cfg.gmailUser && (cfg.gmailAppPassword || cfg.googleRefreshToken)),
    googleAvailable: google.available(cfg), firstRunDone: !!cfg.firstRunDone, gmailAuth: cfg.googleRefreshToken ? 'google' : cfg.gmailAppPassword ? 'password' : null,
    firstName: cfg.firstName || '', gmailUser: cfg.gmailUser, hasPassword: !!cfg.gmailAppPassword,
    since: cfg.since, relanceAfterDays: cfg.relanceAfterDays, offerKeywords: cfg.offerKeywords || [],
    desktopNotifications: cfg.desktopNotifications !== false,
    hasApiKey: !!cfg.anthropicApiKey, agent: agent.configured(), hasCv: !!ai.loadCv(),
    search: search.prefs(cfg), sources: sourcesState(),
    franceTravail: { configured: ft.enabled(), clientId: (cfg.franceTravail || {}).clientId || '' },
    adzuna: { configured: sources.adzuna.enabled(), appId: (cfg.adzuna || {}).appId || '' },
    webWatch: { hours: Number((cfg.webWatch || {}).hours) || 0 },
    alertLinks: search.alertLinks(search.prefs(cfg)),
    autostart: autostart.installed(), translocated: autostart.translocated(),
    packaged: config.PACKAGED, update: updater.info(), platform: process.platform, version: VERSION, dataDir: config.HOME
  };
}

function testGmail(user, pass) {
  if (process.env.JR_SKIP_IMAP_TEST) return Promise.resolve();
  const { ImapFlow } = require('imapflow');
  const c = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user, pass }, logger: false });
  return c.connect().then(() => c.logout());
}

async function restartGmail() {
  await gmail.stop();
  gmail.stopped = false;
  gmail.client = null;
  gmail.start();
}

async function applySetup(b) {
  const warnings = [];
  const patch = {};
  patch.firstRunDone = true;
  if (typeof b.firstName === 'string') patch.firstName = b.firstName.trim().slice(0, 40);
  const user = String(b.gmailUser ?? cfg.gmailUser).trim();
  const pass = String(b.gmailAppPassword || '').replace(/\s+/g, '') || cfg.gmailAppPassword;
  const gmailChanged = user !== cfg.gmailUser || pass !== cfg.gmailAppPassword;
  if (gmailChanged) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(user)) return { ok: false, field: 'gmailUser', error: 'Adresse e-mail invalide.' };
    if (!pass) return { ok: false, field: 'gmailAppPassword', error: 'Il manque le mot de passe d’application (16 lettres).' };
    try { await testGmail(user, pass); } catch (e) {
      const msg = String((e && (e.responseText || e.message)) || e);
      return { ok: false, field: 'gmailAppPassword', error: /auth|credential|password|invalid/i.test(msg) ? 'Gmail refuse ce mot de passe. Il faut un mot de passe d’application (pas ton mot de passe habituel), et l’IMAP activé dans Gmail.' : 'Connexion à Gmail impossible : ' + msg };
    }
    patch.gmailUser = user; patch.gmailAppPassword = pass;
    if (b.gmailAppPassword) patch.googleRefreshToken = ''; // on passe au mot de passe d'application
  }
  if (b.since && /^\d{4}-\d{2}-\d{2}$/.test(b.since)) patch.since = b.since;
  if (b.relanceAfterDays) patch.relanceAfterDays = Math.max(1, Math.min(90, Number(b.relanceAfterDays) || 10));
  if (Array.isArray(b.offerKeywords)) patch.offerKeywords = b.offerKeywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 40);
  const list = (a, n = 30) => (Array.isArray(a) ? a : []).map((k) => String(k).trim().slice(0, 80)).filter(Boolean).slice(0, n);
  let sourcesChanged = false;
  if (b.search && typeof b.search === 'object') {
    const q = b.search;
    patch.search = {
      titles: list(q.titles, 12), exclude: list(q.exclude),
      places: (Array.isArray(q.places) ? q.places : []).slice(0, 8).map((x) => ({
        name: String(x.name || '').slice(0, 80), code: String(x.code || '').slice(0, 10), postcode: String(x.postcode || '').slice(0, 10),
        lat: Number(x.lat) || null, lon: Number(x.lon) || null, radius: Math.max(0, Math.min(200, Number(x.radius) || 0))
      })).filter((x) => x.name),
      remote: !!q.remote, salaryMin: Math.max(0, Math.min(500000, Number(q.salaryMin) || 0)),
      contracts: list(q.contracts).filter((c) => search.CONTRACTS.includes(c)), notifyOnlyMatches: q.notifyOnlyMatches !== false
    };
    patch.offerKeywords = patch.search.titles;
    sourcesChanged = true;
  }
  // Plateformes : on teste les identifiants avant d'enregistrer
  if (b.franceTravail && (b.franceTravail.clientId || b.franceTravail.clientSecret)) {
    const cur = cfg.franceTravail || {};
    const ftk = { ...cur, clientId: String(b.franceTravail.clientId || cur.clientId || '').trim(), clientSecret: String(b.franceTravail.clientSecret || cur.clientSecret || '').trim() };
    const t = new FranceTravail({ ...cfg, franceTravail: ftk });
    try { await t.test(); patch.franceTravail = ftk; sourcesChanged = true; } catch (e) { return { ok: false, field: 'ft', error: 'France Travail : ' + e.message }; }
  }
  if (b.franceTravail && b.franceTravail.disconnect) { patch.franceTravail = { ...(cfg.franceTravail || {}), clientId: '', clientSecret: '' }; sourcesChanged = true; }
  if (b.adzuna && (b.adzuna.appId || b.adzuna.appKey)) {
    const cur = cfg.adzuna || {};
    const azk = { appId: String(b.adzuna.appId || cur.appId || '').trim(), appKey: String(b.adzuna.appKey || cur.appKey || '').trim() };
    const t = new Adzuna({ ...cfg, adzuna: azk });
    try { await t.test(); patch.adzuna = azk; sourcesChanged = true; } catch (e) { return { ok: false, field: 'adzuna', error: 'Adzuna : ' + e.message }; }
  }
  if (b.adzuna && b.adzuna.disconnect) { patch.adzuna = {}; sourcesChanged = true; }
  if (b.webWatch && 'hours' in b.webWatch) { patch.webWatch = { hours: [0, 1, 3, 6, 12, 24].includes(Number(b.webWatch.hours)) ? Number(b.webWatch.hours) : 0 }; sourcesChanged = true; }
  if (typeof b.desktopNotifications === 'boolean') patch.desktopNotifications = b.desktopNotifications;
  const keyChanged = typeof b.anthropicApiKey === 'string' && b.anthropicApiKey.trim() && b.anthropicApiKey.trim() !== cfg.anthropicApiKey;
  if (keyChanged) patch.anthropicApiKey = b.anthropicApiKey.trim();
  const accountChanged = patch.gmailUser && cfg.gmailUser && patch.gmailUser !== cfg.gmailUser;
  const sinceChanged = patch.since && patch.since !== cfg.since;

  config.save(patch);
  Object.assign(cfg, config.load());

  // autre boîte mail ou autre date de départ : on recalcule tout
  if (accountChanged || sinceChanged) {
    if (!accountChanged) store.keepEdits();
    store.db.apps = store.db.apps.filter((a) => a.platform === 'Manuel');
    store.db.feed = []; store.db.offers = []; store.db.seen = {};
    store.db.meta = { ...store.db.meta, backfillDone: false, lastUid: 0, uidValidity: null };
    store.save();
    broadcast('reload', {});
  }
  if (sourcesChanged || keyChanged) restartSources();
  if (gmailChanged || sinceChanged) restartGmail().catch((e) => console.error('[gmail]', e.message));

  if (typeof b.autostart === 'boolean' && b.autostart !== autostart.installed()) {
    try {
      if (b.autostart) {
        if (autostart.translocated()) warnings.push('Démarrage auto : glisse d’abord Job Radar dans le dossier Applications, puis relance-le.');
        else autostart.install();
      } else autostart.remove();
    } catch (e) { warnings.push('Démarrage auto impossible : ' + e.message); }
  }
  if (keyChanged) {
    ai.resetClient();
    try { await setupAgent(cfg); } catch (e) { warnings.push('Radar : ' + aiError(e)); }
  }
  const pc = publicConfig();
  broadcast('settings', pc);
  return { ok: true, warnings, config: pc };
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.mp3': 'audio/mpeg', '.json': 'application/json' };

function readBody(req, max = 1e6) {
  return new Promise((resolve) => {
    let b = '';
    req.on('data', (c) => { b += c; if (b.length > max) req.destroy(); });
    req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch { resolve({}); } });
  });
}
const json = (res, code, data) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, URL_BASE);
  const p = u.pathname;
  let mm;
  // Protection : seules les pages de Job Radar lui-même peuvent l'utiliser (pas un autre site ouvert dans le navigateur)
  const host = String(req.headers.host || '');
  const okHosts = [`localhost:${cfg.port}`, `127.0.0.1:${cfg.port}`];
  if (!okHosts.includes(host)) { res.writeHead(403); return res.end('Forbidden'); }
  const origin = req.headers.origin;
  const site = req.headers['sec-fetch-site'];
  const nav = req.method === 'GET' && (req.headers['sec-fetch-mode'] === 'navigate' || !site);
  if ((origin && !okHosts.some((h) => origin === 'http://' + h)) || (site && !['same-origin', 'none'].includes(site) && !(nav && (p === '/' || p === '/auth/google/callback')))) {
    res.writeHead(403); return res.end('Forbidden');
  }
  try {
    if (p === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(`event: status\ndata: ${JSON.stringify(gmailStatus)}\n\n`);
      clients.add(res);
      const ka = setInterval(() => res.write(': ping\n\n'), 25000);
      req.on('close', () => { clearInterval(ka); clients.delete(res); });
      return;
    }
    // ---- Connexion avec Google
    if (p === '/auth/google' && req.method === 'GET') {
      try {
        const redirect = `http://127.0.0.1:${cfg.port}/auth/google/callback`;
        res.writeHead(302, { Location: google.authUrl(cfg, redirect, cfg.gmailUser || undefined), 'Cache-Control': 'no-store' });
      } catch (e) { res.writeHead(302, { Location: '/?google=' + encodeURIComponent(e.message) }); }
      return res.end();
    }
    if (p === '/auth/google/callback' && req.method === 'GET') {
      let back = '/?google=ok';
      try {
        if (u.searchParams.get('error')) throw new Error(u.searchParams.get('error') === 'access_denied' ? 'Connexion annulée.' : u.searchParams.get('error'));
        const g = await google.finish(cfg, u.searchParams.get('state'), u.searchParams.get('code'));
        if (!process.env.JR_SKIP_IMAP_TEST) {
          const { ImapFlow } = require('imapflow');
          const c = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user: g.email, accessToken: g.accessToken }, logger: false });
          await c.connect().then(() => c.logout()).catch((e) => { throw new Error('Gmail refuse l’accès (' + (e.responseText || e.message) + '). Vérifie que l’IMAP est activé dans Gmail.'); });
        }
        const changed = cfg.gmailUser && cfg.gmailUser !== g.email;
        const old = cfg.googleRefreshToken;
        config.save({ gmailUser: g.email, googleRefreshToken: g.refreshToken, gmailAppPassword: '', ...(cfg.firstName ? {} : { firstName: g.name }) });
        Object.assign(cfg, config.load());
        if (old && old !== g.refreshToken) google.revoke(old);
        if (changed) {
          store.db.apps = store.db.apps.filter((a) => a.platform === 'Manuel');
          store.db.feed = []; store.db.offers = []; store.db.seen = {};
          store.db.meta = { ...store.db.meta, backfillDone: false, lastUid: 0, uidValidity: null };
          store.save();
        }
        restartGmail().catch((e) => console.error('[gmail]', e.message));
        broadcast('settings', publicConfig());
      } catch (e) { back = '/?google=' + encodeURIComponent(e.message); }
      res.writeHead(302, { Location: `${URL_BASE}${back}`, 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (p === '/api/google/disconnect' && req.method === 'POST') {
      if (cfg.googleRefreshToken) google.revoke(cfg.googleRefreshToken);
      config.save({ googleRefreshToken: '' }); Object.assign(cfg, config.load());
      await gmail.stop(); gmail.setStatus('non configuré', { error: 'Ouvre ⚙️ Réglages pour connecter ta boîte Gmail' });
      broadcast('settings', publicConfig());
      return json(res, 200, publicConfig());
    }
    if (p === '/api/state' && req.method === 'GET') return json(res, 200, { ...store.snapshot(), status: gmailStatus, config: publicConfig() });
    if (p === '/api/settings' && req.method === 'GET') return json(res, 200, publicConfig());
    if (p === '/api/update' && req.method === 'GET') return json(res, 200, updater.info());
    if (p === '/api/update/check' && req.method === 'POST') { try { await updater.check(); } catch (e) { updater.error = e.message; } return json(res, 200, updater.info()); }
    if (p === '/api/update/install' && req.method === 'POST') {
      if (req.headers['x-job-radar'] !== 'update') return json(res, 403, {});
      try { await updater.install(); return json(res, 200, { ok: true, ...updater.info() }); } catch (e) { return json(res, 200, { ok: false, error: e.message }); }
    }
    if (p === '/api/cities' && req.method === 'GET') { try { return json(res, 200, await search.suggestCities(u.searchParams.get('q'))); } catch (e) { return json(res, 200, []); } }
    if (p === '/api/sources/run' && req.method === 'POST') { const b = await readBody(req); const src = sources[b.id]; if (src) src.run(); return json(res, 200, {}); }
    if (p === '/api/setup' && req.method === 'POST') return json(res, 200, await applySetup(await readBody(req)));
    if (p === '/api/quit' && req.method === 'POST') {
      if (req.headers['x-job-radar'] !== 'quit') return json(res, 403, {});
      json(res, 200, { ok: true });
      return setTimeout(() => shutdown(), 200);
    }
    if (p === '/api/apps' && req.method === 'POST') { const a = store.addManualApp(await readBody(req)); broadcast('app', a); return json(res, 200, a); }
    if ((mm = p.match(/^\/api\/apps\/(\w+)$/))) {
      if (req.method === 'PATCH') { const a = store.updateApp(mm[1], await readBody(req)); if (a) broadcast('app', a); return json(res, a ? 200 : 404, a || {}); }
      if (req.method === 'DELETE') { store.deleteApp(mm[1]); broadcast('app_deleted', { id: mm[1] }); return json(res, 200, {}); }
    }
    if ((mm = p.match(/^\/api\/apps\/(\w+)\/merge$/)) && req.method === 'POST') {
      const b = await readBody(req);
      const a = store.mergeApps(mm[1], b.sourceId);
      if (a) { broadcast('app_deleted', { id: b.sourceId }); broadcast('app', a); }
      return json(res, a ? 200 : 400, a || {});
    }
    if ((mm = p.match(/^\/api\/offers\/(\w+)$/)) && req.method === 'PATCH') { const o = store.updateOffer(mm[1], await readBody(req)); return json(res, o ? 200 : 404, o || {}); }
    if (p === '/api/feed/read' && req.method === 'POST') { const b = await readBody(req); store.markFeedRead(b.ids); return json(res, 200, {}); }
    // ----- Agent recruteur -----
    if (p === '/api/version') return json(res, 200, { app: 'job-radar', version: VERSION, root: config.HOME });
    if (p === '/api/shutdown' && req.method === 'POST') {
      // en-tête custom : un site web externe ne peut pas l'envoyer sans pré-vérification CORS (refusée)
      if (req.headers['x-job-radar'] !== 'takeover') return json(res, 403, {});
      json(res, 200, { ok: true });
      return setTimeout(() => shutdown(), 100);
    }
    if (p === '/api/agent' && req.method === 'GET') return json(res, 200, agent.publicState());
    if (p === '/api/agent/setup' && req.method === 'POST') {
      try { await setupAgent(cfg); broadcast('settings', publicConfig()); return json(res, 200, { ok: true }); } catch (e) { return json(res, 500, { error: aiError(e) }); }
    }
    if (p === '/api/agent/message' && req.method === 'POST') {
      const b = await readBody(req);
      if (!b.text || !b.text.trim()) return json(res, 400, { error: 'message vide' });
      try { await agent.send(b.text.trim()); return json(res, 200, { ok: true }); } catch (e) { return json(res, 500, { error: aiError(e) }); }
    }
    if (p === '/api/agent/reset' && req.method === 'POST') { await agent.reset(); return json(res, 200, {}); }
    if (p === '/api/agent/confirm' && req.method === 'POST') { const b = await readBody(req); try { await agent.confirm(b.id, !!b.allow); return json(res, 200, {}); } catch (e) { return json(res, 500, { error: aiError(e) }); } }
    // ----- CV -----
    if (p === '/api/cv' && req.method === 'GET') return json(res, 200, ai.loadCv());
    if (p === '/api/cv/import' && req.method === 'POST') {
      const b = await readBody(req, 15e6);
      if (!b.pdf) return json(res, 400, { error: 'Aucun PDF reçu (15 Mo max).' });
      try { return json(res, 200, await ai.importCvPdf(cfg, b.pdf)); } catch (e) { return json(res, 500, { error: aiError(e) }); }
    }
    if (p === '/api/cv/photo' && req.method === 'POST') {
      const b = await readBody(req, 8e6);
      if (!b.data || !/image\/(jpe?g|png)/.test(b.mime || '')) return json(res, 400, { error: 'Photo JPG ou PNG uniquement.' });
      ai.savePhoto(b.data, b.mime);
      return json(res, 200, { ok: true });
    }
    if (p === '/api/cv' && req.method === 'PUT') { ai.saveCv(await readBody(req)); return json(res, 200, { ok: true }); }
    if (p === '/api/cv/tailor' && req.method === 'POST') {
      const b = await readBody(req);
      const o = b.offerId ? store.db.offers.find((x) => x.id === b.offerId) : null;
      try {
        const r = await ai.tailorCv(cfg, { offerTitle: b.title || (o && o.title), company: b.company || (o && o.company), url: b.url || (o && o.url), offerText: b.offerText });
        return json(res, 200, r);
      } catch (e) { return json(res, e.code === 'NEED_TEXT' || e.code === 'NO_CV' ? 422 : 500, { error: e.code ? e.message : aiError(e), code: e.code }); }
    }
    if (p === '/api/cv/variants' && req.method === 'GET') return json(res, 200, ai.listVariants());
    if (p === '/api/cv/variants' && req.method === 'POST') { const b = await readBody(req); return json(res, 200, { file: ai.saveVariant(b.name, b.data) }); }
    if ((mm = p.match(/^\/api\/cv\/variants\/([\w.-]+)$/))) return json(res, 200, ai.readVariant(mm[1]));
    if (p === '/cv/photo.jpg') {
      const ph = ai.photoPath();
      if (!ph) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': ph.endsWith('.png') ? 'image/png' : 'image/jpeg', 'Cache-Control': 'no-store' });
      return fs.createReadStream(ph).pipe(res);
    }
    if (p === '/api/test-notif' && req.method === 'POST') {
      desktopNotify('🔔 Job Radar', 'Les notifications fonctionnent !', URL_BASE);
      broadcast('feed', { id: 'test-' + Date.now(), type: 'test', date: Date.now(), subject: 'Notification de test', company: 'Job Radar', title: 'Tout marche 👌', live: true, read: false });
      return json(res, 200, {});
    }
    if (p === '/api/resync' && req.method === 'POST') {
      // repart de zéro (garde les candidatures ajoutées à la main)
      store.keepEdits(); // notes, prochaine étape, favoris… sont remis sur les fiches recalculées
      store.db.apps = store.db.apps.filter((a) => a.platform === 'Manuel');
      store.db.feed = []; store.db.offers = []; store.db.seen = {};
      store.db.meta.backfillDone = false;
      store.save();
      broadcast('reload', {});
      if (gmail.client) gmail.enqueue(() => gmail.backfill(String(gmail.client.mailbox.uidValidity))).then(() => { if (gmail.client) gmail.setStatus('en direct', { mailbox: gmail.mailbox }); });
      else restartGmail().catch((e) => console.error('[gmail]', e.message));
      return json(res, 200, {});
    }
    // fichiers statiques
    let rel = p === '/' ? 'index.html' : decodeURIComponent(p);
    let buf = assets.get(rel);
    if (!buf) { rel = 'index.html'; buf = assets.get(rel); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(rel)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  } catch (e) {
    console.error(e);
    json(res, 500, { error: e.message });
  }
});

server.on('error', (e) => {
  if (e.code !== 'EADDRINUSE') throw e;
  const quiet = process.argv.includes('--no-open');
  if (process.env.JR_TAKEOVER) { console.log(`Le port ${cfg.port} est toujours occupé. Redémarre ton ordi puis relance Job Radar.`); return process.exit(1); }
  require('./takeover').takeover(cfg.port, config.HOME, VERSION).then((r) => {
    if (r === 'foreign') { console.log(`Le port ${cfg.port} est utilisé par un autre programme. Change "port" dans config.json.`); return process.exit(1); }
    if (r === 'same') { console.log(`Job Radar tourne déjà sur ${URL_BASE}`); if (!quiet) openUrl(URL_BASE); return process.exit(0); }
    if (r === 'autostart') {
      console.log(`  ✅ Nouvelle version lancée (démarrage auto) : ${URL_BASE}\n  Tu peux fermer ce terminal.`);
      if (!quiet) setTimeout(() => openUrl(URL_BASE), 1500);
      return setTimeout(() => process.exit(0), 2500);
    }
    // relance ce même programme, qui relit la config / les données reprises
    const args = config.SEA ? process.argv.slice(2) : process.argv.slice(1);
    const child = require('child_process').spawn(process.execPath, args, { stdio: 'inherit', windowsHide: true, env: { ...process.env, JR_TAKEOVER: '1' } });
    child.on('exit', (c) => process.exit(c || 0));
  }).catch((err) => { console.error(err); process.exit(1); });
});

// Écoute uniquement en local (pas accessible depuis le réseau)
server.listen(cfg.port, '127.0.0.1', () => {
  console.log(`\n  📡 Job Radar en route : ${URL_BASE}\n`);
  gmail.start();
  restartSources();
  updater.start();
  markHealthy();
  // met à jour l'agent Radar si sa définition a changé avec une nouvelle version
  if (needsUpdate(cfg)) setupAgent(cfg, (m) => console.log('[agent]', m)).catch((e) => console.error('[agent]', e.message));
  if (cfg.openBrowserOnStart && !process.argv.includes('--no-open')) setTimeout(() => openUrl(URL_BASE), 1500);
});

const shutdown = async () => { await gmail.stop(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
