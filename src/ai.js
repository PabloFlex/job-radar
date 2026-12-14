// Client Claude + "mutateur" de CV (adapte le CV à une offre, sans rien inventer)
const fs = require('fs');
const path = require('path');
const { default: Anthropic } = require('@anthropic-ai/sdk');
const { CV_DIR } = require('./config');
const { htmlToText } = require('./classify');

const MODEL = 'claude-opus-5-5';
const CV_PATH = path.join(CV_DIR, 'cv.json');
const VARIANTS_DIR = path.join(CV_DIR, 'variantes');

let client = null;
function getClient(cfg) {
  if (!client) {
    // Sans clé dans config.json, le SDK lit ANTHROPIC_API_KEY ou la connexion "ant auth login"
    client = cfg.anthropicApiKey ? new Anthropic({ apiKey: cfg.anthropicApiKey }) : new Anthropic();
  }
  return client;
}
// à appeler quand la clé API change (réglages)
const resetClient = () => { client = null; };

// null tant que l'utilisateur n'a pas importé son CV
const loadCv = () => { try { return JSON.parse(fs.readFileSync(CV_PATH, 'utf8')); } catch { return null; } };
const saveCv = (cv) => { fs.mkdirSync(CV_DIR, { recursive: true }); fs.writeFileSync(CV_PATH, JSON.stringify(cv, null, 2)); };

// Photo du CV (jpg ou png)
function photoPath() {
  for (const f of ['photo.jpg', 'photo.png']) { const p = path.join(CV_DIR, f); if (fs.existsSync(p)) return p; }
  return null;
}
function savePhoto(base64, mime) {
  fs.mkdirSync(CV_DIR, { recursive: true });
  for (const f of ['photo.jpg', 'photo.png']) { try { fs.unlinkSync(path.join(CV_DIR, f)); } catch {} }
  fs.writeFileSync(path.join(CV_DIR, /png/.test(mime) ? 'photo.png' : 'photo.jpg'), Buffer.from(base64, 'base64'));
}

// Récupère le texte d'une offre depuis son URL (best effort : certains sites bloquent)
async function fetchOfferText(url) {
  if (!url || !/^https?:/.test(url)) return null;
  try {
    const r = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (JobRadar local)', 'Accept-Language': 'fr-FR,fr;q=0.9' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    const html = await r.text();
    const text = htmlToText(html.replace(/<(script|style|nav|footer|header)[\s\S]*?<\/\1>/gi, ' ')).replace(/\n{3,}/g, '\n\n').trim();
    return text.length > 300 ? text.slice(0, 25000) : null;
  } catch {
    return null;
  }
}

const str = { type: 'string' };
const strArr = { type: 'array', items: str };
const obj = (props) => ({ type: 'object', properties: props, required: Object.keys(props), additionalProperties: false });

const MUTATION_SCHEMA = obj({
  matchScore: { type: 'integer', description: 'Adéquation profil/offre de 0 à 100, AVANT adaptation' },
  matchScoreAfter: { type: 'integer', description: 'Adéquation estimée APRÈS adaptation (0-100)' },
  verdict: str,
  strengths: strArr,
  gaps: strArr,
  keywordsToAdd: strArr,
  tailoredCv: obj({
    headline: str,
    summary: str,
    skills: strArr,
    experiences: { type: 'array', items: obj({ title: str, company: str, location: str, period: str, bullets: strArr }) }
  }),
  changes: { type: 'array', items: obj({ section: str, before: str, after: str, why: str }) },
  questionsForCandidate: strArr,
  advice: strArr,
  pitch: str
});

const MUTATOR_SYSTEM = `Tu es un chasseur de têtes senior (15 ans, Paris), spécialiste du métier du candidat (déduis-le de son CV : poste, secteur, niveau). Tu adaptes le CV d'un candidat à une offre précise.

Règles non négociables :
- Tu n'inventes JAMAIS une expérience, une techno, un chiffre, un titre ou une date. Tu reformules, réordonnes, mets en avant et choisis le vocabulaire de l'offre pour ce qui est VRAI dans le CV.
- Si l'offre demande quelque chose que le CV ne montre pas, tu ne l'ajoutes pas : tu le mets dans "gaps" et, si le candidat l'a peut-être fait sans l'écrire, tu poses la question dans "questionsForCandidate" (en le tutoyant).
- Les entreprises, postes, lieux et périodes des expériences restent identiques à l'original (même ordre). Seul le titre affiché du CV ("headline") peut être ajusté, et uniquement vers un intitulé que son parcours justifie.
- Les bullets : verbes d'action, résultat et impact d'abord, mots-clés de l'offre repris naturellement (ATS), 3 à 6 par expérience, une ligne ou deux chacun.
- "summary" : 2-3 phrases d'accroche ciblées sur l'offre, à la première personne implicite (style CV français).
- "skills" : 6 à 10 lignes, les plus pertinentes pour l'offre en premier, uniquement des compétences présentes ou clairement démontrées dans le CV.
- "changes" : chaque modification significative, avec le texte avant/après et pourquoi (court).
- "advice" : conseils concrets de recruteur pour CETTE candidature (comment postuler, qui contacter, quoi préparer, comment parler des points faibles).
- "pitch" : un message d'approche de 4-5 lignes (LinkedIn ou mail) que le candidat peut envoyer au recruteur.
- Tout est en français, ton direct et professionnel.`;

