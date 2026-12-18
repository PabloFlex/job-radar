// Job Radar — front
const S = { apps: new Map(), offers: [], feed: [], status: {}, config: {}, q: '', offerFilter: 'new', sound: localStorage.getItem('jr-sound') !== 'off', unseen: 0, onlyRelance: false };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = 86400000;
const STATUS_LABEL = { sent: 'Envoyée', confirmed: 'Reçue', viewed: 'Vue', message: 'Message', interview: 'Entretien', offer: 'Offre 🎉', rejected: 'Refus' };
const KIND_LABEL = { application: '📤 Candidature envoyée', confirmation: '📨 Accusé de réception', viewed: '👀 Candidature vue', message: '💬 Message', interview: '📅 Entretien / échange', offer: '🎉 Proposition', rejection: '❌ Refus', my_reply: '↩️ Ma réponse', offers: '🆕 Offres', test: '🔔 Test' };

function ago(t) {
  const d = Date.now() - t;
  if (d < 60000) return 'à l’instant';
  if (d < 3600000) return Math.floor(d / 60000) + ' min';
  if (d < DAY) return Math.floor(d / 3600000) + ' h';
  if (d < 7 * DAY) return Math.floor(d / DAY) + ' j';
  return new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}
const fullDate = (t) => new Date(t).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const match = (...fields) => !S.q || fields.join(' ').toLowerCase().includes(S.q);
const daysSince = (t) => Math.floor((Date.now() - t) / DAY);

// ---------- Rendu ----------
function render() {
  renderDash();
  renderProc();

  // feed
  const feed = S.feed.filter((f) => match(f.company, f.title, f.subject, (f.top || []).join(' ')));
  renderList('#l-feed', feed.slice(0, 250), feedCard, 'Rien pour l’instant. Les nouveautés apparaîtront ici en direct.');
  const unread = S.feed.filter((f) => !f.read).length;
  $('#c-feed').innerHTML = unread ? `<span class="new">${unread}</span>` : '';
  const lb = $('#liveBadge'); lb.textContent = unread; lb.classList.toggle('hidden', !unread);

  // offres
  const f = S.offerFilter;
  let offers = S.offers.filter((o) => match(o.title, o.company, o.location, o.source));
  if (f === 'new') offers = offers.filter((o) => o.status === 'new');
  if (f === 'match') offers = offers.filter((o) => o.status === 'new' && (o.match || (!S.config?.search?.titles?.length && o.score > 0))).sort((a, b) => b.score - a.score || b.date - a.date);
  if (f === 'saved') offers = offers.filter((o) => o.status === 'saved');
  if (f === 'applied') offers = offers.filter((o) => o.status === 'applied');
  renderList('#l-offers', offers.slice(0, 300), offerCard, 'Aucune offre ici');
  $('#c-offers').textContent = S.offers.filter((o) => o.status === 'new').length + ' nouvelles';

  document.title = (S.unseen ? `(${S.unseen}) ` : '') + 'Job Radar';
}

function renderList(sel, items, fn, empty) {
  const el = $(sel);
  el.innerHTML = items.length ? items.map(fn).join('') : `<div class="empty">${empty}</div>`;
}

function appCard(a) {
  const relance = S.config.relanceAfterDays || 10;
  const waiting = ['sent', 'confirmed'].includes(a.status) ? daysSince(a.relancedAt || a.appliedAt) : null;
  const last = a.events[a.events.length - 1];
  return `<div class="card ${a._flash ? 'flash' : ''}" data-app="${a.id}" id="app-${a.id}">
    <div class="row"><span class="co">${a.starred ? '<span class="star">★</span> ' : ''}${esc(a.company)}</span><span class="time">${ago(a.status === 'sent' || a.status === 'confirmed' ? a.appliedAt : a.updatedAt)}</span></div>
    <div class="ti">${esc(a.title)}</div>
    ${last && !['application', 'confirmation'].includes(last.kind) ? `<div class="snip">${esc(last.snippet || last.subject)}</div>` : ''}
    <div class="meta"><span class="pill ${a.status}">${STATUS_LABEL[a.status] || a.status}</span>
      ${a.platform ? `<span>${esc(a.platform)}</span>` : ''}
      ${waiting !== null ? `<span>· ${waiting} j sans nouvelles</span>` : ''}
      ${waiting !== null && waiting >= relance ? '<span class="pill relance">à relancer</span>' : ''}
    </div></div>`;
}

function feedCard(f) {
  if (f.type === 'offers') {
    return `<div class="card ${f.read ? '' : 'unread'}" data-feed="${f.id}" data-goto="offres">
      <div class="row"><span class="co">🆕 ${f.count} offre${f.count > 1 ? 's' : ''} · ${esc(f.source || '')}</span><span class="time">${ago(f.date)}</span></div>
      <div class="snip">${(f.top || []).map(esc).join('<br>')}</div></div>`;
  }
  return `<div class="card ${f.read ? '' : 'unread'}" data-feed="${f.id}" ${f.appId ? `data-app="${f.appId}"` : ''}>
    <div class="row"><span class="co">${esc(f.company || '')}</span><span class="time">${ago(f.date)}</span></div>
    <div class="meta" style="margin-top:2px"><span class="pill ${f.type}">${KIND_LABEL[f.type] || f.type}</span></div>
    <div class="ti">${esc(f.title || '')}</div>
    <div class="snip">${esc(f.subject || '')}</div></div>`;
}

