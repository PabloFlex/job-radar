// Crée (ou met à jour) l'agent recruteur sur Claude Managed Agents
const config = require('./config');
const { getClient } = require('./ai');
const { AGENT_PARAMS, ENV_PARAMS, DEF_HASH } = require('./agent-def');

async function setupAgent(cfg, log = () => {}) {
  const client = getClient(cfg);
  const a = { ...(config.readRaw().agent || {}) };
  if (!a.environmentId) {
    const env = await client.beta.environments.create(ENV_PARAMS);
    a.environmentId = env.id;
    log('Environnement créé : ' + env.id);
  }
  if (!a.agentId) {
    const agent = await client.beta.agents.create(AGENT_PARAMS);
    a.agentId = agent.id;
    a.agentVersion = agent.version;
    log('Agent créé : ' + agent.id);
  } else if (a.defHash !== DEF_HASH) {
    const cur = await client.beta.agents.retrieve(a.agentId);
    const agent = await client.beta.agents.update(a.agentId, { version: cur.version, ...AGENT_PARAMS });
    a.agentVersion = agent.version;
    log('Agent mis à jour (version ' + agent.version + ')');
  }
  a.defHash = DEF_HASH;
  config.save({ agent: a });
  cfg.agent = a;
  return a;
}

const needsUpdate = (cfg) => !!(cfg.agent && cfg.agent.agentId && cfg.agent.defHash !== DEF_HASH);

module.exports = { setupAgent, needsUpdate };
