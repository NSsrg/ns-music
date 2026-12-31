'use strict';
const $ = s => document.querySelector(s);
const view = $('#view'), mini = $('#mini'), sheet = $('#sheet'), audio = $('#audio');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- Icônes ---------- */
const P = {
  home: '<path d="M3 11 12 3l9 8v10h-6v-6H9v6H3z"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  lib: '<path d="M4 4v16M9 4v16M14 4l6 16"/>', album: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/>',
  up: '<path d="M7 11v10H3V11zM7 11l4-8c2 0 3 1 3 3v3h5c2 0 2 2 2 3l-2 7c0 1-1 2-2 2H7"/>',
  down: '<path d="M7 13V3H3v10zM7 13l4 8c2 0 3-1 3-3v-3h5c2 0 2-2 2-3l-2-7c0-1-1-2-2-2H7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', back: '<path d="m15 5-7 7 7 7"/>', chev: '<path d="m5 9 7 7 7-7"/>',
  play: '<path d="M7 4v16l13-8z"/>', pause: '<path d="M7 5h3v14H7zM14 5h3v14h-3z"/>',
  next: '<path d="M5 5v14l10-7zM19 5v14"/>', prev: '<path d="M19 5v14L9 12zM5 5v14"/>',
  gear: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'
};
const ic = (n, fill) => `<svg class="i${fill ? ' f' : ''}" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;

/* ---------- Données enregistrées sur l'iPhone ---------- */
const KEY = 'ns-music';
const blank = () => ({ tracks: {}, likes: [], dislikes: [], recent: [], albums: [], searches: [], yt: {}, ytKey: '' });
const clean = d => {           // vérifie aussi les sauvegardes importées
  const b = blank(), o = d && typeof d === 'object' ? d : {};
  for (const k in b) if (typeof o[k] === typeof b[k] && Array.isArray(o[k]) === Array.isArray(b[k]) && o[k] !== null) b[k] = o[k];
  const known = id => Object.hasOwn(b.tracks, id);
  for (const k of ['likes', 'dislikes', 'recent']) b[k] = b[k].filter(known);
  b.albums = b.albums.filter(a => a && a.id && Array.isArray(a.ids)).map(a => ({ id: String(a.id), name: String(a.name), ids: a.ids.filter(known) }));
  return b;
};
let db;
try { db = clean(JSON.parse(localStorage.getItem(KEY))); } catch { db = blank(); }
function save() {
  const used = new Set([...db.likes, ...db.dislikes, ...db.recent, ...db.albums.flatMap(a => a.ids)]);
  for (const id in db.tracks) if (!used.has(id)) delete db.tracks[id];
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { toast('Enregistrement impossible : mémoire pleine'); }
}
const seen = new Map();        // tous les titres affichés pendant la session
const learn = () => { for (const id in db.tracks) if (!seen.has(id)) seen.set(id, db.tracks[id]); };
learn();                       // un titre retiré reste lisible jusqu'à la fermeture
const T = id => seen.get(id) || db.tracks[id];
const keep = id => { db.tracks[id] = { ...T(id) }; };

/* ---------- Catalogues : Deezer, puis Apple en secours ---------- */
let jn = 0;
function jsonp(url) {          // ces catalogues n'autorisent pas tous fetch() depuis une page web
  return new Promise((ok, ko) => {
    const cb = 'nscb' + (++jn), s = document.createElement('script');
    const end = (f, v) => { clearTimeout(t); s.remove(); window[cb] = () => {}; setTimeout(() => delete window[cb], 30000); f(v); };
    const t = setTimeout(() => end(ko, new Error('délai dépassé')), 9000);
    window[cb] = d => d && d.error ? end(ko, new Error(d.error.message || 'erreur')) : end(ok, d);
    s.onerror = () => end(ko, new Error('réseau'));
    s.src = url + (url.includes('?') ? '&' : '?') + 'callback=' + cb;
    document.head.append(s);
  });
}
const dz = path => jsonp('https://api.deezer.com/' + path + (path.includes('?') ? '&' : '?') + 'output=jsonp');
const dzTrack = (t, al) => ({
  id: 'd' + t.id, title: t.title, artist: t.artist?.name || '', album: (t.album || al)?.title || '',
  cover: (t.album || al)?.cover_medium || '', big: (t.album || al)?.cover_xl || '', preview: t.preview || '', at: Date.now()
});
const itTrack = t => ({
  id: 'i' + t.trackId, title: t.trackName, artist: t.artistName, album: t.collectionName || '',
  cover: (t.artworkUrl100 || '').replace('100x100', '250x250'), big: (t.artworkUrl100 || '').replace('100x100', '800x800'), preview: t.previewUrl || '', at: Date.now()
});
const reg = list => { list.forEach(t => seen.set(t.id, t)); return list.map(t => t.id); };

async function findTracks(q, from) {
  try {
    const r = await dz(`search?q=${encodeURIComponent(q)}&limit=30&index=${from}`);
    if (r.data.length || from) return { ids: reg(r.data.map(t => dzTrack(t))), more: !!r.next };
  } catch (e) { if (from) throw e; }
  const r = await jsonp(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&country=FR&limit=50`);
  return { ids: reg(r.results.filter(t => t.trackId).map(itTrack)), more: false };
}

