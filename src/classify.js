// Classification des emails : candidature envoyée / confirmation / vue / entretien / refus / offre / alerte d'offres
const { parse } = require('node-html-parser');

const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'");

// ---------- Expéditeurs connus ----------
const ALERT_SENDERS = [
  /jobalert\.indeed\.com$/, /^alert@indeed\.com$/, /^alerte@emails\.hellowork\.com$/, /^notification@emails\.hellowork\.com$/,
  /^jobalerts-noreply@linkedin\.com$/, /^jobs-listings@linkedin\.com$/, /^jobs-noreply@linkedin\.com$/,
  /welcometothejungle\.com$/, /^alerte?s?@.*apec\.fr$/, /^offres?@.*apec\.fr$/, /francetravail\.fr$/, /pole-emploi\.fr$/,
  /^alerts?@.*glassdoor\.(com|fr)$/, /^noreply@jobteaser\.com$/, /^alert@.*free-work\.com$/, /^.*@meteojob\.com$/,
  /^.*@monster\.fr$/, /^.*@cadremploi\.fr$/, /^.*@regionsjob\.com$/
];
const IGNORE_SENDERS = [/^newsletter@/, /news\./, /^info@mail\./, /marketing/, /promo/];

// Plateformes "génériques" : même adresse pour toutes les entreprises
const GENERIC_PLATFORM = /(apec\.fr|makesense\.org|jobsthatmakesense\.org|collective\.work|indeed\.com|indeedemail\.com|linkedin\.com|hellowork\.com|jobteaser\.com|francetravail\.fr|pole-emploi\.fr|welcometothejungle\.com|glassdoor|free-work\.com|malt\.fr|meteojob\.com|cadremploi\.fr)$/;

const PLATFORM_NAMES = [
  [/welcomekit\.co|welcometothejungle/, 'Welcome to the Jungle'], [/teamtailor/, 'Teamtailor'], [/talent-soft|talentsoft/, 'Talentsoft'],
  [/apec\.fr/, 'Apec'], [/makesense/, 'makesense'], [/collective\.work/, 'Collective'], [/indeed/, 'Indeed'], [/linkedin/, 'LinkedIn'],
  [/hellowork/, 'Hellowork'], [/smartrecruiters/, 'SmartRecruiters'], [/lever\.co/, 'Lever'], [/greenhouse/, 'Greenhouse'],
  [/workday|myworkday/, 'Workday'], [/jobteaser/, 'JobTeaser'], [/francetravail|pole-emploi/, 'France Travail'], [/recruitee/, 'Recruitee'],
  [/flatchr/, 'Flatchr'], [/jobaffinity/, 'Jobaffinity'], [/taleez/, 'Taleez'], [/digitalrecruiters/, 'Digital Recruiters'], [/breezy/, 'Breezy']
];

