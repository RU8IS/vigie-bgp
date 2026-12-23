// Propagation d'une annonce BGP sur la vraie carte des operateurs, selon les regles commerciales usuelles :
// on prefere une route apprise d'un client, puis d'un pair, puis d'un fournisseur ; a egalite, la plus courte ;
// et on ne transmet a ses pairs et fournisseurs que les routes de ses clients.
export function propager(rel, sources, refuse = () => false) {
  const n = rel.as.length, route = new Int8Array(n).fill(-1), saut = new Int32Array(n).fill(-1), dist = new Int32Array(n).fill(-1), etape = new Int32Array(n).fill(-1);
  const trier = l => l.sort((a, b) => rel.as[a] - rel.as[b]);
  const prendre = (x, par, d) => { route[x] = route[par]; saut[x] = par; dist[x] = d; };
  sources.forEach((s, k) => { route[s] = k; dist[s] = 0; });
  // 1. de client a fournisseur
  let front = [...sources];
  for (let d = 1; front.length; d++) { const suite = []; for (const u of trier(front)) for (const f of rel.fournisseurs[u] ?? []) if (route[f] < 0 && !refuse(f, route[u])) { prendre(f, u, d); suite.push(f); } front = suite; }
  // 2. entre pairs, un seul saut
  const client = []; for (let i = 0; i < n; i++) if (route[i] >= 0) client.push(i);
  const nouveaux = [];
  for (const u of client.sort((a, b) => dist[a] - dist[b] || rel.as[a] - rel.as[b])) for (const p of rel.pairs[u] ?? []) if (route[p] < 0 && !refuse(p, route[u])) { nouveaux.push([p, u]); }
  const vus = new Set(); for (const [p, u] of nouveaux) if (!vus.has(p)) { vus.add(p); prendre(p, u, dist[u] + 1); }
  // 3. de fournisseur a client, du plus court au plus long
  const seaux = []; for (let i = 0; i < n; i++) if (route[i] >= 0) (seaux[dist[i]] ??= []).push(i);
  for (let d = 0; d < seaux.length; d++) for (const u of trier(seaux[d] ?? [])) for (const c of rel.clients[u] ?? []) if (route[c] < 0 && !refuse(c, route[u])) { prendre(c, u, d + 1); (seaux[d + 1] ??= []).push(c); }
  return { route, saut, dist };
}

// Part des reseaux dont le trafic vers la victime finit chez l'attaquant.
// adoptants : les N plus gros operateurs filtrent ; protege : l'adresse a une ROA ou une signature locale
export function simuler(rel, { victime, attaquant, sousPrefixe = true, adoptants = 0, protege = true }) {
  const v = rel.idx.get(victime), a = rel.idx.get(attaquant);
  if (v === undefined || a === undefined) throw new Error(`AS${v === undefined ? victime : attaquant} absent de la carte des opérateurs`);
  if (v === a) throw new Error('La victime et l’attaquant doivent être différents');
  const filtre = new Set(rel.classement().filter(i => i !== a).slice(0, adoptants));
  const n = rel.as.length, sort = new Int8Array(n).fill(-1); // 0 sain, 1 detourne, 2 coupe
  let dist;
  if (sousPrefixe) {
    const pirate = propager(rel, [a], x => x === v || (protege && filtre.has(x)));
    const saine = propager(rel, [v]);
    dist = pirate.dist;
    // Un reseau qui filtre envoie quand meme son trafic a son voisin, qui peut etre detourne : on suit le trajet reel
    sort[v] = 0;
    for (let i = 0; i < n; i++) {
      const pile = []; let x = i;
      while (sort[x] < 0) { if (pirate.route[x] >= 0) { sort[x] = 1; break; } if (saine.saut[x] < 0) { sort[x] = 2; break; } pile.push(x); x = saine.saut[x]; }
      for (const y of pile) sort[y] = sort[x];
    }
  } else {
    const r = propager(rel, [v, a], (x, k) => k === 1 && protege && filtre.has(x));
    dist = r.dist;
    for (let i = 0; i < n; i++) sort[i] = r.route[i] < 0 ? 2 : r.route[i];
  }
  let detournes = 0, total = 0;
  for (let i = 0; i < n; i++) if (i !== v && i !== a && sort[i] !== 2) { total++; if (sort[i] === 1) detournes++; }
  return { detournes, total, part: total ? detournes / total : 0, sort, dist };
}
