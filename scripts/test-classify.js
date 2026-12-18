// Tests du classifieur sur des mails types (npm test)
const { classify } = require('../src/classify');

const M = (fromAddr, fromName, subject, text, extra = {}) => ({ from: { address: fromAddr, name: fromName }, to: [{ address: 'moi@gmail.com', name: '' }], subject, text, html: '', isSent: false, ...extra });

const cases = [
  [M('verd-9a86@candidates.welcomekit.co', 'Équipe RH de Verdeo.eco', 'Camille, candidature bien reçue pour Senior Developer Fullstack Typescript - CDI (M/F)', 'Bonjour Camille, Nous avons bien reçu votre candidature pour le poste de "Senior Developer Fullstack Typescript - CDI (M/F)", nous l\'étudions avec attention'), 'confirmation', 'Verdeo.eco'],
  [M('no-reply@medilink.io', 'Medilink TA Team', 'Thank you for applying at Medilink', 'Hello Camille, Thank you for your application to Medilink. This is an automated confirmation that we have received'), 'confirmation', 'Medilink'],
  [M('banqora@talent-soft.com', '', 'Banqora Votre candidature - Offre Product owner tech mobile H/F - Banqora-9250 - Product owner tech mobile H/F', "Bonjour Camille MARTIN Nous avons le plaisir d'accuser réception de votre candidature sur l'offre Product owner tech mobile H/F"), 'confirmation', 'Banqora'],
  [M('mail@jobsthatmakesense.org', 'Jobs that makesense', 'Nouveau message de Coopluma : Réponse à votre candidature', "Votre candidature à l'offre d'emploi : DEVELOPPEUR·EUSE INFORMATIQUE H/F/X. Bonjour, malheureusement nous ne pouvons donner une suite favorable"), 'rejection', 'Coopluma'],
  [M('no-reply@collective.work', 'Collective', '👀 Your application was viewed by K-NOVA', 'Well played! Your application was viewed by the hiring team at K-NOVA'), 'viewed', 'K-NOVA'],
  [M('no-reply@apec.fr', '', "Candidature sur offre d'emploi N° 123456789W - TEAM.XY - Développeur Fullstack Mid/Senior (React ou Django) - Full remote possible - F/H", "Votre dossier de candidature a été transmis à l'entreprise en réponse à l'offre"), 'confirmation', 'TEAM.XY'],
  [M('l-equipe-de-recrutement@securia.teamtailor-mail.com', "L'équipe de recrutement - Securia", 'Nous avons bien reçu votre candidature', 'Bonjour CAMILLE, Nous avons bien reçu votre candidature, nous l\'étudions avec attention et revenons vers vous dans les plus brefs délais.'), 'confirmation', 'Securia'],
  [M('noreply@talentis.fr', 'Talentis', 'TALENTIS : Suite à votre candidature', "J'ai étudié avec attention votre candidature pour le poste Gestionnaire d'Applications Métiers (H/F) et je suis au regret de vous informer que je ne peux lui donner une suite favorable"), 'rejection', 'Talentis'],
  [M('claire.dupont@medica.fr', 'Claire Dupont', 'Suite à votre candidature', "Je vous remercie pour votre candidature au poste de Tech Lead mobile chez Medica. Seriez-vous disponible pour un échange téléphonique d'environ 20 minutes"), 'interview', 'Medica'],
  [M('donotreply@jobalert.indeed.com', 'Indeed', "Tech Lead Mobile / Pre-Sales (H/F) – à Lyon. 29 offres d'emploi supplémentaires", 'offres'), 'offer_alert', null],
  [M('alerte@emails.hellowork.com', 'Hellowork Alert', 'Votre alerte Développeur mobile - Île-de-France - CDI : 3 nouvelles offres', 'offres'), 'offer_alert', null],
  [M('newsletter@emails.hellowork.com', 'Hellowork Actus', 'Chômage : vérifiez ces 5 points', 'news'), 'ignore', null],
  [M('no-reply@paynow.com', 'Paynow', 'Rappel : veuillez fournir plus d\'informations', 'Nous avons besoin de quelques informations'), 'ignore', null],
  [M('jobs-noreply@linkedin.com', 'LinkedIn', 'Camille, votre candidature a été envoyée à Fintra', 'Votre candidature a été envoyée à Fintra. Développeur React Native'), 'confirmation', 'Fintra'],
  [M('recrutement@fintra.io', 'Fintra Recrutement', 'Votre candidature chez Fintra', "Bonjour Camille, après étude de votre profil, nous avons décidé de poursuivre avec d'autres candidats dont le profil correspond davantage. Unfortunately"), 'rejection', 'Fintra'],
  [M('rh@banqora.fr', 'Banqora', 'Suite à votre entretien', "Bonjour Camille, merci pour le temps accordé lors de l'entretien. Après réflexion, nous ne donnerons pas suite à votre candidature.", { inThread: true }), 'rejection', null],
  [M('moi@gmail.com', 'Camille', 'Re: votre candidature Lead Developer', 'Bonjour Sophie, avec plaisir, mardi 10h me convient.', { isSent: true, inThread: true }), 'sent_reply', null],
  [M('lea@studio-nova.teamtailor-mail.com', 'Léa - Studio Nova', 'On kiffe ton intérêt pour Studio Nova.', "Salut Camille, Merci pour ta candidature au poste de Développeur Full-Stack JavaScript Node.js · React Native - (H/F) 🙌 On va prendre le temps de la regarder attentivement et on revient vers toi dès que possible. Si tu n'as pas de retour de notre part sous un mois, tu peux considérer que ta candidature n'a pas été retenue."), 'confirmation', 'Studio Nova'],
  [M('lea@studio-nova.teamtailor-mail.com', 'Léa - Studio Nova', 'On kiffe ton intérêt pour Studio Nova.', "Salut Camille,\n\nMerci pour ta candidature au poste de Développeur Full-Stack JavaScript Node.js · React Native . IA - (H/F) 🙌\n\nOn va prendre le temps de la regarder attentivement et on revient vers toi dès que possible.\n\nSi tu n’as pas de retour de notre part sous un mois, tu peux considérer que nous n’avons malheureusement pas pu donner suite cette fois-ci — mais on garde ton profil en tête pour la suite 🙂\n\nStay cool & see you soon ✌️\n\n--\nLéa\nStudio Nova"), 'confirmation', 'Studio Nova'],
  [M('rh@verdeo.eco', 'Verdeo RH', 'Votre candidature', "Bonjour, sans réponse de notre part sous 15 jours, considérez que votre candidature n'a pas été retenue. Merci pour votre candidature, nous reviendrons vers vous."), 'confirmation', null],
  [M('rh@verdeo.eco', 'Verdeo RH', 'Votre candidature', "Bonjour, après étude, votre candidature n'a pas été retenue."), 'rejection', null],
  [M('moi@gmail.com', 'Camille', 'Candidature - Développeur React Native', 'Bonjour, veuillez trouver ci-joint mon CV et ma lettre de motivation', { isSent: true, hasPdf: true, to: [{ address: 'jobs@lunchly.co', name: 'Lunchly' }] }), 'application', 'Lunchly'],
  [M('moi@gmail.com', 'Camille', 'Fwd: Proposition de poste', 'transféré', { isSent: true }), 'ignore', null]
];

let ok = 0;
for (const [m, kind, company] of cases) {
  const c = classify(m);
  const pass = c.kind === kind && (company === null || c.company === company);
  if (pass) ok++;
  console.log(`${pass ? '✅' : '❌'} ${kind.padEnd(12)} → ${c.kind.padEnd(12)} | ${c.company || '-'} | ${c.title || '-'}`);
}
console.log(`\n${ok}/${cases.length} OK`);
process.exit(ok === cases.length ? 0 : 1);
