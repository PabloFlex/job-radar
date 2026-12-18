// Connexion Gmail en IMAP + IDLE (push temps réel) — rattrapage depuis la date "since"
const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const { EventEmitter } = require('events');

const BACKFILL_QUERY = (since) => {
  const d = since.replace(/-/g, '/');
  return `after:${d} (candidature OR candidatures OR application OR applying OR postulé OR postuler OR entretien OR recrutement OR recruteur OR recruiter OR interview OR "votre profil" OR "votre CV" OR "suite à votre" OR from:jobalert.indeed.com OR from:hellowork.com OR from:linkedin.com OR from:apec.fr OR from:welcometothejungle.com OR from:welcomekit.co OR from:teamtailor-mail.com OR from:talent-soft.com OR from:makesense.org OR from:collective.work OR from:francetravail.fr)`;
};

const toHex = (v) => { try { return BigInt(v).toString(16); } catch { return null; } };

class GmailWatcher extends EventEmitter {
  constructor(cfg, store) {
    super();
    this.cfg = cfg;
    this.store = store;
    this.client = null;
    this.mailbox = null;
    this.status = 'déconnecté';
    this.backoff = 2000;
    this.stopped = false;
    this.busy = Promise.resolve();
  }

  setStatus(s, extra) { this.status = s; this.emit('status', { status: s, ...extra }); }

  async start() {
    if (!this.cfg.gmailUser || !(this.cfg.gmailAppPassword || this.cfg.googleRefreshToken)) {
      this.setStatus('non configuré', { error: 'Ouvre ⚙️ Réglages pour connecter ta boîte Gmail' });
      return;
    }
    this.connect();
    // Filet de sécurité : vérif toutes les 60 s même si IDLE rate quelque chose
    this.pollTimer = setInterval(() => this.enqueue(() => this.checkNew()), 60000);
  }

  enqueue(fn) {
    this.busy = this.busy.then(fn).catch((e) => console.error('[gmail]', e.message));
    return this.busy;
  }

  async connect() {
    if (this.stopped) return;
    this.setStatus('connexion…');
    let auth;
    if (this.cfg.googleRefreshToken) {
      try { auth = { user: this.cfg.gmailUser, accessToken: await require('./google').accessToken(this.cfg) }; } catch (e) {
        if (e.code === 'REAUTH') {
          this.setStatus('erreur', { error: 'Ta connexion Google a expiré : reconnecte-toi avec Google dans ⚙️ Réglages', reauth: true });
          this.emit('reauth');
          this.reauthTimer = setTimeout(() => this.connect(), 30 * 60000); // si tu te reconnectes, Réglages relance tout de suite
          return;
        }
        this.setStatus('reconnexion…', { error: 'Google : ' + e.message });
        setTimeout(() => this.connect(), this.backoff); this.backoff = Math.min(this.backoff * 2, 60000);
        return;
      }
    } else auth = { user: this.cfg.gmailUser, pass: this.cfg.gmailAppPassword };
    if (this.stopped) return;
    const client = new ImapFlow({
      host: 'imap.gmail.com', port: 993, secure: true,
      auth,
      logger: false, maxIdleTime: 4 * 60 * 1000, emitLogs: false
    });
    this.client = client;
    client.on('error', (e) => console.error('[imap] erreur', e.message));
    client.on('close', () => {
      if (this.client !== client) return;
      this.client = null;
      this.setStatus('reconnexion…');
      if (!this.stopped) setTimeout(() => this.connect(), this.backoff);
      this.backoff = Math.min(this.backoff * 2, 60000);
    });
    client.on('exists', () => this.enqueue(() => this.checkNew()));
    try {
      await client.connect();
      const boxes = await client.list();
      const all = boxes.find((b) => b.specialUse === '\\All');
      this.mailbox = all ? all.path : 'INBOX';
      await client.mailboxOpen(this.mailbox, { readOnly: true });
      this.backoff = 2000;
      this.setStatus('connecté', { mailbox: this.mailbox });
      const meta = this.store.db.meta;
      const uidValidity = String(client.mailbox.uidValidity);
      if (!meta.backfillDone || meta.uidValidity !== uidValidity || meta.since !== this.cfg.since) {
        await this.enqueue(() => this.backfill(uidValidity));
      } else {
        await this.enqueue(() => this.checkNew());
      }
      this.setStatus('en direct', { mailbox: this.mailbox });
    } catch (e) {
      const auth = /auth|credentials|AUTHENTICATIONFAILED|Invalid/i.test(e.message + (e.responseText || ''));
      this.setStatus('erreur', { error: auth ? (this.cfg.googleRefreshToken ? 'Gmail refuse la connexion Google : reconnecte-toi dans ⚙️ Réglages' : 'Identifiants refusés par Gmail : vérifie le mot de passe d’application dans ⚙️ Réglages') : e.message });
      try { client.close(); } catch {}
    }
  }