function offerCard(o) {
  return `<div class="card" data-offer="${o.id}">
    <div class="row"><span class="co" title="${esc(o.title)}">${esc(o.title)}</span></div>
    <div class="ti">${esc(o.company || '')}${o.location ? ' · ' + esc(o.location) : ''}</div>
    <div class="meta">${o.match ? '<span class="pill score">🎯 pour toi</span>' : o.score ? `<span class="pill">match ${o.score}</span>` : ''}${o.contract ? `<span class="pill">${esc(o.contract)}</span>` : ''}${o.distanceKm != null ? `<span class="pill">📍 ${o.distanceKm} km</span>` : ''}${o.salary ? `<span>${esc(o.salary)}</span>` : ''}<span class="time">${esc(o.source || '')} · ${ago(o.date)}</span></div>
    ${o.reasons && o.reasons.length ? `<div class="why">${o.reasons.map(esc).join(' · ')}</div>` : ''}
    <div class="acts">
      <button data-oact="open">Voir l’offre ↗</button>
      <button data-oact="tailor" title="Adapter mon CV à cette offre">✂️ CV</button>
      <button data-oact="${o.status === 'saved' ? 'new' : 'saved'}">${o.status === 'saved' ? '☆ Retirer' : '⭐ Garder'}</button>
      <button data-oact="applied">✓ Postulé</button>
      <button data-oact="hidden">✕</button>
    </div></div>`;
}


// ---------- Onglet Suivi (dashboard) ----------
const FILTERS = [
  ['all', 'Toutes'], ['pending', 'Sans réponse'], ['relance', 'À relancer'], ['responses', 'Réponses'], ['interview', 'Entretiens'], ['rejected', 'Refus']
];
S.tFilter = 'all';
S.sort = { key: 'updated', dir: -1 };
const isPending = (a) => ['sent', 'confirmed'].includes(a.status);
const needsRelance = (a) => isPending(a) && daysSince(a.relancedAt || a.appliedAt) >= (S.config.relanceAfterDays || 10);
const FILTER_FN = {
  all: () => true, pending: isPending, relance: needsRelance, responses: (a) => ['viewed', 'message', 'interview', 'offer'].includes(a.status),
  interview: (a) => a.status === 'interview' || a.status === 'offer', rejected: (a) => a.status === 'rejected'
};
const lastSignal = (a) => [...a.events].reverse().find((e) => !['application', 'my_reply'].includes(e.kind)) || a.events[a.events.length - 1];
const fmtD = (t) => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

