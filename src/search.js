// Préférences de recherche (postes, villes + rayon, salaire, contrats) et correspondance des offres
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { norm } = require('./classify');

const CONTRACTS = ['CDI', 'CDD', 'Freelance', 'Intérim', 'Alternance', 'Stage'];

function prefs(cfg) {
  const s = cfg.search || {};
  return {
    // anciens réglages : les "mots-clés d'offres" deviennent les postes recherchés
    titles: (s.titles || cfg.offerKeywords || []).filter(Boolean),
    exclude: (s.exclude || []).filter(Boolean),
    places: (s.places || []).filter((p) => p && p.name),
    remote: !!s.remote,
    salaryMin: Number(s.salaryMin) || 0,
    contracts: (s.contracts || []).filter((c) => CONTRACTS.includes(c)),
    notifyOnlyMatches: s.notifyOnlyMatches !== false
  };
}
const hasPrefs = (p) => !!(p.titles.length || p.places.length || p.salaryMin || p.contracts.length);

// ---------- Géographie (API publique geo.api.gouv.fr, sans clé) ----------
const GEO_CACHE = path.join(config.DATA_DIR, 'geo-cache.json');
let geoCache = null;
function cache() {
  if (!geoCache) { try { geoCache = JSON.parse(fs.readFileSync(GEO_CACHE, 'utf8')); } catch { geoCache = {}; } }
  return geoCache;
}
let saveT = null;
function saveCache() {
  clearTimeout(saveT);
  saveT = setTimeout(() => { try { fs.mkdirSync(config.DATA_DIR, { recursive: true }); fs.writeFileSync(GEO_CACHE, JSON.stringify(geoCache)); } catch {} }, 2000);
}

async function geoFetch(params) {
  const u = 'https://geo.api.gouv.fr/communes?' + new URLSearchParams({ fields: 'nom,code,codesPostaux,centre,codeDepartement,population', boost: 'population', limit: '6', ...params });
  const r = await fetch(u, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('geo ' + r.status);
  return (await r.json()).map((c) => ({
    name: c.nom, code: c.code, dep: c.codeDepartement, postcode: (c.codesPostaux || [])[0] || '',
    lat: c.centre && c.centre.coordinates[1], lon: c.centre && c.centre.coordinates[0], population: c.population || 0
  }));
}

// Autocomplétion des villes dans les réglages
async function suggestCities(q) {
  q = String(q || '').trim();
  if (q.length < 2) return [];
  return /^\d{5}$/.test(q) ? geoFetch({ codePostal: q }) : geoFetch({ nom: q });
}

// "Paris 2e - 75", "La Garenne-Colombes - 92", "Lyon (69)", "Nanterre, Hauts-de-Seine" → coordonnées
async function locate(label) {
  if (!label) return null;
  const key = norm(label);
  const c = cache();
  if (key in c) return c[key];
  let dep = (label.match(/\b(\d{2}|2[AB]|97\d)\s*\)?\s*$/) || label.match(/\((\d{2})\)/) || [])[1] || null;
  let name = label.replace(/\(.*?\)/g, ' ').replace(/\s-\s.*$/, '').split(',')[0]
    .replace(/\b\d+(er|e|ème)\b.*$/i, '').replace(/\b\d{2,5}\b/g, '').replace(/arrondissement/i, '').trim();
  if (/t[ée]l[ée]travail|remote|france enti[eè]re/i.test(label)) { c[key] = { remote: true }; saveCache(); return c[key]; }
  if (!name || name.length < 2) { c[key] = null; saveCache(); return null; }
  try {
    const res = await geoFetch(dep && /^\d{2}$|^2[AB]$/.test(dep) ? { nom: name, codeDepartement: dep } : { nom: name });
    c[key] = res[0] ? { lat: res[0].lat, lon: res[0].lon, name: res[0].name } : null;
  } catch { return null; } // réseau : on réessaiera plus tard
  saveCache();
  return c[key];
}

