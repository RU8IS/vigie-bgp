// Lecture des archives MRT (RFC 6396) : TABLE_DUMP et TABLE_DUMP_V2 (instantanes) et BGP4MP (messages), AS sur 2 ou 4 octets, IPv4.
function lirePrefixes(b, p, fin) {
  const r = [];
  while (p < fin) { const len = b[p++], n = Math.ceil(len / 8), o = [0, 0, 0, 0]; for (let i = 0; i < n; i++) o[i] = b[p++]; r.push(`${o.join('.')}/${len}`); }
  return r;
}
function lireChemin(b, p, fin, t) {
  while (p < fin) {
    const drap = b[p], type = b[p + 1]; let len;
    if (drap & 0x10) { len = b.readUInt16BE(p + 2); p += 4; } else { len = b[p + 2]; p += 3; }
    if (type === 2) {
      const chemin = []; let q = p;
      while (q < p + len) { const seg = b[q], n = b[q + 1]; q += 2; const l = []; for (let i = 0; i < n; i++, q += t) l.push(t === 4 ? b.readUInt32BE(q) : b.readUInt16BE(q)); if (seg === 2) chemin.push(...l); else chemin.push(l); }
      return chemin;
    }
    p += len;
  }
  return [];
}
const ip4 = (b, p) => `${b[p]}.${b[p + 1]}.${b[p + 2]}.${b[p + 3]}`;

export function* lireMrt(b) {
  let p = 0, pairsV2 = [];
  while (p + 12 <= b.length) {
    const t = b.readUInt32BE(p), type = b.readUInt16BE(p + 4), sous = b.readUInt16BE(p + 6), len = b.readUInt32BE(p + 8);
    let q = p + 12; const fin = q + len; p = fin;
    if (fin > b.length) return;
    if (type === 12 && sous === 1) { // TABLE_DUMP IPv4
      const prefixe = `${ip4(b, q + 4)}/${b[q + 8]}`, pair = ip4(b, q + 14), pairAsn = b.readUInt16BE(q + 18), nAttr = b.readUInt16BE(q + 20);
      yield { t, pair, pairAsn, chemin: lireChemin(b, q + 22, q + 22 + nAttr, 2), annonces: [prefixe], retraits: [], instantane: true };
    } else if (type === 13 && sous === 1) { // TABLE_DUMP_V2 : liste des routeurs observateurs
      q += 4; q += 2 + b.readUInt16BE(q);
      const n = b.readUInt16BE(q); q += 2; pairsV2 = [];
      for (let i = 0; i < n; i++) {
        const tp = b[q]; q += 5;
        const pair = tp & 1 ? b.subarray(q, q + 16).toString('hex') : ip4(b, q); q += tp & 1 ? 16 : 4;
        const pairAsn = tp & 2 ? b.readUInt32BE(q) : b.readUInt16BE(q); q += tp & 2 ? 4 : 2;
        pairsV2.push({ pair, pairAsn });
      }
    } else if (type === 13 && sous === 2) { // TABLE_DUMP_V2 : un prefixe IPv4 et toutes ses routes
      q += 4; const [prefixe] = lirePrefixes(b, q, q + 1); q += 1 + Math.ceil(b[q] / 8);
      const n = b.readUInt16BE(q); q += 2;
      for (let i = 0; i < n; i++) { const { pair, pairAsn } = pairsV2[b.readUInt16BE(q)], a = b.readUInt16BE(q + 6); q += 8; yield { t, pair, pairAsn, chemin: lireChemin(b, q, q + a, 4), annonces: [prefixe], retraits: [], instantane: true }; q += a; }
    } else if (type === 16 && (sous === 1 || sous === 4)) { // BGP4MP message
      const taille = sous === 4 ? 4 : 2;
      const pairAsn = taille === 4 ? b.readUInt32BE(q) : b.readUInt16BE(q); q += 2 * taille + 2;
      const afi = b.readUInt16BE(q); q += 2;
      if (afi !== 1) continue;
      const pair = ip4(b, q); q += 8 + 16;
      const typeBgp = b[q + 2]; q += 3;
      if (typeBgp !== 2) continue;
      const nRet = b.readUInt16BE(q); q += 2;
      const retraits = lirePrefixes(b, q, q + nRet); q += nRet;
      const nAttr = b.readUInt16BE(q); q += 2;
      const chemin = lireChemin(b, q, q + nAttr, taille); q += nAttr;
      yield { t, pair, pairAsn, chemin, annonces: lirePrefixes(b, q, fin), retraits };
    }
  }
}