function renderDash() {
  const apps = [...S.apps.values()];
  const total = apps.length;
  const answered = apps.filter((a) => !isPending(a)).length;
  const k = (label, value, sub, cls = '', f = null) => `<div class="kpi ${cls}" ${f ? `data-kf="${f}"` : ''}><div class="kl">${label}</div><div class="kv">${value}</div>${sub ? `<div class="ks">${sub}</div>` : ''}</div>`;
  const week = apps.filter((a) => Date.now() - a.appliedAt < 7 * DAY).length;
  const relN = apps.filter(needsRelance).length;
  $('#kpis').innerHTML =
    k('Candidatures', total, `${week} cette semaine · depuis le ${S.config.since ? fmtD(new Date(S.config.since).getTime()) : '—'}`, 'hero', 'all') +
    k('Taux de retour', (total ? Math.round((answered / total) * 100) : 0) + ' %', `${answered} réponse${answered > 1 ? 's' : ''} (refus compris)`, '', 'responses') +
    k('Entretiens', apps.filter(FILTER_FN.interview).length, 'échanges proposés', '', 'interview') +
    k('Sans réponse', apps.filter(isPending).length, 'en attente', '', 'pending') +
    k('À relancer', relN, `≥ ${S.config.relanceAfterDays || 10} jours sans nouvelles`, relN ? 'warn' : '', 'relance') +
    k('Refus', apps.filter(FILTER_FN.rejected).length, 'réponses négatives', '', 'rejected');

  renderWeeks(apps);
  renderStatusChart(apps);

  $('#tFilters').innerHTML = FILTERS.map(([key, label]) => `<button data-tf="${key}" class="${S.tFilter === key ? 'on' : ''}">${label} <span>${apps.filter(FILTER_FN[key]).length}</span></button>`).join('');

  let rows = apps.filter(FILTER_FN[S.tFilter]).filter((a) => match(a.company, a.title, a.platform, a.notes));
  const key = {
    company: (a) => a.company.toLowerCase(), title: (a) => a.title.toLowerCase(), platform: (a) => (a.platform || '').toLowerCase(), applied: (a) => a.appliedAt,
    status: (a) => ['offer', 'interview', 'message', 'viewed', 'confirmed', 'sent', 'rejected'].indexOf(a.status), updated: (a) => a.updatedAt,
    wait: (a) => (isPending(a) ? daysSince(a.relancedAt || a.appliedAt) : -1)
  }[S.sort.key];
  rows.sort((x, y) => (key(x) > key(y) ? 1 : key(x) < key(y) ? -1 : 0) * S.sort.dir);
  const th = (k2, label, cls = '') => `<th data-sort="${k2}" class="${cls} ${S.sort.key === k2 ? 'sorted' : ''}">${label}${S.sort.key === k2 ? (S.sort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
  $('#appsTable').innerHTML = `<thead><tr>${th('company', 'Entreprise')}${th('title', 'Poste')}${th('platform', 'Via')}${th('applied', 'Postulé', 'num')}${th('status', 'Statut')}${th('updated', 'Dernier signal')}${th('wait', 'Attente', 'num')}<th></th></tr></thead>
  <tbody>${rows.length ? rows.map(rowHtml).join('') : `<tr><td colspan="8" class="empty">Aucune candidature ici</td></tr>`}</tbody>`;
}

function rowHtml(a) {
  const ls = lastSignal(a);
  const wait = isPending(a) ? daysSince(a.relancedAt || a.appliedAt) : null;
  return `<tr data-app="${a.id}" class="${a._flash ? 'flash' : ''}">
    <td class="co">${a.starred ? '<span class="star">★</span> ' : ''}${esc(a.company)}</td>
    <td class="ti" title="${esc(a.title)}">${esc(a.title)}</td>
    <td class="mut">${esc(a.platform || '—')}</td>
    <td class="num mut">${fmtD(a.appliedAt)}</td>
    <td><span class="pill ${a.status}">${STATUS_LABEL[a.status] || a.status}</span></td>
    <td class="sig">${ls ? `<span>${(KIND_LABEL[ls.kind] || '').split(' ')[0]}</span> ${esc(ls.subject || '').slice(0, 60)} <span class="mut">· ${ago(ls.date)}</span>` : ''}</td>
    <td class="num">${wait === null ? '<span class="mut">—</span>' : needsRelance(a) ? `<span class="pill relance">${wait} j</span>` : wait + ' j'}</td>
    <td class="ra"><button data-ra="tailor" title="Adapter mon CV">✂️</button><button data-ra="ask" title="Demander à Radar">🤖</button>${ls && ls.url ? `<button data-ra="mail" title="Ouvrir le dernier mail">✉️</button>` : ''}</td>
  </tr>`;
}

// Barres verticales, une seule série (une teinte, pas de légende), tooltip au survol
function renderWeeks(apps) {
  const start = S.config.since ? new Date(S.config.since).getTime() : Date.now() - 8 * 7 * DAY;
  const monday = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
  const weeks = [];
  for (let w = monday(start); w <= Date.now(); w += 7 * DAY) weeks.push({ w, n: 0 });
  apps.forEach((a) => { const m = monday(a.appliedAt); const x = weeks.find((y) => y.w === m); if (x) x.n++; });
  const W = 760, H = 220, pl = 28, pb = 22, pt = 16;
  const max = Math.max(4, ...weeks.map((x) => x.n));
  const step = Math.ceil(max / 4);
  const top = step * 4;
  const bw = Math.min(28, ((W - pl) / Math.max(1, weeks.length)) * 0.6);
  const x = (i) => pl + ((W - pl) / weeks.length) * (i + 0.5);
  const y = (v) => pt + (H - pt - pb) * (1 - v / top);
  let g = '';
  for (let v = 0; v <= top; v += step) g += `<line x1="${pl}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${pl - 6}" y="${y(v) + 4}" class="tick" text-anchor="end">${v}</text>`;
  const bars = weeks.map((d, i) => {
    const h = y(0) - y(d.n);
    const label = `Semaine du ${fmtD(d.w)} : ${d.n} candidature${d.n > 1 ? 's' : ''}`;
    const r = Math.min(4, h, bw / 2);
    const path = d.n ? `M${x(i) - bw / 2},${y(0)} V${y(d.n) + r} Q${x(i) - bw / 2},${y(d.n)} ${x(i) - bw / 2 + r},${y(d.n)} H${x(i) + bw / 2 - r} Q${x(i) + bw / 2},${y(d.n)} ${x(i) + bw / 2},${y(d.n) + r} V${y(0)} Z` : '';
    return `<g class="hit" data-tip="${label}"><rect x="${x(i) - ((W - pl) / weeks.length) / 2}" y="${pt}" width="${(W - pl) / weeks.length}" height="${H - pt - pb}" fill="transparent"/>${path ? `<path d="${path}" class="bar"/>` : ''}
      ${d.n && (i === weeks.length - 1 || d.n === Math.max(...weeks.map((z) => z.n))) ? `<text x="${x(i)}" y="${y(d.n) - 4}" class="val" text-anchor="middle">${d.n}</text>` : ''}
      <text x="${x(i)}" y="${H - 6}" class="tick" text-anchor="middle">${fmtD(d.w)}</text></g>`;
  }).join('');
  $('#chWeeks').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Candidatures par semaine">${g}${bars}</svg>`;
}

// Barres horizontales : une barre par statut, nom + nombre en clair (la couleur ne porte pas l'info)
function renderStatusChart(apps) {
  const rows = [['sent', 'Envoyée, sans nouvelles'], ['confirmed', 'Accusé de réception'], ['viewed', 'Vue par le recruteur'], ['message', 'Message reçu'], ['interview', 'Entretien proposé'], ['offer', 'Proposition'], ['rejected', 'Refus']]
    .map(([st, label]) => ({ st, label, n: apps.filter((a) => a.status === st).length }));
  const max = Math.max(1, ...rows.map((r) => r.n));
  const total = apps.length || 1;
  $('#chStatus').innerHTML = `<div class="hbars">${rows.map((r) => `<div class="hb hit" data-tf-go="${r.st}" data-tip="${r.label} : ${r.n} (${Math.round((r.n / total) * 100)} %)">
    <span class="hl">${r.label}</span><span class="track"><i style="width:${(r.n / max) * 100}%"></i></span><span class="hn">${r.n}</span></div>`).join('')}</div>`;
}

// tooltip partagé
const tip = document.createElement('div');
tip.className = 'tip hidden';
document.body.appendChild(tip);
document.addEventListener('mousemove', (e) => {
  const h = e.target.closest && e.target.closest('[data-tip]');
  if (!h) return tip.classList.add('hidden');
  tip.textContent = h.dataset.tip;
  tip.classList.remove('hidden');
  tip.style.left = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 10) + 'px';
  tip.style.top = e.clientY + 14 + 'px';
});

