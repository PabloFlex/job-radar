// Point d'entrée des applis empaquetées : lance la dernière mise à jour installée si elle existe,
// sinon le code intégré. Si une mise à jour plante 3 fois de suite au démarrage, on revient au code intégré.
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');
const { CURRENT, cmpVer } = require('./updater');
const BUILT = require('../package.json').version;

function pickUpdate() {
  if (process.env.JR_NO_UPDATE) return null;
  try {
    const c = JSON.parse(fs.readFileSync(CURRENT, 'utf8'));
    const entry = path.join(c.dir, 'src', 'server.js');
    if (cmpVer(c.version, BUILT) <= 0 || !fs.existsSync(entry) || (c.failures || 0) >= 3) return null;
    if (!process.env.JR_TAKEOVER) c.failures = (c.failures || 0) + 1; // remis à 0 après 60 s de fonctionnement
    fs.writeFileSync(CURRENT, JSON.stringify(c));
    return { entry, dir: c.dir };
  } catch { return null; }
}

const up = pickUpdate();
if (up) {
  process.env.JR_APP_DIR = up.dir;
  createRequire(up.entry)(up.entry);
} else {
  require('./server');
}