/* ---------- Lecture ---------- */
const SILENCE = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';
let queue = [], cur = null, ticket = 0, unlocked = false;
async function play(id, list) {
  if (list) queue = [...list];
  const mine = ++ticket;
  cur = id;
  let t = T(id);
  if (!t) return;
  audio.pause();
  if (!unlocked) {             // iOS n'accepte le son que s'il démarre pendant l'appui du doigt
    unlocked = true; audio.src = SILENCE; audio.play().catch(() => { unlocked = false; });
  }
  db.recent = [id, ...db.recent.filter(x => x !== id)].slice(0, 50); keep(id); save();
  player();
  // Les liens d'extraits Deezer expirent : on en redemande un frais.
  if (id[0] === 'd' && (!t.preview || Date.now() - t.at > 9e5)) {
    try { const f = dzTrack(await dz('track/' + id.slice(1))); t = { ...t, preview: f.preview, at: f.at }; seen.set(id, t); }
    catch { if (mine === ticket) toast('Extrait injoignable, vérifie ta connexion'); return; }
    if (mine !== ticket) return;
  }
  if (!t.preview) { audio.removeAttribute('src'); player(); return toast("Pas d'extrait : essaie « Titre complet »"); }
  audio.src = t.preview;
  audio.play().catch(e => { if (mine === ticket && e.name !== 'AbortError') toast(e.name === 'NotAllowedError' ? 'Appuie sur lecture' : 'Lecture impossible'); });
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.album, artwork: t.big ? [{ src: t.big }] : [] });
}
const toggle = () => { if (!cur) return; if (!audio.getAttribute('src') || audio.src === SILENCE) play(cur); else if (audio.paused) audio.play().catch(() => play(cur)); else audio.pause(); };
function step(n) {
  let i = queue.indexOf(cur) + n;
  while (n > 0 && queue[i] && db.dislikes.includes(queue[i])) i += n;
  if (queue[i]) play(queue[i]);
}
const real = () => audio.getAttribute('src') !== SILENCE;
audio.addEventListener('ended', () => { if (real()) step(1); });
for (const e of ['play', 'pause']) audio.addEventListener(e, () => player());
audio.addEventListener('timeupdate', () => {
  const w = real() && audio.duration ? audio.currentTime / audio.duration * 100 + '%' : '0';
  document.querySelectorAll('.bar i').forEach(b => { b.style.width = w; });
});
if ('mediaSession' in navigator) for (const [a, f] of [['play', toggle], ['pause', toggle], ['nexttrack', () => step(1)], ['previoustrack', () => step(-1)]])
  try { navigator.mediaSession.setActionHandler(a, f); } catch {}

