// Tests du rattachement des mails aux candidatures (npm test)
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.JR_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'jr-test-'));
const { Store } = require('../src/store');
const s = new Store();
let n = 0;
const mail = (from, subject, text, extra = {}) => ({ id: 'm' + ++n, threadId: 't' + n, date: Date.now() + n * 1000, from: { address: from, name: '' }, subject, text, snippet: text.slice(0, 200), isSent: false, ...extra });
const apply = (m, c) => s.applyMessage(m, c, { live: false }).app;

const checks = [];
const ok = (name, cond) => checks.push([name, !!cond]);

// 1. accusé de réception (logiciel de recrutement) puis refus envoyé par la RH depuis le domaine de l'entreprise
const a1 = apply(mail('no-reply@acme.teamtailor-mail.com', 'Nous avons bien reçu votre candidature', 'Merci pour votre candidature au poste de Développeur React Native chez Acme.'), { kind: 'confirmation', company: 'Acme', title: 'Développeur React Native' });
const r1 = apply(mail('sophie.martin@acme.fr', 'Suite à votre candidature', 'Après étude de votre profil, nous ne pouvons pas donner suite.'), { kind: 'rejection', company: null, title: null });
ok('refus envoyé par la RH depuis le domaine de l’entreprise → même suivi', r1 === a1 && a1.status === 'rejected');

// 2. même entreprise, autre poste → nouveau suivi
const a2 = apply(mail('jobs@fintra.io', 'Votre candidature : Développeur mobile', 'Bien reçu.'), { kind: 'confirmation', company: 'Fintra', title: 'Développeur mobile' });
const b2 = apply(mail('jobs@fintra.io', 'Votre candidature : Product Owner Data', 'Bien reçu.'), { kind: 'confirmation', company: 'Fintra', title: 'Product Owner Data' });
ok('même entreprise, autre poste → deux suivis', a2 !== b2);

// 3. réponse sans entreprise détectée, mais qui cite l'entreprise dans le texte
const a3 = apply(mail('no-reply@medilink.io', 'Candidature reçue', 'Merci pour votre candidature au poste de Lead Mobile.'), { kind: 'confirmation', company: 'Medilink', title: 'Lead Mobile' });
const r3 = apply(mail('notifications@greenhouse-mail.io', 'Mise à jour de votre candidature', 'Bonjour, l’équipe Medilink souhaite échanger avec vous. Seriez-vous disponible cette semaine ?'), { kind: 'interview', company: null, title: null });
ok('réponse qui cite l’entreprise → même suivi', r3 === a3 && a3.status === 'interview');

// 4. recruteur depuis une adresse Gmail perso, qui cite l'intitulé
const a4 = apply(mail('no-reply@securia.fr', 'Candidature bien reçue', 'Poste : Tech Lead Mobile Senior'), { kind: 'confirmation', company: 'Securia', title: 'Tech Lead Mobile Senior' });
const r4 = apply(mail('claire.recrut@gmail.com', 'Échange', 'Je vous contacte au sujet du poste Tech Lead Mobile Senior chez Securia, pouvons-nous nous appeler ?'), { kind: 'interview', company: null, title: null });
ok('recruteur en Gmail qui cite poste + entreprise → même suivi', r4 === a4);

// 5. réponse d'une entreprise inconnue → nouveau suivi
const before = s.db.apps.length;
apply(mail('rh@nouvelleboite.fr', 'Votre candidature', 'Nous avons bien reçu votre candidature.'), { kind: 'confirmation', company: 'Nouvelle Boite', title: 'Développeur' });
ok('entreprise inconnue → nouveau suivi', s.db.apps.length === before + 1);

// 6. même fil Gmail → toujours le même suivi
const m6 = mail('no-reply@lunchly.co', 'Candidature reçue', 'Bien reçu'); const a6 = apply(m6, { kind: 'confirmation', company: 'Lunchly', title: 'Dev' });
const r6 = apply(mail('x@autre.com', 'Re: Candidature reçue', 'Retour', { threadId: m6.threadId }), { kind: 'message', company: 'Autre', title: null });
ok('même fil Gmail → même suivi', r6 === a6);

let good = 0;
for (const [name, pass] of checks) { if (pass) good++; console.log(`${pass ? '✅' : '❌'} ${name}`); }
console.log(`\n${good}/${checks.length} OK (rattachement)`);
fs.rmSync(process.env.JR_HOME, { recursive: true, force: true });
process.exit(good === checks.length ? 0 : 1);