function setTab(t) {
  S.tab = t;
  localStorage.setItem('jr-tab', t);
  $('#dash').classList.toggle('hidden', t !== 'suivi');
  $('#proc').classList.toggle('hidden', t !== 'proc');
  $('#deck').classList.toggle('hidden', t !== 'live');
  [...$('#tabs').children].forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
}
window.setTab = setTab;
$('#tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); };
setTab(location.hash === '#offres' || location.hash === '#radar' ? 'live' : location.hash === '#process' ? 'proc' : localStorage.getItem('jr-tab') || 'suivi');

document.getElementById('dash').addEventListener('click', (e) => {
  const t = e.target;
  const kf = t.closest('[data-kf]') || t.closest('[data-tf]');
  if (kf) { S.tFilter = kf.dataset.kf || kf.dataset.tf; render(); if (kf.dataset.kf) $('.tablepanel').scrollIntoView({ behavior: 'smooth' }); return; }
  const sg = t.closest('[data-tf-go]');
  if (sg) { const m = { sent: 'pending', confirmed: 'pending', viewed: 'responses', message: 'responses', interview: 'interview', offer: 'interview', rejected: 'rejected' }; S.tFilter = m[sg.dataset.tfGo]; render(); return; }
  const so = t.closest('[data-sort]');
  if (so) { const k2 = so.dataset.sort; S.sort = S.sort.key === k2 ? { key: k2, dir: -S.sort.dir } : { key: k2, dir: ['company', 'title', 'platform'].includes(k2) ? 1 : -1 }; render(); return; }
  const row = t.closest('tr[data-app]');
  if (!row) return;
  const a = S.apps.get(row.dataset.app);
  const ra = t.closest('[data-ra]');
  if (ra) {
    e.stopPropagation();
    if (ra.dataset.ra === 'tailor') window.openMutator && window.openMutator({ title: a.title, company: a.company, url: a.url || '' });
    if (ra.dataset.ra === 'ask') window.askRadar && window.askRadar(`Parle-moi de ma candidature chez ${a.company} (${a.title}) : où j'en suis, faut-il relancer, et comment maximiser mes chances ?`);
    if (ra.dataset.ra === 'mail') { const ls = lastSignal(a); window.open(ls.url, '_blank'); }
    return;
  }
  openApp(a.id);
});

// ---------- Détail candidature ----------
function openApp(id, focus) {
  setTimeout(() => focus && document.getElementById(focus) && document.getElementById(focus).focus(), 50);
  const a = S.apps.get(id);
  if (!a) return;
  const others = [...S.apps.values()].filter((x) => x.id !== id).sort((x, y) => x.company.localeCompare(y.company));
  const d = $('#drawer');
  d.innerHTML = `<button class="close" data-close>✕</button>
    <h3>${esc(a.company)}</h3><div style="color:var(--mut)">${esc(a.title)}</div>
    <div class="meta" style="margin-top:8px;display:flex;gap:8px;align-items:center"><span class="pill ${a.status}">${STATUS_LABEL[a.status]}</span><span style="color:var(--mut);font-size:12px">Postulé le ${fullDate(a.appliedAt)}${a.platform ? ' via ' + esc(a.platform) : ''}</span></div>
    <label>Entreprise</label><input id="f-company" value="${esc(a.company)}"/>
    <label>Poste</label><input id="f-title" value="${esc(a.title)}"/>
    <label>Statut ${a.manualStatus ? '(forcé à la main — <a href="#" id="resetStatus">revenir en auto</a>)' : '(auto)'}</label>
    <select id="f-status">${Object.entries(STATUS_LABEL).map(([k, v]) => `<option value="${k}" ${k === a.status ? 'selected' : ''}>${v}</option>`).join('')}</select>
    <label>📌 Prochaine étape</label>
    <div style="display:flex;gap:6px"><input id="f-next" placeholder="Ex. entretien technique, test à rendre, rappeler Sophie…" value="${esc(a.nextStep || '')}"/><input id="f-nextd" type="date" style="max-width:160px" value="${a.nextDate ? new Date(a.nextDate).toISOString().slice(0, 10) : ''}"/></div>
    <label>Notes</label><textarea id="f-notes" placeholder="Contact, salaire, prochaines étapes…">${esc(a.notes || '')}</textarea>
    <div class="drow">
      <button class="btn primary" id="saveApp">Enregistrer</button>
      <button class="btn" id="starApp">${a.starred ? '☆ Retirer favori' : '★ Favori'}</button>
      <button class="btn" id="relanceApp">J’ai relancé</button>
      <button class="btn" id="tailorApp">✂️ Adapter mon CV</button>
      <button class="btn" id="askApp">🤖 Demander à Radar</button>
      <button class="btn" id="delApp" style="color:var(--bad)">Supprimer</button>
    </div>
    <label>Fusionner avec une autre fiche (même candidature détectée 2 fois)</label>
    <div style="display:flex;gap:6px"><select id="f-merge"><option value="">—</option>${others.map((o) => `<option value="${o.id}">${esc(o.company)} — ${esc(o.title).slice(0, 50)}</option>`).join('')}</select><button class="btn" id="mergeApp">Fusionner</button></div>
    <div class="tl">${[...a.events].reverse().map((e) => `<div class="ev ${e.kind}"><div class="s">${KIND_LABEL[e.kind] || e.kind}</div><div class="d">${fullDate(e.date)} · ${esc(e.from || '')}</div><div class="x">${esc(e.subject || '')}</div>${e.snippet ? `<div class="x" style="color:var(--mut)">${esc(e.snippet)}</div>` : ''}${e.url ? `<a href="${esc(e.url)}" target="_blank">Ouvrir dans Gmail ↗</a>` : ''}</div>`).join('')}</div>`;
  d.classList.remove('hidden');
  const patch = (body) => api(`/api/apps/${id}`, 'PATCH', body).then(upsertApp).then(() => openApp(id));
  $('#saveApp').onclick = () => {
    const body = { company: $('#f-company').value, title: $('#f-title').value, notes: $('#f-notes').value };
    if ($('#f-next').value !== (a.nextStep || '')) body.nextStep = $('#f-next').value;
    const nd = $('#f-nextd').value ? new Date($('#f-nextd').value + 'T12:00').getTime() : null;
    if (nd !== (a.nextDate || null)) body.nextDate = nd;
    if ($('#f-status').value !== a.status) body.status = $('#f-status').value;
    patch(body);
  };
  $('#starApp').onclick = () => patch({ starred: !a.starred });
  $('#relanceApp').onclick = () => patch({ relancedAt: Date.now() });
  $('#tailorApp').onclick = () => window.openMutator && window.openMutator({ title: a.title, company: a.company, url: a.url || '' });
  $('#askApp').onclick = () => { d.classList.add('hidden'); window.askRadar && window.askRadar(`Parle-moi de ma candidature chez ${a.company} (${a.title}) : où j'en suis, faut-il relancer, et comment maximiser mes chances ?`); };
  const rs = $('#resetStatus'); if (rs) rs.onclick = (e) => { e.preventDefault(); patch({ resetStatus: true }); };
  $('#delApp').onclick = () => { if (confirm('Supprimer cette candidature du suivi ?')) api(`/api/apps/${id}`, 'DELETE').then(() => { S.apps.delete(id); d.classList.add('hidden'); render(); }); };
  $('#mergeApp').onclick = () => { const src = $('#f-merge').value; if (src) api(`/api/apps/${id}/merge`, 'POST', { sourceId: src }).then((t) => { S.apps.delete(src); upsertApp(t); openApp(id); }); };
}

function openAddModal() {
  const m = $('#modal');
  m.innerHTML = `<div class="box"><h3 style="margin:0">Ajouter une candidature</h3>
    <label>Entreprise</label><input id="m-co"/><label>Poste</label><input id="m-ti"/><label>Lien de l’offre</label><input id="m-url"/>
    <label>Date</label><input id="m-date" type="date" value="${new Date().toISOString().slice(0, 10)}"/><label>Notes</label><textarea id="m-notes"></textarea>
    <div class="drow"><button class="btn primary" id="m-ok">Ajouter</button><button class="btn" id="m-cancel">Annuler</button></div></div>`;
  m.classList.remove('hidden');
  $('#m-cancel').onclick = () => m.classList.add('hidden');
  $('#m-ok').onclick = () => api('/api/apps', 'POST', { company: $('#m-co').value, title: $('#m-ti').value, url: $('#m-url').value, notes: $('#m-notes').value, appliedAt: new Date($('#m-date').value).getTime() }).then((a) => { upsertApp(a); m.classList.add('hidden'); });
}

// ---------- Données / temps réel ----------
async function api(url, method = 'GET', body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}
function upsertApp(a, flash) { if (!a || !a.id) return; if (flash) a._flash = true; S.apps.set(a.id, a); render(); if (flash) setTimeout(() => { a._flash = false; }, 1800); }

window.onSettings = (c) => { S.config = { ...S.config, ...c }; render(); if (window.onRadarSettings) window.onRadarSettings(c); };

async function load() {
  const s = await api('/api/state');
  S.apps = new Map(s.apps.map((a) => [a.id, a]));
  S.offers = s.offers; S.feed = s.feed; S.config = s.config;
  setStatus(s.status);
  render();
  if (location.hash.startsWith('#app-')) { setTab('suivi'); openApp(location.hash.slice(5)); }
}

function setStatus(st) {
  S.status = st || {};
  const el = $('#status');
  const s = S.status.status || '';
  el.className = 'status ' + (s === 'en direct' ? 'live' : /erreur|non configur/.test(s) ? 'err' : 'busy');
  el.querySelector('.txt').textContent = s === 'en direct' ? 'EN DIRECT' : s;
  const b = $('#banner');
  if (S.status.error) {
    b.className = 'banner'; b.textContent = '⚠️ ' + S.status.error;
    if (/Réglages/.test(S.status.error)) { b.innerHTML += ' <button class="btn">⚙️ Ouvrir les réglages</button>'; b.querySelector('button').onclick = () => window.openSettings(); }
  }
  else if (s === 'rattrapage…' && S.status.total) { b.className = 'banner info'; b.innerHTML = `Analyse de tes mails depuis le ${S.config.since || 'mi-novembre'}… ${S.status.progress}/${S.status.total}<div class="bar"><i style="width:${Math.round((S.status.progress / S.status.total) * 100)}%"></i></div>`; }
  else b.className = 'banner hidden';
}

// Si le serveur a été mis à jour, on recharge la page pour avoir la nouvelle interface
// Bandeau « nouvelle version disponible »
function showUpdate(u) {
  if (!u || !u.available) return;
  let b = document.getElementById('updbar');
  if (!b) { b = document.createElement('div'); b.id = 'updbar'; b.className = 'updbar'; document.body.prepend(b); }
  b.innerHTML = `<span>↻ <b>Job Radar ${esc(u.available.version)}</b> est disponible${u.available.notes ? ' : ' + esc(u.available.notes) : ''}</span><button class="btn primary small" id="updgo">Mettre à jour</button><button class="btn ghost small" id="updlater">Plus tard</button>`;
  document.getElementById('updgo').onclick = () => window.installUpdate && window.installUpdate();
  document.getElementById('updlater').onclick = () => b.remove();
}
fetch('/api/update').then((r) => r.json()).then((u) => { showUpdate(u); if (location.hash === '#update' && u.available) setTimeout(() => window.openSettings && window.openSettings({ focus: 'sec-update' }), 300); }).catch(() => {});

function checkVersion() {
  fetch('/api/version', { cache: 'no-store' }).then((r) => r.json()).then((v) => {
    if (window.__jrVersion && window.__jrVersion !== v.version) return location.reload();
    window.__jrVersion = v.version;
    const el = document.getElementById('appVersion');
    if (el) el.textContent = 'Version ' + v.version;
  }).catch(() => {});
}
checkVersion();

function connectSSE() {
  const es = new EventSource('/events');
  es.addEventListener('open', checkVersion);
  window.ES = es;
  if (window.onES) window.onES(es);
  es.addEventListener('status', (e) => setStatus(JSON.parse(e.data)));
  es.addEventListener('reload', () => load());
  es.addEventListener('settings', (e) => window.onSettings && window.onSettings(JSON.parse(e.data)));
  es.addEventListener('app', (e) => upsertApp(JSON.parse(e.data), true));
  es.addEventListener('app_deleted', (e) => { S.apps.delete(JSON.parse(e.data).id); render(); });
  es.addEventListener('feed', (e) => {
    const f = JSON.parse(e.data);
    S.feed.unshift(f);
    alertUser(KIND_LABEL[f.type] + (f.company ? ' — ' + f.company : ''), f.title || f.subject, () => f.appId && openApp(f.appId));
  });
  es.addEventListener('offers', (e) => {
    const { offers, feed } = JSON.parse(e.data);
    S.offers = [...offers, ...S.offers];
    if (feed.read) return render();
    S.feed.unshift(feed);
    alertUser(feed.matches ? `🎯 ${feed.matches} offre(s) pour toi · ${feed.source}` : `🆕 ${feed.count} nouvelle(s) offre(s) · ${feed.source}`, (feed.top || [])[0] || '', () => { setTab('live'); document.getElementById('offres').scrollIntoView({ behavior: 'smooth' }); });
  });
  es.addEventListener('update', (e) => showUpdate(JSON.parse(e.data)));
  es.addEventListener('sources', (e) => { if (S.config) S.config.sources = JSON.parse(e.data); });
  es.onerror = () => setStatus({ status: 'serveur injoignable…' });
  es.onopen = () => load();
}

// notifs navigateur + son + toast
function beep() {
  if (!S.sound) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.value = f; o.type = 'sine'; o.connect(g); g.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.12;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.2, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      o.start(t); o.stop(t + 0.3);
    });
  } catch {}
}
function alertUser(title, body, onClick) {
  render();
  beep();
  if (document.hidden) { S.unseen++; render(); }
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `<b>${esc(title)}</b><span>${esc(body)}</span>`;
  t.onclick = () => { onClick && onClick(); t.remove(); };
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), 9000);
  // Le serveur envoie déjà une notif système ; la notif navigateur sert si l'onglet est ouvert sur un autre PC/écran
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted' && localStorage.getItem('jr-browser-notif') === 'on') {
    const n = new Notification(title, { body, tag: title });
    n.onclick = () => { window.focus(); onClick && onClick(); };
  }
}

