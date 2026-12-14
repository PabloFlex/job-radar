// Fabrique les applis à partager : Job Radar.app (Mac, Apple Silicon + Intel) et Job Radar.exe (Windows)
// Usage : node scripts/build.js [mac|win|linux|all]   →  dist/
// Node.js est embarqué dans l'appli : rien à installer pour la personne qui la reçoit.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const CACHE = path.join(ROOT, 'build', '.cache');
const STAGE = path.join(DIST, '.stage');
const PKG = require('../package.json');
const NODE_V = process.version; // le blob .exe doit être fait avec la même version de Node
const targets = process.argv[2] && process.argv[2] !== 'all' ? [process.argv[2]] : ['mac', 'win'];
const KEYS = path.join(ROOT, 'build', '.keys');
const PUB_KEY = path.join(ROOT, 'build', 'update-public.pem');
const UPDATE_CFG = path.join(ROOT, 'build', 'update.json');

// Clé de signature des mises à jour : la privée reste sur ton ordi (build/.keys, jamais partagée)
function ensureKeys() {
  // En intégration continue (GitHub Actions), la clé privée arrive par un secret
  if (process.env.JR_UPDATE_PRIVATE_KEY) {
    // tolère un copier-coller abîmé (retours à la ligne perdus, espaces, guillemets)
    const body = process.env.JR_UPDATE_PRIVATE_KEY.replace(/-----(BEGIN|END)[^-]*-----/g, '').replace(/[^A-Za-z0-9+/=]/g, '');
    let k;
    try { k = crypto.createPrivateKey({ key: Buffer.from(body, 'base64'), format: 'der', type: 'pkcs8' }); }
    catch { throw new Error(`Le secret UPDATE_PRIVATE_KEY n’est pas lisible (${body.length} caractères reçus, ~64 attendus) : recolle tout le fichier build/.keys/update-private.pem`); }
    const priv = k.export({ type: 'pkcs8', format: 'pem' });
    const pub = crypto.createPublicKey(k).export({ type: 'spki', format: 'pem' });
    if (fs.existsSync(PUB_KEY) && fs.readFileSync(PUB_KEY, 'utf8').trim() !== pub.trim()) throw new Error('Le secret UPDATE_PRIVATE_KEY ne correspond pas à build/update-public.pem : ce n’est pas la bonne clé');
    return { priv, pub };
  }
  const priv = path.join(KEYS, 'update-private.pem');
  if (!fs.existsSync(priv)) {
    fs.mkdirSync(KEYS, { recursive: true });
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
    fs.writeFileSync(priv, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
    fs.writeFileSync(PUB_KEY, publicKey.export({ type: 'spki', format: 'pem' }));
    console.log('🔑 Clé de signature créée : ' + priv + '  (garde-la, sans elle tu ne pourras plus publier de mise à jour)');
  }
  return { priv: fs.readFileSync(priv, 'utf8'), pub: fs.readFileSync(PUB_KEY, 'utf8') };
}
const updateUrl = () => { if (process.env.JR_UPDATE_URL) return process.env.JR_UPDATE_URL; try { return JSON.parse(fs.readFileSync(UPDATE_CFG, 'utf8')).url || ''; } catch { return ''; } };
// Identifiant OAuth « appli de bureau » de Google (pour le bouton « Se connecter avec Google »)
function googleClient() {
  if (process.env.JR_GOOGLE_CLIENT_ID) return { clientId: process.env.JR_GOOGLE_CLIENT_ID, clientSecret: process.env.JR_GOOGLE_CLIENT_SECRET || '' };
  try {
    const g = JSON.parse(fs.readFileSync(path.join(ROOT, 'build', 'google.json'), 'utf8'));
    const x = g.installed || g; // accepte le fichier JSON téléchargé depuis la console Google
    return x.client_id || x.clientId ? { clientId: x.client_id || x.clientId, clientSecret: x.client_secret || x.clientSecret || '' } : null;
  } catch { return null; }
}

function writeBuildInfo() {
  const { pub } = ensureKeys();
  const v = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  fs.writeFileSync(path.join(ROOT, 'src', 'build-info.json'), JSON.stringify({ version: v, updateUrl: updateUrl(), publicKey: pub, google: googleClient(), builtAt: new Date().toISOString() }, null, 2));
  if (!googleClient()) console.log('ℹ️  Pas de build/google.json : le bouton « Se connecter avec Google » ne sera pas proposé.');
  if (!updateUrl()) console.log('⚠️  Pas d’adresse de mises à jour (build/update.json) : ces applis ne proposeront pas de mises à jour.');
}

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', ...opts });
const rm = (p) => fs.rmSync(p, { recursive: true, force: true });
const cp = (a, b) => fs.cpSync(a, b, { recursive: true });

// ---------- 1. Code : un seul fichier (sans node_modules) ----------
async function bundle({ entry = 'boot.js', out = STAGE } = {}) {
  writeBuildInfo();
  rm(out);
  const app = path.join(out, 'app');
  await require('esbuild').build({
    entryPoints: [path.join(ROOT, 'src', entry)],
    outfile: path.join(app, 'src', entry === 'boot.js' ? 'main.js' : 'server.js'),
    bundle: true, platform: 'node', target: 'node22', format: 'cjs',
    external: ['node-notifier'], // remplacé par les notifications natives dans l'appli
    logLevel: 'warning', legalComments: 'none'
  });
  // Interface (jamais de données perso : ni config, ni CV, ni data/)
  cp(path.join(ROOT, 'public'), path.join(app, 'public'));
  const v = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'job-radar', version: v, private: true }));
  return app;
}