  async backfill(uidValidity) {
    const client = this.client;
    if (!client) return;
    this.setStatus('rattrapage…', { mailbox: this.mailbox });
    const uids = await client.search({ gmraw: BACKFILL_QUERY(this.cfg.since) }, { uid: true });
    const sentUids = await client.search({ gmraw: `after:${this.cfg.since.replace(/-/g, '/')} in:sent` }, { uid: true });
    const set = [...new Set([...(uids || []), ...(sentUids || [])])].sort((a, b) => a - b);
    console.log(`[gmail] rattrapage : ${set.length} mails à analyser depuis le ${this.cfg.since}`);
    const msgs = [];
    for (let i = 0; i < set.length; i += 40) {
      const chunk = set.slice(i, i + 40);
      for await (const msg of client.fetch(chunk, { uid: true, source: true, threadId: true, labels: true, internalDate: true, emailId: true }, { uid: true })) {
        if (this.store.isSeen(msg.emailId)) continue;
        try { msgs.push(await this.normalize(msg)); } catch (e) { console.error('[gmail] mail illisible ignoré :', e.message); }
      }
      this.setStatus('rattrapage…', { progress: Math.min(i + 40, set.length), total: set.length });
    }
    msgs.sort((a, b) => a.date - b.date);
    let bad = 0;
    for (const m of msgs) {
      try { this.emit('message', m, { live: false }); } catch (e) { bad++; console.error('[gmail] mail ignoré :', m.subject, '-', e.message); }
    }
    if (bad) console.error(`[gmail] ${bad} mail(s) n'ont pas pu être analysés`);
    const meta = this.store.db.meta;
    meta.backfillDone = true;
    meta.uidValidity = uidValidity;
    meta.since = this.cfg.since;
    meta.lastUid = Math.max(meta.lastUid || 0, client.mailbox.uidNext - 1);
    this.store.save();
    this.emit('backfill_done', { count: msgs.length });
    if (this.client === client) this.setStatus('en direct', { mailbox: this.mailbox });
  }

  async checkNew() {
    const client = this.client;
    if (!client || !client.usable) return;
    const meta = this.store.db.meta;
    if (!meta.backfillDone || !meta.lastUid) return;
    const from = meta.lastUid + 1;
    if (client.mailbox.uidNext && from >= client.mailbox.uidNext) return;
    const fresh = [];
    for await (const msg of client.fetch(`${from}:*`, { uid: true, source: true, threadId: true, labels: true, internalDate: true, emailId: true }, { uid: true })) {
      if (msg.uid < from) continue;
      meta.lastUid = Math.max(meta.lastUid || 0, msg.uid);
      if (this.store.isSeen(msg.emailId)) continue;
      try { fresh.push(await this.normalize(msg)); } catch (e) { console.error('[gmail] mail illisible ignoré :', e.message); }
    }
    fresh.sort((a, b) => a.date - b.date);
    for (const m of fresh) {
      try { this.emit('message', m, { live: true }); } catch (e) { console.error('[gmail] mail ignoré :', m.subject, '-', e.message); }
    }
    if (fresh.length) this.store.save();
  }

  async normalize(msg) {
    const p = await simpleParser(msg.source, { skipImageLinks: true, skipTextToHtml: true });
    const labels = [...(msg.labels || [])];
    const from = (p.from && p.from.value && p.from.value[0]) || {};
    const to = (p.to && (Array.isArray(p.to) ? p.to.flatMap((x) => x.value) : p.to.value)) || [];
    const isSent = labels.includes('\\Sent') || (from.address || '').toLowerCase() === this.cfg.gmailUser.toLowerCase();
    const hexId = toHex(msg.emailId);
    const text = p.text || '';
    return {
      id: msg.emailId,
      threadId: msg.threadId,
      date: (p.date || msg.internalDate || new Date()).getTime(),
      from: { address: (from.address || '').toLowerCase(), name: from.name || '' },
      to: to.map((t) => ({ address: (t.address || '').toLowerCase(), name: t.name || '' })),
      subject: p.subject || '',
      text,
      html: typeof p.html === 'string' ? p.html : '',
      snippet: text.replace(/\s+/g, ' ').replace(/↥.*?↥/g, '').trim().slice(0, 300),
      isSent,
      inReplyTo: p.inReplyTo || null,
      hasPdf: (p.attachments || []).some((a) => /pdf|word|document/.test(a.contentType || '') || /\.(pdf|docx?)$/i.test(a.filename || '')),
      url: hexId ? `https://mail.google.com/mail/u/0/#all/${hexId}` : null
    };
  }

  async stop() {
    this.stopped = true;
    clearInterval(this.pollTimer); clearTimeout(this.reauthTimer);
    const c = this.client;
    this.client = null; // évite la reconnexion automatique sur "close"
    if (c) await c.logout().catch(() => {});
  }
}

module.exports = { GmailWatcher };