/* ---------- Morceaux d'interface ---------- */
const img = (src, c = 'cover') => src ? `<img class="${c}" src="${esc(src)}" alt="" loading="lazy">` : `<span class="${c}">${ic('album')}</span>`;
const b = (act, id, icon, label, cls = '', fill) => `<button class="ic ${cls}" data-act="${act}" data-id="${esc(id)}" aria-label="${label}">${ic(icon, fill)}</button>`;
const likeB = id => b('like', id, 'up', "J'aime", db.likes.includes(id) ? 'on' : '');
const hateB = id => b('hate', id, 'down', "Je n'aime pas", db.dislikes.includes(id) ? 'no' : '');
function rows(ids, inAlbum) {
  return `<div class="list" data-list="${esc(ids.join(' '))}">` + ids.map(id => {
    const t = T(id);
    return `<div class="row${id === cur ? ' playing' : ''}" data-row="${esc(id)}"><button class="main" data-act="play" data-id="${esc(id)}">${img(t.cover)}<span class="txt"><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></span></button>${likeB(id)}${hateB(id)}${inAlbum ? b('drop', id, 'x', "Retirer de l'album") : b('add', id, 'plus', 'Ajouter à un album')}</div>`;
  }).join('') + '</div>';
}
const art = a => {
  const c = [...new Set(a.ids.map(id => T(id)?.cover).filter(Boolean))];
  return c.length >= 4 ? `<span class="art four">${c.slice(0, 4).map(s => img(s, '')).join('')}</span>` : `<span class="art">${c[0] ? img(c[0], '') : ic('album')}</span>`;
};
const count = n => n + (n > 1 ? ' titres' : ' titre');
const cards = () => db.albums.map(a => `<button class="card" data-act="album" data-id="${esc(a.id)}">${art(a)}<span class="txt"><b>${esc(a.name)}</b><span>${count(a.ids.length)}</span></span></button>`).join('');
let tt;
function toast(m) { const e = $('#toast'); e.textContent = m; e.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => e.classList.remove('show'), 2400); }

/* ---------- Pages ---------- */
let tab = 'home', page = null, libTab = 'likes', chart = null, chartErr = false;
const S = { q: '', kind: 'track', html: '', ids: [], items: [], more: false, state: '', n: 0 };
const TABS = [['home', 'home', 'Accueil'], ['search', 'search', 'Recherche'], ['lib', 'lib', 'Bibliothèque'], ['albums', 'album', 'Albums']];

