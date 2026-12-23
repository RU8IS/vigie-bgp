// Un prefixe devient { v, val, len }. val tient dans un nombre JavaScript :
// 32 bits en IPv4, les 48 premiers bits en IPv6 (au-dela de /48, rien n'est route mondialement).
export const LARGEUR = { 4: 32, 6: 48 };
const P2 = Array.from({ length: 49 }, (_, i) => 2 ** i);

export function lirePrefixe(texte) {
  const s = texte.indexOf('/');
  const ip = s < 0 ? texte : texte.slice(0, s);
  const v = ip.includes(':') ? 6 : 4;
  const len = s < 0 ? (v === 4 ? 32 : 128) : Number(texte.slice(s + 1));
  if (!Number.isInteger(len) || len < 0) return null;
  let val = 0;
  if (v === 4) {
    const o = ip.split('.');
    if (o.length !== 4 || len > 32) return null;
    for (const x of o) { if (!/^\d{1,3}$/.test(x) || +x > 255) return null; val = val * 256 + +x; }
  } else {
    if (len > 128 || !/^[0-9a-f:.]+$/i.test(ip)) return null;
    const [a, b] = ip.split('::');
    const g = a ? a.split(':') : [];
    if (b === undefined && g.length !== 8) return null;
    if (b !== undefined) { const d = b ? b.split(':') : []; while (g.length + d.length < 8) g.push('0'); g.push(...d); }
    for (let i = 0; i < 3; i++) val = val * 65536 + parseInt(g[i] || '0', 16);
  }
  const w = LARGEUR[v];
  if (len < w) val -= val % P2[w - len];
  return { v, val, len };
}

export function ecrirePrefixe({ v, val, len }) {
  if (v === 4) return `${[24, 16, 8, 0].map(d => Math.floor(val / P2[d]) % 256).join('.')}/${len}`;
  const g = [32, 16, 0].map(d => (Math.floor(val / P2[d]) % 65536).toString(16));
  while (g.length > 1 && g.at(-1) === '0') g.pop();
  return `${g.join(':')}::/${len}`;
}

// Table de prefixes : une Map par longueur. La cle est le prefixe sans ses bits d'hote.
export class Table {
  #m = { 4: [], 6: [] };
  taille = 0;
  get({ v, val, len }) { return this.#m[v][len]?.get(Math.floor(val / P2[LARGEUR[v] - len])); }
  set({ v, val, len }, x) {
    const m = (this.#m[v][len] ??= new Map()), k = Math.floor(val / P2[LARGEUR[v] - len]);
    if (!m.has(k)) this.taille++;
    m.set(k, x);
  }
  // Du plus precis au plus large, en commencant a la longueur "de"
  *couvrants({ v, val }, de) {
    for (let l = Math.min(de, LARGEUR[v]); l >= 0; l--) {
      const x = this.#m[v][l]?.get(Math.floor(val / P2[LARGEUR[v] - l]));
      if (x !== undefined) yield { prefixe: { v, val: l ? val - (val % P2[LARGEUR[v] - l]) : 0, len: l }, valeur: x };
    }
  }
  *entrees() {
    for (const v of [4, 6]) for (let l = 0; l <= LARGEUR[v]; l++) for (const [k, x] of this.#m[v][l] ?? []) yield { prefixe: { v, val: k * P2[LARGEUR[v] - l], len: l }, valeur: x };
  }
}
