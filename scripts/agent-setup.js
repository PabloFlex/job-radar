// Crée (ou met à jour) l'agent recruteur sur Claude Managed Agents — npm run agent:setup
const config = require('../src/config');
const { setupAgent } = require('../src/agent-setup');

setupAgent(config.load(), (m) => console.log('✅ ' + m))
  .then(() => console.log('💾 IDs enregistrés dans config.json. Redémarre Job Radar si il tourne.'))
  .catch((e) => {
    if (e.status === 401 || /api key|auth/i.test(e.message)) console.error('❌ Pas de connexion à l’API Claude. Lance "ant auth login" (ou mets "anthropicApiKey" dans config.json), puis relance.');
    else console.error('❌', e.message);
    process.exit(1);
  });
