// Fichiers de l'interface : depuis public/ (développement / appli Mac) ou embarqués dans le .exe
const fs = require('fs');
const path = require('path');
const config = require('./config');

// une mise à jour installée apporte sa propre interface (JR_APP_DIR)
const PUBLIC = path.join(process.env.JR_APP_DIR || config.ROOT, 'public');
let sea = null;
if (config.SEA && !process.env.JR_APP_DIR) sea = require('node:sea');

function get(rel) {
  rel = rel.replace(/^\/+/, '') || 'index.html';
  if (rel.split('/').includes('..')) return null;
  if (sea) { try { return Buffer.from(sea.getAsset('public/' + rel)); } catch { return null; } }
  const file = path.join(PUBLIC, rel);
  try { return fs.statSync(file).isFile() ? fs.readFileSync(file) : null; } catch { return null; }
}

module.exports = { get };
