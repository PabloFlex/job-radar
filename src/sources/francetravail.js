// API officielle France Travail (gratuite : francetravail.io). Recherche par mots-clés, commune + rayon, salaire, contrat.
const { Source, sleep } = require('./base');
const { prefs } = require('../search');

const CONTRACT = { CDI: 'CDI', CDD: 'CDD', Freelance: 'LIB', 'Intérim': 'MIS', Alternance: 'CDD', Stage: 'CDD' };

class FranceTravail extends Source {
  constructor(cfg) { super(cfg, 'France Travail'); this.token = null; this.tokenExp = 0; }
  get keys() { return this.cfg.franceTravail || {}; }
  enabled() { return !!(this.keys.clientId && this.keys.clientSecret); }
  intervalMs() { return 5 * 60000; }

  async getToken() {
    if (this.token && Date.now() < this.tokenExp - 60000) return this.token;
    const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: this.keys.clientId, client_secret: this.keys.clientSecret, scope: 'api_offresdemploiv2 o2dsoffre' });
    const r = await fetch('https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=%2Fpartenaire', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(15000) });
    if (r.status === 400 || r.status === 401) throw new Error('identifiants refusés : vérifie l’identifiant et la clé secrète');
    if (!r.ok) throw new Error('connexion ' + r.status);
    const j = await r.json();
    this.token = j.access_token;
    this.tokenExp = Date.now() + j.expires_in * 1000;
    return this.token;
  }

  async test() { this.token = null; await this.getToken(); }

  async fetchOffers() {
    const p = prefs(this.cfg);
    const token = await this.getToken();
    const keywords = p.titles.length ? p.titles : [this.keys.motsCles || ''];
    const places = p.places.length ? p.places : [null];
    const types = [...new Set(p.contracts.map((c) => CONTRACT[c]).filter(Boolean))];
    const out = [];
    for (const kw of keywords) for (const pl of places) {
      const q = { range: '0-49', sort: '1', publieeDepuis: '1' };
      if (kw) q.motsCles = kw.slice(0, 60);
      if (pl && pl.code) { q.commune = pl.code; q.distance = String(Math.min(200, pl.radius || 10)); }
      if (types.length) q.typeContrat = types.join(',');
      if (p.salaryMin) { q.salaireMin = String(p.salaryMin); q.periodeSalaire = 'A'; }
      const r = await fetch('https://api.francetravail.io/partenaire/offresdemploi/v2/offres/search?' + new URLSearchParams(q), { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (r.ok && r.status !== 204) {
        const j = await r.json();
        for (const o of j.resultats || []) out.push({
          title: o.intitule,
          company: (o.entreprise && o.entreprise.nom) || null,
          location: (o.lieuTravail && o.lieuTravail.libelle) || null,
          lat: o.lieuTravail && o.lieuTravail.latitude, lon: o.lieuTravail && o.lieuTravail.longitude,
          contract: o.typeContratLibelle || o.typeContrat || null,
          salary: (o.salaire && o.salaire.libelle) || null,
          description: (o.description || '').slice(0, 1500),
          url: (o.origineOffre && o.origineOffre.urlOrigine) || `https://candidat.francetravail.fr/offres/recherche/detail/${o.id}`,
          source: 'France Travail',
          publishedAt: Date.parse(o.dateCreation) || Date.now()
        });
      } else if (r.status === 429) { await sleep(2000); }
      else if (!r.ok && r.status !== 204) throw new Error('recherche ' + r.status);
      await sleep(400); // limite : 3 requêtes / seconde
    }
    return out;
  }
}

module.exports = { FranceTravail };
