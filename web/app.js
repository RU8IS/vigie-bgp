import { Globe, COULEURS } from '/globe.js';
const $ = id => document.getElementById(id), nb = (n, d = 0) => n.toLocaleString('fr-FR', { maximumFractionDigits: d });
const calme = matchMedia('(prefers-reduced-motion: reduce)').matches;
const canvas = $('globe'), ctx = canvas.getContext('2d');
const json = async u => { const r = await fetch(u), j = await r.json(); if (!r.ok) throw new Error(j.erreur ?? 'Erreur du serveur'); return j; };
const globe = new Globe(await json('/api/carte'));
let vue = 'direct', traine = null, cible = null, W = 0, H = 0;

new ResizeObserver(() => { const d = devicePixelRatio || 1; W = canvas.clientWidth; H = canvas.clientHeight; canvas.width = W * d; canvas.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0); globe.cx = W / 2; globe.cy = H / 2; globe.r = Math.min(W, H) * 0.41; }).observe(canvas);
canvas.onpointerdown = e => { traine = [e.clientX, e.clientY, globe.lon, globe.lat]; cible = null; canvas.setPointerCapture(e.pointerId); };
canvas.onpointermove = e => { if (traine) { globe.lon = traine[2] - (e.clientX - traine[0]) * 0.3; globe.lat = Math.max(-80, Math.min(80, traine[3] + (e.clientY - traine[1]) * 0.3)); } };
canvas.onpointerup = canvas.onpointercancel = () => (traine = null);
const viser = (a, b = a) => { const A = globe.position(a), B = globe.position(b); if (!A || !B) return; let d = B[0] - A[0]; if (d > 180) d -= 360; if (d < -180) d += 360; cible = [A[0] + d / 2, Math.max(-50, Math.min(50, (A[1] + B[1]) / 2))]; };

let avant = performance.now();
function image(t) {
  const dt = Math.min(50, t - avant); avant = t;
  if (cible) { let d = ((cible[0] - globe.lon + 540) % 360) - 180; const k = 1 - Math.exp(-dt / 500); globe.lon += d * k; globe.lat += (cible[1] - globe.lat) * k; }
  else if (!traine && !calme && vue === 'direct') globe.lon -= dt * 0.003;
  ctx.clearRect(0, 0, W, H); if (vue === 'rejeu') avancerRejeu(t); globe.dessiner(ctx, t); requestAnimationFrame(image);
}

// ---------- En direct ----------
const cartes = new Map(), MOTS = { critique: 'critique', eleve: 'élevé', surveiller: 'à surveiller' }, TYPES = { 'sous-prefixe': 'annonce plus précise', origine: 'nouvelle origine', fuite: 'fuite de route' };
const el = (n, texte, classe) => { const e = document.createElement(n); if (texte !== undefined) e.textContent = texte; if (classe) e.className = classe; return e; };
const qui = f => `${f.nom} (AS${f.asn}${f.pays ? ', ' + f.pays : ''})`;
function afficher(a, anime) {
  let li = cartes.get(a.id); const neuf = !li;
  if (neuf) { li = el('li'); cartes.set(a.id, li); document.querySelector('.vide')?.remove(); $('alertes').prepend(li); while (cartes.size > 120) { const [id, x] = cartes.entries().next().value; x.remove(); cartes.delete(id); } }
  const d = el('details', undefined, a.niveau + (a.fin ? ' terminee' : '')); d.open = !!li.firstChild?.open;
  const s = el('summary'); s.append(el('span', a.fin ? 'terminée' : MOTS[a.niveau], 'niveau'), el('b', a.type === 'fuite' ? `AS${a.suspect.asn}` : a.prefixe), el('time', new Date(a.detectee * 1000).toLocaleTimeString('fr-FR')));
  s.append(el('span', a.type === 'fuite' ? `Fuite de route : ${qui(a.suspect)}` : `Annoncé par ${qui(a.suspect)}, attendu ${qui(a.legitime)}`, 'qui'));
  const ul = el('ul'); for (const r of a.raisons) ul.append(el('li', `${r.texte} (${r.points > 0 ? '+' : ''}${r.points})`));
  d.append(s, el('p', `${TYPES[a.type]}, score ${a.score} sur 100, vue par ${a.reseaux} réseaux`, 'aide'), ul, el('p', `Chemin : ${a.chemin.join(' > ')}`, 'chemin'));
  s.onclick = () => { if (!d.open) { viser(a.suspect.pays, a.legitime.pays); tracer(a, performance.now()); } };
  li.replaceChildren(d);
  if (neuf && anime && a.niveau !== 'surveiller' && vue === 'direct') tracer(a, performance.now());
}
const tracer = (a, t) => { globe.onde(a.suspect.pays, t); globe.arc({ de: a.legitime.pays, vers: a.suspect.pays, t0: t, couleur: COULEURS.pirate, epaisseur: 2.4, duree: 1400, tenue: 5000 }); };
for (const a of (await json('/api/alertes')).reverse()) afficher(a, false);
const flux = new EventSource('/api/flux');
flux.onerror = () => ($('etat').textContent = 'Serveur injoignable, nouvel essai en cours');
flux.onmessage = e => {
  const { s, p, a } = JSON.parse(e.data);
  $('etat').textContent = s.etat === 'connecté' ? 'Flux mondial connecté' : 'Flux mondial : reconnexion en cours';
  $('debit').textContent = nb(s.debit); $('annonces').textContent = nb(s.annonces); $('invalides').textContent = nb(s.rpki.invalide);
  for (const x of a) afficher(x, true);
  if (vue === 'direct' && !document.hidden) p.forEach(([de, vers], i) => globe.arc({ de, vers, t0: performance.now() + i * 35 }));
};

