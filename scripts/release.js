// Publie une nouvelle version de Job Radar.
//
// Avec GitHub (recommandé) : npm run release -- "Ce qui change"
//   → incrémente la version, crée le commit « Version X.Y.Z » (les notes dans le message) et pousse sur GitHub.
//   GitHub fabrique alors le .dmg (sur un vrai Mac) et le .exe (sur un vrai Windows), les teste,
//   et les publie avec la mise à jour signée : les applis installées la proposent sous 3 h.
//
// Sans GitHub : npm run release -- --local "Ce qui change"  (ancien fonctionnement ci-dessous)
// Usage : npm run release -- "Ce qui change"        (incrémente la version : 4.1.0 → 4.1.1)
//         npm run release -- --minor "Nouveautés"   (4.1.0 → 4.2.0)
//
// 1. incrémente la version, 2. fabrique un paquet signé (dist/update/), 3. refait les applis Mac/Windows,
// 4. si build/update.json contient "deployCmd", l'exécute pour mettre en ligne dist/update/.
// Les applis vérifient le manifeste toutes les 3 h et proposent la mise à jour en un clic.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const bump = args.includes('--major') ? 0 : args.includes('--minor') ? 1 : 2;
const notes = process.env.JR_NOTES || args.filter((a) => !a.startsWith('--')).join(' ') || 'Améliorations et corrections';
const CI = args.includes('--ci');
const noApps = args.includes('--no-apps') || CI;
const LOCAL = args.includes('--local') || args.includes('--no-apps');
const GITHUB = !CI && !LOCAL;
const sh = (cmd) => execSync(cmd, { cwd: ROOT, encoding: 'utf8' }).trim();
if (GITHUB && sh('git status --porcelain')) {
  console.error('❌ Des modifications ne sont pas encore commitées. Fais d’abord :  git add -A && git commit -m "…"');
  process.exit(1);
}

const pkgPath = path.join(ROOT, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
if (!args.includes('--same-version') && !CI) {
  const v = pkg.version.split('.').map(Number);
  v[bump]++; for (let i = bump + 1; i < 3; i++) v[i] = 0;
  pkg.version = v.join('.');
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
}
const VERSION = pkg.version;

if (GITHUB) {
  const run = (cmd) => execSync(cmd, { cwd: ROOT, stdio: 'inherit' });
  run(`git commit -am ${JSON.stringify('Version ' + VERSION)} -m ${JSON.stringify(notes)}`);
  run('git push');
  console.log(`🚀 Version ${VERSION} envoyée. GitHub fabrique et publie le .dmg et le .exe (~10 min, onglet « Actions » du dépôt).`);
  process.exit(0);
}

(async () => {
  const build = require('./build');
  const { priv } = build.ensureKeys();
  const url = build.updateUrl();
  if (!url) console.log('⚠️  build/update.json n’a pas d’adresse "url" : les applis ne sauront pas où chercher la mise à jour.');

  // Paquet = le serveur (un seul fichier) + l'interface
  const out = path.join(build.DIST, '.pack');
  const app = await build.bundle({ entry: 'server.js', out });
  const files = {};
  (function walk(dir) {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isDirectory()) walk(p);
      else files[path.relative(app, p).split(path.sep).join('/')] = fs.readFileSync(p).toString('base64');
    }
  })(app);
  const pack = zlib.gzipSync(JSON.stringify({ version: VERSION, files }), { level: 9 });
  const sha256 = crypto.createHash('sha256').update(pack).digest('hex');
  const signature = crypto.sign(null, Buffer.from(`job-radar\n${VERSION}\n${sha256}`), crypto.createPrivateKey(priv)).toString('base64');

  const UPD = path.join(build.DIST, 'update');
  fs.mkdirSync(UPD, { recursive: true });
  const name = `job-radar-${VERSION}.pack`;
  for (const f of fs.readdirSync(UPD)) if (f.endsWith('.pack') && f !== name) fs.rmSync(path.join(UPD, f));
  fs.writeFileSync(path.join(UPD, name), pack);
  fs.writeFileSync(path.join(UPD, 'manifest.json'), JSON.stringify({
    version: VERSION, date: new Date().toISOString(), notes, pack: { url: name, sha256, size: pack.length }, signature,
  }, null, 2));
  fs.rmSync(out, { recursive: true, force: true });
  console.log(`📦 Mise à jour ${VERSION} prête : dist/update/ (${(pack.length / 1024).toFixed(0)} Ko)`);

  if (!noApps) {
    console.log('🔨 Applis Mac / Windows…');
    execSync(`"${process.execPath}" "${path.join(__dirname, 'build.js')}" all`, { stdio: 'inherit', cwd: ROOT });
  }

  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'build', 'update.json'), 'utf8')); } catch {}
  if (cfg.deployCmd) {
    console.log('🚀 Mise en ligne : ' + cfg.deployCmd);
    execSync(cfg.deployCmd, { stdio: 'inherit', cwd: UPD });
  } else {
    console.log('➡️  Mets en ligne le contenu de dist/update/ à l’adresse ' + (url || '(à définir)') + ' — les applis le verront sous 3 h (ou menu ⋯ → Chercher une mise à jour).');
  }
})().catch((e) => { console.error('❌ ' + e.message); process.exit(1); });
