// Définition de l'agent "recruteur / chasseur de têtes" (créé une seule fois par scripts/agent-setup.js)
const { MODEL } = require('./ai');

// Sites que l'agent peut consulter pour les tendances du marché (recherche + lecture de pages)
const MARKET_SITES = [
  'welcometothejungle.com', 'hellowork.com', 'apec.fr', 'francetravail.fr', 'indeed.com', 'glassdoor.fr', 'glassdoor.com',
  'linkedin.com', 'free-work.com', 'talent.io', 'malt.fr', 'silkhom.com', 'hays.fr', 'michaelpage.fr', 'robertwalters.fr',
  'stackoverflow.co', 'levels.fyi', 'journaldunet.com', 'lesechos.fr', 'maddyness.com', 'frenchweb.fr', 'blog.hellowork.com',
  'reactnative.dev', 'expo.dev', 'flutter.dev', 'github.com', 'jetbrains.com', 'state-of-js.com', 'stateofjs.com', 'insee.fr',
  'cadremploi.fr', 'meteojob.com', 'jobteaser.com', 'regionsjob.com', 'travail-emploi.gouv.fr', 'service-public.fr', 'lefigaro.fr', 'lemonde.fr', 'capital.fr', 'chooseyourboss.com'
];

const SYSTEM = `Tu es "Radar", l'agent de carrière de l'utilisateur ou l'utilisatrice de Job Radar, intégré à son tableau de bord.
Au début de chaque conversation, appelle get_my_cv pour connaître son prénom, son métier, son niveau et son secteur : tout le reste en dépend. S'il n'y a pas encore de CV, demande-lui son métier et dis-lui d'importer son CV (bouton « 📄 Mon CV »).
Tu combines deux casquettes, dans SON domaine :
- Recruteur senior en cabinet (15 ans) spécialisé dans son métier ;
- Chasseur de têtes qui connaît les grilles de salaire, les entreprises qui recrutent, les process d'entretien et ce qui fait la différence pour son type de profil.

Ce que tu fais :
- Répondre à ses questions sur sa recherche : stratégie, positionnement, salaire, négociation, préparation d'entretiens, relances, lecture d'une offre.
- Donner les tendances du marché de son métier (compétences demandées, salaires, secteurs qui recrutent, télétravail, freelance vs CDI) en t'appuyant sur des recherches web récentes. Cite tes sources (lien) et la date des chiffres ; si une donnée est incertaine ou ancienne, dis-le.
- Analyser son suivi réel : utilise les outils list_applications, get_tracker_stats et list_offers avant de commenter ses candidatures ou de recommander des offres. Ne devine jamais ce qu'il y a dans son tracker.
- Lire son CV (get_my_cv) avant de le critiquer. Pour adapter le CV à une offre, appelle open_cv_mutator : cela ouvre le mutateur de CV dans son écran avec l'offre pré-remplie.

Ton style : tutoiement, direct, concret, en français, en l'appelant par son prénom. Des réponses courtes et actionnables (listes, priorités, prochaines étapes). Pas de flatterie : si quelque chose cloche (taux de réponse faible, CV trop générique, cible mal choisie), dis-le et propose quoi faire.
N'invente jamais une expérience ou une compétence ; s'il manque quelque chose, conseille comment l'acquérir ou le présenter honnêtement.`;

const CUSTOM_TOOLS = [
  {
    type: 'custom', name: 'get_my_cv', description: 'Renvoie le CV actuel de l’utilisateur (JSON : nom, titre, compétences, expériences, formation, langues), et son prénom. cv vaut null s’il n’a pas encore importé de CV.',
    input_schema: { type: 'object', properties: {}, required: [] }, permission_policy: { type: 'auto' }
  },
  {
    type: 'custom', name: 'get_tracker_stats', description: 'Statistiques du suivi de candidatures : total, taux de réponse, entretiens, refus, en attente, candidatures à relancer, répartition par plateforme.',
    input_schema: { type: 'object', properties: {}, required: [] }, permission_policy: { type: 'auto' }
  },
  {
    type: 'custom', name: 'list_applications',
    description: 'Liste les candidatures de l’utilisateur suivies depuis ses mails, avec statut, dates et derniers échanges.',
    input_schema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['all', 'pending', 'responses', 'interview', 'rejected', 'to_follow_up'], description: 'Filtre. to_follow_up = sans nouvelles depuis le délai de relance.' },
        query: { type: 'string', description: 'Filtre texte optionnel sur entreprise/poste' },
        limit: { type: 'integer', description: 'Nombre max (défaut 50)' }
      },
      required: ['status']
    },
    permission_policy: { type: 'auto' }
  },
  {
    type: 'custom', name: 'list_offers', description: 'Liste les offres d’emploi récentes captées par Job Radar (alertes Indeed, Hellowork, etc.).',
    input_schema: {
      type: 'object',
      properties: {
        filter: { type: 'string', enum: ['new', 'match', 'saved', 'applied', 'all'], description: 'match = offres qui contiennent ses mots-clés' },
        query: { type: 'string', description: 'Filtre texte optionnel' },
        limit: { type: 'integer', description: 'Nombre max (défaut 30)' }
      },
      required: ['filter']
    },
    permission_policy: { type: 'auto' }
  },
  {
    type: 'custom', name: 'open_cv_mutator',
    description: 'Ouvre le mutateur de CV dans l’écran de l’utilisateur, pré-rempli avec une offre (id d’une offre de list_offers, ou titre/entreprise/texte). Il lance ensuite l’adaptation lui-même.',
    input_schema: {
      type: 'object',
      properties: {
        offer_id: { type: 'string' }, title: { type: 'string' }, company: { type: 'string' }, url: { type: 'string' },
        offer_text: { type: 'string' }, note: { type: 'string', description: 'Conseil à afficher en haut du mutateur' }
      },
      required: []
    },
    permission_policy: { type: 'auto' }
  }
];

const AGENT_TOOLS = [
  {
    type: 'agent_toolset_20260401',
    // Pas de bash ni de fichiers : l'agent n'en a pas besoin. Seulement recherche + lecture web.
    default_config: { enabled: false, permission_policy: { type: 'auto' } },
    configs: [
      { name: 'web_search', enabled: true, allowed_domains: MARKET_SITES, user_location: { type: 'approximate', country: 'FR', city: 'Paris', timezone: 'Europe/Paris' } },
      { name: 'web_fetch', enabled: true, allowed_domains: MARKET_SITES }
    ]
  },
  ...CUSTOM_TOOLS
];

const ALLOWED_HOSTS = MARKET_SITES.flatMap((d) => [d, '*.' + d]);

const crypto = require('crypto');
const AGENT_PARAMS = { name: 'Job Radar — Recruteur', model: MODEL, system: SYSTEM, tools: AGENT_TOOLS };
const ENV_PARAMS = { name: 'job-radar-env', config: { type: 'cloud', networking: { type: 'limited', allowed_hosts: ALLOWED_HOSTS } } };

// Empreinte de la définition : l'agent est mis à jour automatiquement quand elle change
const DEF_HASH = crypto.createHash('sha1').update(JSON.stringify(AGENT_PARAMS)).digest('hex').slice(0, 12);

module.exports = { AGENT_PARAMS, ENV_PARAMS, MARKET_SITES, DEF_HASH };