// ---------- Rejeu de 2008 ----------
let rejeu, scenario, debutRejeu = 0, indice = -1;
const hms = t => new Date(t * 1000).toISOString().slice(11, 19);
async function lancerRejeu() {
  rejeu ??= await json('/api/rejeu');
  const e = rejeu.etapes, al = rejeu.journal.find(j => j.quoi === 'nouvelle'); indice = -1; globe.arcs = []; globe.ondes = [];
  // Temps d'ecran (s) -> temps reel : lent pendant l'attaque, rapide pendant l'attente
  scenario = [[0, rejeu.premiere - 20], [3, rejeu.premiere], [13, rejeu.premiere + 34], [19, e.find(x => x.t > rejeu.premiere + 3000).t - 5], [25, e.find(x => x.t > rejeu.premiere + 3000).t + 60], [32, e.at(-1).t + 60]];
  scenario.alerte = al.detectee; scenario.reponse = e.find(x => x.t > rejeu.premiere + 3000).t; debutRejeu = performance.now(); viser('US', 'PK'); cible = [10, 40];
}
function avancerRejeu(t) {
  if (!scenario) return; const x = Math.min((t - debutRejeu) / 1000, 32), i = Math.max(1, scenario.findIndex(p => p[0] >= x)), [x0, t0] = scenario[i - 1], [x1, t1] = scenario[i], T = t0 + ((t1 - t0) * (x - x0)) / (x1 - x0);
  $('horloge').textContent = hms(T);
  let k = -1; rejeu.etapes.forEach((e, j) => { if (e.t <= T) k = j; });
  if (k !== indice && k >= 0) {
    const avantV = rejeu.etapes[indice]?.vers ?? {}; indice = k; const v = rejeu.etapes[k].vers, tous = Object.entries(v), pris = tous.filter(([, a]) => a === 17557).length;
    for (const [pair, a] of tous) if (avantV[pair] !== a) { const f = rejeu.observateurs[pair]; globe.arc({ de: f?.pays ?? 'NL', vers: a === 17557 ? 'PK' : 'US', t0: t, duree: 1100, tenue: 60000, couleur: a === 17557 ? COULEURS.pirate : COULEURS.sain, epaisseur: 2, pair }); globe.arcs = globe.arcs.filter(z => z.pair !== pair || z.t0 === t); }
    if (pris) globe.onde('PK', t);
    $('barre-pirate').style.width = `${(pris / tous.length) * 100}%`; $('compte').textContent = `${pris} observateurs sur ${tous.length} envoient le trafic de YouTube au Pakistan`;
  }
  $('recit').textContent = T < rejeu.premiere ? 'Tout va bien : le trafic part vers YouTube, aux États-Unis.' : T < scenario.alerte ? 'Pakistan Telecom annonce une adresse de YouTube, plus précise que la vraie. Les routeurs la croient.'
    : T < rejeu.premiere + 32 ? `Vigie donne l'alerte, ${Math.round(scenario.alerte - rejeu.premiere)} secondes après la première annonce.` : T < scenario.reponse ? 'Tous les observateurs sont détournés. YouTube est coupé.'
    : T < rejeu.etapes.at(-1).t ? `YouTube réplique, ${Math.floor((scenario.reponse - rejeu.premiere) / 60)} minutes après le début, avec ses propres annonces.` : "L'opérateur de transit retire la fausse route. Le trafic revient chez YouTube.";
}
$('rejouer').onclick = lancerRejeu;