function draw(top) {
  $('#tabs').innerHTML = TABS.map(([k, i, l]) => `<button data-act="tab" data-id="${k}" class="${k === tab ? 'on' : ''}"${k === tab ? ' aria-current="page"' : ''}>${ic(i)}${l}</button>`).join('');
  view.innerHTML = page ? drawPage() : { home, search, lib, albums }[tab]();
  if (!page && tab === 'search') results();
  if (top) scrollTo(0, 0);
}
function home() {
  const recent = db.recent.filter(id => !db.dislikes.includes(id)).slice(0, 5);
  const hits = (chart || []).filter(id => !db.dislikes.includes(id));
  return `<div class="brand"><img src="icon.svg" alt="NS">${b('settings', '', 'gear', 'Réglages')}</div>
  <button class="search" data-act="tab" data-id="search">${ic('search')}Titre, artiste, album…</button>
  ${recent.length ? `<h2>Écoutés récemment</h2>${rows(recent)}` : ''}
  ${db.albums.length ? `<h2>Tes albums</h2><div class="grid">${cards()}</div>` : ''}
  <h2>Le top du moment</h2>${chart ? rows(hits) : chartErr ? '<p class="dim">Classement injoignable pour le moment.</p><button class="btn alt" data-act="chart">Réessayer</button>' : '<p class="dim">Chargement…</p>'}`;
}
async function loadChart() {
  chartErr = false;
  try { chart = reg((await dz('chart/0/tracks?limit=30')).data.map(t => dzTrack(t))); } catch { chartErr = true; }
  if (tab === 'home' && !page) draw();
}
function search() {
  return `<h1>Recherche</h1><form class="search" id="form">${ic('search')}<input id="q" type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" placeholder="Titre, artiste, album…" aria-label="Rechercher" value="${esc(S.q)}"></form>
  <div class="chips">${[['track', 'Titres'], ['artist', 'Artistes'], ['album', 'Albums']].map(([k, l]) => `<button data-act="kind" data-id="${k}" class="${k === S.kind ? 'on' : ''}">${l}</button>`).join('')}</div><div id="res"></div>`;
}
function results() {
  const r = $('#res'); if (!r) return;
  if (!S.q) r.innerHTML = db.searches.length ? '<h2>Dernières recherches</h2>' + `<div class="chips">${db.searches.map(s => `<button data-act="again" data-id="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : '<p class="empty">Tape un titre ou un artiste. Appuie sur un résultat pour l\'écouter, puis ajoute-le à un album.</p>';
  else if (S.state === 'load') r.innerHTML = '<p class="empty">Recherche…</p>';
  else if (S.state === 'err') r.innerHTML = '<p class="empty">Recherche impossible. Vérifie ta connexion.</p><button class="btn alt" data-act="retry">Réessayer</button>';
  else {
    const body = S.kind === 'track' ? rows(S.ids) : S.items.map(x => `<div class="row"><button class="main" data-act="open" data-id="${S.kind}:${esc(x.id)}">${img(x.cover, 'cover' + (S.kind === 'artist' ? ' round' : ''))}<span class="txt"><b>${esc(x.name)}</b><span>${esc(x.sub)}</span></span></button></div>`).join('');
    r.innerHTML = (S.ids.length || S.items.length ? body : `<p class="empty">Rien trouvé pour « ${esc(S.q)} ».</p>`) + (S.more ? '<button class="btn alt more" data-act="more">Voir plus</button>' : '');
  }
}
async function run(more) {
  const n = ++S.n;
  if (!more) { S.ids = []; S.items = []; S.more = false; S.state = S.q ? 'load' : ''; results(); }
  if (!S.q) return;
  try {
    if (S.kind === 'track') {
      const r = await findTracks(S.q, more ? S.from : 0); if (n !== S.n) return;
      S.ids = [...new Set([...S.ids, ...r.ids])]; S.more = r.more;
    } else {
      const r = await dz(`search/${S.kind}?q=${encodeURIComponent(S.q)}&limit=30&index=${more ? S.from : 0}`); if (n !== S.n) return;
      S.items.push(...r.data.map(x => S.kind === 'artist' ? { id: x.id, name: x.name, sub: 'Artiste', cover: x.picture_medium } : { id: x.id, name: x.title, sub: x.artist?.name, cover: x.cover_medium }));
      S.more = !!r.next;
    }
    S.from = (more ? S.from : 0) + 30; S.state = 'ok';
  } catch { if (n !== S.n) return; if (more) return toast('Impossible de charger la suite'); S.state = 'err'; }
  results();
}
const remember = () => { if (S.q) { db.searches = [S.q, ...db.searches.filter(s => s !== S.q)].slice(0, 8); save(); } };
function lib() {
  const m = { likes: ["J'aime", db.likes, "Les titres que tu aimes arrivent ici."], recent: ['Récents', db.recent, 'Tes dernières écoutes arrivent ici.'], dislikes: ["Je n'aime pas", db.dislikes, "Les titres que tu n'aimes pas arrivent ici. Ils sont sautés à la lecture."] };
  const [, ids, none] = m[libTab];
  return `<h1>Bibliothèque</h1><div class="chips">${Object.keys(m).map(k => `<button data-act="lib" data-id="${k}" class="${k === libTab ? 'on' : ''}">${m[k][0]}</button>`).join('')}</div>${ids.length ? `<div class="acts"><button class="btn" data-act="all">${ic('play', 1)}Tout écouter</button></div>${rows(ids)}` : `<p class="empty">${none}</p>`}`;
}
const albums = () => `<h1>Tes albums</h1><div class="grid"><button class="card new" data-act="new"><span class="art">${ic('plus')}</span><span class="txt"><b>Nouvel album</b></span></button>${cards()}</div>`;
function drawPage() {
  const back = b('back', '', 'back', 'Retour');
  if (page.album) {
    const a = db.albums.find(a => a.id === page.album);
    return `${back}<div class="head">${art(a)}<div><h1>${esc(a.name)}</h1><p class="dim">${count(a.ids.length)}</p></div></div><div class="acts">${a.ids.length ? `<button class="btn" data-act="all">${ic('play', 1)}Tout écouter</button>` : ''}<button class="btn alt" data-act="edit" data-id="${esc(a.id)}">Modifier</button></div>${a.ids.length ? rows(a.ids, true) : '<p class="empty">Album vide. Cherche un titre et appuie sur + pour l\'ajouter.</p>'}`;
  }
  if (page.state !== 'ok') return back + (page.state === 'err' ? '<p class="empty">Chargement impossible. Vérifie ta connexion.</p>' : '<p class="empty">Chargement…</p>');
  return `${back}<div class="head"><span class="art">${img(page.cover, '')}</span><div><h1>${esc(page.name)}</h1><p class="dim">${esc(page.sub)}</p></div></div><div class="acts"><button class="btn" data-act="all">${ic('play', 1)}Tout écouter</button></div>${rows(page.ids)}`;
}
async function open(key) {
  const [kind, id] = key.split(':'), item = S.items.find(x => String(x.id) === id), me = page = { ...item, ids: [], state: 'load' };
  draw(true);
  try {
    if (kind === 'artist') me.ids = reg((await dz(`artist/${id}/top?limit=50`)).data.map(t => dzTrack(t)));
    else { const a = await dz('album/' + id); me.ids = reg(a.tracks.data.map(t => dzTrack({ ...t, album: null }, a))); }
    me.state = 'ok';
  } catch { me.state = 'err'; }
  if (page === me) draw();
}

