// Installe / retire le démarrage automatique : node scripts/autostart.js install | remove
const a = require('../src/autostart');
const action = process.argv[2] || 'install';
if (action === 'remove') console.log('✅ Démarrage auto retiré (' + a.remove() + ')');
else console.log('✅ Démarrage auto installé : ' + a.install({ start: true }));
