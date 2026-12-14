// API Adzuna (gratuite : developer.adzuna.com). Agrège de nombreux sites d'emploi français, avec lieu + rayon + salaire.
const { Source, sleep } = require('./base');
const { prefs } = require('../search');

class Adzuna extends Source {
  constructor(cfg) { super(cfg, 'Adzuna'); }
  get keys() { return this.cfg.adzuna || {}; }
  enabled() { return !!(this.keys.appId && this.keys.appKey); }
  queries() { const p = prefs(this.cfg); return Math.max(1, p.titles.length || 1) * Math.max(1, p.places.length || 1); }
  // l'offre gratuite limite le nombre d'appels par jour : on garde ~200 appels/jour
  intervalMs() { return Math.max(15, Math.ceil((this.queries() * 24 * 60) / 200)) * 60000; }

  async request(q) {
    const params = new URLSearchParams({ app_id: this.keys.appId, app_key: this.keys.appKey, results_per_page: '50', sort_by: 'date', max_days_old: '2', 'content-type': 'application/json', ...q });
    const r = await fetch('https://api.adzuna.com/v1/api/jobs/fr/search/1?' + params, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    if (r.status === 401 || r.status === 403) throw new Error('identifiants refusés : vérifie l’app_id et l’app_key');
    if (!r.ok) throw new Error('recherche ' + r.status);
    return r.json();
  }

  async test() { await this.request({ what: 'emploi' }); }

  async fetchOffers() {
    const p = prefs(this.cfg);
    const out = [];
    for (const kw of p.titles.length ? p.titles : ['']) for (const pl of p.places.length ? p.places : [null]) {
      const q = {};
      if (kw) q.what = kw;
      if (pl) { q.where = pl.name; q.distance = String(pl.radius || 10); }
      if (p.salaryMin) q.salary_min = String(p.salaryMin);
      if (p.contracts.length === 1 && p.contracts[0] === 'CDI') q.permanent = '1';
      const j = await this.request(q);
      for (const o of j.results || []) out.push({
        title: (o.title || '').replace(/<\/?strong>/g, ''),
        company: (o.company && o.company.display_name) || null,
        location: (o.location && o.location.display_name) || null,
        lat: o.latitude, lon: o.longitude,
        contract: o.contract_type === 'permanent' ? 'CDI' : o.contract_type === 'contract' ? 'CDD' : null,
        salary: o.salary_min ? `${Math.round(o.salary_min)}${o.salary_max && o.salary_max !== o.salary_min ? ' - ' + Math.round(o.salary_max) : ''} € / an` : null,
        description: (o.description || '').slice(0, 1500),
        url: o.redirect_url,
        source: 'Adzuna',
        publishedAt: Date.parse(o.created) || Date.now()
      });
      await sleep(1500);
    }
    return out;
  }
}

module.exports = { Adzuna };