// ---------- Mots-clés ----------
const RX = {
  rejection: [
    /ne (pas |pouvons pas |pourrons pas |sommes pas en mesure de )?(lui )?donner (une )?suite (favorable)?/, /pas (pu )?donner (une )?suite/, /ne (donnerons|donnerai|donnera|pourrons|poursuivrons|retiendrons) pas (de )?(suite|votre candidature|ta candidature|le processus)/, /ne (poursuivrons|continuerons) pas/,
    /(n'a|n'avons|n'ont) pas (ete )?retenu/, /pas ete retenue?/, /ne sera pas retenue?/, /ne correspond(ait)? pas (a|aux) (nos|notre|nos attentes|besoins|criteres)/,
    /d'autres (candidats|candidatures|profils) (dont|qui|plus)/, /poursuivre (le processus )?avec d'autres/, /decide de ne pas (poursuivre|donner)/,
    /candidature n'a pas ete/, /pas en mesure de (vous proposer|donner)/, /poste (a ete|est) (pourvu|deja pourvu)/, /reponse (est )?negative/,
    /not (to )?(be )?moving forward/, /decided to (move forward|proceed|pursue) with other/, /will not be (moving|proceeding)/,
    /not been selected/, /we regret/, /position has been filled/, /other candidates whose/
  ],
  rejectionWeak: [/au regret/, /avons le regret/, /malheureusement/, /unfortunately/, /ne pas (pouvoir )?retenir/],
  stillPending: [/(nous l'|l')etudions/, /reviendrons vers vous/, /revenons vers vous/, /plus brefs delais/, /will (get back|be in touch)/, /etudier (votre|ta) (candidature|profil)/,
    /revient vers toi/, /reviendra vers toi/, /prendre le temps de la (regarder|lire|etudier)/, /la regarder attentivement/, /nous l'etudions|on l'etudie/],
  offer: [/promesse d'embauche/, /proposition (d'embauche|de contrat|salariale)/, /heureux de vous (proposer|annoncer).{0,40}(poste|contrat|rejoindre)/, /pleased to offer/, /offer letter/, /lettre d'offre/],
  interview: [
    /entretien/, /echange (telephonique|en visio|visio|rapide|de \d+)/, /vos disponibilites/, /(seriez|etes)-vous disponible/, /creneau/,
    /calendly\.com|cal\.com\/|zcal|meet\.google|teams\.microsoft|zoom\.us/, /prendre (un )?rendez-vous/, /planifier (un|une)/, /vous rencontrer/,
    /test technique|cas pratique|exercice technique|technical test|take-home/, /interview/, /schedule (a|an|your) (call|chat|meeting)/,
    /appel (telephonique|decouverte)/, /premier echange/, /aimerions (echanger|discuter)/, /souhaiterions (echanger|vous)/
  ],
  viewed: [/a ete (vue|consultee)/, /was viewed/, /has been viewed/, /viewed your application/, /a consulte votre (candidature|profil)/],
  confirmation: [
    /bien recu votre candidature/, /candidature (a )?bien (ete )?recue/, /candidature bien recue/, /accuser reception de votre candidature/,
    /thank you for (applying|your application|your interest)/, /application (has been |was )?(sent|received|submitted)/, /candidature (a ete |a bien ete )?(envoyee|transmise)/,
    /dossier de candidature a ete transmis/, /(application|candidature).{0,80}(has been|a ete|a bien ete) (sent|envoyee|transmise)/, /confirmons que nous avons bien recu/, /merci (pour|de) (votre|ta) candidature/, /merci d'avoir postule/, /merci (pour|de) (votre|ton|ta) interet/,
    /on (va |te )?(prendre le temps|reviendra|revient) vers toi/, /(nous )?reviendrons vers (toi|vous)/,
    /we (have )?received your application/, /votre candidature a ete enregistree/, /confirmation de (votre )?candidature/
  ],
  // « sans retour de notre part sous un mois, considère que ta candidature n'a pas été retenue » : ce n'est pas un refus
  conditionalRejection: /(sans|si (tu n'as|vous n'avez|tu n'avais|vous n'aviez) (pas|aucun)( eu)?( de)?|a defaut de|en l'absence de|faute de)\s*(retour|reponse|nouvelles?)[^\n]{0,200}?(retenue?|suite|negative|aboutie?|selectionnee?|pas pour (toi|vous))/g,
  applicationWords: /candidature|postul|curriculum|\bcv\b|lettre de motivation|application|apply|poste de|offre d'emploi|recrutement|recruit/
};

const any = (list, s) => list.some((r) => r.test(s));

function platformOf(addr) {
  for (const [rx, name] of PLATFORM_NAMES) if (rx.test(addr)) return name;
  return null;
}

function cleanCompany(c) {
  if (!c) return null;
  c = c.replace(/["«»]/g, '').replace(/\s+/g, ' ').trim();
  c = c.replace(/^(l'|l’)?(equipe|équipe|team|service)\s+(rh|recrutement|talent|talents|ta)?\s*(de|du|d'|-|:)?\s*/i, '');
  c = c.replace(/\s*(-|–|\|)?\s*(talent acquisition|ta team|recruitment|recrutement|careers|carrieres|carrières|jobs|rh|hr|hiring team|people team|talents?)\s*$/i, '');
  c = c.replace(/^(recrutement|recruitment|careers|jobs)\s+(chez\s+)?/i, '');
  c = c.replace(/[.,;:!]+$/, '').trim();
  if (c.length < 2 || c.length > 60) return null;
  if (/^(merci|suite|re|concernant|a propos|à propos|about|thanks|thank|update|mise a jour|mise à jour|information|nouvelle|votre|your)\b/i.test(c)) return null;
  if (/^(no-?reply|ne pas repondre|notification|info|contact|candidature|bonjour|hello|hi)$/i.test(c)) return null;
  return c;
}

function cleanTitle(t) {
  if (!t) return null;
  t = t.replace(/["«»“”]/g, '').replace(/\s+/g, ' ').trim().replace(/[.,;:!]+$/, '');
  if (t.length < 3 || t.length > 140) return null;
  return t;
}

// acme-studio.teamtailor-mail.com → « Acme Studio » (logiciels de recrutement : l'entreprise est le sous-domaine)
function atsCompany(addr) {
  const d = (addr.split('@')[1] || '').toLowerCase();
  const mm = d.match(/^([a-z0-9-]+)\.(?:teamtailor(?:-mail)?|recruitee|workable|breezy|welcomekit|smartrecruiters|lever|greenhouse|jobvite|flatchr|personio)\./);
  if (!mm || /^(mail|email|notifications?|no-?reply|jobs|careers|app|candidates)$/.test(mm[1])) return null;
  return mm[1].split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

function domainCompany(addr) {
  const d = (addr.split('@')[1] || '').toLowerCase();
  if (!d || GENERIC_PLATFORM.test(d) || /gmail|yahoo|hotmail|outlook|live\.|orange\.fr|free\.fr|laposte|icloud|wanadoo|sfr\.fr/.test(d)) return null;
  if (platformOf(d)) return null;
  const parts = d.split('.').filter((p) => !/^(mail|email|emails|e|mx|jobs|careers|recrutement|candidates|notifications?|service|news|smtp|hr|rh|app|apply|info)$/.test(p));
  const core = parts.length >= 2 ? parts[parts.length - 2] : parts[0];
  if (!core) return null;
  return core.charAt(0).toUpperCase() + core.slice(1);
}

function extractCompany(m, text) {
  const subj = m.subject || '';
  const name = m.from.name || '';
  const addr = m.from.address || '';
  let mm;
  const tries = [
    () => (mm = subj.match(/nouveau message de (.+?)\s*:/i)) && mm[1],
    () => (mm = subj.match(/candidature a été envoyée à (.+?)$/i)) && mm[1],
    () => (mm = subj.match(/application was sent to (.+?)$/i)) && mm[1],
    () => (mm = subj.match(/viewed by (.+?)$/i)) && mm[1],
    () => (mm = subj.match(/N°\s*\w+\s*-\s*(.+?)\s*-\s*/i)) && mm[1],
    () => (mm = subj.match(/(?:applying|application) (?:at|to) ([^!,.\-]+)/i)) && mm[1],
    () => (mm = subj.match(/^([A-Z][\w&' .-]{1,30}?)\s+(votre candidature|your application)/i)) && mm[1],
    () => (mm = name.match(/(?:équipe|equipe)\s+(?:rh|recrutement|talent)\s+(?:de|d'|du)\s+(.+)/i)) && mm[1],
    // « Romy - Acme Studio », « Léa | Acme » : prénom du recruteur puis entreprise
    () => (mm = name.match(/^[A-ZÀ-Ý][a-zà-ÿ'-]+(?:\s[A-ZÀ-Ý]\.?)?\s*[-–|]\s*(.+)$/)) && !/^(recrutement|recruitment|talent|careers|rh|hr|jobs)\b/i.test(mm[1]) && mm[1],
    () => (mm = subj.match(/(?:int[ée]r[êe]t|candidature|postul[ée]) (?:pour|chez|à|a) ([A-Z][\w&'. -]{1,40}?)\s*[.!?]*$/)) && mm[1],
    () => atsCompany(addr),
    () => (mm = name.match(/recrutement\s*[-–:]\s*(.+)/i)) && mm[1],
    () => (mm = name.match(/^(.+?)\s*[-–|]\s*(?:recrutement|recruitment|talent|careers|rh)/i)) && mm[1],
    () => (mm = name.match(/^(.+?)\s+(?:TA team|talent acquisition|recruiting|recruitment|careers|jobs|hiring)/i)) && mm[1],
    () => (mm = text.match(/(?:chez|au sein de|rejoindre)\s+([A-Z][\w&'-]*(?:\.[\w&'-]+)*(?:\s(?!Seriez|Nous|Je|Vous)[A-Z][\w&'-]*(?:\.[\w&'-]+)*){0,2})/)) && mm[1],
    () => (mm = text.match(/\b(?:at|join)\s+([A-Z][\w&'-]*(?:\.[\w&'-]+)*(?:\s[A-Z][\w&'-]*(?:\.[\w&'-]+)*){0,2})/)) && mm[1],
    () => domainCompany(addr),
    () => (name && !/no.?reply|notification|ne pas|makesense|indeed|linkedin|apec|collective|hellowork|welcome|jungle|glassdoor|jobteaser|france travail|monster|alert/i.test(name) && name.split(' ').length <= 4 ? name : null)
  ];
  for (const t of tries) {
    const c = cleanCompany(t());
    if (c) return c;
  }
  return null;
}

function extractTitle(m, text) {
  const subj = m.subject || '';
  let mm;
  const tries = [
    () => (mm = subj.match(/candidature bien reçue pour (.+)$/i)) && mm[1],
    () => (mm = subj.match(/confirmation de candidature pour (.+)$/i)) && mm[1],
    () => (mm = subj.match(/candidature bien reçue pour l'offre de (.+)$/i)) && mm[1],
    () => (mm = subj.match(/Offre\s+(.+?)\s+-\s+[\w-]+-\d+/i)) && mm[1],
    () => (mm = subj.match(/application for (.+?) sent/i)) && mm[1],
    () => (mm = subj.match(/N°\s*\w+\s*-\s*.+?\s*-\s*(.+)$/i)) && mm[1],
    () => (mm = text.match(/(?:pour le poste de|au poste de|pour le poste|for the position of|for the role of|pour l'offre(?: d'emploi)?|à l'offre d'emploi|pour l'annonce|en réponse à l'offre)\s*:?\s*["«“]?([^"»”\n]{3,120}?)["»”]?(?:[,\n!🙌]|\.(?:\s|$)| chez| au sein| nous| et | - |$)/iu)) && mm[1],
    () => (mm = subj.match(/candidature (?:pour|au poste de|:)\s*(.+)$/i)) && mm[1]
  ];
  for (const t of tries) {
    const c = cleanTitle(t());
    if (c) return c;
  }
  return null;
}

function htmlToText(html) {
  try {
    return parse(html).structuredText;
  } catch {
    return (html || '').replace(/<[^>]+>/g, ' ');
  }
}

// ---------- Extraction des offres depuis les mails d'alerte ----------
const SKIP_LINK = /^(voir l.offre|voir toutes|postuler|apply|candidater|voir|en savoir plus|see all|view job|see more|plus d'offres|se desabonner|vous desabonner|desabonnement|unsubscribe|aide|cgu|politique|espace candidat|modifier|gerer|telecharger|mes alertes|preferences|rechercher|chercher)/;
const JOBISH = /(d[ée]velopp|engineer|ing[ée]nieur|lead|developer|dev\b|architect|product|designer|manager|chef|consultant|analyst|data|stage|alternan|cdi|h\/f|f\/h|m\/f|\(h\/f\)|mobile|full.?stack|front|back|ops|tech|responsable|charg[ée]|gestionnaire|assistant|technicien|commercial)/i;

function decodeTracking(href) {
  // Hellowork & co encodent la vraie URL en base64 dans le lien de tracking
  try {
    const seg = href.split('/').pop();
    if (seg && seg.length > 40) {
      const dec = Buffer.from(seg.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
      const i = dec.indexOf('http');
      if (i >= 0) return dec.slice(i).replace(/[\u0000-\u001f]/g, '');
    }
  } catch {}
  return href;
}

function extractOffers(html, source) {
  if (!html) return [];
  let root;
  try { root = parse(html); } catch { return []; }
  // Aplatir le document en une suite de tokens texte / liens
  const tokens = [];
  const walk = (node) => {
    for (const ch of node.childNodes) {
      if (ch.nodeType === 3) {
        const t = ch.text.replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
        if (t) tokens.push({ t });
      } else if (ch.nodeType === 1) {
        const tag = ch.rawTagName && ch.rawTagName.toLowerCase();
        if (tag === 'style' || tag === 'script' || tag === 'head') continue;
        if (tag === 'a') {
          const t = ch.text.replace(/\s+/g, ' ').trim();
          const href = ch.getAttribute('href') || '';
          if (t) tokens.push({ t, href });
        } else walk(ch);
      }
    }
  };
  walk(root);
  const offers = [];
  const seen = new Set();
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok.href || !/^https?:/.test(tok.href)) continue;
    const t = tok.t;
    const nt = norm(t);
    if (t.length < 8 || t.length > 160 || SKIP_LINK.test(nt) || !JOBISH.test(t)) continue;
    // Les infos qui suivent le titre : entreprise, lieu, contrat, salaire
    const after = [];
    for (let j = i + 1; j < tokens.length && after.length < 6; j++) {
      const n = tokens[j];
      if (n.href && /^https?:/.test(n.href) && JOBISH.test(n.t) && !SKIP_LINK.test(norm(n.t)) && n.t.length >= 8) break;
      if (SKIP_LINK.test(norm(n.t))) break;
      if (n.t.length <= 120) after.push(n.t);
    }
    const salary = after.find((x) => /€|k€|\d\s?000/.test(x)) || null;
    const contract = after.find((x) => /^(cdi|cdd|stage|alternance|freelance|interim|intérim|full.?time|part.?time)/i.test(x)) || null;
    const location = after.find((x) => /(\d{2}\b|paris|france|remote|t[ée]l[ée]travail|[ée]le-de-france|lyon|nantes|bordeaux|lille|hauts-de-seine)/i.test(x) && x !== salary) || null;
    const company = after.find((x) => x !== salary && x !== contract && x !== location && x.length < 60 && !/super recruteur|nouveau|new|il y a|ago|^\d+ /i.test(x)) || null;
    const key = norm(t + '|' + (company || ''));
    if (seen.has(key)) continue;
    seen.add(key);
    offers.push({ title: t.replace(/\s+/g, ' '), company, location, contract, salary, url: decodeTracking(tok.href), source });
  }
  return offers.slice(0, 40);
}

// ---------- Classification principale ----------
function classify(m) {
  const addr = (m.from.address || '').toLowerCase();
  const subj = m.subject || '';
  const text = (m.text || htmlToText(m.html || '')).slice(0, 15000);
  const nsubj = norm(subj);
  const ntext = norm(text);
  const all = nsubj + '\n' + ntext.slice(0, 6000);
  const allR = all.replace(RX.conditionalRejection, ' '); // pour la détection des refus
  const platform = platformOf(addr) || platformOf(norm(text.slice(0, 3000))) || null;

  // 1) Mail envoyé par moi
  if (m.isSent) {
    if (/^(fwd?|tr|transf)\s*:/i.test(subj)) return { kind: 'ignore' };
    const looksApp = RX.applicationWords.test(all) && (m.hasPdf || /candidature|lettre de motivation|\bcv\b/.test(all));
    if (m.inReplyTo || m.inThread) return { kind: 'sent_reply' }; // réponse à un recruteur (suivi de fil)
    if (!looksApp) return { kind: 'ignore' };
    const to = m.to[0] || {};
    const company = cleanCompany(domainCompany(to.address || '')) || cleanCompany(to.name) || null;
    return { kind: 'application', company, title: extractTitle(m, text) || cleanTitle(subj.replace(/^(candidature|application)\s*[:\-–]?\s*/i, '')), platform: 'Mail direct' };
  }

  if (any(IGNORE_SENDERS, addr)) return { kind: 'ignore' };

  // 2) Alertes d'offres
  if (any(ALERT_SENDERS, addr) && !any(RX.confirmation, all) && !any(RX.rejection, allR) && !any(RX.viewed, all) && !/votre candidature|your application/.test(nsubj)) {
    const src = platformOf(addr) || addr.split('@')[1];
    return { kind: 'offer_alert', offers: extractOffers(m.html, src), platform: src };
  }

  // 3) Réponses liées à une candidature
  const company = extractCompany(m, text);
  const title = extractTitle(m, text);
  const appRelated = RX.applicationWords.test(all) || !!platform || m.inThread;

  if (!appRelated) return { kind: 'ignore' };

  let kind = null;
  if (any(RX.offer, all)) kind = 'offer';
  else if (any(RX.rejection, allR)) kind = 'rejection';
  else if (any(RX.rejectionWeak, allR) && !(any(RX.confirmation, all) && any(RX.stillPending, all))) kind = 'rejection';
  else if (any(RX.viewed, all)) kind = 'viewed';
  else if (any(RX.confirmation, all)) kind = 'confirmation';
  else if (any(RX.interview, all)) kind = 'interview';
  else if (m.inThread) kind = 'message';
  else if (/candidature|application/.test(nsubj) && (platform || company)) kind = 'message';
  // "confirmation" + proposition d'échange => entretien
  if (kind === 'confirmation' && any(RX.interview.slice(1, 6), all)) kind = 'interview';

  if (!kind) return { kind: 'ignore' };
  return { kind, company, title, platform };
}

module.exports = { classify, extractOffers, norm, htmlToText, GENERIC_PLATFORM, platformOf };
