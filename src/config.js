const fs = require('fs');
const os = require('os');
const path = require('path');

// Dossier du code (src/..)
const ROOT = path.join(__dirname, '..');

function isSea() { try { return require('node:sea').isSea(); } catch { return false; } }
// Appli empaquetée (Job Radar.app / Job Radar.exe) : les données vont dans le dossier utilisateur
const SEA = isSea();
const PACKAGED = SEA || !!process.env.JR_PACKAGED;

function appHome() {
  if (process.env.JR_HOME) return process.env.JR_HOME;
  if (!PACKAGED) return ROOT; // en développement (npm start) : tout reste dans le dossier du projet
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Job Radar');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'Job Radar');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'job-radar');
}

const HOME = appHome();
const CONFIG_PATH = path.join(HOME, 'config.json');
const DATA_DIR = path.join(HOME, 'data');
const CV_DIR = path.join(HOME, 'cv');

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

const defaults = {
  firstName: '',
  gmailUser: '',
  gmailAppPassword: '',
  // Date de début du rattrapage des mails
  since: daysAgo(60),
  port: 4242,
  // Nb de jours sans réponse avant de proposer une relance
  relanceAfterDays: 10,
  // Ouvrir le navigateur au démarrage
  openBrowserOnStart: true,
  // Notifications système (Windows / macOS / Linux)
  desktopNotifications: true,
  // Mots-clés pour mettre en avant les offres (score)
  offerKeywords: [],
  // Optionnel : API France Travail (https://francetravail.io) — offres en direct
  franceTravail: {
    clientId: '',
    clientSecret: '',
    motsCles: '',
    departements: '75,92,93,94,91,78,95,77',
    pollMinutes: 5
  }
};

function readRaw() {
  try { return fs.existsSync(CONFIG_PATH) ? JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) : {}; } catch { return {}; }
}

function load() {
  const user = readRaw();
  const cfg = { ...defaults, ...user, franceTravail: { ...defaults.franceTravail, ...(user.franceTravail || {}) } };
  if (process.env.GMAIL_USER) cfg.gmailUser = process.env.GMAIL_USER;
  if (process.env.GMAIL_APP_PASSWORD) cfg.gmailAppPassword = process.env.GMAIL_APP_PASSWORD;
  if (process.env.PORT) cfg.port = Number(process.env.PORT);
  cfg.gmailAppPassword = (cfg.gmailAppPassword || '').replace(/\s+/g, '');
  return cfg;
}

// Fusionne et enregistre (le fichier contient le mot de passe : lisible par l'utilisateur seulement)
function save(patch) {
  const out = { ...readRaw(), ...patch };
  fs.mkdirSync(HOME, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(out, null, 2));
  try { fs.chmodSync(CONFIG_PATH, 0o600); } catch {}
  return out;
}

module.exports = { load, save, readRaw, ROOT, HOME, CONFIG_PATH, DATA_DIR, CV_DIR, PACKAGED, SEA, defaults };