async function tailorCv(cfg, { offerTitle, company, offerText, url }) {
  const cv = loadCv();
  if (!cv) { const e = new Error('Importe d’abord ton CV (bouton « 📄 Mon CV »).'); e.code = 'NO_CV'; throw e; }
  let text = offerText && offerText.trim().length > 50 ? offerText.trim() : null;
  let fetched = false;
  if (!text && url) { text = await fetchOfferText(url); fetched = !!text; }
  if (!text) {
    const e = new Error('Impossible de lire l’offre automatiquement. Colle le texte de l’annonce dans le champ prévu.');
    e.code = 'NEED_TEXT';
    throw e;
  }
  const anthropic = getClient(cfg);
  const stream = anthropic.beta.messages.stream({
    model: MODEL,
    max_tokens: 32000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'high', format: { type: 'json_schema', schema: MUTATION_SCHEMA } },
    system: MUTATOR_SYSTEM,
    messages: [{
      role: 'user',
      content: `## Offre : ${offerTitle || '(titre inconnu)'}${company ? ' — ' + company : ''}${url ? '\nLien : ' + url : ''}\n\n<offre>\n${text}\n</offre>\n\n## CV actuel du candidat (JSON)\n<cv>\n${JSON.stringify(cv, null, 2)}\n</cv>\n\nAdapte le CV à cette offre en respectant les règles.`
    }]
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') throw new Error('Claude a refusé cette demande.');
  if (msg.stop_reason === 'max_tokens') throw new Error('Réponse trop longue, réessaie.');
  const block = msg.content.find((b) => b.type === 'text');
  const result = JSON.parse(block.text);
  return { ...result, original: cv, offerTextFetched: fetched, offerTextPreview: text.slice(0, 600) };
}

// ---------- Import d'un CV PDF -> JSON structuré ----------
const CV_SCHEMA = obj({
  name: str,
  headline: { type: 'string', description: 'Intitulé du poste affiché en haut du CV' },
  summary: { type: 'string', description: 'Accroche / profil, vide si absente' },
  contact: obj({ location: str, email: str, phone: str, links: strArr }),
  skills: { type: 'array', items: str, description: 'Une ligne par groupe de compétences (ex. « React Native · Expo »)' },
  experiences: { type: 'array', items: obj({ title: str, company: str, location: str, period: str, bullets: strArr }) },
  education: { type: 'array', items: obj({ title: str, school: str, location: str, period: str }) },
  languages: strArr,
  interests: strArr
});

async function importCvPdf(cfg, base64) {
  const anthropic = getClient(cfg);
  const stream = anthropic.beta.messages.stream({
    model: MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: CV_SCHEMA } },
    system: 'Tu recopies fidèlement un CV dans le format JSON demandé. Tu ne reformules pas, tu n’ajoutes rien et tu ne résumes pas : chaque information vient du document. Champ absent = chaîne vide ou liste vide.',
    messages: [{ role: 'user', content: [
      { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } },
      { type: 'text', text: 'Extrais ce CV dans le format JSON demandé, dans la langue du CV.' }
    ] }]
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') throw new Error('Claude a refusé de lire ce document.');
  if (msg.stop_reason === 'max_tokens') throw new Error('CV trop long à lire, réessaie.');
  const cv = JSON.parse(msg.content.find((b) => b.type === 'text').text);
  saveCv(cv);
  return cv;
}

function saveVariant(name, data) {
  fs.mkdirSync(VARIANTS_DIR, { recursive: true });
  const safe = (name || 'variante').normalize('NFD').replace(/[^\w-]+/g, '-').slice(0, 60);
  const file = path.join(VARIANTS_DIR, `${new Date().toISOString().slice(0, 10)}-${safe}.json`);
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
  return path.basename(file);
}

function listVariants() {
  if (!fs.existsSync(VARIANTS_DIR)) return [];
  return fs.readdirSync(VARIANTS_DIR).filter((f) => f.endsWith('.json')).sort().reverse();
}

const readVariant = (file) => JSON.parse(fs.readFileSync(path.join(VARIANTS_DIR, path.basename(file)), 'utf8'));

module.exports = { getClient, resetClient, loadCv, saveCv, photoPath, savePhoto, importCvPdf, tailorCv, saveVariant, listVariants, readVariant, MODEL, CV_DIR };
