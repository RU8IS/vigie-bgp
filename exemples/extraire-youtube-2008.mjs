// Reconstruit exemples/youtube-2008.json depuis les archives brutes du RIPE RIS (collecteur rrc00, 24 fevrier 2008).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { lireMrt } from '../src/mrt.mjs';
import { lirePrefixe } from '../src/ip.mjs';

const URL_BASE = 'https://data.ris.ripe.net/rrc00/2008.02/';
const bloc = lirePrefixe('208.65.152.0/22');
const concerne = x => { const p = lirePrefixe(x); return p && p.len >= 22 && Math.floor(p.val / 1024) === Math.floor(bloc.val / 1024); };
const lire = async f => { const r = await fetch(URL_BASE + f, { signal: AbortSignal.timeout(300e3) }); if (!r.ok) throw new Error(`${f} HTTP ${r.status}`); return zlib.gunzipSync(Buffer.from(await r.arrayBuffer())); };
const garder = b => { const l = []; for (const m of lireMrt(b)) { const annonces = m.annonces.filter(concerne), retraits = m.retraits.filter(concerne); if (annonces.length || retraits.length) l.push({ ...m, annonces, retraits }); } return l; };

const heures = []; for (let m = 16 * 60; m < 22 * 60; m += 5) heures.push(`updates.20080224.${String(Math.floor(m / 60)).padStart(2, '0')}${String(m % 60).padStart(2, '0')}.gz`);
const instantane = lire('bview.20080224.1559.gz').then(garder);
const lots = [];
for (let i = 0; i < heures.length; i += 12) lots.push(...(await Promise.all(heures.slice(i, i + 12).map(f => lire(f).then(garder)))));
const initial = await instantane, messages = lots.flat().sort((a, b) => a.t - b.t);
fs.writeFileSync(path.join(import.meta.dirname, 'youtube-2008.json'), JSON.stringify({ source: 'RIPE NCC RIS, collecteur rrc00, https://data.ris.ripe.net/rrc00/2008.02/', initial, messages }));
console.log(initial.length, 'routes initiales,', messages.length, 'messages');
