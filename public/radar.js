// Radar : agent recruteur (chat) + mutateur de CV
(function () {
  const R = { transcript: [], busy: false, drafts: new Map(), configured: true, mut: null };

  // ---------- mini markdown ----------
  function md(src) {
    let h = esc(src || '');
    h = h.replace(/```([\s\S]*?)```/g, (_, c) => `<pre>${c.trim()}</pre>`);
    h = h.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    h = h.replace(/^#{1,4} (.+)$/gm, '<b class="h">$1</b>');
    h = h.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>');
    h = h.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank">$1</a>');
    h = h.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank">$2</a>');
    h = h.replace(/^(?:[-*•] )(.+)$/gm, '<li>$1</li>').replace(/^\d+[.)] (.+)$/gm, '<li class="ol">$1</li>');
    h = h.replace(/(<li[^>]*>.*<\/li>\n?)+/g, (m) => `<ul>${m.replace(/\n/g, '')}</ul>`);
    h = h.replace(/^\|(.+)\|$/gm, (row) => '<div class="trow">' + row.slice(1, -1).split('|').map((c) => `<span>${c.trim()}</span>`).join('') + '</div>');
    h = h.replace(/<div class="trow">(<span>[-: ]+<\/span>)+<\/div>\n?/g, '');
    return h.replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');
  }

  // ---------- chat ----------
  const log = () => $('#chatlog');
  function renderChat() {
    const el = log();
    if (!R.configured) {
      el.innerHTML = `<div class="empty">🤖 Radar n’est pas encore activé.<br><br>Il te faut une clé API Claude (payée à l’usage, quelques centimes par question).<br><br><button class="btn primary" id="radarSetup">Activer Radar</button></div>`;
      $('#radarSetup').onclick = () => window.openSettings({ focus: 's-key' });
      return;
    }
    if (!R.transcript.length && !R.drafts.size) {
      el.innerHTML = `<div class="empty">Salut${S.config && S.config.firstName ? ' ' + esc(S.config.firstName) : ''} 👋 Je suis Radar, ton recruteur perso.<br>Je connais ton CV, tes candidatures et les offres reçues, et je peux chercher les tendances du marché sur le web.<br><br>Pose-moi une question ou clique une suggestion ⬇️</div>`;
      return;
    }
    el.innerHTML = R.transcript.map(entryHtml).join('') + [...R.drafts.values()].map((t) => `<div class="msg bot draft">${md(t)}<span class="cursor">▍</span></div>`).join('') + (R.busy && !R.drafts.size ? '<div class="msg typing"><i></i><i></i><i></i></div>' : '');
    el.scrollTop = el.scrollHeight;
  }
  function entryHtml(e) {
    if (e.role === 'user') return `<div class="msg me">${esc(e.text)}</div>`;
    if (e.role === 'assistant') return `<div class="msg bot">${md(e.text)}</div>`;
    if (e.role === 'tool') return `<div class="msg tool">${esc(e.text)}</div>`;
    if (e.role === 'error') return `<div class="msg err">⚠️ ${esc(e.text)}</div>`;
    if (e.role === 'ask') return `<div class="msg ask">Radar veut : ${esc(e.text)}${e.answered ? ` — <i>${e.answered}</i>` : `<div class="acts"><button data-ask="${e.askId}" data-allow="1">Autoriser</button><button data-ask="${e.askId}" data-allow="0">Refuser</button></div>`}</div>`;
    return '';
  }

  async function loadAgent() {
    const s = await api('/api/agent');
    R.configured = s.configured; R.transcript = s.transcript; R.busy = s.busy;
    renderChat();
  }

  async function sendChat(text) {
    if (!text.trim() || !R.configured) return;
    $('#chatInput').value = '';
    R.busy = true; renderChat();
    const r = await api('/api/agent/message', 'POST', { text });
    if (r.error) { R.busy = false; R.transcript.push({ role: 'error', text: r.error }); renderChat(); }
  }
  window.askRadar = (text) => { window.setTab && window.setTab('live'); setTimeout(() => document.getElementById('radar').scrollIntoView({ behavior: 'smooth', inline: 'end' }), 50); sendChat(text); };

  $('#chatForm').onsubmit = (e) => { e.preventDefault(); sendChat($('#chatInput').value); };
  $('#chatInput').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(e.target.value); } };
  $('#chips').onclick = (e) => { const b = e.target.closest('button'); if (b) sendChat(b.textContent.replace(/^\S+\s/, '')); };
  $('#radarReset').onclick = async () => { if (confirm('Commencer une nouvelle conversation avec Radar ?')) { await api('/api/agent/reset', 'POST'); R.transcript = []; R.drafts.clear(); renderChat(); } };
  log().onclick = async (e) => {
    const b = e.target.closest('[data-ask]'); if (!b) return;
    const allow = b.dataset.allow === '1';
    const entry = R.transcript.find((t) => t.askId === b.dataset.ask); if (entry) entry.answered = allow ? 'autorisé' : 'refusé';
    renderChat();
    await api('/api/agent/confirm', 'POST', { id: b.dataset.ask, allow });
  };

  window.onES = (es) => {
    es.addEventListener('agent', (ev) => {
      const d = JSON.parse(ev.data);
      if (d.kind === 'entry') {
        if (d.entry.role === 'user' && R.transcript.length && R.transcript[R.transcript.length - 1].role === 'user' && R.transcript[R.transcript.length - 1].text === d.entry.text && !R.transcript[R.transcript.length - 1].ts) R.transcript.pop();
        if (d.entry.eventId) R.drafts.delete(d.entry.eventId);
        R.transcript.push(d.entry);
        if (d.entry.role === 'assistant' && (document.hidden || S.tab !== 'live')) { beep(); }
      } else if (d.kind === 'delta') {
        R.drafts.set(d.id, (R.drafts.get(d.id) || '') + d.text);
      } else if (d.kind === 'busy') {
        R.busy = d.busy; if (!d.busy) R.drafts.clear();
      } else if (d.kind === 'reset') {
        R.transcript = []; R.drafts.clear();
      } else if (d.kind === 'open_mutator') {
        openMutator(d.payload);
      }
      renderChat();
    });
    es.addEventListener('open', loadAgent);
  };
  if (window.ES) window.onES(window.ES);

  // ---------- Mutateur de CV ----------
  const M = () => $('#mutator');
  function openMutator(p = {}) {
    R.mut = { input: { title: p.title || '', company: p.company || '', url: p.url || '', offerText: p.offerText || '', offerId: p.offerId || null, note: p.note || '' }, result: null, choice: {} };
    renderMutator();
  }
  window.openMutator = openMutator;

  function renderMutator(loading, error) {
    const m = R.mut; const i = m.input; const r = m.result;
    M().classList.remove('hidden');
    M().innerHTML = `<div class="mbox">
      <button class="close" data-mclose>✕</button>
      <h3>✂️ Mutateur de CV <span class="sub2">adapte ton CV à une offre, sans rien inventer</span></h3>
      ${i.note ? `<div class="note">🤖 ${esc(i.note)}</div>` : ''}
      <div class="mgrid">
        <div class="mleft">
          <label>Poste</label><input id="mu-title" value="${esc(i.title)}"/>
          <label>Entreprise</label><input id="mu-company" value="${esc(i.company)}"/>
          <label>Lien de l’offre</label><input id="mu-url" value="${esc(i.url)}" placeholder="https://…"/>
          <label>Texte de l’annonce <span class="sub2">(colle-le si le lien ne marche pas — conseillé pour Indeed / LinkedIn)</span></label>
          <textarea id="mu-text" rows="9" placeholder="Colle ici la description du poste…">${esc(i.offerText)}</textarea>
          <button class="btn primary big" id="mu-go" ${loading ? 'disabled' : ''}>${loading ? '⏳ Radar analyse l’offre… (30-60 s)' : '✨ Adapter mon CV'}</button>
          ${error ? `<div class="msg err">⚠️ ${esc(error)}</div>` : ''}
          ${r ? analysisHtml(r) : ''}
        </div>
        <div class="mright">${r ? cvCompareHtml(r) : `<div class="empty">Le CV adapté apparaîtra ici, section par section, à comparer avec l’original.<br><br>Tu choisis ce que tu gardes, tu peux retoucher le texte, puis tu exportes en PDF.</div>`}</div>
      </div></div>`;
    bindMutator();
  }

  function analysisHtml(r) {
    const list = (t, arr, cls = '') => (arr && arr.length ? `<div class="blk ${cls}"><b>${t}</b><ul>${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '');
    return `<div class="score"><div><span>${r.matchScore}</span>avant</div><div class="arrow">→</div><div class="after"><span>${r.matchScoreAfter}</span>après</div><p>${esc(r.verdict)}</p></div>
      ${list('✅ Tes points forts pour ce poste', r.strengths, 'ok')}
      ${list('⚠️ Ce qui manque', r.gaps, 'warn')}
      ${list('❓ Questions pour toi (si oui, ajoute-le à ton CV maître)', r.questionsForCandidate, 'q')}
      ${r.keywordsToAdd && r.keywordsToAdd.length ? `<div class="blk"><b>🔑 Mots-clés de l’offre repris</b><div class="kw">${r.keywordsToAdd.map((k) => `<span class="pill">${esc(k)}</span>`).join('')}</div></div>` : ''}
      ${list('💡 Conseils du recruteur', r.advice)}
      <div class="blk"><b>✉️ Message d’approche</b><div class="pitch" id="mu-pitch">${esc(r.pitch)}</div><button class="btn" id="mu-copy">Copier</button></div>
      <details class="blk"><summary>📝 Détail des modifications (${r.changes.length})</summary>${r.changes.map((c) => `<div class="chg"><div class="sec">${esc(c.section)}</div><div class="bef">${esc(c.before)}</div><div class="aft">${esc(c.after)}</div><div class="why">${esc(c.why)}</div></div>`).join('')}</details>`;
  }

  // sections comparables : headline, summary, skills, chaque expérience
  function sections(r) {
    const o = r.original; const t = r.tailoredCv;
    const s = [
      { key: 'headline', label: 'Titre', orig: o.headline, tail: t.headline },
      { key: 'summary', label: 'Accroche', orig: o.summary || '(aucune)', tail: t.summary },
      { key: 'skills', label: 'Compétences', orig: o.skills.join('\n'), tail: t.skills.join('\n') }
    ];
    o.experiences.forEach((e, idx) => {
      const te = t.experiences[idx] || e;
      s.push({ key: 'exp' + idx, label: `${e.title} — ${e.company}`, orig: e.bullets.join('\n'), tail: te.bullets.join('\n') });
    });
    return s;
  }

  function cvCompareHtml(r) {
    const ch = R.mut.choice;
    return `<div class="cmphead"><b>Ton CV adapté</b><span class="sub2">Clique « Original » pour garder ta version. Le texte adapté est modifiable.</span></div>
      ${sections(r).map((s) => {
        const pick = ch[s.key] || 'tail';
        return `<div class="cmp" data-key="${s.key}"><div class="cmpt"><b>${esc(s.label)}</b><span class="seg"><button data-pick="orig" class="${pick === 'orig' ? 'on' : ''}">Original</button><button data-pick="tail" class="${pick === 'tail' ? 'on' : ''}">Adapté</button></span></div>
          <div class="two"><div class="orig">${esc(s.orig).replace(/\n/g, '<br>')}</div><div class="tail ${pick === 'orig' ? 'dim' : ''}" contenteditable="true" data-edit="${s.key}">${esc(R.mut.edits && R.mut.edits[s.key] != null ? R.mut.edits[s.key] : s.tail).replace(/\n/g, '<br>')}</div></div></div>`;
      }).join('')}
      <div class="drow"><button class="btn primary" id="mu-print">🖨️ Aperçu / PDF</button><button class="btn" id="mu-save">💾 Enregistrer cette variante</button></div>`;
  }

  function finalCv() {
    const r = R.mut.result; const o = r.original; const ch = R.mut.choice; const ed = R.mut.edits || {};
    const val = (s) => (ch[s.key] === 'orig' ? s.orig : ed[s.key] != null ? ed[s.key] : s.tail);
    const secs = Object.fromEntries(sections(r).map((s) => [s.key, val(s)]));
    const lines = (t) => t.split('\n').map((x) => x.trim()).filter(Boolean);
    return {
      ...o,
      headline: secs.headline,
      summary: secs.summary === '(aucune)' ? '' : secs.summary,
      skills: lines(secs.skills),
      experiences: o.experiences.map((e, i) => ({ ...e, bullets: lines(secs['exp' + i]) }))
    };
  }

  function bindMutator() {
    const box = M();
    box.querySelector('[data-mclose]').onclick = () => box.classList.add('hidden');
    const read = () => Object.assign(R.mut.input, { title: $('#mu-title').value, company: $('#mu-company').value, url: $('#mu-url').value, offerText: $('#mu-text').value });
    $('#mu-go').onclick = async () => {
      read();
      renderMutator(true);
      const r = await fetch('/api/cv/tailor', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(R.mut.input) }).then((x) => x.json());
      if (r.error) return renderMutator(false, r.error);
      R.mut.result = r; R.mut.choice = {}; R.mut.edits = {};
      renderMutator(false);
    };
    box.querySelectorAll('[data-pick]').forEach((b) => (b.onclick = () => { R.mut.choice[b.closest('.cmp').dataset.key] = b.dataset.pick; renderMutator(); }));
    box.querySelectorAll('[data-edit]').forEach((el) => (el.oninput = () => { R.mut.edits[el.dataset.edit] = el.innerText; R.mut.choice[el.dataset.edit] = 'tail'; }));
    const cp = $('#mu-copy'); if (cp) cp.onclick = () => navigator.clipboard.writeText(R.mut.result.pitch).then(() => (cp.textContent = 'Copié ✓'));
    const pr = $('#mu-print'); if (pr) pr.onclick = () => { localStorage.setItem('jr-cv-print', JSON.stringify(finalCv())); window.open('/cv.html', '_blank'); };
    const sv = $('#mu-save'); if (sv) sv.onclick = async () => {
      const i = R.mut.input;
      const r = await api('/api/cv/variants', 'POST', { name: `${i.company || ''}-${i.title || ''}`, data: { offer: i, cv: finalCv(), analysis: { ...R.mut.result, original: undefined } } });
      sv.textContent = '✓ Enregistrée (' + r.file + ')';
    };
  }

  // ---------- CV maître ----------
  const fileB64 = (file) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = reject;
    r.readAsDataURL(file);
  });

  async function importBlock() {
    return `<div class="importbox">
      <div><b>📥 Importer mon CV (PDF)</b><div class="sub2">Radar le lit et le range dans le bon format (30 s environ). Il recopie, il n’invente rien. Nécessite Radar activé.</div></div>
      <label class="btn primary filebtn">Choisir le PDF<input type="file" id="cv-pdf" accept="application/pdf" hidden></label>
    </div>
    <div class="importbox">
      <div><b>🖼️ Photo du CV</b> <span class="sub2">(facultatif, JPG ou PNG)</span></div>
      <img id="cv-ph" src="/cv/photo.jpg?${Date.now()}" onerror="this.style.display='none'" />
      <label class="btn filebtn">Choisir une photo<input type="file" id="cv-photo" accept="image/jpeg,image/png" hidden></label>
    </div>
    <div id="cv-imsg" class="sub2"></div>`;
  }

  function bindImport(reopen) {
    const msg = (t) => { $('#cv-imsg').textContent = t; };
    $('#cv-pdf').onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      if (f.size > 10e6) return msg('⚠️ PDF trop lourd (10 Mo max).');
      msg('⏳ Lecture de ton CV par Radar… (30 s environ)');
      try {
        const r = await fetch('/api/cv/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pdf: await fileB64(f) }) });
        const d = await r.json();
        if (!r.ok) { msg('❌ ' + (d.error || 'échec')); if (/Réglages/.test(d.error || '')) setTimeout(() => window.openSettings({ focus: 's-key' }), 1200); return; }
        msg('✅ CV importé'); reopen();
      } catch (err) { msg('❌ ' + err.message); }
    };
    $('#cv-photo').onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      if (f.size > 5e6) return msg('⚠️ Photo trop lourde (5 Mo max).');
      const r = await fetch('/api/cv/photo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: await fileB64(f), mime: f.type }) });
      if (r.ok) { msg('✅ Photo enregistrée'); const im = $('#cv-ph'); im.style.display = ''; im.src = '/cv/photo.jpg?' + Date.now(); } else msg('❌ ' + ((await r.json()).error || 'échec'));
    };
  }

  async function openMasterCv() {
    const cv = await api('/api/cv');
    const variants = await api('/api/cv/variants');
    M().classList.remove('hidden');
    const box = M();
    if (!cv) {
      box.innerHTML = `<div class="mbox narrow"><button class="close" data-mclose>✕</button>
        <h3>📄 Mon CV <span class="sub2">la base que le mutateur adapte à chaque offre</span></h3>
        <p>Commence par importer ton CV actuel en PDF.</p>
        ${await importBlock()}
      </div>`;
      box.querySelector('[data-mclose]').onclick = () => box.classList.add('hidden');
      return bindImport(openMasterCv);
    }
    box.innerHTML = `<div class="mbox narrow"><button class="close" data-mclose>✕</button>
      <h3>📄 Mon CV maître <span class="sub2">la base que le mutateur adapte</span></h3>
      <div class="drow" style="margin-top:0"><button class="btn primary" id="cv-new">✂️ Adapter à une offre</button><button class="btn" id="cv-print">🖨️ Aperçu / PDF</button><button class="btn" id="cv-ask">🤖 Faire critiquer par Radar</button></div>
      <label>Contenu (JSON) — ajoute ici ce que le mutateur t’a demandé (projets, chiffres, outils…), il ne l’inventera jamais à ta place</label>
      <textarea id="cv-json" rows="22" spellcheck="false">${esc(JSON.stringify(cv, null, 2))}</textarea>
      <div class="drow"><button class="btn primary" id="cv-save">Enregistrer</button><span id="cv-msg" class="sub2"></span></div>
      ${variants.length ? `<label>Variantes enregistrées</label><div class="vlist">${variants.map((v) => `<button class="btn" data-variant="${esc(v)}">🖨️ ${esc(v.replace(/\.json$/, ''))}</button>`).join('')}</div>` : ''}
      <details class="help"><summary>Remplacer par un autre PDF / changer la photo</summary>${await importBlock()}</details>
    </div>`;
    bindImport(openMasterCv);
    box.querySelector('[data-mclose]').onclick = () => box.classList.add('hidden');
    $('#cv-new').onclick = () => openMutator({});
    $('#cv-ask').onclick = () => { box.classList.add('hidden'); window.askRadar('Critique mon CV comme un chasseur de têtes : ce qui marche, ce qui bloque, et les 5 changements prioritaires pour le type de poste que je vise.'); };
    $('#cv-print').onclick = () => { try { localStorage.setItem('jr-cv-print', JSON.stringify(JSON.parse($('#cv-json').value))); window.open('/cv.html', '_blank'); } catch { $('#cv-msg').textContent = 'JSON invalide'; } };
    $('#cv-save').onclick = async () => {
      try { const data = JSON.parse($('#cv-json').value); await api('/api/cv', 'PUT', data); $('#cv-msg').textContent = '✓ Enregistré'; } catch (e) { $('#cv-msg').textContent = '⚠️ JSON invalide : ' + e.message; }
    };
    box.querySelectorAll('[data-variant]').forEach((b) => (b.onclick = async () => { const v = await api('/api/cv/variants/' + encodeURIComponent(b.dataset.variant)); localStorage.setItem('jr-cv-print', JSON.stringify(v.cv)); window.open('/cv.html', '_blank'); }));
  }
  $('#btnCv').onclick = openMasterCv;
  window.openMasterCv = openMasterCv;
  window.onRadarSettings = (c) => { if (c.agent !== R.configured) loadAgent(); else renderChat(); };

  loadAgent();
})();
