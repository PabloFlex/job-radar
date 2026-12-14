// Agent "Radar" (recruteur / chasseur de têtes) — session Claude Managed Agents pilotée par le serveur local
const fs = require('fs');
const path = require('path');
const { default: Anthropic } = require('@anthropic-ai/sdk');
const { DATA_DIR } = require('./config');
const { getClient, loadCv } = require('./ai');

const STATE_PATH = path.join(DATA_DIR, 'agent.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class RecruiterAgent {
  constructor(cfg, store, broadcast) {
    this.cfg = cfg;
    this.store = store;
    this.broadcast = broadcast;
    this.state = { sessionId: null, transcript: [] };
    if (fs.existsSync(STATE_PATH)) { try { this.state = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8')); } catch {} }
    this.loopFor = null;
    this.busy = false;
    this.seen = new Set();
    this.calls = new Map();       // event id -> custom tool call en attente
    this.handled = new Set();     // appels déjà exécutés / répondus
  }

  configured() { return !!(this.cfg.agent && this.cfg.agent.agentId && this.cfg.agent.environmentId); }
  client() { return getClient(this.cfg); }
  save() { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(STATE_PATH, JSON.stringify(this.state)); }

  push(entry) {
    const e = { ts: Date.now(), ...entry };
    this.state.transcript.push(e);
    if (this.state.transcript.length > 300) this.state.transcript = this.state.transcript.slice(-300);
    this.save();
    this.broadcast('agent', { kind: 'entry', entry: e });
  }

  publicState() { return { configured: this.configured(), busy: this.busy, transcript: this.state.transcript }; }

  async ensureSession() {
    if (this.state.sessionId) return this.state.sessionId;
    const { agentId, agentVersion, environmentId } = this.cfg.agent;
    const base = { agent: agentVersion ? { type: 'agent', id: agentId, version: agentVersion } : agentId, environment_id: environmentId, title: 'Job Radar — conversation' };
    let session;
    try {
      // async tools : l'agent continue de travailler pendant que nos outils locaux répondent
      session = await this.client().beta.sessions.create({ ...base, async_tools: { type: 'enabled' } });
    } catch (e) {
      if (e && e.error && JSON.stringify(e.error).includes('async_tools_unsupported')) session = await this.client().beta.sessions.create(base);
      else throw e;
    }
    this.state.sessionId = session.id;
    this.seen.clear(); this.calls.clear(); this.handled.clear();
    this.save();
    return session.id;
  }

  async send(text) {
    if (!this.configured()) throw new Error('Radar n’est pas activé : ajoute ta clé API Claude dans ⚙️ Réglages.');
    const sid = await this.ensureSession();
    this.push({ role: 'user', text });
    this.setBusy(true);
    try {
      await this.client().beta.sessions.events.send(sid, { events: [{ type: 'user.message', content: [{ type: 'text', text }] }] });
    } catch (e) {
      this.setBusy(false);
      if (e.status === 404) { this.state.sessionId = null; this.save(); } // session expirée : on en recrée une au prochain message
      throw e;
    }
    // le flux est ouvert après l'envoi : l'historique relu au démarrage rattrape les premiers évènements
    this.startLoop(sid);
  }

  async reset() {
    if (this.state.sessionId && this.busy) {
      try { await this.client().beta.sessions.events.send(this.state.sessionId, { events: [{ type: 'user.interrupt' }] }); } catch {}
    }
    this.state = { sessionId: null, transcript: [] };
    this.loopFor = null;
    this.setBusy(false);
    this.save();
    this.broadcast('agent', { kind: 'reset' });
  }

  async confirm(eventId, allow) {
    const sid = this.state.sessionId;
    if (!sid) return;
    await this.client().beta.sessions.events.send(sid, { events: [{ type: 'user.tool_confirmation', tool_use_id: eventId, result: allow ? 'allow' : 'deny' }] });
    this.broadcast('agent', { kind: 'ask_done', id: eventId, allow });
  }

  setBusy(b) { if (this.busy !== b) { this.busy = b; this.broadcast('agent', { kind: 'busy', busy: b }); } }

  // ---- Boucle de lecture du flux de la session (reconnexion incluse) ----
  startLoop(sid) {
    if (this.loopFor === sid) return;
    this.loopFor = sid;
    this.loop(sid).catch((e) => {
      console.error('[agent]', e.message);
      this.push({ role: 'error', text: 'Erreur agent : ' + e.message });
    }).finally(() => { if (this.loopFor === sid) { this.loopFor = null; this.setBusy(false); } });
  }

  async loop(sid) {
    const sessions = this.client().withOptions({ maxRetries: 6 }).beta.sessions;
    while (this.loopFor === sid) {
      let stream;
      let done = false;
      try {
        stream = await sessions.events.stream(sid, { event_deltas: ['agent.message'] });
        // rattrape ce qui a pu passer pendant une coupure
        for await (const ev of sessions.events.list(sid)) { if (this.handle(sid, ev, false)) done = true; else if (ev.type === 'session.status_running' || ev.type === 'user.message') done = false; }
        if (done && !this.calls.size) return;
        for await (const ev of stream) {
          if (this.loopFor !== sid) return;
          if (this.handle(sid, ev, true) && !this.calls.size) return;
        }
      } catch (e) {
        if (e instanceof Anthropic.APIError && e.status && e.status < 500 && ![408, 409, 429].includes(e.status)) throw e;
        console.log('[agent] flux coupé, reconnexion…', e.message);
      } finally {
        try { stream && stream.controller.abort(); } catch {}
      }
      await sleep(1000);
    }
  }

  // Retourne true quand le tour de l'agent est terminé
  handle(sid, ev, live) {
    if (ev.type === 'event_start') return false;
    if (ev.type === 'event_delta') {
      const c = ev.delta && ev.delta.content;
      if (live && c && c.type === 'text') this.broadcast('agent', { kind: 'delta', id: ev.event_id, text: c.text });
      return false;
    }
    if (!ev.id || this.seen.has(ev.id)) return false;
    if (ev.type === 'user.tool_confirmation' && !ev.processed_at) return false; // pas encore pris en compte
    this.seen.add(ev.id);
    const fresh = live || !this.state.transcript.some((t) => t.eventId === ev.id);

    switch (ev.type) {
      case 'session.status_running':
        this.setBusy(true);
        break;
      case 'agent.message': {
        const text = (ev.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
        if (text && fresh) this.push({ role: 'assistant', text, eventId: ev.id });
        break;
      }
      case 'agent.tool_use':
        if (fresh) this.push({ role: 'tool', name: ev.name, text: describeTool(ev.name, ev.input), eventId: ev.id });
        if (ev.evaluated_permission === 'ask' && fresh) this.push({ role: 'ask', name: ev.name, text: describeTool(ev.name, ev.input), askId: ev.id, eventId: ev.id + ':ask' });
        break;
      case 'agent.custom_tool_use':
        if (this.handled.has(ev.id)) break;
        if (fresh) this.push({ role: 'tool', name: ev.name, text: describeTool(ev.name, ev.input), eventId: ev.id });
        if (ev.evaluated_permission === 'deny') { this.handled.add(ev.id); break; }
        if (ev.evaluated_permission === 'ask') {
          this.calls.set(ev.id, ev);
          if (fresh) this.push({ role: 'ask', name: ev.name, text: describeTool(ev.name, ev.input), askId: ev.id, eventId: ev.id + ':ask' });
          break;
        }
        this.calls.set(ev.id, ev);
        this.runTool(sid, ev);
        break;
      case 'user.tool_confirmation': {
        const call = this.calls.get(ev.tool_use_id);
        if (call && !this.handled.has(call.id)) {
          if (ev.result === 'allow') this.runTool(sid, call);
          else { this.handled.add(call.id); this.calls.delete(call.id); }
        }
        break;
      }
      case 'user.custom_tool_result':
        this.handled.add(ev.custom_tool_use_id);
        this.calls.delete(ev.custom_tool_use_id);
        break;
      case 'session.error':
        if (fresh) this.push({ role: 'error', text: (ev.error && ev.error.message) || 'Erreur de session', eventId: ev.id });
        break;
      case 'session.status_idle':
        if (!ev.stop_reason || ev.stop_reason.type !== 'requires_action') { this.setBusy(false); return true; }
        break;
      case 'session.status_terminated':
      case 'session.deleted':
        this.state.sessionId = null; this.save(); this.setBusy(false);
        return true;
    }
    return false;
  }

  async runTool(sid, call) {
    if (this.handled.has(call.id)) return;
    this.handled.add(call.id);
    let text; let isError = false;
    try { text = JSON.stringify(this.tool(call.name, call.input || {})); } catch (e) { text = 'Erreur outil : ' + e.message; isError = true; }
    for (let i = 0; i < 5; i++) {
      try {
        await this.client().beta.sessions.events.send(sid, { events: [{ type: 'user.custom_tool_result', custom_tool_use_id: call.id, content: [{ type: 'text', text: text || '(vide)' }], is_error: isError }] });
        break;
      } catch (e) {
        if (e.status && e.status < 500 && ![408, 409, 429].includes(e.status)) break;
        await sleep(3000);
      }
    }
    this.calls.delete(call.id);
  }

  // ---- Outils locaux (lecture seule sur le tracker) ----
  tool(name, input) {
    const apps = this.store.db.apps;
    const relance = this.cfg.relanceAfterDays || 10;
    const day = 86400000;
    const q = (input.query || '').toLowerCase();
    const fmt = (t) => (t ? new Date(t).toISOString().slice(0, 10) : null);
    switch (name) {
      case 'get_my_cv': return { firstName: this.cfg.firstName || null, cv: loadCv() };
      case 'get_tracker_stats': {
        const by = (f) => apps.filter(f).length;
        const pending = apps.filter((a) => ['sent', 'confirmed'].includes(a.status));
        const platforms = {};
        apps.forEach((a) => { platforms[a.platform || '?'] = (platforms[a.platform || '?'] || 0) + 1; });
        return {
          total: apps.length, en_attente: pending.length, vues: by((a) => a.status === 'viewed'), messages: by((a) => a.status === 'message'),
          entretiens: by((a) => a.status === 'interview'), refus: by((a) => a.status === 'rejected'), propositions: by((a) => a.status === 'offer'),
          taux_de_reponse_pct: apps.length ? Math.round((by((a) => !['sent', 'confirmed'].includes(a.status)) / apps.length) * 100) : 0,
          a_relancer: pending.filter((a) => Date.now() - (a.relancedAt || a.appliedAt) > relance * day).length,
          par_plateforme: platforms, suivi_depuis: this.cfg.since, delai_relance_jours: relance
        };
      }
      case 'list_applications': {
        const st = input.status || 'all';
        let list = apps.filter((a) =>
          st === 'all' ? true : st === 'pending' ? ['sent', 'confirmed'].includes(a.status) : st === 'responses' ? ['viewed', 'message', 'interview', 'offer'].includes(a.status)
            : st === 'interview' ? a.status === 'interview' : st === 'rejected' ? a.status === 'rejected'
            : ['sent', 'confirmed'].includes(a.status) && Date.now() - (a.relancedAt || a.appliedAt) > relance * day);
        if (q) list = list.filter((a) => `${a.company} ${a.title}`.toLowerCase().includes(q));
        return list.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, input.limit || 50).map((a) => ({
          id: a.id, entreprise: a.company, poste: a.title, plateforme: a.platform, statut: a.status, postule_le: fmt(a.appliedAt),
          jours_sans_nouvelles: ['sent', 'confirmed'].includes(a.status) ? Math.floor((Date.now() - (a.relancedAt || a.appliedAt)) / day) : null,
          notes: a.notes || undefined,
          derniers_echanges: a.events.slice(-3).map((e) => ({ type: e.kind, date: fmt(e.date), sujet: e.subject, extrait: (e.snippet || '').slice(0, 200) }))
        }));
      }
      case 'list_offers': {
        const f = input.filter || 'new';
        let list = this.store.db.offers.filter((o) => (f === 'all' ? o.status !== 'hidden' : f === 'match' ? o.status === 'new' && o.score > 0 : o.status === f));
        if (q) list = list.filter((o) => `${o.title} ${o.company} ${o.location}`.toLowerCase().includes(q));
        return list.sort((a, b) => (b.score || 0) - (a.score || 0) || b.date - a.date).slice(0, input.limit || 30)
          .map((o) => ({ id: o.id, titre: o.title, entreprise: o.company, lieu: o.location, contrat: o.contract, salaire: o.salary, source: o.source, date: fmt(o.date), score: o.score, url: o.url }));
      }
      case 'open_cv_mutator': {
        const o = input.offer_id ? this.store.db.offers.find((x) => x.id === input.offer_id) : null;
        const payload = { title: input.title || (o && o.title) || '', company: input.company || (o && o.company) || '', url: input.url || (o && o.url) || '', offerText: input.offer_text || '', note: input.note || '' };
        this.broadcast('agent', { kind: 'open_mutator', payload });
        return { ok: true, message: 'Mutateur ouvert dans son écran.' };
      }
      default: throw new Error('outil inconnu ' + name);
    }
  }
}

function describeTool(name, input) {
  input = input || {};
  const L = {
    web_search: () => `🔎 Recherche web : « ${input.query || ''} »`, web_fetch: () => `🌐 Lecture : ${input.url || ''}`,
    get_my_cv: () => '📄 Lecture de ton CV', get_tracker_stats: () => '📊 Lecture de tes stats', list_applications: () => `📋 Lecture de tes candidatures (${input.status || 'all'})`,
    list_offers: () => `🆕 Lecture des offres (${input.filter || 'new'})`, open_cv_mutator: () => `✂️ Ouvre le mutateur de CV${input.title ? ' : ' + input.title : ''}`
  };
  return (L[name] || (() => `🛠️ ${name}`))();
}

module.exports = { RecruiterAgent };
