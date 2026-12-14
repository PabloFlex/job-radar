// Connexion « avec Google » (OAuth 2, appli de bureau + PKCE) pour lire Gmail en IMAP (XOAUTH2).
// L'identifiant client vient du build (build/google.json → build-info.json) ou de config.json (clé "google").
const crypto = require('crypto');
let BUILD = {};
try { BUILD = require('./build-info.json'); } catch {}

const SCOPE = 'https://mail.google.com/ openid email profile';
const pending = new Map(); // state → { verifier, redirect, at }
let cache = { token: null, exp: 0, rt: null };

function client(cfg) {
  const g = (cfg.google && cfg.google.clientId ? cfg.google : BUILD.google) || {};
  return g.clientId ? { id: g.clientId, secret: g.clientSecret || '' } : null;
}
const available = (cfg) => !!client(cfg);
const b64u = (b) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function authUrl(cfg, redirect, hint) {
  const c = client(cfg);
  if (!c) throw new Error('Connexion Google non disponible dans cette version');
  const state = b64u(crypto.randomBytes(16));
  const verifier = b64u(crypto.randomBytes(48));
  for (const [k, v] of pending) if (Date.now() - v.at > 15 * 60000) pending.delete(k);
  pending.set(state, { verifier, redirect, at: Date.now() });
  const q = new URLSearchParams({
    client_id: c.id, redirect_uri: redirect, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent',
    state, code_challenge: b64u(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256'
  });
  if (hint) q.set('login_hint', hint);
  return (process.env.JR_TEST_GOOGLE_AUTH || 'https://accounts.google.com/o/oauth2/v2/auth') + '?' + q;
}

async function tokenCall(cfg, params) {
  const c = client(cfg);
  const r = await fetch(process.env.JR_TEST_GOOGLE_TOKEN || 'https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.id, ...(c.secret ? { client_secret: c.secret } : {}), ...params }), signal: AbortSignal.timeout(15000)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(j.error_description || j.error || 'Google ' + r.status);
    if (j.error === 'invalid_grant') e.code = 'REAUTH';
    throw e;
  }
  return j;
}

// Échange du code reçu au retour de Google → { email, name, refreshToken, accessToken }
async function finish(cfg, state, code) {
  const p = pending.get(state);
  if (!p) throw new Error('Session de connexion expirée, recommence.');
  pending.delete(state);
  const t = await tokenCall(cfg, { grant_type: 'authorization_code', code, code_verifier: p.verifier, redirect_uri: p.redirect });
  if (!t.refresh_token) throw new Error('Google n’a pas donné d’accès durable : recommence la connexion.');
  if (!String(t.scope || '').includes('https://mail.google.com/')) throw new Error('Coche bien l’accès à Gmail sur l’écran de Google, puis recommence.');
  const idp = JSON.parse(Buffer.from(String(t.id_token || '').split('.')[1] || 'e30', 'base64').toString('utf8'));
  cache = { token: t.access_token, exp: Date.now() + (t.expires_in - 120) * 1000, rt: t.refresh_token };
  return { email: idp.email, name: idp.given_name || '', refreshToken: t.refresh_token, accessToken: t.access_token };
}

async function accessToken(cfg) {
  const rt = cfg.googleRefreshToken;
  if (!rt) throw Object.assign(new Error('Pas connecté à Google'), { code: 'REAUTH' });
  if (cache.rt === rt && cache.token && Date.now() < cache.exp) return cache.token;
  const t = await tokenCall(cfg, { grant_type: 'refresh_token', refresh_token: rt });
  cache = { token: t.access_token, exp: Date.now() + (t.expires_in - 120) * 1000, rt };
  return t.access_token;
}

async function revoke(token) {
  try { await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(token), { method: 'POST', signal: AbortSignal.timeout(8000) }); } catch {}
  cache = { token: null, exp: 0, rt: null };
}

module.exports = { available, authUrl, finish, accessToken, revoke };