// ---------- Évènements UI ----------
document.addEventListener('click', (e) => {
  const t = e.target;
  if (t.closest('[data-close]')) return $('#drawer').classList.add('hidden');
  const oact = t.closest('[data-oact]');
  if (oact) {
    const id = t.closest('[data-offer]').dataset.offer;
    const o = S.offers.find((x) => x.id === id);
    const act = oact.dataset.oact;
    if (act === 'open') { window.open(o.url, '_blank'); return; }
    if (act === 'tailor') { window.openMutator && window.openMutator({ offerId: o.id, title: o.title, company: o.company, url: o.url }); return; }
    o.status = act;
    api(`/api/offers/${id}`, 'PATCH', { status: act });
    if (act === 'applied') api('/api/apps', 'POST', { company: o.company, title: o.title, url: o.url, platform: o.source }).then((a) => upsertApp(a, true));
    if (act === 'hidden') S.offers = S.offers.filter((x) => x.id !== id);
    return render();
  }
  const card = t.closest('.card');
  if (card) {
    if (card.dataset.feed) { const f = S.feed.find((x) => x.id === card.dataset.feed); if (f && !f.read) { f.read = true; api('/api/feed/read', 'POST', { ids: [f.id] }); render(); } }
    if (card.dataset.app) return openApp(card.dataset.app);
    if (card.dataset.goto) return document.getElementById(card.dataset.goto).scrollIntoView({ behavior: 'smooth', inline: 'end' });
    if (card.dataset.offer) { const o = S.offers.find((x) => x.id === card.dataset.offer); if (o) window.open(o.url, '_blank'); }
  }
  if (!t.closest('#menu') && !t.closest('#btnMore')) $('#menu').classList.add('hidden');
});
$('#offerTabs').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; S.offerFilter = b.dataset.f; [...$('#offerTabs').children].forEach((x) => x.classList.toggle('on', x === b)); render(); };
$('#search').oninput = (e) => { S.q = e.target.value.trim().toLowerCase(); render(); };
$('#btnAdd').onclick = openAddModal;
$('#btnMore').onclick = () => $('#menu').classList.toggle('hidden');
$('#btnSound').onclick = () => { S.sound = !S.sound; localStorage.setItem('jr-sound', S.sound ? 'on' : 'off'); $('#btnSound').classList.toggle('off', !S.sound); };
$('#btnSound').classList.toggle('off', !S.sound);
const syncNotifBtn = () => $('#btnNotif').classList.toggle('off', !('Notification' in window) || Notification.permission !== 'granted' || localStorage.getItem('jr-browser-notif') !== 'on');
$('#btnNotif').onclick = async () => {
  if (!('Notification' in window)) return alert('Notifications non supportées par ce navigateur');
  if (localStorage.getItem('jr-browser-notif') === 'on') localStorage.setItem('jr-browser-notif', 'off');
  else if ((await Notification.requestPermission()) === 'granted') localStorage.setItem('jr-browser-notif', 'on');
  syncNotifBtn();
};
syncNotifBtn();
$('#menu').onclick = (e) => {
  const act = e.target.dataset.act;
  if (act === 'settings') window.openSettings();
  if (act === 'quit') window.quitApp();
  if (act === 'test') api('/api/test-notif', 'POST');
  if (act === 'readall') { S.feed.forEach((f) => (f.read = true)); api('/api/feed/read', 'POST', {}); render(); }
  if (act === 'resync' && confirm('Tout recalculer depuis tes mails du ' + S.config.since + ' ? (tes notes, prochaines étapes, favoris et corrections sont gardés)')) api('/api/resync', 'POST');
  $('#menu').classList.add('hidden');
};
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { $('#drawer').classList.add('hidden'); $('#modal').classList.add('hidden'); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { S.unseen = 0; render(); } });
setInterval(render, 60000); // rafraîchir les "il y a X min"

