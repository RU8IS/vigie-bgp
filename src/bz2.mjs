// Decompression bzip2 (Node ne la fournit pas ; les fichiers de CAIDA l'utilisent).
export function decompresser(buf) {
  let pos = 0, bit = 0;
  const bits = n => { let r = 0; while (n > 0) { const libre = 8 - bit, pris = Math.min(n, libre); r = r * 2 ** pris + ((buf[pos] >> (libre - pris)) & ((1 << pris) - 1)); bit += pris; if (bit === 8) { bit = 0; pos++; } n -= pris; } return r; };
  const sorties = [];
  while (pos < buf.length - 4) {
    if (bits(24) !== 0x425a68) throw new Error('bzip2 : en-tête invalide');
    const max = (bits(8) - 48) * 100000;
    for (;;) {
      const magie = bits(48);
      if (magie === 0x177245385090) { bits(32); if (bit) { bit = 0; pos++; } break; }
      if (magie !== 0x314159265359) throw new Error('bzip2 : bloc invalide');
      sorties.push(bloc(bits, max));
    }
  }
  return Buffer.concat(sorties);
}

function bloc(bits, max) {
  bits(32); bits(1);
  const orig = bits(24), utilises = [], carte = bits(16);
  for (let i = 0; i < 16; i++) if (carte & (0x8000 >> i)) { const c = bits(16); for (let j = 0; j < 16; j++) if (c & (0x8000 >> j)) utilises.push(i * 16 + j); }
  const nb = bits(3), nSel = bits(15), mtfT = [...Array(nb).keys()], sel = [];
  for (let i = 0; i < nSel; i++) { let j = 0; while (bits(1)) j++; const [x] = mtfT.splice(j, 1); mtfT.unshift(x); sel.push(x); }
  const alpha = utilises.length + 2, tables = [];
  for (let t = 0; t < nb; t++) {
    let l = bits(5); const lens = [];
    for (let i = 0; i < alpha; i++) { while (bits(1)) l += bits(1) ? -1 : 1; lens.push(l); }
    const min = Math.min(...lens), maxL = Math.max(...lens), perm = [], limite = [], base = [];
    for (let i = min; i <= maxL; i++) for (let j = 0; j < alpha; j++) if (lens[j] === i) perm.push(j);
    let code = 0, k = 0;
    for (let i = min; i <= maxL; i++) { const c = lens.filter(x => x === i).length; base[i] = code - k; code += c; k += c; limite[i] = code - 1; code *= 2; }
    tables.push({ min, maxL, perm, limite, base });
  }
  const tt = new Uint32Array(max), compte = new Uint32Array(256), mtf = Uint8Array.from(utilises);
  let n = 0, s = 0, reste = 0, T, serie = 0, poids = 1;
  for (;;) {
    if (!reste) { T = tables[sel[s++]]; reste = 50; }
    reste--;
    let l = T.min, c = bits(l);
    while (l > T.maxL || c > T.limite[l]) { c = c * 2 + bits(1); if (++l > 20) throw new Error('bzip2 : code invalide'); }
    const sym = T.perm[c - T.base[l]];
    if (sym < 2) { serie += poids << sym; poids <<= 1; continue; }
    if (serie) { const o = mtf[0]; compte[o] += serie; tt.fill(o, n, n + serie); n += serie; serie = 0; poids = 1; }
    if (sym === alpha - 1) break;
    const i = sym - 1, o = mtf[i]; mtf.copyWithin(1, 0, i); mtf[0] = o; compte[o]++; tt[n++] = o;
  }
  const debut = new Uint32Array(256);
  for (let i = 1; i < 256; i++) debut[i] = debut[i - 1] + compte[i - 1];
  for (let i = 0; i < n; i++) tt[debut[tt[i] & 255]++] |= i << 8;
  const out = []; let p = tt[orig] >>> 8, prec = -1, suite = 0;
  const res = Buffer.allocUnsafe(n * 2 + 1024); let w = 0; let sortie = res;
  const pousser = o => { if (w === sortie.length) { out.push(sortie); sortie = Buffer.allocUnsafe(1 << 20); w = 0; } sortie[w++] = o; };
  for (let i = 0; i < n; i++) {
    const e = tt[p], o = e & 255; p = e >>> 8;
    if (suite === 4) { for (let j = 0; j < o; j++) pousser(prec); suite = 0; prec = -1; continue; }
    if (o === prec) suite++; else { suite = 1; prec = o; }
    pousser(o);
  }
  out.push(sortie.subarray(0, w));
  return Buffer.concat(out);
}
