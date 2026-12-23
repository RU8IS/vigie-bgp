import fs from 'node:fs';
import path from 'node:path';
import { Table, lirePrefixe } from './ip.mjs';
import { Rpki } from './rpki.mjs';
import { Detecteur } from './detecteur.mjs';

// Rejoue un evenement enregistre dans le meme detecteur que le direct. En 2008, aucune signature RPKI n'existait.
export function rejouer(noms, fichier = path.join(import.meta.dirname, '../exemples/youtube-2008.json'), rpki = new Rpki()) {
  const d = JSON.parse(fs.readFileSync(fichier, 'utf8')), base = new Table(), journal = [];
  for (const m of d.initial) for (const x of m.annonces) base.set(lirePrefixe(x), m.chemin.at(-1));
  const det = new Detecteur({ base, rpki, noms, surAlerte: (a, quoi) => journal.push({ quoi, ...structuredClone(a) }) });
  // Etat de chaque observateur : vers qui part le trafic de YouTube (le prefixe le plus precis gagne)
  const tables = new Map(), etapes = [], cible = lirePrefixe('208.65.153.238/32');
  const ip = cible.val, contient = x => { const p = lirePrefixe(x); return Math.floor(ip / 2 ** (32 - p.len)) === Math.floor(p.val / 2 ** (32 - p.len)) ? p.len : -1; };
  const appliquer = m => { const t = tables.get(m.pair) ?? new Map(); tables.set(m.pair, t); for (const x of m.retraits) t.delete(x); for (const x of m.annonces) t.set(x, m.chemin); };
  const pairAs = new Map(); for (const m of [...d.initial, ...d.messages]) pairAs.set(m.pair, m.pairAsn);
  const vers = t => { let mieux = -1, a = null; for (const [x, c] of t) { const l = contient(x); if (l > mieux) { mieux = l; a = c.at(-1); } } return a; };
  const vue = () => Object.fromEntries([...tables].map(([pair, t]) => [pair, vers(t)]).filter(([, a]) => a));
  d.initial.forEach(appliquer);
  etapes.push({ t: d.messages[0].t - 120, vers: vue() });
  for (const m of d.messages) { appliquer(m); det.traiter(m); const v = vue(), avant = etapes.at(-1); if (JSON.stringify(v) !== JSON.stringify(avant.vers)) etapes.push({ t: m.t, vers: v, chemin: m.chemin }); }
  const observateurs = Object.fromEntries([...pairAs].filter(([pair]) => tables.has(pair)).map(([pair, a]) => [pair, noms.fiche(a)]));
  return { source: d.source, observateurs, premiere: d.messages.find(m => m.annonces.length)?.t, journal, etapes };
}