connectSSE();

// ---------- Onglet « Process » : les candidatures qui ont eu une vraie réponse ----------
const RESP_KINDS = ['message', 'interview', 'offer'];
const THEIR_KINDS = ['confirmation', 'viewed', 'message', 'interview', 'offer', 'rejection'];
const inProcess = (a) => ['message', 'interview', 'offer'].includes(a.status) || a.events.some((e) => RESP_KINDS.includes(e.kind));
function procInfo(a) {
  const evs = a.events;
  const has = (k) => evs.find((e) => e.kind === k);
  const stage = a.status === 'rejected' ? 'closed' : a.status === 'offer' || has('offer') ? 'offer' : a.status === 'interview' || has('interview') ? 'interview' : 'talk';
  const theirs = [...evs].reverse().find((e) => THEIR_KINDS.includes(e.kind) && e.kind !== 'confirmation');
  const mineEv = [...evs].reverse().find((e) => e.kind === 'my_reply');
  const mine = Math.max(mineEv ? mineEv.date : 0, a.repliedAt || 0);
  let ball = null;
  if (stage !== 'closed' && theirs) ball = mine < theirs.date ? 'toi' : 'eux';
  if (ball === 'eux' && a.nextDate && a.nextDate > Date.now() - DAY) ball = 'rdv';
  const since = ball === 'toi' ? daysSince(theirs.date) : ball === 'eux' ? daysSince(mine) : null;
  const firstResp = evs.find((e) => RESP_KINDS.includes(e.kind));
  const steps = [
    ['Candidature', a.appliedAt],
    ['Réponse', firstResp && firstResp.date],
    ['Entretien', (has('interview') || {}).date],
    ['Proposition', (has('offer') || {}).date]
  ];
  return { stage, ball, since, theirs, steps, last: Math.max(a.updatedAt || 0, mine) };
}