// ---------- 2. Binaires Node officiels (vérifiés avec SHASUMS256) ----------
async function download(url, dest) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} → ${r.status}`);
  fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
}

async function nodeDist(file) {
  fs.mkdirSync(CACHE, { recursive: true });
  const dest = path.join(CACHE, file);
  if (!fs.existsSync(dest)) {
    console.log('⬇️  ' + file);
    await download(`https://nodejs.org/dist/${NODE_V}/${file}`, dest);
  }
  const sums = path.join(CACHE, `SHASUMS256-${NODE_V}.txt`);
  if (!fs.existsSync(sums)) await download(`https://nodejs.org/dist/${NODE_V}/SHASUMS256.txt`, sums);
  const want = fs.readFileSync(sums, 'utf8').split('\n').find((l) => l.endsWith('  ' + file));
  const got = crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex');
  if (!want || !want.startsWith(got)) { rm(dest); throw new Error('Somme de contrôle invalide pour ' + file); }
  return dest;
}

function extract(archive, member, out) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jr-'));
  if (archive.endsWith('.zip')) run('unzip', ['-q', '-o', archive, member, '-d', tmp]);
  else run('tar', ['-xzf', archive, '-C', tmp, member]);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.copyFileSync(path.join(tmp, member), out);
  rm(tmp);
}

// ---------- 3. Mac : Job Radar.app ----------
function icns() {
  // PNG 128 → 1024 dans un conteneur .icns
  const parts = [['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024]].map(([type, s]) => {
    const png = fs.readFileSync(path.join(ROOT, 'build', `icon-${s}.png`));
    const h = Buffer.alloc(8); h.write(type, 0, 'ascii'); h.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([h, png]);
  });
  const body = Buffer.concat(parts);
  const h = Buffer.alloc(8); h.write('icns', 0, 'ascii'); h.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([h, body]);
}

const LAUNCHER = `#!/bin/bash
# Lance Job Radar avec le Node.js embarqué (Apple Silicon ou Intel)
HERE="$(cd "$(dirname "$0")" && pwd)"
RES="$HERE/../Resources"
if [ "$(uname -m)" = "arm64" ]; then NODE="$RES/node/node-arm64"; else NODE="$RES/node/node-x64"; fi
export JR_PACKAGED=1
export JR_LAUNCHER="$HERE/JobRadar"
DATA="$HOME/Library/Application Support/Job Radar"
mkdir -p "$DATA/data"
cd "$DATA"
exec "$NODE" "$RES/app/src/main.js" "$@" >> "$DATA/data/job-radar.log" 2>&1
`;