// ---------- Simulation ----------
const PALIERS = [0, 10, 50, 100, 250, 500, 1000, 2000], forme = $('forme');
async function lancerSimulation() {
  const f = new FormData(forme), n = PALIERS[f.get('adoptants')], q = new URLSearchParams({ victime: f.get('victime'), attaquant: f.get('attaquant'), adoptants: n, protege: f.get('protege') ? 'oui' : 'non', courbe: 1 });
  let r; try { r = await json(`/api/simuler?${q}`); } catch (e) { $('part').textContent = ''; $('phrase').textContent = `Simulation impossible : ${e.message}.`; $('courbe').replaceChildren(); return; }
  if (vue !== 'simuler') return;
  $('part').textContent = `${nb(r.part * 100, 1)} %`; $('phrase').textContent = `des réseaux envoient à ${r.attaquant.nom} le trafic destiné à ${r.victime.nom}`;
  $('courbe').replaceChildren(el('p', 'Selon le nombre d’opérateurs qui filtrent :', 'aide'), ...r.courbe.map(([x, p]) => { const l = el('div', undefined, 'ligne' + (x === n ? ' active' : '')), b = el('i'); b.style.width = `${p * 100}%`; const piste = el('span'); piste.append(b); l.append(el('span', nb(x)), piste, el('span', `${nb(p * 100, 1)} %`)); return l; }));
  const t0 = performance.now(); globe.arcs = []; globe.ondes = []; viser(r.attaquant.pays, r.victime.pays); globe.onde(r.attaquant.pays, t0, COULEURS.pirate, 2600); globe.onde(r.victime.pays, t0, COULEURS.sain, 2600);
  globe.arc({ de: r.victime.pays, vers: r.attaquant.pays, t0, couleur: COULEURS.pirate, epaisseur: 2.4, duree: 1200, tenue: 4000 });
  globe.infection = (c, h) => { const p = r.pays[c]; return !!p && h < p[1] / p[0] && performance.now() - t0 > 400 + p[2] * 450 + h * 900; };
}
forme.onsubmit = e => { e.preventDefault(); lancerSimulation(); };
forme.elements.adoptants.oninput = e => ($('nb').textContent = nb(PALIERS[e.target.value]));
forme.elements.adoptants.onchange = forme.elements.protege.onchange = lancerSimulation;

const LEGENDES = { direct: 'Chaque arc est une vraie annonce, du pays du réseau d’origine à celui du réseau qui l’observe. Les positions sont celles du pays d’enregistrement.', rejeu: 'Vert : trafic vers YouTube. Orange : trafic détourné vers le Pakistan.', simuler: 'Les points orange montrent la part des réseaux détournés dans chaque pays.' };
function changer(v) {
  vue = v; globe.arcs = []; globe.ondes = []; globe.infection = null; cible = null; $('legende').textContent = LEGENDES[v];
  for (const b of document.querySelectorAll('nav button')) b.setAttribute('aria-pressed', b.dataset.vue === v);
  for (const x of Object.keys(LEGENDES)) $(`vue-${x}`).hidden = x !== v;
  if (v === 'rejeu') lancerRejeu(); if (v === 'simuler') lancerSimulation();
}
for (const b of document.querySelectorAll('nav button')) b.onclick = () => changer(b.dataset.vue);
changer('direct'); requestAnimationFrame(image);