const PROC_LANES = [
  ['talk', '💬 Échanges', 'Le recruteur t’a écrit'],
  ['interview', '📅 Entretiens', 'Entretien proposé ou en cours'],
  ['offer', '🎉 Propositions', 'Une offre sur la table']
];
S.procOpen = { closed: false };

function renderProc() {
  const list = [...S.apps.values()].filter(inProcess).filter((a) => match(a.company, a.title, a.platform, a.notes, a.nextStep)).map((a) => ({ a, p: procInfo(a) }));
  const all = [...S.apps.values()].filter(inProcess).map((a) => procInfo(a));
  const toi = all.filter((p) => p.ball === 'toi').length;
  const pb = $('#procBadge'); pb.textContent = toi; pb.classList.toggle('hidden', !toi);
  const n = (st) => all.filter((p) => p.stage === st).length;
  const k = (label, value, sub, cls = '') => `<div class="kpi ${cls}"><div class="kl">${label}</div><div class="kv">${value}</div><div class="ks">${sub}</div></div>`;
  $('#pkpis').innerHTML =
    k('À toi de répondre', toi, 'le recruteur attend ton retour', toi ? 'hot' : '') +
    k('En attente de leur retour', all.filter((p) => p.ball === 'eux').length, 'tu as répondu, la balle est chez eux') +
    k('Échanges', n('talk'), 'premier contact') + k('Entretiens', n('interview'), 'en cours') + k('Propositions', n('offer'), 'à étudier') + k('Terminés', n('closed'), 'après une réponse');

  if (!all.length) {
    $('#procBody').innerHTML = `<div class="panel empty" style="padding:40px">Aucune candidature n’a encore reçu de vraie réponse (message, entretien, proposition).<br>Dès qu’un recruteur t’écrit, la candidature arrive ici automatiquement.</div>`;
    return;
  }
  const sorted = (st) => list.filter((x) => x.p.stage === st).sort((x, y) => (y.p.ball === 'toi') - (x.p.ball === 'toi') || y.p.last - x.p.last);
  const closed = sorted('closed');
  $('#procBody').innerHTML = `<div class="lanes">${PROC_LANES.map(([st, title, sub]) => {
    const items = sorted(st);
    return `<section class="lane ${st}"><h3 class="psh">${title} <span class="pn">${items.length}</span><span class="psub">${sub}</span></h3>
      ${items.length ? items.map(procCard).join('') : '<div class="lempty">Rien pour l’instant</div>'}</section>`;
  }).join('')}</div>
  ${closed.length ? `<section class="psec closed"><h3 class="psh" data-ptoggle="closed">🏁 Terminés <span class="pn">${closed.length}</span><span class="psub">Process arrêtés après une première réponse</span><span class="pcar">${S.procOpen.closed ? '▾ masquer' : '▸ afficher'}</span></h3>
    ${S.procOpen.closed ? `<div class="pgrid">${closed.map(procCard).join('')}</div>` : ''}</section>` : ''}`;
}