const INFO_PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Job Radar</string>
  <key>CFBundleDisplayName</key><string>Job Radar</string>
  <key>CFBundleIdentifier</key><string>app.jobradar.local</string>
  <key>CFBundleVersion</key><string>${PKG.version}</string>
  <key>CFBundleShortVersionString</key><string>${PKG.version}</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>JobRadar</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
`;

const README_MAC = `JOB RADAR — Mac

1. Glisse « Job Radar » dans ton dossier Applications.
2. Ouvre-le depuis Applications. La première fois, le Mac le bloque, parce que l'appli ne vient pas de l'App Store :
   - macOS 14 ou plus ancien : clic droit (ou ctrl + clic) sur Job Radar → Ouvrir → Ouvrir.
   - macOS 15 et plus : clique « Terminé », puis va dans Réglages Système → Confidentialité et sécurité,
     tout en bas « Job Radar a été bloqué » → « Ouvrir quand même », puis ton mot de passe.
3. Ton navigateur s'ouvre sur l'écran de bienvenue : connecte ta boîte Gmail et c'est parti.

Job Radar n'a pas de fenêtre à lui : il tourne en arrière-plan et s'affiche dans ton navigateur
(http://localhost:4242). Pour le rouvrir, double-clique à nouveau sur l'appli.
Pour l'arrêter : menu ⋯ en haut à droite → Quitter Job Radar.

Tes données restent sur ton Mac, dans ~/Bibliothèque/Application Support/Job Radar.
`;

async function buildMac(app) {
  const out = path.join(DIST, 'mac');
  rm(out);
  const bundle = path.join(out, 'Job Radar.app', 'Contents');
  fs.mkdirSync(path.join(bundle, 'MacOS'), { recursive: true });
  fs.mkdirSync(path.join(bundle, 'Resources'), { recursive: true });
  fs.writeFileSync(path.join(bundle, 'Info.plist'), INFO_PLIST);
  fs.writeFileSync(path.join(bundle, 'MacOS', 'JobRadar'), LAUNCHER, { mode: 0o755 });
  fs.writeFileSync(path.join(bundle, 'Resources', 'icon.icns'), icns());
  cp(app, path.join(bundle, 'Resources', 'app'));
  for (const [arch, name] of [['arm64', 'node-arm64'], ['x64', 'node-x64']]) {
    const base = `node-${NODE_V}-darwin-${arch}`;
    extract(await nodeDist(base + '.tar.gz'), `${base}/bin/node`, path.join(bundle, 'Resources', 'node', name));
    fs.chmodSync(path.join(bundle, 'Resources', 'node', name), 0o755);
  }
  fs.writeFileSync(path.join(out, 'LISEZMOI.txt'), README_MAC);
  const zip = path.join(DIST, 'Job-Radar-Mac.zip');
  rm(zip);
  run('zip', ['-q', '-r', '-y', zip, 'Job Radar.app', 'LISEZMOI.txt'], { cwd: out });
  console.log('✅ ' + zip);
}

// ---------- 4. Windows / Linux : un seul exécutable (Node SEA) ----------
function seaBlob(app) {
  const assets = {};
  const walk = (dir, rel) => {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isDirectory()) walk(p, rel + f + '/');
      else assets['public/' + rel + f] = p;
    }
  };
  walk(path.join(app, 'public'), '');
  const cfgFile = path.join(STAGE, 'sea-config.json');
  const blob = path.join(STAGE, 'sea-prep.blob');
  fs.writeFileSync(cfgFile, JSON.stringify({ main: path.join(app, 'src', 'main.js'), output: blob, disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: false, assets }));
  run(process.execPath, ['--experimental-sea-config', cfgFile]);
  return fs.readFileSync(blob);
}

// ---- Icône et description du .exe, modifiées SUR PLACE (même taille) : la structure du
// node.exe officiel ne bouge pas, ce qui garde l'exécutable sain pour l'injection SEA.
function decodePng(buf) {
  const zlib = require('zlib');
  let pos = 8, w, h, idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString('ascii', pos + 4, pos + 8), d = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); if (d[8] !== 8 || d[9] !== 6 || d[12] !== 0) throw new Error('PNG RGBA 8 bits attendu'); }
    if (type === 'IDAT') idat.push(d);
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const out = Buffer.alloc(w * h * 4), bpp = 4, stride = w * 4;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0, b = y ? out[(y - 1) * stride + x] : 0, c = x >= bpp && y ? out[(y - 1) * stride + x - bpp] : 0;
      let v = line[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * stride + x] = v & 255;
    }
  }
  return { w, h, rgba: out };
}

function peResources(buf) {
  const pe = buf.readUInt32LE(0x3c);
  const nSec = buf.readUInt16LE(pe + 6), optSize = buf.readUInt16LE(pe + 20), opt = pe + 24;
  const rsrcRva = buf.readUInt32LE(opt + 112 + 2 * 8); // PE32+ : répertoires de données à +112
  const secs = [];
  for (let i = 0; i < nSec; i++) { const o = opt + optSize + i * 40; secs.push({ va: buf.readUInt32LE(o + 12), vs: buf.readUInt32LE(o + 8), raw: buf.readUInt32LE(o + 20) }); }
  const off = (rva) => { const s = secs.find((x) => rva >= x.va && rva < x.va + x.vs); return rva - s.va + s.raw; };
  const base = off(rsrcRva);
  const dir = (o) => {
    const n = buf.readUInt16LE(o + 12) + buf.readUInt16LE(o + 14), list = [];
    for (let i = 0; i < n; i++) { const e = o + 16 + i * 8; list.push({ id: buf.readUInt32LE(e), ptr: buf.readUInt32LE(e + 4) }); }
    return list;
  };
  const leaves = [];
  for (const t of dir(base)) for (const n of dir(base + (t.ptr & 0x7fffffff))) for (const l of dir(base + (n.ptr & 0x7fffffff))) {
    const entry = base + l.ptr;
    leaves.push({ type: t.id, id: n.id, entry, off: off(buf.readUInt32LE(entry)), size: buf.readUInt32LE(entry + 4) });
  }
  return leaves;
}

function brandExe(buf) {
  buf = Buffer.from(buf);
  const res = peResources(buf);
  const icons = res.filter((r) => r.type === 3);
  const group = res.find((r) => r.type === 14);
  for (const ic of icons) {
    const head = buf.subarray(ic.off, ic.off + 8);
    if (head.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
      // grande icône PNG 256 px
      const png = fs.readFileSync(path.join(ROOT, 'build', 'icon-256.png'));
      if (png.length > ic.size) throw new Error('icon-256.png trop lourde pour remplacer celle de node.exe');
      buf.fill(0, ic.off, ic.off + ic.size);
      png.copy(buf, ic.off);
      buf.writeUInt32LE(png.length, ic.entry + 4);
      // taille déclarée dans le groupe d'icônes
      const g = group.off, n = buf.readUInt16LE(g + 4);
      for (let i = 0; i < n; i++) if (buf.readUInt16LE(g + 6 + i * 14 + 12) === ic.id) buf.writeUInt32LE(png.length, g + 6 + i * 14 + 8);
      continue;
    }
    // icône BMP 32 bits : en-tête d'origine gardé, pixels remplacés (BGRA, de bas en haut), masque à zéro
    const w = buf.readInt32LE(ic.off + 4), h = buf.readInt32LE(ic.off + 8) / 2, hs = buf.readUInt32LE(ic.off);
    if (buf.readUInt16LE(ic.off + 14) !== 32) throw new Error('icône inattendue dans node.exe');
    const { rgba, w: pw } = decodePng(fs.readFileSync(path.join(ROOT, 'build', `icon-${w}.png`)));
    if (pw !== w) throw new Error('taille d’icône inattendue');
    const px = ic.off + hs;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = ((h - 1 - y) * w + x) * 4, d = px + (y * w + x) * 4;
      buf[d] = rgba[s + 2]; buf[d + 1] = rgba[s + 1]; buf[d + 2] = rgba[s]; buf[d + 3] = rgba[s + 3];
    }
    buf.fill(0, px + w * h * 4, ic.off + ic.size);
  }
  // Description affichée par Windows (Gestionnaire des tâches…) : même longueur, complétée par des zéros
  const ver = res.find((r) => r.type === 16);
  const from = Buffer.from('Node.js JavaScript Runtime', 'utf16le');
  const at = buf.indexOf(from, ver.off);
  if (at > 0 && at < ver.off + ver.size) { buf.fill(0, at, at + from.length); Buffer.from('Job Radar', 'utf16le').copy(buf, at); }
  return buf;
}

// Sous-système "fenêtre" au lieu de "console" : pas de fenêtre noire au lancement
function guiSubsystem(file) {
  const fd = fs.openSync(file, 'r+');
  const b = Buffer.alloc(4);
  fs.readSync(fd, b, 0, 4, 0x3c);
  const pe = b.readUInt32LE(0);
  const sub = Buffer.alloc(2);
  fs.readSync(fd, sub, 0, 2, pe + 24 + 68);
  if (sub.readUInt16LE(0) !== 3) throw new Error('sous-système inattendu : ' + sub.readUInt16LE(0));
  sub.writeUInt16LE(2, 0);
  fs.writeSync(fd, sub, 0, 2, pe + 24 + 68);
  fs.closeSync(fd);
}

const README_WIN = `JOB RADAR — Windows

1. Double-clique sur « Job Radar.exe ».
   La première fois, Windows peut afficher « Windows a protégé votre ordinateur » (l'appli n'est pas signée) :
   clique « Informations complémentaires » puis « Exécuter quand même ».
2. Ton navigateur s'ouvre sur l'écran de bienvenue : connecte ta boîte Gmail et c'est parti.

Job Radar n'a pas de fenêtre à lui : il tourne en arrière-plan et s'affiche dans ton navigateur
(http://localhost:4242). Pour le rouvrir, double-clique à nouveau sur Job Radar.exe.
Pour l'arrêter : menu ⋯ en haut à droite → Quitter Job Radar.
Range l'exe où tu veux (par ex. Documents) AVANT de cocher « Lancer au démarrage ».

Tes données restent sur ton PC, dans %APPDATA%\\Job Radar.
`;

async function inject(src, out, blob) {
  await require('postject').inject(out, 'NODE_SEA_BLOB', blob, {
    sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
    ...(src === 'mac' ? { machoSegmentName: 'NODE_SEA' } : {})
  });
}

async function buildWin(app) {
  const out = path.join(DIST, 'win');
  rm(out);
  fs.mkdirSync(out, { recursive: true });
  const base = `node-${NODE_V}-win-x64`;
  const nodeExe = path.join(STAGE, 'node.exe');
  extract(await nodeDist(base + '.zip'), `${base}/node.exe`, nodeExe);
  const exe = path.join(out, 'Job Radar.exe');
  fs.writeFileSync(exe, brandExe(fs.readFileSync(nodeExe)));
  await inject('win', exe, seaBlob(app));
  guiSubsystem(exe);
  fs.writeFileSync(path.join(out, 'LISEZMOI.txt'), README_WIN.replace(/\n/g, '\r\n'));
  const zip = path.join(DIST, 'Job-Radar-Windows.zip');
  rm(zip);
  run('zip', ['-q', '-r', zip, 'Job Radar.exe', 'LISEZMOI.txt'], { cwd: out });
  console.log('✅ ' + zip);
}

// Version Linux (sert surtout à tester l'exécutable unique ici)
async function buildLinux(app) {
  const out = path.join(DIST, 'linux');
  rm(out);
  fs.mkdirSync(out, { recursive: true });
  const exe = path.join(out, 'job-radar');
  fs.copyFileSync(process.execPath, exe);
  fs.chmodSync(exe, 0o755);
  await inject('linux', exe, seaBlob(app));
  console.log('✅ ' + exe);
}

module.exports = { bundle, ensureKeys, updateUrl, writeBuildInfo, ROOT, DIST };

if (require.main === module) (async () => {
  const app = await bundle();
  for (const t of targets) {
    if (t === 'mac') await buildMac(app);
    else if (t === 'win') await buildWin(app);
    else if (t === 'linux') await buildLinux(app);
    else throw new Error('cible inconnue : ' + t);
  }
  rm(STAGE);
})().catch((e) => { console.error('❌', e.message); process.exit(1); });
