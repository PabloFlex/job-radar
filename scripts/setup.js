// Assistant de configuration : npm run setup
const fs = require('fs');
const readline = require('readline');
const { ImapFlow } = require('imapflow');
const { execSync } = require('child_process');
const path = require('path');
const config = require('../src/config');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q, def) => new Promise((r) => rl.question(def ? `${q} [${def}] : ` : `${q} : `, (a) => r(a.trim() || def || '')));

(async () => {
  const cur = config.load();
  console.log('\n📡  Configuration de Job Radar\n');
  console.log('1) Il faut un "mot de passe d’application" Gmail (16 lettres) :');
  console.log('   → https://myaccount.google.com/apppasswords  (la validation en 2 étapes doit être activée)');
  console.log('   → Nom de l’appli : "Job Radar" → Créer → copie le code.\n');
  console.log('   Vérifie aussi que l’IMAP est actif : Gmail → ⚙️ Paramètres → Transfert et POP/IMAP → Activer IMAP.\n');

  const gmailUser = await ask('Adresse Gmail', cur.gmailUser);
  const pass = await ask('Mot de passe d’application' + (cur.gmailAppPassword ? ' (Entrée = garder l’actuel)' : ''), '');
  const gmailAppPassword = (pass || cur.gmailAppPassword).replace(/\s+/g, '');
  const since = await ask('Remonter les mails à partir du (AAAA-MM-JJ)', cur.since);
  const relance = await ask('Proposer une relance après combien de jours sans réponse', String(cur.relanceAfterDays));
  const kw = await ask('Mots-clés pour repérer les offres qui te correspondent (séparés par des virgules)', cur.offerKeywords.join(', '));

  console.log('\n🔌 Test de connexion à Gmail…');
  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user: gmailUser, pass: gmailAppPassword }, logger: false });
  try {
    await client.connect();
    await client.logout();
    console.log('✅ Connexion Gmail OK');
  } catch (e) {
    console.log('❌ Gmail refuse la connexion : ' + (e.responseText || e.message));
    console.log('   Vérifie le mot de passe d’application et que l’IMAP est activé. Relance "npm run setup".');
    rl.close();
    process.exit(1);
  }

  let ft = cur.franceTravail;
  const wantFt = (await ask('\n(Optionnel) Brancher l’API France Travail pour des offres en direct en plus des alertes mail ? o/n', ft.clientId ? 'o' : 'n')).toLowerCase().startsWith('o');
  if (wantFt) {
    console.log('   → Crée une appli gratuite sur https://francetravail.io (API "Offres d’emploi v2") et récupère identifiant + clé secrète.');
    ft = { ...ft, clientId: await ask('   Identifiant client', ft.clientId), clientSecret: await ask('   Clé secrète', ft.clientSecret), motsCles: await ask('   Mots-clés de recherche', ft.motsCles), departements: await ask('   Départements', ft.departements) };
  }

  console.log('\n🤖 Radar (agent recruteur + mutateur de CV) utilise l’API Claude (compte console sur platform.claude.com, facturé à l’usage).');
  console.log('   Le plus simple : "ant auth login" dans un terminal (connexion par navigateur, aucune clé à copier).');
  console.log('   Sinon : crée une clé sur https://platform.claude.com/keys/api-keys et colle-la ici.');
  const apiKey = await ask('   Clé API Claude (Entrée = utiliser "ant auth login" / garder l’actuelle)', '');

  const existing = fs.existsSync(config.CONFIG_PATH) ? JSON.parse(fs.readFileSync(config.CONFIG_PATH, 'utf8')) : {};
  const out = { ...existing, ...(apiKey ? { anthropicApiKey: apiKey } : {}), gmailUser, gmailAppPassword, since, relanceAfterDays: Number(relance) || 10, offerKeywords: kw.split(',').map((s) => s.trim()).filter(Boolean), franceTravail: ft };
  fs.writeFileSync(config.CONFIG_PATH, JSON.stringify(out, null, 2));
  try { fs.chmodSync(config.CONFIG_PATH, 0o600); } catch {}
  console.log('💾 Config enregistrée dans config.json (reste sur ton ordi uniquement)');

  const wantAgent = (await ask('\nCréer / mettre à jour l’agent Radar maintenant ? (il faut que la connexion Claude soit prête) o/n', 'o')).toLowerCase().startsWith('o');
  const auto = (await ask('\nLancer Job Radar automatiquement à l’ouverture de ton ordi ? o/n', 'o')).toLowerCase().startsWith('o');
  rl.close();
  if (wantAgent) { try { execSync(`"${process.execPath}" "${path.join(__dirname, 'agent-setup.js')}"`, { stdio: 'inherit' }); } catch { console.log('   → tu pourras le faire plus tard avec : npm run agent:setup'); } }
  if (auto) execSync(`"${process.execPath}" "${path.join(__dirname, 'autostart.js')}" install`, { stdio: 'inherit' });
  console.log('\n🚀 C’est prêt ! Lance maintenant :  npm start   → http://localhost:' + cur.port + '\n');
})();
