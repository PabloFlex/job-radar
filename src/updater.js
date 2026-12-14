// Mises à jour automatiques des applis (Mac / Windows).
// L'appli télécharge un petit paquet (le code + l'interface, ~1 Mo), vérifie sa signature Ed25519
// avec la clé publique intégrée au build, l'installe dans le dossier de données, puis redémarre.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const config = require('./config');

let BUILD = {};
try { BUILD = require('./build-info.json'); } catch { /* développement : pas de mises à jour */ }

const UPD_DIR = path.join(config.HOME, 'updates');
const CURRENT = path.join(UPD_DIR, 'current.json');

const cmpVer = (a, b) => {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
};

class Updater extends EventEmitter {
  constructor(cfg, version) {
    super();
    this.cfg = cfg;
    this.version = version;
    this.available = null;
    this.state = 'idle';
    this.error = null;
  }

  url() { return (this.cfg.updateUrl || BUILD.updateUrl || '').replace(/\/?$/, '/'); }
  enabled() { return config.PACKAGED && !!(this.url() !== '/' && BUILD.publicKey); }
  info() { return { enabled: this.enabled(), version: this.version, available: this.available && { version: this.available.version, notes: this.available.notes, date: this.available.date }, state: this.state, error: this.error }; }

  start() {
    if (!this.enabled()) return;
    setTimeout(() => this.check().catch(() => {}), 20000);
    this.timer = setInterval(() => this.check().catch(() => {}), 3 * 3600000);
  }

  async check() {
    if (!this.enabled()) return null;
    const r = await fetch(this.url() + 'manifest.json?t=' + Date.now(), { signal: AbortSignal.timeout(15000), cache: 'no-store' });
    if (!r.ok) throw new Error('manifeste ' + r.status);
    const m = await r.json();
    if (!this.verify(m)) throw new Error('signature du manifeste invalide');
    if (cmpVer(m.version, this.version) > 0) {
      const isNew = !this.available || this.available.version !== m.version;
      this.available = m;
      if (isNew) this.emit('available', this.info());
    }
    return this.available;
  }

  verify(m) {
    try {
      const key = crypto.createPublicKey(BUILD.publicKey);
      return crypto.verify(null, Buffer.from(`job-radar\n${m.version}\n${m.pack.sha256}`), key, Buffer.from(m.signature, 'base64'));
    } catch { return false; }
  }

  async install() {
    const m = this.available || (await this.check());
    if (!m) throw new Error('aucune mise à jour');
    this.state = 'téléchargement'; this.emit('state', this.info());
    try {
      const packUrl = new URL(m.pack.url, this.url()).href;
      const r = await fetch(packUrl, { signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error('téléchargement ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      const sha = crypto.createHash('sha256').update(buf).digest('hex');
      if (sha !== m.pack.sha256 || !this.verify(m)) throw new Error('paquet corrompu ou non signé : mise à jour refusée');
      const pack = JSON.parse(zlib.gunzipSync(buf).toString('utf8'));
      if (pack.version !== m.version) throw new Error('version du paquet incohérente');
      const dir = path.join(UPD_DIR, m.version);
      fs.rmSync(dir, { recursive: true, force: true });
      for (const [rel, b64] of Object.entries(pack.files)) {
        if (rel.split('/').includes('..') || path.isAbsolute(rel)) throw new Error('chemin invalide dans le paquet');
        const f = path.join(dir, rel);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, Buffer.from(b64, 'base64'));
      }
      fs.writeFileSync(CURRENT, JSON.stringify({ version: m.version, dir, failures: 0 }));
      // ne garder que les 2 dernières versions
      for (const d of fs.readdirSync(UPD_DIR)) if (d !== m.version && !d.endsWith('.json') && d !== String(this.version)) fs.rmSync(path.join(UPD_DIR, d), { recursive: true, force: true });
      this.state = 'redémarrage'; this.emit('state', this.info());
      this.relaunch();
    } catch (e) {
      this.state = 'erreur'; this.error = e.message; this.emit('state', this.info());
      throw e;
    }
  }

  // Relance l'appli : la nouvelle version prend la main et arrête celle-ci (voir takeover.js)
  relaunch() {
    const cmd = config.SEA ? [process.execPath] : process.env.JR_LAUNCHER ? [process.env.JR_LAUNCHER] : [process.execPath, process.argv[1]];
    const env = { ...process.env }; delete env.JR_TAKEOVER; delete env.JR_APP_DIR;
    const child = spawn(cmd[0], [...cmd.slice(1), '--no-open'], { detached: true, stdio: 'ignore', windowsHide: true, cwd: config.HOME, env });
    child.unref();
  }
}

// Après 60 s sans planter, la version installée est considérée comme saine
function markHealthy() {
  setTimeout(() => {
    try { const c = JSON.parse(fs.readFileSync(CURRENT, 'utf8')); if (c.failures) { c.failures = 0; fs.writeFileSync(CURRENT, JSON.stringify(c)); } } catch {}
  }, 60000).unref();
}

module.exports = { Updater, cmpVer, markHealthy, UPD_DIR, CURRENT, BUILD };
