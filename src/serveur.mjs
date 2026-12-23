import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Detecteur, NIVEAUX } from './detecteur.mjs';
import { creerSlurm } from './rpki.mjs';
import { simuler } from './simulateur.mjs';
import { rejouer } from './rejeu.mjs';
import { preparerCarte } from './carte.mjs';
import { ecouter } from './direct.mjs';
import { lirePrefixe } from './ip.mjs';

const WEB = path.join(import.meta.dirname, '../web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
export const PALIERS = [0, 10, 50, 100, 250, 500, 1000, 2000];

export async function demarrer({ donnees, config, journal }) {
  journal('chargement des données publiques...');
  const [base, noms, rpki, relations, geo] = await Promise.all([donnees.base(), donnees.noms(), donnees.rpki(), donnees.relations(), donnees.carte()]);
  const carte = JSON.stringify(preparerCarte(geo)), rejeu = JSON.stringify(rejouer(noms));
  journal(`${base.taille} préfixes de référence, ${rpki.nombre} signatures, ${relations.as.length} réseaux`);

  const clients = new Set(); let etat = 'connexion', lot = { p: [], a: new Map() }, vusAvant = 0, debit = 0;
  const rang = n => NIVEAUX.findIndex(x => x[0] === n), depart = Date.now();
  const fichierJournal = config.journal && path.resolve(config.journal);
  const prevenir = (a, quoi) => {
    if (fichierJournal) fs.appendFile(fichierJournal, JSON.stringify({ evenement: quoi, ...a }) + '\n', () => {});
    if (!config.webhook || quoi === 'maj' || rang(a.niveau) > rang(config.webhookNiveau ?? 'critique')) return;
    fetch(config.webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ evenement: quoi, alerte: a, text: `Vigie BGP : ${a.prefixe} annoncé par AS${a.suspect.asn} (${a.suspect.nom}), attendu AS${a.legitime.asn} (${a.legitime.nom}), niveau ${a.niveau}` }), signal: AbortSignal.timeout(10000) }).catch(e => journal(`webhook : ${e.message}`));
  };
  const det = new Detecteur({ base, rpki, noms, relations, options: config.detection, surAlerte: (a, quoi) => { lot.a.set(a.id, a); prevenir(a, quoi); } });
  const stop = ecouter({ surEtat: e => { etat = e; journal(`flux mondial : ${e}`); }, surMessage: m => {
    det.traiter(m);
    if (m.annonces.length && lot.p.length < 14 && Math.random() < 0.02) { const o = noms.pays(m.chemin.at(-1)), v = noms.pays(m.pairAsn); if (o && v && o !== v) lot.p.push([o, v]); }
  } });

  const resume = () => ({ etat, debit, depart, ...det.stats, actives: [...det.alertes.values()].filter(a => !a.fin).length });
  const battement = setInterval(() => {
    debit = Math.round((det.stats.messages - vusAvant) * 2 * 0.2 + debit * 0.8); vusAvant = det.stats.messages;
    const l = lot; lot = { p: [], a: new Map() };
    if (clients.size) { const t = `data: ${JSON.stringify({ s: resume(), p: l.p, a: [...l.a.values()] })}\n\n`; for (const c of clients) c.write(t); }
  }, 500);
  const rafraichir = setInterval(async () => { try { det.rpki = await donnees.rpki(); } catch (e) { journal(`RPKI : ${e.message}`); } }, 3600e3);

  const parPays = (s) => { const r = {}; for (let i = 0; i < relations.as.length; i++) { if (s.sort[i] === 2) continue; const p = noms.pays(relations.as[i]); if (!p) continue; const x = (r[p] ??= [0, 0, 0]); x[0]++; if (s.sort[i] === 1) { x[1]++; x[2] += Math.max(0, s.dist[i]); } } for (const x of Object.values(r)) x[2] = x[1] ? +(x[2] / x[1]).toFixed(2) : 0; return r; };
  const asn = x => { const n = Number(String(x ?? '').trim().replace(/^AS/i, '')); if (!Number.isInteger(n) || n <= 0) throw new Error("numéro d'AS invalide"); return n; };
  const api = {
    '/api/carte': () => carte, '/api/rejeu': () => rejeu,
    '/api/etat': resume,
    '/api/alertes': () => [...det.alertes.values()].slice(-200).reverse(),
    '/api/simuler': q => {
      const o = { victime: asn(q.get('victime')), attaquant: asn(q.get('attaquant')), sousPrefixe: q.get('mode') !== 'identique', adoptants: Math.min(5000, Math.max(0, Number(q.get('adoptants')) || 0)), protege: q.get('protege') !== 'non' };
      const s = simuler(relations, o);
      const courbe = q.has('courbe') ? PALIERS.map(n => [n, simuler(relations, { ...o, adoptants: n }).part]) : undefined;
      return { ...o, victime: noms.fiche(o.victime), attaquant: noms.fiche(o.attaquant), detournes: s.detournes, total: s.total, part: s.part, pays: parPays(s), courbe };
    },
    '/api/verifier': q => {
      const p = lirePrefixe(q.get('prefixe') ?? ''); if (!p) throw new Error('préfixe invalide');
      const vues = [...base.couvrants(p, p.len)].map(({ prefixe, valeur }) => ({ longueur: prefixe.len, origines: [valeur].flat().map(a => ({ ...noms.fiche(a), rpki: rpki.origine(prefixe, a) })) }));
      return { prefixe: q.get('prefixe'), connu: vues };
    },
    '/slurm.json': () => { const r = creerSlurm({ prefixes: config.signer ?? [], base, rpki: det.rpki }); for (const x of r.refuses) journal(`signature locale refusée : ${x.prefixe}, ${x.raison}`); return r.slurm; },
  };
  const metriques = () => { const s = resume(), n = Object.fromEntries(NIVEAUX.map(([x]) => [x, 0])); for (const a of det.alertes.values()) if (!a.fin) n[a.niveau]++; return [`vigie_connecte ${etat === 'connecté' ? 1 : 0}`, `vigie_messages_total ${s.messages}`, `vigie_annonces_total ${s.annonces}`, ...Object.entries(s.rpki).map(([k, v]) => `vigie_rpki_total{etat="${k}"} ${v}`), ...Object.entries(n).map(([k, v]) => `vigie_alertes_actives{niveau="${k}"} ${v}`)].join('\n') + '\n'; };

  const serveur = http.createServer((req, rep) => {
    const u = new URL(req.url, 'http://local'), tete = { 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'", 'cache-control': 'no-store' };
    if (req.method !== 'GET') { rep.writeHead(405, tete).end(); return; }
    if (u.pathname === '/api/flux') { rep.writeHead(200, { ...tete, 'content-type': 'text/event-stream' }); rep.write('\n'); clients.add(rep); req.on('close', () => clients.delete(rep)); return; }
    if (u.pathname === '/sante') { const ok = etat === 'connecté'; rep.writeHead(ok ? 200 : 503, tete).end(etat); return; }
    if (u.pathname === '/metrics') { rep.writeHead(200, { ...tete, 'content-type': 'text/plain; version=0.0.4' }).end(metriques()); return; }
    if (Object.hasOwn(api, u.pathname)) {
      try { const r = api[u.pathname](u.searchParams); rep.writeHead(200, { ...tete, 'content-type': 'application/json; charset=utf-8' }).end(typeof r === 'string' ? r : JSON.stringify(r)); }
      catch (e) { rep.writeHead(400, { ...tete, 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ erreur: e.message })); }
      return;
    }
    const f = { '/': 'index.html', '/globe.js': 'globe.js', '/app.js': 'app.js', '/style.css': 'style.css' }[u.pathname];
    if (!f) { rep.writeHead(404, tete).end('introuvable'); return; }
    rep.writeHead(200, { ...tete, 'content-type': TYPES[path.extname(f)] }).end(fs.readFileSync(path.join(WEB, f)));
  });
  await new Promise((ok, ko) => serveur.once('error', ko).listen(config.port, config.adresse, ok));
  journal(`prêt : http://${config.adresse}:${config.port}`);
  return () => { stop(); clearInterval(battement); clearInterval(rafraichir); serveur.closeAllConnections(); serveur.close(); };
}