/* ---------- Lecteur et panneaux ---------- */
let panel = null;
function player() {
  const t = cur && T(cur); mini.hidden = !t; if (!t) return;
  const pp = b('toggle', '', audio.paused ? 'play' : 'pause', audio.paused ? 'Lecture' : 'Pause', '', 1);
  mini.innerHTML = `<div class="row"><button class="main" data-act="full">${img(t.cover)}<span class="txt"><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></span></button>${likeB(cur)}${pp}${b('next', '', 'next', 'Suivant', '', 1)}</div><div class="bar"><i></i></div>`;
  document.querySelectorAll('[data-row]').forEach(r => r.classList.toggle('playing', r.dataset.row === cur));
  if (panel === 'full') full();
}
function show(name, html) {
  panel = name; sheet.hidden = false; document.body.style.overflow = 'hidden';
  sheet.innerHTML = `<div class="pane" role="dialog" aria-modal="true">${html}</div>`;
}
function hide() { panel = null; sheet.hidden = true; sheet.innerHTML = ''; document.body.style.overflow = ''; }
const topbar = title => `<div class="top"><h2>${title}</h2>${b('hide', '', 'chev', 'Fermer')}</div>`;
function full() {
  const t = T(cur);
  show('full', `${topbar('')}${img(t.big || t.cover, 'big')}<div class="center"><h2>${esc(t.title)}</h2><p class="dim">${esc(t.artist)}${t.album ? ' · ' + esc(t.album) : ''}</p></div>
  <div class="bar"><i></i></div><div class="ctl">${hateB(cur)}${b('prev', '', 'prev', 'Précédent', '', 1)}${b('toggle', '', audio.paused ? 'play' : 'pause', audio.paused ? 'Lecture' : 'Pause', 'go', 1)}${b('next', '', 'next', 'Suivant', '', 1)}${likeB(cur)}</div>
  <div class="acts" style="justify-content:center"><button class="btn" data-act="add" data-id="${esc(cur)}">${ic('plus')}Album</button><button class="btn alt" data-act="yt" data-id="${esc(cur)}">Titre complet</button></div><p class="dim center">Extrait de 30 secondes</p>`);
}
const ytLink = t => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(t.artist + ' ' + t.title);
async function youtube(id) {
  const t = T(id); audio.pause();
  const link = `<a class="btn alt" target="_blank" rel="noopener" href="${esc(ytLink(t))}">Ouvrir dans YouTube</a>`;
  if (!db.ytKey) return show('yt', `${topbar('Titre complet')}<p>${esc(t.title)}, ${esc(t.artist)}</p><p class="dim">Pour l'écouter ici, sans quitter NS, ajoute une clé YouTube gratuite dans les réglages.</p><div class="acts">${link}<button class="btn" data-act="settings">Réglages</button></div>`);
  show('yt', `${topbar(esc(t.title))}<p class="dim">Chargement…</p>`);
  let vid = db.yt[id], msg = 'Aucune vidéo trouvée.';
  if (!vid) try {
    const r = await fetch(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&videoCategoryId=10&maxResults=1&q=${encodeURIComponent(t.artist + ' ' + t.title)}&key=${encodeURIComponent(db.ytKey)}`);
    if (!r.ok) throw r.status;
    vid = (await r.json()).items[0]?.id.videoId;
    if (vid) { db.yt[id] = vid; save(); }
  } catch (e) { msg = e === 403 || e === 429 ? 'YouTube a refusé : clé mal configurée ou limite du jour atteinte.' : e === 400 ? 'Clé YouTube invalide.' : 'YouTube est injoignable.'; }
  if (panel !== 'yt') return;
  show('yt', `${topbar(esc(t.title))}<p class="dim">${esc(t.artist)}</p>${vid ? `<iframe src="https://www.youtube.com/embed/${encodeURIComponent(vid)}?autoplay=1&playsinline=1" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" title="Lecteur YouTube"></iframe>` : `<p>${msg}</p>`}<div class="acts">${link}<button class="btn" data-act="add" data-id="${esc(id)}">${ic('plus')}Album</button></div>`);
}
let adding = null;
function chooser(id) {
  adding = id;
  show('add', `${topbar('Ajouter à un album')}<p class="dim">${esc(T(id).title)}</p>${db.albums.map(a => `<div class="row"><button class="main" data-act="put" data-id="${esc(a.id)}">${img(T(a.ids[0])?.cover)}<span class="txt"><b>${esc(a.name)}</b><span>${a.ids.includes(id) ? 'Déjà dedans' : count(a.ids.length)}</span></span></button></div>`).join('')}<div class="acts"><button class="btn" data-act="newfor">${ic('plus')}Nouvel album</button></div>`);
}
function nameForm(title, value, id = '') {
  show('name', `${topbar(title)}<form id="name" data-id="${esc(id)}"><input class="field" id="albname" maxlength="60" required placeholder="Nom de l'album" aria-label="Nom de l'album" value="${esc(value)}"><div class="acts"><button class="btn">Enregistrer</button>${id ? `<button type="button" class="btn bad" data-act="del" data-id="${esc(id)}">Supprimer</button>` : ''}</div></form>`);
  $('#albname').focus();
}
function settings() {
  show('set', `${topbar('Réglages')}<h2>Titres complets</h2><p class="dim">Une clé « YouTube Data API v3 » gratuite permet d'écouter les titres en entier dans NS. Elle se crée sur <a target="_blank" rel="noopener" href="https://console.cloud.google.com/apis/library/youtube.googleapis.com">Google Cloud</a> et reste sur ton iPhone.</p>
  <form id="keyform"><input class="field" id="ytkey" type="password" autocomplete="off" placeholder="Clé YouTube" aria-label="Clé YouTube" value="${esc(db.ytKey)}"><button class="btn">Enregistrer la clé</button></form>
  <h2>Sauvegarde</h2><p class="dim">Tes albums sont enregistrés sur cet iPhone seulement. Garde une copie de temps en temps.</p><div class="acts"><button class="btn alt" data-act="export">Exporter</button><label class="btn alt">Importer<input id="file" type="file" accept="application/json,.json" hidden></label></div>`);
}

/* ---------- Actions ---------- */
function rate(id, a, z, yes, no) {
  if (db[a].includes(id)) { db[a] = db[a].filter(x => x !== id); toast(no); }
  else { keep(id); db[a].unshift(id); db[z] = db[z].filter(x => x !== id); toast(yes); }
  save(); draw(); player();
}
function put(a, id) {
  if (a.ids.includes(id)) toast('Déjà dans ' + a.name); else { keep(id); a.ids.push(id); save(); toast('Ajouté à ' + a.name); }
  hide(); draw();
}
const A = {
  tab(id) { tab = id; page = null; draw(true); if (id === 'search' && !S.q) $('#q').focus(); if (id === 'home' && chartErr) loadChart(); },
  back() { page = null; draw(true); },
  play(id, el) { remember(); id === cur ? toggle() : play(id, el.closest('[data-list]').dataset.list.split(' ')); },
  all() { const l = view.querySelector('[data-list]')?.dataset.list.split(' ').filter(Boolean) || [], go = l.filter(id => libTab === 'dislikes' && tab === 'lib' || !db.dislikes.includes(id)); if (go[0]) play(go[0], go); },
  like: id => rate(id, 'likes', 'dislikes', "Ajouté à J'aime", "Retiré de J'aime"),
  hate: id => rate(id, 'dislikes', 'likes', "Noté : tu n'aimes pas", 'Avis retiré'),
  toggle, next: () => step(1), prev: () => audio.currentTime > 5 && real() ? (audio.currentTime = 0) : step(-1),
  full, hide, settings, add: chooser, yt: youtube, open(id) { remember(); open(id); }, chart() { loadChart(); draw(); },
  kind(id) { S.kind = id; draw(); run(); }, again(id) { S.q = id; draw(); run(); }, retry: () => run(), more: () => run(true),
  lib(id) { libTab = id; draw(); }, album(id) { page = { album: id }; draw(true); },
  put: id => put(db.albums.find(a => a.id === id), adding),
  new() { adding = null; nameForm('Nouvel album', ''); }, newfor: () => nameForm('Nouvel album', ''),
  edit: id => nameForm("Modifier l'album", db.albums.find(a => a.id === id).name, id),
  del(id, el) {
    if (!el.dataset.sure) { el.dataset.sure = 1; el.textContent = 'Appuie encore pour supprimer'; return; }
    db.albums = db.albums.filter(a => a.id !== id); page = null; save(); hide(); draw(true); toast('Album supprimé');
  },
  drop(id) { const a = db.albums.find(a => a.id === page.album); a.ids = a.ids.filter(x => x !== id); save(); draw(); toast("Retiré de l'album"); },
  async export() {
    const { ytKey, ...data } = db, f = new File([JSON.stringify(data)], 'ns-sauvegarde.json', { type: 'application/json' });
    if (navigator.canShare?.({ files: [f] })) return navigator.share({ files: [f] }).catch(() => {});
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
};
document.addEventListener('click', e => {
  if (e.target === sheet) return hide();
  const el = e.target.closest('[data-act]'); if (el) A[el.dataset.act](el.dataset.id, el);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && panel) hide(); });
let deb;
document.addEventListener('input', e => { if (e.target.id !== 'q') return; S.q = e.target.value.trim(); clearTimeout(deb); deb = setTimeout(run, 350); });
document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'form') { clearTimeout(deb); $('#q').blur(); remember(); run(); }
  if (e.target.id === 'keyform') { db.ytKey = $('#ytkey').value.trim(); save(); hide(); toast(db.ytKey ? 'Clé enregistrée' : 'Clé retirée'); }
  if (e.target.id === 'name') {
    const n = $('#albname').value.trim(), id = e.target.dataset.id; if (!n) return;
    if (id) { db.albums.find(a => a.id === id).name = n; save(); hide(); return draw(); }
    const a = { id: 'a' + Date.now(), name: n, ids: [] }; db.albums.unshift(a);
    if (adding) put(a, adding); else { save(); hide(); page = { album: a.id }; draw(true); }
  }
});
document.addEventListener('change', async e => {
  if (e.target.id !== 'file' || !e.target.files[0]) return;
  try {
    const d = JSON.parse(await e.target.files[0].text()); if (!Array.isArray(d.albums) || !d.tracks) throw 0;
    db = { ...clean(d), ytKey: db.ytKey }; learn(); page = null; save(); hide(); draw(true); toast('Sauvegarde importée');
  } catch { toast("Ce fichier n'est pas une sauvegarde NS"); }
});

/* ---------- Code d'accès : seule l'empreinte du code est publiée ---------- */
const LOCK = '5dae83425a9ce6c0f57b32c64686ecacf75a69e395c7493d03fd4b3750b1a030';
async function digest(code) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  const r = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode('ns-music-lock'), iterations: 300000 }, k, 256);
  return [...new Uint8Array(r)].map(x => x.toString(16).padStart(2, '0')).join('');
}
function start() { $('#tabs').hidden = false; draw(true); loadChart(); }
let open_ = false;
try { open_ = localStorage.getItem('ns-ok') === LOCK; } catch {}
if (open_) start();
else {
  $('#tabs').hidden = true;
  view.innerHTML = '<div class="brand"><img src="icon.svg" alt="NS"></div><h1>Appli privée</h1><form id="lock"><input class="field" id="code" type="password" autocapitalize="none" autocorrect="off" autocomplete="current-password" placeholder="Code d\'accès" aria-label="Code d\'accès" required><button class="btn">Entrer</button></form>';
  $('#lock').addEventListener('submit', async e => {
    e.preventDefault();
    if (await digest($('#code').value.trim().toLowerCase()) !== LOCK) { $('#code').value = ''; return toast('Code incorrect'); }
    try { localStorage.setItem('ns-ok', LOCK); } catch {}
    start();
  });
}
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
navigator.storage?.persist?.();
