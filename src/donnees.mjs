import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Table, lirePrefixe } from './ip.mjs';
import { decompresser } from './bz2.mjs';
import { Rpki } from './rpki.mjs';
import { Noms, Relations } from './reseaux.mjs';

const H = 3600e3;
export const SOURCES = {
  base4: ['https://www.ris.ripe.net/dumps/riswhoisdump.IPv4.gz', 8 * H],
  base6: ['https://www.ris.ripe.net/dumps/riswhoisdump.IPv6.gz', 8 * H],
  noms: ['https://ftp.ripe.net/ripe/asnames/asn.txt', 168 * H],
  rpki: ['https://console.rpki-client.org/vrps.json', H],
  carte: ['https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson', 8760 * H],
};
const CAIDA = 'https://publicdata.caida.org/datasets/as-relationships/serial-1/';

export class Donnees {
  constructor(dossier, journal = () => {}) { this.dossier = dossier; this.journal = journal; fs.mkdirSync(dossier, { recursive: true }); }
  async #telecharger(url) {
    const r = await fetch(url, { signal: AbortSignal.timeout(300e3), headers: { 'user-agent': 'vigie-bgp' } });
    if (!r.ok) throw new Error(`${url} : HTTP ${r.status}`);
    return Buffer.from(await r.arrayBuffer());
  }
  async lire(nom, url = SOURCES[nom][0], age = SOURCES[nom][1], preparer = x => x) {
    const f = path.join(this.dossier, nom), st = fs.statSync(f, { throwIfNoEntry: false });
    if (st && Date.now() - st.mtimeMs < age) return fs.readFileSync(f);
    try {
      this.journal(`téléchargement : ${nom}`);
      const b = preparer(await this.#telecharger(typeof url === 'function' ? await url() : url));
      fs.writeFileSync(f + '.tmp', b); fs.renameSync(f + '.tmp', f);
      return b;
    } catch (e) {
      if (!st) throw e;
      this.journal(`${nom} : ${e.message}. Je garde la copie du ${st.mtime.toLocaleString('fr-FR')}`);
      return fs.readFileSync(f);
    }
  }
  // Reference : qui annonce quoi, vu par au moins "min" routeurs du RIPE RIS
  async base(min = 10) {
    const t = new Table();
    for (const nom of ['base4', 'base6']) {
      const b = await this.lire(nom);
      for (const l of zlib.gunzipSync(b).toString('latin1').split('\n')) {
        if (!l || l[0] === '%' || l[0] === '{') continue;
        const [o, p, vu] = l.split('\t'), a = Number(o);
        if (!(a > 0) || Number(vu) < min) continue;
        const x = lirePrefixe(p); if (!x || !x.len || x.len > (x.v === 4 ? 24 : 48)) continue;
        const k = t.get(x); t.set(x, k === undefined ? a : Array.isArray(k) ? [...k, a] : [k, a]);
      }
    }
    return t;
  }
  async noms() { return new Noms((await this.lire('noms')).toString('utf8')); }
  async rpki() { return new Rpki(JSON.parse((await this.lire('rpki')).toString('utf8'))); }
  async relations() {
    const dernier = async () => { const p = (await this.#telecharger(CAIDA)).toString(); const f = [...p.matchAll(/href="(\d{8}\.as-rel\.txt\.bz2)"/g)].map(m => m[1]).sort().at(-1); if (!f) throw new Error('CAIDA : fichier introuvable'); return CAIDA + f; };
    return new Relations((await this.lire('relations', dernier, 720 * H, decompresser)).toString('latin1'));
  }
  async carte() { return JSON.parse((await this.lire('carte')).toString('utf8')); }
}
