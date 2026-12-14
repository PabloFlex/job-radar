// Veille web par Radar (Claude + recherche web) : cherche les offres publiées récemment sur les sites d'emploi
// qui correspondent à tes préférences. Payant à l'usage (API Claude) : intervalle réglable, désactivé par défaut.
const { Source } = require('./base');
const { prefs } = require('../search');
const ai = require('../ai');

const JOB_SITES = [
  'welcometothejungle.com', 'hellowork.com', 'apec.fr', 'francetravail.fr', 'indeed.com', 'fr.indeed.com', 'linkedin.com',
  'cadremploi.fr', 'meteojob.com', 'jobteaser.com', 'free-work.com', 'talent.io', 'jobijoba.com', 'regionsjob.com',
  'monster.fr', 'glassdoor.fr', 'lesjeudis.com', 'chooseyourboss.com', 'jobs.makesense.org', 'teamtailor.com',
  'jobs.lever.co', 'boards.greenhouse.io', 'jobs.ashbyhq.com', 'recruitee.com', 'welcomekit.co', 'emploi-territorial.fr'
];

class WebWatch extends Source {
  constructor(cfg) { super(cfg, 'Veille web Radar'); }
  get opts() { return this.cfg.webWatch || {}; }
  enabled() { return !!(this.opts.hours && this.cfg.anthropicApiKey && prefs(this.cfg).titles.length); }
  intervalMs() { return Math.max(1, Number(this.opts.hours) || 6) * 3600000; }

  async fetchOffers() {
    const p = prefs(this.cfg);
    const hours = Math.max(1, Number(this.opts.hours) || 6) + 1;
    const crit = [
      `Postes : ${p.titles.join(' / ')}`,
      p.exclude.length ? `À exclure : ${p.exclude.join(', ')}` : '',
      p.places.length ? `Lieux : ${p.places.map((x) => `${x.name} (+${x.radius || 10} km)`).join(', ')}${p.remote ? ', ou full remote' : ''}` : (p.remote ? 'Télétravail accepté' : ''),
      p.salaryMin ? `Salaire minimum : ${p.salaryMin} € brut / an` : '',
      p.contracts.length ? `Contrats : ${p.contracts.join(', ')}` : ''
    ].filter(Boolean).join('\n');
    const client = ai.getClient(this.cfg);
    const messages = [{ role: 'user', content: `Trouve les offres d'emploi publiées dans les ${hours} dernières heures (aujourd'hui : ${new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}) qui correspondent à ces critères :\n${crit}\n\nCherche sur plusieurs sites d'emploi français. Ne garde que des offres précises (une page d'offre, pas une page de résultats), avec leur lien direct. N'invente rien : si tu n'es pas sûr qu'une offre est récente ou correspond, ne la mets pas.\n\nRéponds uniquement avec un tableau JSON (sans texte autour) d'objets {"title","company","location","contract","salary","url","postedAt"} ; [] si rien de nouveau.` }];
    let msg, container;
    for (let i = 0; i < 5; i++) {
      msg = await client.beta.messages.stream({
        model: ai.MODEL,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low' },
        ...(container ? { container } : {}),
        tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 8, allowed_domains: JOB_SITES, user_location: { type: 'approximate', country: 'FR', timezone: 'Europe/Paris' } }],
        messages
      }).finalMessage();
      if (msg.container && msg.container.id) container = msg.container.id;
      if (msg.stop_reason !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: msg.content });
    }
    if (msg.stop_reason === 'refusal') throw new Error('recherche refusée');
    const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
    const m = text.match(/\[[\s\S]*\]/);
    let list = [];
    try { list = m ? JSON.parse(m[0]) : []; } catch { throw new Error('réponse illisible'); }
    return list.filter((o) => o && o.title && /^https?:\/\//.test(o.url || '')).map((o) => ({
      title: String(o.title).slice(0, 200), company: o.company || null, location: o.location || null,
      contract: o.contract || null, salary: o.salary || null, url: o.url,
      source: 'Veille web', publishedAt: Date.parse(o.postedAt) || Date.now()
    }));
  }
}

module.exports = { WebWatch, JOB_SITES };