function km(a, b) {
  const R = 6371, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

// ---------- Salaire : texte libre → fourchette annuelle brute en € ----------
function parseSalary(text) {
  if (!text) return null;
  const t = String(text).toLowerCase().replace(/ | /g, ' ');
  let nums = [...t.matchAll(/(\d{1,3}(?:[ .]\d{3})+|\d+(?:[.,]\d+)?)\s*(k€?|k\b)?/g)]
    .map((m) => { let v = parseFloat(m[1].replace(/[ .](?=\d{3}\b)/g, '').replace(',', '.')); if (m[2]) v *= 1000; return v; })
    .filter((v) => v >= 8 && v < 1e6);
  const big = nums.some((v) => v >= 1000);
  if (big) nums = nums.filter((v) => v >= 100); // "35 h"…
  if (!nums.length) return null;
  let mult = 1;
  if (/annuel|\/\s*an\b|par an|\bk€|\d\s*k\b/.test(t)) mult = 1;
  else if (/heure|horaire|\/\s*h\b|de l'heure/.test(t)) mult = 1607;
  else if (/jour|tjm|\/\s*j\b/.test(t)) mult = 218;
  else if (/mois|mensuel|\/\s*m\b/.test(t)) mult = 12;
  else if (Math.max(...nums) < 10000) mult = 12; // "2 500 €" sans période : sûrement mensuel
  const vals = nums.map((v) => Math.round(v * mult));
  return { min: Math.min(...vals), max: Math.max(...vals) };
}

function contractOf(o) {
  const t = norm(`${o.contract || ''} ${o.title || ''}`);
  if (/\bcdi\b|permanent/.test(t)) return 'CDI';
  if (/\bcdd\b|duree determinee|temporaire/.test(t)) return 'CDD';
  if (/freelance|independant|mission|\blib\b/.test(t)) return 'Freelance';
  if (/interim|\bmis\b/.test(t)) return 'Intérim';
  if (/alternance|apprenti/.test(t)) return 'Alternance';
  if (/\bstage\b|stagiaire|intern\b/.test(t)) return 'Stage';
  return null;
}

// Un mot-clé de poste correspond si tous ses mots sont dans le titre (dans n'importe quel ordre)
// équivalences anglais / français et abréviations courantes dans les intitulés
const ALIAS = { developer: 'developpeur', developpeuse: 'developpeur', dev: 'developpeur', engineer: 'ingenieur', ingenieure: 'ingenieur', manageuse: 'manager', chargee: 'charge', responsable: 'responsable', designer: 'designer', product: 'produit', lead: 'lead', head: 'responsable', sr: 'senior', jr: 'junior' };
const words = (s) => norm(s).split(/[^a-z0-9+#]+/).filter((w) => w.length > 1 || /\d/.test(w)).map((w) => ALIAS[w] || w);
const titleHas = (title, kw) => { const t = ' ' + words(title).join(' ') + ' '; return words(kw).every((w) => t.includes(' ' + w + ' ') || t.includes(' ' + w)); };

/**
 * Évalue une offre par rapport aux préférences.
 * @returns {Promise<{match:boolean, score:number, reasons:string[], distanceKm:number|null, salaryYear:object|null}>}
 */
async function evaluate(o, p) {
  const reasons = [];
  let score = 0;
  const text = `${o.title || ''} ${o.description || ''}`;
  if (p.exclude.some((x) => titleHas(o.title || '', x))) return { match: false, score: 0, reasons: ['mot exclu'], distanceKm: null, salaryYear: null };

  let titleOk = !p.titles.length;
  const hit = p.titles.find((k) => titleHas(o.title || '', k)) || (!p.titles.length ? null : p.titles.find((k) => titleHas(text, k)));
  if (hit) { titleOk = true; score += titleHas(o.title || '', hit) ? 50 : 30; reasons.push('« ' + hit + ' »'); }

  // lieu
  let distanceKm = null, placeOk = !p.places.length;
  const remote = /full remote|100 ?% (remote|t[ée]l[ée]travail)|t[ée]l[ée]travail (complet|total|int[ée]gral)/i.test(`${text} ${o.location || ''} ${o.remote || ''}`);
  if (p.places.length) {
    let pos = o.lat && o.lon ? { lat: o.lat, lon: o.lon } : await locate(o.location);
    if (pos && pos.remote) { if (p.remote) { placeOk = true; reasons.push('télétravail'); } }
    else if (pos && pos.lat) {
      for (const pl of p.places) {
        if (!pl.lat) continue;
        const d = km(pos, pl);
        if (distanceKm === null || d < distanceKm) distanceKm = d;
        if (d <= (pl.radius || 0) + 2) placeOk = true;
      }
      if (placeOk) { score += 25; reasons.push(distanceKm < 3 ? 'dans ta ville' : `à ${Math.round(distanceKm)} km`); }
    } else if (!o.location) placeOk = true; // lieu inconnu : on ne jette pas
    if (!placeOk && remote && p.remote) { placeOk = true; reasons.push('télétravail'); }
  }

  // salaire
  const salaryYear = parseSalary(o.salary);
  let salaryOk = true;
  if (p.salaryMin && salaryYear) {
    salaryOk = salaryYear.max >= p.salaryMin * 0.95;
    if (salaryOk) { score += 15; reasons.push(`${Math.round(salaryYear.max / 1000)} k€`); }
  }

  // contrat
  const contract = contractOf(o);
  const contractOk = !p.contracts.length || !contract || p.contracts.includes(contract);
  if (p.contracts.length && contract && contractOk) score += 10;

  const match = titleOk && placeOk && salaryOk && contractOk && hasPrefs(p);
  return { match, score: match ? Math.min(100, score) : Math.min(40, score), reasons, distanceKm: distanceKm === null ? null : Math.round(distanceKm), salaryYear, contract };
}

// ---------- Liens pour créer des alertes sur chaque plateforme (pré-remplis) ----------
function alertLinks(p) {
  const k = p.titles[0] || '';
  const pl = p.places[0];
  const city = pl ? pl.name : '';
  const r = pl ? pl.radius || 10 : 10;
  const e = encodeURIComponent;
  return [
    { id: 'linkedin', name: 'LinkedIn', url: `https://www.linkedin.com/jobs/search/?keywords=${e(k)}&location=${e(city)}&distance=${Math.round(r / 1.6)}&f_TPR=r86400`, how: 'Clique « Créer une alerte » (cloche) en haut des résultats.' },
    { id: 'indeed', name: 'Indeed', url: `https://fr.indeed.com/jobs?q=${e(k)}&l=${e(city)}&radius=${r}&fromage=1&sort=date`, how: 'Active « Recevoir les nouvelles offres par e-mail ».' },
    { id: 'wttj', name: 'Welcome to the Jungle', url: `https://www.welcometothejungle.com/fr/jobs?query=${e(k)}&aroundQuery=${e(city)}`, how: 'Clique « Créer une alerte ».' },
    { id: 'hellowork', name: 'HelloWork', url: `https://www.hellowork.com/fr-fr/emploi/recherche.html?k=${e(k)}&l=${e(city)}&ray=${r}&d=d`, how: 'Clique « Créer une alerte e-mail ».' },
    { id: 'apec', name: 'Apec (cadres)', url: `https://www.apec.fr/candidat/recherche-emploi.html/emploi?motsCles=${e(k)}`, how: 'Clique « Créer une alerte ».' },
    { id: 'francetravail', name: 'France Travail', url: `https://candidat.francetravail.fr/offres/recherche?motsCles=${e(k)}${pl && pl.code ? `&lieux=${pl.code}&rayon=${r}` : ''}&offresPartenaires=true&tri=1`, how: 'Clique « Créer une alerte » (compte France Travail requis).' },
    { id: 'cadremploi', name: 'Cadremploi', url: `https://www.cadremploi.fr/emploi/liste_offres?motsCles=${e(k)}${city ? '&localisation=' + e(city) : ''}`, how: 'Clique « Créer une alerte ».' }
  ];
}

module.exports = { prefs, hasPrefs, evaluate, suggestCities, locate, parseSalary, alertLinks, CONTRACTS, km };