function procCard({ a, p }) {
  const ballHtml = p.ball === 'toi'
    ? `<span class="ball toi">✍️ À toi de répondre${p.since ? ` · depuis ${p.since} j` : ' · aujourd’hui'}</span>`
    : p.ball === 'rdv' ? `<span class="ball rdv">📅 Rendez-vous prévu · ${new Date(a.nextDate).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })}</span>`
    : p.ball === 'eux' ? `<span class="ball eux ${p.since >= 7 ? 'late' : ''}">⏳ En attente de leur retour · ${p.since} j${p.since >= 7 ? ' · relancer ?' : ''}</span>` : '';
  const reached = p.steps.filter((s) => s[1]).length;
  const stepper = `<div class="stepper ${p.stage === 'closed' ? 'closed' : ''}">${p.steps.map(([label, d], i) => `<div class="st ${d ? 'ok' : ''} ${i === reached - 1 ? 'cur' : ''}"><i></i><b>${label}</b><span>${d ? fmtD(d) : '—'}</span></div>`).join('')}${p.stage === 'closed' ? `<div class="st ko cur"><i></i><b>Refus</b><span>${fmtD(a.updatedAt)}</span></div>` : ''}</div>`;
  const evs = [...a.events].reverse().filter((e) => e.kind !== 'application').slice(0, 4);
  const next = a.nextStep || a.nextDate ? `<div class="pnext">📌 ${esc(a.nextStep || 'Prochaine étape')}${a.nextDate ? ` · <b>${new Date(a.nextDate).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })}</b>` : ''}</div>` : '';
  const lastUrl = (p.theirs && p.theirs.url) || (evs.find((e) => e.url) || {}).url;
  return `<article class="pcard ${p.ball === 'toi' ? 'hot' : ''} ${a._flash ? 'flash' : ''}" data-papp="${a.id}">
    <header><div><div class="pco">${a.starred ? '<span class="star">★</span> ' : ''}${esc(a.company)}</div><div class="pti">${esc(a.title)}</div></div>
      <span class="pill ${a.status}">${STATUS_LABEL[a.status] || a.status}</span></header>
    ${ballHtml ? `<div>${ballHtml}</div>` : ''}
    ${stepper}
    ${next}
    ${a.notes ? `<div class="pnotes">${esc(a.notes)}</div>` : ''}
    <div class="ptl">${evs.map((e) => `<div class="pe ${e.kind}"><span class="pk">${(KIND_LABEL[e.kind] || e.kind).split(' ')[0]}</span><span class="pd">${fmtD(e.date)}</span><span class="ps">${esc(e.subject || '')}${e.from && e.kind !== 'my_reply' ? ` <span class="mut">· ${esc(e.from)}</span>` : ''}</span>${e.url ? `<a href="${esc(e.url)}" target="_blank" title="Ouvrir dans Gmail">↗</a>` : ''}</div>`).join('')}</div>
    <footer>
      ${lastUrl ? `<button data-pa="mail">✉️ Ouvrir le mail</button>` : ''}
      ${p.ball === 'toi' ? `<button data-pa="replied">↩️ J’ai répondu</button>` : ''}
      ${p.ball === 'eux' && p.since >= 7 ? `<button data-pa="relance">🔔 J’ai relancé</button>` : ''}
      <button data-pa="next">📌 Prochaine étape</button>
      ${p.stage !== 'closed' ? `<button data-pa="prep">🤖 ${p.stage === 'talk' ? 'Préparer ma réponse' : p.stage === 'offer' ? 'Négocier' : 'Préparer l’entretien'}</button>` : ''}
      <button data-pa="cv">✂️ CV</button>
      <button data-pa="open">Fiche</button>
    </footer>
  </article>`;
}

document.getElementById('proc').addEventListener('click', (e) => {
  const t = e.target;
  if (t.closest('a')) return;
  const tg = t.closest('[data-ptoggle]');
  if (tg) { S.procOpen.closed = !S.procOpen.closed; return renderProc(); }
  const card = t.closest('[data-papp]');
  if (!card) return;
  const a = S.apps.get(card.dataset.papp);
  if (!a) return;
  const act = (t.closest('[data-pa]') || {}).dataset?.pa || 'open';
  const patch = (body) => api(`/api/apps/${a.id}`, 'PATCH', body).then((x) => upsertApp(x));
  const p = procInfo(a);
  const ctx = `${a.company} (${a.title}). Historique : ${a.events.map((ev) => `${fmtD(ev.date)} ${KIND_LABEL[ev.kind] || ev.kind} « ${ev.subject || ''} » ${ev.snippet ? '— ' + ev.snippet.slice(0, 160) : ''}`).join(' | ')}${a.notes ? '. Mes notes : ' + a.notes : ''}${a.nextStep ? '. Prochaine étape : ' + a.nextStep : ''}`;
  if (act === 'mail') { const u = (p.theirs && p.theirs.url) || (a.events.slice().reverse().find((x) => x.url) || {}).url; if (u) window.open(u, '_blank'); }
  if (act === 'replied') patch({ repliedAt: Date.now() });
  if (act === 'relance') patch({ relancedAt: Date.now(), repliedAt: Date.now() });
  if (act === 'next') openApp(a.id, 'f-next');
  if (act === 'open') openApp(a.id);
  if (act === 'cv') window.openMutator && window.openMutator({ title: a.title, company: a.company, url: a.url || '' });
  if (act === 'prep' && window.askRadar) {
    const q = p.stage === 'talk' ? `Aide-moi à répondre au recruteur pour ma candidature chez ${ctx}. Propose-moi une réponse prête à envoyer.`
      : p.stage === 'offer' ? `J'ai une proposition chez ${ctx}. Aide-moi à l'évaluer et à négocier (salaire, package, conditions).`
      : `Prépare-moi à l'entretien chez ${ctx}. Questions probables, points de mon CV à mettre en avant, questions à poser, et ce qu'il faut savoir sur l'entreprise.`;
    window.askRadar(q);
  }
});
