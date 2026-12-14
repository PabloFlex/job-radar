// Stockage JSON + logique de rattachement des emails aux candidatures
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DATA_DIR } = require('./config');
const { norm, GENERIC_PLATFORM } = require('./classify');

const DB_PATH = path.join(DATA_DIR, 'db.json');
const id = () => crypto.randomBytes(6).toString('hex');

const STATUS_RANK = { sent: 0, confirmed: 1, viewed: 2, message: 3, interview: 4, offer: 6, rejected: 5 };
const KIND_TO_STATUS = { application: 'sent', confirmation: 'confirmed', viewed: 'viewed', message: 'message', interview: 'interview', offer: 'offer', rejection: 'rejected' };

const companyKey = (c) => norm(c || '').replace(/\b(sas|sa|sarl|group|groupe|france|paris|the|inc|ltd|gmbh)\b/g, '').replace(/[^a-z0-9]/g, '');
const titleKey = (t) => norm(t || '').replace(/\b(h\/f|f\/h|m\/f|h\/f\/x|f\/h\/x|h\/f\/nb|cdi|senior|junior)\b/g, '').replace(/[^a-z0-9]/g, '');

class Store {
  constructor() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    this.db = { apps: [], offers: [], feed: [], seen: {}, meta: {} };
    if (fs.existsSync(DB_PATH)) {
      try { this.db = { ...this.db, ...JSON.parse(fs.readFileSync(DB_PATH, 'utf8')) }; } catch (e) { console.error('db.json illisible, on repart à zéro', e.message); }
    }
    this._t = null;
  }

  save() {
    clearTimeout(this._t);
    this._t = setTimeout(() => {
      const tmp = DB_PATH + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.db));
      fs.renameSync(tmp, DB_PATH);
    }, 300);
  }

  isSeen(msgId) { return !!this.db.seen[msgId]; }
  markSeen(msgId) { this.db.seen[msgId] = 1; }

  threadApp(threadId) { return this.db.apps.find((a) => a.threadIds.includes(threadId)); }

  findApp({ threadId, senderAddr, company, title }) {
    const apps = this.db.apps;
    if (threadId) { const a = apps.find((x) => x.threadIds.includes(threadId)); if (a) return a; }
    const domain = (senderAddr || '').split('@')[1] || '';
    const specificSender = senderAddr && !GENERIC_PLATFORM.test(domain) && !/^(no-?reply|noreply|ne-?pas-?repondre|donotreply)@/.test(senderAddr);
    const ck = companyKey(company);
    const tk = titleKey(title);
    const scored = apps.map((a) => {
      let s = 0;
      if (specificSender && a.senders.includes(senderAddr)) s += 5;
      if (ck && a.companyKey && (a.companyKey === ck || (ck.length > 3 && (a.companyKey.includes(ck) || ck.includes(a.companyKey))))) s += 4;
      if (tk && a.titleKey && (a.titleKey === tk || (tk.length > 6 && (a.titleKey.includes(tk) || tk.includes(a.titleKey))))) s += 3;
      if (!specificSender && domain && a.senderDomains.includes(domain) && !GENERIC_PLATFORM.test(domain) && !/talent-soft|teamtailor|welcomekit|smartrecruiters|lever|greenhouse|workday|recruitee/.test(domain)) s += 2;
      return { a, s };
    }).filter((x) => x.s >= 4).sort((x, y) => y.s - x.s || y.a.updatedAt - x.a.updatedAt);
    return scored[0] ? scored[0].a : null;
  }

  // Applique un email classé. Retourne { app, event } ou null
  applyMessage(m, c, { live }) {
    const status = KIND_TO_STATUS[c.kind];
    if (!status) return null;
    let app = this.findApp({ threadId: m.threadId, senderAddr: m.isSent ? null : m.from.address, company: c.company, title: c.title });
    let created = false;
    if (!app) {
      app = {
        id: id(), company: c.company || '(entreprise inconnue)', title: c.title || '(poste non détecté)', platform: c.platform || null,
        companyKey: companyKey(c.company), titleKey: titleKey(c.title), status: status, appliedAt: m.date, updatedAt: m.date,
        lastResponseAt: null, threadIds: [], senders: [], senderDomains: [], events: [], notes: '', manualStatus: false, starred: false
      };
      this.db.apps.push(app);
      created = true;
    }
    if (m.threadId && !app.threadIds.includes(m.threadId)) app.threadIds.push(m.threadId);
    if (!m.isSent && m.from.address) {
      if (!app.senders.includes(m.from.address)) app.senders.push(m.from.address);
      const d = m.from.address.split('@')[1];
      if (d && !app.senderDomains.includes(d)) app.senderDomains.push(d);
    }
    if (c.company && (app.company.startsWith('(') || (c.company.length > app.company.length && companyKey(c.company).includes(app.companyKey)))) { app.company = c.company; app.companyKey = companyKey(c.company); }
    if (c.title && app.title.startsWith('(')) { app.title = c.title; app.titleKey = titleKey(c.title); }
    if (!app.platform && c.platform) app.platform = c.platform;
    if (m.date < app.appliedAt) app.appliedAt = m.date;

    const ev = { id: id(), msgId: m.id, kind: c.kind, date: m.date, subject: m.subject, from: m.from.name || m.from.address, snippet: (m.snippet || '').slice(0, 280), url: m.url };
    app.events.push(ev);
    app.events.sort((a, b) => a.date - b.date);
    if (m.date >= app.updatedAt) app.updatedAt = m.date;
    if (!['application', 'confirmation'].includes(c.kind)) app.lastResponseAt = Math.max(app.lastResponseAt || 0, m.date);

    // Statut : le plus "avancé" chronologiquement, refus/offre = terminal sauf évènement plus récent
    if (!app.manualStatus) app.status = computeStatus(app);

    const feedItem = { id: id(), type: c.kind, appId: app.id, company: app.company, title: app.title, date: m.date, subject: m.subject, snippet: ev.snippet, from: ev.from, url: m.url, live: !!live, read: !live, created };
    this.pushFeed(feedItem);
    return { app, event: ev, feed: feedItem, created };
  }

  addOffers(offers, meta, { live }) {
    const added = [];
    for (const o of offers) {
      const key = norm((o.title || '') + '|' + (o.company || ''));
      if (this.db.offers.some((x) => x.key === key)) continue;
      const offer = { id: id(), key, ...o, date: meta.date, alertSubject: meta.subject, mailUrl: meta.url, status: 'new', live: !!live };
      this.db.offers.push(offer);
      added.push(offer);
    }
    // garder les 1500 plus récentes
    if (this.db.offers.length > 1500) this.db.offers = this.db.offers.sort((a, b) => b.date - a.date).slice(0, 1500);
    return added;
  }

  pushFeed(item) {
    this.db.feed.push(item);
    if (this.db.feed.length > 2000) this.db.feed = this.db.feed.sort((a, b) => b.date - a.date).slice(0, 2000);
  }

  updateApp(appId, patch) {
    const a = this.db.apps.find((x) => x.id === appId);
    if (!a) return null;
    for (const k of ['company', 'title', 'notes', 'starred', 'platform']) if (k in patch) a[k] = patch[k];
    if ('company' in patch) a.companyKey = companyKey(patch.company);
    if ('title' in patch) a.titleKey = titleKey(patch.title);
    if ('status' in patch) { a.status = patch.status; a.manualStatus = true; }
    if (patch.resetStatus) { a.manualStatus = false; a.status = computeStatus(a); }
    if (patch.relancedAt) a.relancedAt = patch.relancedAt;
    this.save();
    return a;
  }

  mergeApps(targetId, sourceId) {
    const t = this.db.apps.find((x) => x.id === targetId);
    const s = this.db.apps.find((x) => x.id === sourceId);
    if (!t || !s || t === s) return null;
    t.threadIds = [...new Set([...t.threadIds, ...s.threadIds])];
    t.senders = [...new Set([...t.senders, ...s.senders])];
    t.senderDomains = [...new Set([...t.senderDomains, ...s.senderDomains])];
    t.events = [...t.events, ...s.events].sort((a, b) => a.date - b.date);
    t.appliedAt = Math.min(t.appliedAt, s.appliedAt);
    t.updatedAt = Math.max(t.updatedAt, s.updatedAt);
    t.lastResponseAt = Math.max(t.lastResponseAt || 0, s.lastResponseAt || 0) || null;
    if (!t.manualStatus) t.status = computeStatus(t);
    this.db.apps = this.db.apps.filter((x) => x !== s);
    this.db.feed.forEach((f) => { if (f.appId === s.id) f.appId = t.id; });
    this.save();
    return t;
  }

  addManualApp(data) {
    const now = Date.now();
    const a = {
      id: id(), company: data.company || '?', title: data.title || '?', platform: data.platform || 'Manuel', companyKey: companyKey(data.company), titleKey: titleKey(data.title),
      status: 'sent', appliedAt: data.appliedAt || now, updatedAt: now, lastResponseAt: null, threadIds: [], senders: [], senderDomains: [],
      events: [{ id: id(), kind: 'application', date: data.appliedAt || now, subject: 'Ajout manuel', from: 'moi', snippet: data.notes || '' }], notes: data.notes || '', manualStatus: false, starred: false, url: data.url || null
    };
    this.db.apps.push(a);
    this.save();
    return a;
  }

  deleteApp(appId) { this.db.apps = this.db.apps.filter((a) => a.id !== appId); this.save(); }

  updateOffer(offerId, patch) {
    const o = this.db.offers.find((x) => x.id === offerId);
    if (!o) return null;
    if (patch.status) o.status = patch.status;
    this.save();
    return o;
  }

  markFeedRead(ids) {
    const set = ids ? new Set(ids) : null;
    this.db.feed.forEach((f) => { if (!set || set.has(f.id)) f.read = true; });
    this.save();
  }

  snapshot() {
    return {
      apps: this.db.apps,
      offers: this.db.offers.filter((o) => o.status !== 'hidden').sort((a, b) => b.date - a.date).slice(0, 600),
      feed: this.db.feed.sort((a, b) => b.date - a.date).slice(0, 400),
      meta: this.db.meta
    };
  }
}

function computeStatus(app) {
  let st = 'sent';
  let stDate = 0;
  for (const e of app.events) {
    const s = KIND_TO_STATUS[e.kind];
    if (!s) continue;
    // un évènement plus récent l'emporte s'il est au moins aussi "fort", sauf "confirmed"/"viewed" après une vraie réponse
    if (s === 'rejected' || s === 'offer' || STATUS_RANK[s] >= STATUS_RANK[st] || (e.date > stDate && (s === 'interview' || (s === 'message' && st !== 'rejected')))) { st = s; stDate = e.date; }
  }
  return st;
}

module.exports = { Store, computeStatus };
