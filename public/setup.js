// Écran de bienvenue / Réglages : tout se configure ici, sans terminal
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const box = () => $('#settings');

  async function getJSON(url, opts) {
    const r = await fetch(url, opts);
    return r.json();
  }

  async function openSettings({ welcome = false, focus = null } = {}) {
    const c = await getJSON('/api/settings');
    const el = box();
    el.classList.remove('hidden');
    const isMac = c.platform === 'darwin';
    const S0 = c.search || {};
    const CONTRACTS = ['CDI', 'CDD', 'Freelance', 'Intérim', 'Alternance', 'Stage'];
    const src = c.sources || {};
    const ago = (t) => { if (!t) return ''; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : `il y a ${Math.round(m / 60)} h`; };
    const srcPill = (id) => { const x = src[id]; if (!x || !x.enabled) return '<span class="pill">non branchée</span>'; if (x.error) return `<span class="pill errp" title="${esc(x.error)}">⚠️ ${esc(x.error.slice(0, 60))}</span>`; return `<span class="pill okp">active · toutes les ${x.everyMin} min${x.lastRun ? ' · dernier passage ' + ago(x.lastRun) + (x.lastCount != null ? ` (${x.lastCount} offres)` : '') : ''}</span>`; };
    const platCard = (id, name, on, desc, form) => `<div class="plat ${on ? 'ok' : ''}"><div><b>${name}</b> ${srcPill(id)}<p class="sub2">${desc}</p>
      <details ${on ? '' : ''}><summary>${on ? 'Modifier / déconnecter' : 'Connecter (2 min)'}</summary>${form}${on ? `<button class="btn ghost small" data-disc="${id}">Déconnecter</button>` : ''}</details></div></div>`;
    const up = c.update || {};
    el.innerHTML = `<div class="mbox narrow setbox">
      ${welcome ? '' : '<button class="close" data-sclose>✕</button>'}
      <h3>${welcome ? '👋 Bienvenue dans Job Radar' : '⚙️ Réglages'}</h3>
      ${welcome ? `<p class="lead">Job Radar lit tes mails de candidature, te montre qui a répondu, et te prévient en direct quand un recruteur répond ou qu’une offre tombe. Tout reste sur ton ordi.<br>3 minutes de réglages et c’est parti.</p>` : ''}
      ${c.translocated ? `<div class="warnbox">🍏 Glisse <b>Job Radar</b> dans ton dossier <b>Applications</b>, puis rouvre-le depuis là : sinon le Mac ne peut pas le lancer au démarrage.</div>` : ''}

      <section class="sset">
        <h4><span>1</span> Toi</h4>
        <label>Ton prénom</label>
        <input id="s-first" value="${esc(c.firstName)}" placeholder="ex. Camille" autocomplete="given-name" />
      </section>

      <section class="sset">
        <h4><span>2</span> Ta boîte Gmail</h4>
        ${c.googleAvailable ? `
          ${c.gmailAuth === 'google' ? `<div class="gconn">✅ Connecté avec Google : <b>${esc(c.gmailUser)}</b> <button class="btn ghost small" id="s-gout">Déconnecter</button> <a class="btn ghost small" href="/auth/google">Changer de compte</a></div>`
            : `<a class="gbtn" href="/auth/google"><svg viewBox="0 0 48 48" width="20" height="20"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 38.2 44 33 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg> Se connecter avec Google</a>
               <p class="sub2">Google affichera « Google n’a pas validé cette application » : clique <b>Paramètres avancés</b> puis <b>Accéder à Job Radar</b>, et coche l’accès à Gmail. Job Radar lit tes mails uniquement sur ton ordi.</p>`}
          <details class="help" ${c.gmailAuth === 'password' ? 'open' : ''}><summary>Ou avec un mot de passe d’application (sans reconnexion hebdomadaire)</summary>` : ''}
        <label>Adresse Gmail</label>
        <input id="s-mail" type="email" value="${esc(c.gmailUser)}" placeholder="prenom.nom@gmail.com" autocomplete="email" />
        <label>Mot de passe d’application Gmail ${c.hasPassword ? '<em>(déjà enregistré, laisse vide pour le garder)</em>' : ''}</label>
        <input id="s-pass" type="password" placeholder="abcd efgh ijkl mnop" autocomplete="off" />
        <details class="help" ${c.hasPassword || c.googleAvailable ? '' : 'open'}>
          <summary>Comment l’obtenir ? (2 min)</summary>
          <ol>
            <li>Active la <b>validation en 2 étapes</b> sur ton compte Google : <a href="https://myaccount.google.com/signinoptions/two-step-verification" target="_blank">ouvrir ↗</a></li>
            <li>Va sur <a href="https://myaccount.google.com/apppasswords" target="_blank">myaccount.google.com/apppasswords ↗</a>, tape le nom <b>Job Radar</b> puis <b>Créer</b>.</li>
            <li>Copie le code de 16 lettres et colle-le ci-dessus.</li>
            <li>Vérifie que l’IMAP est activé : Gmail → ⚙️ → Voir tous les paramètres → <b>Transfert et POP/IMAP</b> → Activer IMAP.</li>
          </ol>
          <p class="sub2">Ce mot de passe ne sert qu’à lire tes mails depuis ton ordi. Il n’est envoyé nulle part ailleurs, et tu peux le supprimer à tout moment sur la même page Google.</p>
        </details>
        ${c.googleAvailable ? '</details>' : ''}
        <div class="err" id="e-gmail"></div>
      </section>

      <section class="sset">
        <h4><span>3</span> Ce que tu cherches</h4>
        <p class="sub2">Job Radar note chaque nouvelle offre selon ces critères et te notifie seulement quand elle correspond.</p>
        <label>Intitulés de poste <em>(Entrée ou virgule pour ajouter)</em></label>
        <div class="chips" id="s-titles"></div>
        <label>Mots à exclure <em>(ex. stage, alternance, junior)</em></label>
        <div class="chips" id="s-excl"></div>
        <label>Villes et rayon autour</label>
        <div id="s-places"></div>
        <div class="cityadd"><input id="s-city" placeholder="Ajouter une ville ou un code postal…" autocomplete="off" /><div class="sugg hidden" id="s-sugg"></div></div>
        <label class="chk"><input type="checkbox" id="s-remote" ${S0.remote ? 'checked' : ''}/> Accepter aussi le télétravail complet, où que soit l’entreprise</label>
        <div class="row2">
          <div><label>Salaire minimum (brut annuel)</label><div class="salrow"><input id="s-sal" type="range" min="0" max="120000" step="1000" value="${S0.salaryMin || 0}" /><b id="s-salv"></b></div></div>
          <div><label>Contrats</label><div class="ctr">${CONTRACTS.map((k) => `<label class="chk"><input type="checkbox" value="${k}" ${(S0.contracts || []).includes(k) ? 'checked' : ''}/> ${k}</label>`).join('')}</div></div>
        </div>
        <p class="sub2">Une offre sans salaire affiché n’est pas écartée : elle est simplement marquée « salaire non précisé ». Sans contrat coché = tous.</p>
        <label class="chk"><input type="checkbox" id="s-only" ${S0.notifyOnlyMatches !== false ? 'checked' : ''}/> Me notifier uniquement pour les offres qui correspondent</label>
        <div class="row2">
          <div><label>Analyser mes mails depuis le</label><input id="s-since" type="date" value="${esc(c.since)}" /></div>
          <div><label>Proposer une relance après (jours sans réponse)</label><input id="s-relance" type="number" min="1" max="90" value="${esc(c.relanceAfterDays)}" /></div>
        </div>
      </section>

      <section class="sset" id="sec-platforms">
        <h4><span>4</span> Plateformes connectées</h4>
        <p class="sub2">Chaque plateforme branchée est surveillée en continu : dès qu’une offre qui te correspond est publiée, tu reçois une notification.</p>
        <div class="plat ok"><div><b>✉️ Gmail</b> ${c.configured ? '<span class="pill okp">connecté · en direct</span>' : '<span class="pill">à connecter (section 2)</span>'}<p class="sub2">Tes réponses de recruteurs et toutes les alertes e-mail des sites d’emploi ci-dessous.</p></div></div>
        ${platCard('francetravail', '🇫🇷 France Travail', c.franceTravail.configured, 'Toutes les offres de France Travail, plus celles de nombreux sites partenaires. Gratuit.',
          `<ol><li>Crée un compte sur <a href="https://francetravail.io/data/api" target="_blank">francetravail.io ↗</a>, puis <b>Mes applications → Créer une application</b>.</li><li>Ajoute l’API <b>« Offres d’emploi v2 »</b>.</li><li>Copie l’identifiant et la clé secrète ici.</li></ol>
           <div class="row2"><div><label>Identifiant client</label><input id="s-ftid" value="${esc(c.franceTravail.clientId)}" autocomplete="off"/></div><div><label>Clé secrète ${c.franceTravail.configured ? '<em>(enregistrée)</em>' : ''}</label><input id="s-ftsec" type="password" autocomplete="off"/></div></div>`)}
        ${platCard('adzuna', '🔎 Adzuna', c.adzuna.configured, 'Moteur qui regroupe les offres de milliers de sites français (sites carrière d’entreprises, jobboards…). Gratuit.',
          `<ol><li>Crée un compte sur <a href="https://developer.adzuna.com/signup" target="_blank">developer.adzuna.com ↗</a>.</li><li>Dans <b>Dashboard → API Keys</b>, copie l’App ID et l’App Key ici.</li></ol>
           <div class="row2"><div><label>App ID</label><input id="s-azid" value="${esc(c.adzuna.appId)}" autocomplete="off"/></div><div><label>App Key ${c.adzuna.configured ? '<em>(enregistrée)</em>' : ''}</label><input id="s-azkey" type="password" autocomplete="off"/></div></div>`)}
        <div class="plat ${c.webWatch.hours && c.hasApiKey ? 'ok' : ''}"><div><b>🛰️ Veille web par Radar</b> ${srcPill('webwatch')}
          <p class="sub2">Radar cherche sur le web (sites carrière, Welcome to the Jungle, Apec, HelloWork…) les offres publiées depuis son dernier passage. Il utilise ta clé API Claude : environ 5 à 15 centimes par passage.</p>
          <label>Fréquence</label><select id="s-ww">${[[0, 'Désactivée'], [1, 'Toutes les heures'], [3, 'Toutes les 3 h'], [6, 'Toutes les 6 h'], [12, 'Toutes les 12 h'], [24, 'Une fois par jour']].map(([v, l]) => `<option value="${v}" ${c.webWatch.hours === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
          ${c.hasApiKey ? '' : '<p class="sub2">➜ Ajoute d’abord ta clé API Claude (section 5).</p>'}</div></div>
        <div class="err" id="e-plat"></div>
        <h5>Alertes e-mail des sites (LinkedIn, Indeed…)</h5>
        <p class="sub2">Ces sites n’ouvrent pas leurs offres aux applis. La solution fiable : créer une alerte chez eux, avec ta recherche déjà remplie. Job Radar lit ces alertes dans ta boîte <b>dès qu’elles arrivent</b>, les trie selon tes critères et te notifie. Choisis « tous les jours » ou « en temps réel » quand le site le propose.</p>
        <div class="alinks">${(c.alertLinks || []).map((l) => `<a class="alink" href="${esc(l.url)}" target="_blank"><b>${esc(l.name)} ↗</b><span>${esc(l.how)}</span></a>`).join('')}</div>
        <p class="sub2">Les liens utilisent ton premier intitulé et ta première ville : enregistre tes critères d’abord.</p>
      </section>

      <section class="sset">
        <h4><span>5</span> Radar, ton recruteur IA <em>(facultatif)</em></h4>
        <p class="sub2">Radar répond à tes questions sur le marché de ton métier, critique ton CV et l’adapte à chaque offre. Il utilise l’API Claude : un compte sur platform.claude.com, payé à l’usage (quelques centimes par question, plus pour une adaptation de CV).</p>
        <label>Clé API Claude ${c.hasApiKey ? '<em>(déjà enregistrée, laisse vide pour la garder)</em>' : ''}</label>
        <input id="s-key" type="password" placeholder="sk-ant-…" autocomplete="off" />
        <p class="sub2">Crée-la sur <a href="https://platform.claude.com" target="_blank">platform.claude.com ↗</a> → API keys → Create key (et ajoute un peu de crédit dans Billing). ${c.agent ? '✅ Radar est activé.' : ''}</p>
        <div class="err" id="e-key"></div>
      </section>

      <section class="sset">
        <h4><span>6</span> Confort</h4>
        <label class="chk"><input type="checkbox" id="s-auto" ${c.autostart ? 'checked' : ''} ${c.translocated ? 'disabled' : ''}/> Lancer Job Radar à l’ouverture de ${isMac ? 'mon Mac' : 'mon ordi'} (recommandé pour les alertes en direct)</label>
        <label class="chk"><input type="checkbox" id="s-notif" ${c.desktopNotifications ? 'checked' : ''}/> Notifications ${isMac ? 'du Mac' : 'de l’ordi'} quand quelqu’un répond ou qu’une offre tombe</label>
      </section>

      <div class="drow sticky">
        <button class="btn primary big" id="s-save">${welcome ? '🚀 Enregistrer et lancer' : 'Enregistrer'}</button>
        <span class="sub2" id="s-msg"></span>
      </div>
      ${welcome || !c.packaged ? '' : `<section class="sset" id="sec-update"><h4><span>↻</span> Mises à jour</h4>
        ${up.available ? `<div class="upbox"><b>Nouvelle version ${esc(up.available.version)}</b><p>${esc(up.available.notes || '')}</p><button class="btn primary" id="s-upd">Installer et redémarrer</button></div>` : `<p class="sub2">${up.enabled ? 'Tu as la dernière version (' + esc(c.version) + '). Job Radar vérifie toutes les 3 h.' : 'Cette copie de Job Radar ne reçoit pas de mises à jour automatiques.'}</p>${up.enabled ? '<button class="btn ghost small" id="s-chk">Chercher maintenant</button>' : ''}`}
        ${up.error ? `<div class="err">${esc(up.error)}</div>` : ''}</section>`}
      ${welcome ? '' : `<p class="sub2 foot">Version ${esc(c.version)} · tes données : ${esc(c.dataDir)}</p>`}
    </div>`;
    const close = el.querySelector('[data-sclose]');
    if (close) close.onclick = () => el.classList.add('hidden');
    if (focus) { const f = $('#' + focus); if (f) setTimeout(() => { f.scrollIntoView({ block: 'center' }); f.focus(); }, 50); }

    // --- puces (intitulés, exclusions)
    const chips = (root, init) => {
      let vals = [...init];
      const draw = () => {
        const old = root.querySelector('input'); if (old) old.onblur = null;
        root.innerHTML = vals.map((v, i) => `<span class="chip">${esc(v)}<button data-i="${i}" title="Retirer">×</button></span>`).join('') + '<input placeholder="Ajouter…" />';
        root.querySelectorAll('button').forEach((b) => (b.onclick = () => { vals.splice(+b.dataset.i, 1); draw(); }));
        const inp = root.querySelector('input');
        const add = () => { inp.value.split(',').map((x) => x.trim()).filter(Boolean).forEach((x) => { if (!vals.includes(x)) vals.push(x); }); draw(); root.querySelector('input').focus(); };
        inp.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } else if (e.key === 'Backspace' && !inp.value && vals.length) { vals.pop(); draw(); root.querySelector('input').focus(); } };
        inp.onblur = () => { if (inp.value.trim()) add(); };
      };
      draw();
      return () => { const v = root.querySelector('input').value.trim(); if (v) v.split(',').map((x) => x.trim()).filter(Boolean).forEach((x) => { if (!vals.includes(x)) vals.push(x); }); return vals; };
    };
    const getTitles = chips($('#s-titles'), S0.titles || []);
    const getExcl = chips($('#s-excl'), S0.exclude || []);
    // --- villes + rayon
    let places = (S0.places || []).map((p) => ({ ...p }));
    const drawPlaces = () => {
      $('#s-places').innerHTML = places.map((p, i) => `<div class="place"><div><b>📍 ${esc(p.name)}</b>${p.postcode ? ` <span class="sub2">${esc(p.postcode)}</span>` : ''}</div>
        <input type="range" min="0" max="100" step="5" value="${p.radius}" data-r="${i}"/><span class="rv">${p.radius ? '+ ' + p.radius + ' km' : 'ville seule'}</span><button class="btn ghost small" data-x="${i}">×</button></div>`).join('') || '<p class="sub2">Aucune ville : toutes les localisations sont acceptées.</p>';
      $('#s-places').querySelectorAll('[data-r]').forEach((r) => (r.oninput = () => { places[+r.dataset.r].radius = +r.value; r.nextElementSibling.textContent = +r.value ? '+ ' + r.value + ' km' : 'ville seule'; }));
      $('#s-places').querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => { places.splice(+b.dataset.x, 1); drawPlaces(); }));
    };
    drawPlaces();
    let st = null;
    $('#s-city').oninput = () => {
      clearTimeout(st);
      const q = $('#s-city').value.trim();
      if (q.length < 2) return $('#s-sugg').classList.add('hidden');
      st = setTimeout(async () => {
        const list = await getJSON('/api/cities?q=' + encodeURIComponent(q)).catch(() => []);
        const sg = $('#s-sugg');
        sg.innerHTML = list.length ? list.map((x, i) => `<div data-i="${i}">${esc(x.name)} <span class="sub2">${esc(x.postcode)} · ${esc(x.dep)}</span></div>`).join('') : '<div class="sub2">Aucune commune trouvée (connexion internet ?)</div>';
        sg.classList.remove('hidden');
        sg.querySelectorAll('[data-i]').forEach((d) => (d.onmousedown = (e) => {
          e.preventDefault();
          const x = list[+d.dataset.i];
          if (!places.some((p) => p.code === x.code)) places.push({ name: x.name, code: x.code, postcode: x.postcode, lat: x.lat, lon: x.lon, radius: 20 });
          $('#s-city').value = ''; sg.classList.add('hidden'); drawPlaces();
        }));
      }, 250);
    };
    $('#s-city').onblur = () => setTimeout(() => $('#s-sugg').classList.add('hidden'), 150);
    const salTxt = () => { const v = +$('#s-sal').value; $('#s-salv').textContent = v ? v.toLocaleString('fr-FR') + ' €' : 'peu importe'; };
    $('#s-sal').oninput = salTxt; salTxt();
    // --- déconnexion d'une plateforme
    el.querySelectorAll('[data-disc]').forEach((b) => (b.onclick = async () => {
      const id = b.dataset.disc;
      const r = await getJSON('/api/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(id === 'adzuna' ? { adzuna: { disconnect: true } } : { franceTravail: { disconnect: true } }) });
      if (window.onSettings && r.config) window.onSettings(r.config);
      openSettings({ focus: 'sec-platforms' });
    }));
    if ($('#s-gout')) $('#s-gout').onclick = async () => { await getJSON('/api/google/disconnect', { method: 'POST' }); openSettings({ welcome }); };
    // --- mises à jour
    if ($('#s-upd')) $('#s-upd').onclick = () => window.installUpdate();
    if ($('#s-chk')) $('#s-chk').onclick = async () => { $('#s-chk').textContent = 'Recherche…'; await getJSON('/api/update/check', { method: 'POST' }).catch(() => {}); openSettings({ focus: 'sec-update' }); };

    $('#s-save').onclick = async () => {
      const btn = $('#s-save');
      $('#e-gmail').textContent = ''; $('#e-key').textContent = ''; $('#e-plat').textContent = '';
      const body = {
        firstName: $('#s-first').value,
        gmailUser: $('#s-mail').value.trim(),
        gmailAppPassword: $('#s-pass').value,
        since: $('#s-since').value,
        relanceAfterDays: Number($('#s-relance').value),
        search: {
          titles: getTitles(), exclude: getExcl(), places, remote: $('#s-remote').checked, salaryMin: +$('#s-sal').value,
          contracts: [...el.querySelectorAll('.ctr input:checked')].map((i) => i.value), notifyOnlyMatches: $('#s-only').checked
        },
        webWatch: { hours: +$('#s-ww').value },
        franceTravail: { clientId: $('#s-ftid') ? $('#s-ftid').value.trim() : '', clientSecret: $('#s-ftsec') ? $('#s-ftsec').value.trim() : '' },
        adzuna: { appId: $('#s-azid') ? $('#s-azid').value.trim() : '', appKey: $('#s-azkey') ? $('#s-azkey').value.trim() : '' },
        anthropicApiKey: $('#s-key').value.trim(),
        autostart: $('#s-auto').checked,
        desktopNotifications: $('#s-notif').checked
      };
      if (c.gmailAuth === 'google' && !body.gmailAppPassword) { delete body.gmailUser; delete body.gmailAppPassword; }
      else if (!body.gmailUser) { $('#e-gmail').textContent = c.googleAvailable ? 'Connecte-toi avec Google (ou entre ton adresse Gmail et un mot de passe d’application).' : 'Entre ton adresse Gmail.'; $('#e-gmail').scrollIntoView({ block: 'center' }); return; }
      btn.disabled = true;
      $('#s-msg').textContent = body.gmailAppPassword || body.gmailUser !== c.gmailUser ? '🔌 Test de la connexion Gmail…' : 'Enregistrement…';
      if (body.anthropicApiKey) $('#s-msg').textContent += ' (et activation de Radar)';
      try {
        const r = await getJSON('/api/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (!r.ok) {
          const tgt = r.field === 'ft' || r.field === 'adzuna' ? '#e-plat' : '#e-gmail';
          $(tgt).textContent = '❌ ' + r.error; $(tgt).scrollIntoView({ block: 'center' }); $('#s-msg').textContent = ''; return;
        }
        if (r.warnings && r.warnings.length) {
          $('#s-msg').textContent = '';
          $('#e-key').innerHTML = r.warnings.map((w) => '⚠️ ' + esc(w)).join('<br>');
          if (window.onSettings) window.onSettings(r.config);
          return;
        }
        el.classList.add('hidden');
        if (window.onSettings) window.onSettings(r.config);
      } catch (e) {
        $('#s-msg').textContent = '❌ ' + e.message;
      } finally { btn.disabled = false; }
    };
  }

  window.openSettings = openSettings;

  // Mise à jour : installe, puis attend que la nouvelle version réponde et recharge la page
  window.installUpdate = async () => {
    const ov = document.createElement('div');
    ov.className = 'bye'; ov.innerHTML = '↻ Installation de la mise à jour…<br><span>Job Radar redémarre, la page se recharge toute seule.</span>';
    document.body.appendChild(ov);
    const before = (await getJSON('/api/version').catch(() => ({}))).version;
    const r = await fetch('/api/update/install', { method: 'POST', headers: { 'x-job-radar': 'update' } }).then((x) => x.json()).catch(() => ({ ok: true }));
    if (r && r.ok === false) { ov.innerHTML = '❌ ' + esc(r.error || 'échec') + '<br><span><a href="/">Revenir</a></span>'; return; }
    for (let i = 0; i < 90; i++) {
      await new Promise((ok) => setTimeout(ok, 2000));
      const v = await getJSON('/api/version').catch(() => null);
      if (v && v.version && v.version !== before) return location.reload();
    }
    ov.innerHTML = 'La mise à jour prend plus de temps que prévu.<br><span>Rouvre l’appli Job Radar.</span>';
  };

  // Retour de la connexion Google, ou premier lancement : écran de bienvenue
  const qs = new URLSearchParams(location.search);
  const g = qs.get('google');
  if (g || location.hash === '#settings') history.replaceState(null, '', '/');
  getJSON('/api/settings').then((c) => {
    if (g || location.hash === '#settings' || !c.configured) {
      openSettings({ welcome: !c.firstRunDone && !(c.search && c.search.titles && c.search.titles.length), focus: g ? 'e-gmail' : null }).then(() => {
        const e = $('#e-gmail');
        if (g === 'ok') { e.className = 'okmsg'; e.textContent = '✅ Gmail connecté : l’analyse de tes mails démarre. Règle ta recherche ci-dessous puis enregistre.'; }
        else if (g) e.textContent = '❌ ' + g;
      });
    }
  }).catch(() => {});

  // Quitter (le serveur s'arrête ; il revient au prochain démarrage ou en rouvrant l'appli)
  window.quitApp = async () => {
    if (!confirm('Quitter Job Radar ? Tu ne recevras plus d’alertes jusqu’à ce que tu le relances.')) return;
    await fetch('/api/quit', { method: 'POST', headers: { 'x-job-radar': 'quit' } }).catch(() => {});
    document.body.innerHTML = '<div class="bye">📡 Job Radar est arrêté.<br><span>Rouvre l’appli Job Radar pour le relancer. Tu peux fermer cet onglet.</span></div>';
  };
})();
