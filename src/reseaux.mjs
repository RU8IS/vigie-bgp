// Noms des reseaux (RIPE NCC) et liens commerciaux entre reseaux (CAIDA)
const VIDES = new Set('the inc llc ltd limited corp corporation company group gmbh sarl telecom telecommunication telecommunications network networks internet university national ministry global data online digital communications services service technology technologies international private public asn autonomous system'.split(' '));

export class Noms {
  m = new Map();
  constructor(texte = '') {
    for (const l of texte.split('\n')) {
      const i = l.indexOf(' '); if (i < 1) continue;
      const v = l.lastIndexOf(', '), fin = l.slice(v + 2).trim();
      const pays = v > i && /^[A-Z]{2}$/.test(fin) ? fin : null;
      this.m.set(Number(l.slice(0, i)), { nom: l.slice(i + 1, pays ? v : undefined).trim(), pays });
    }
  }
  pays(a) { return this.m.get(a)?.pays ?? null; }
  nom(a) { const n = this.m.get(a)?.nom; if (!n) return `AS${a}`; const i = n.indexOf(' - '); return i > 0 ? n.slice(i + 3) : n.replace(/^\S+ (?=\S)/, ''); }
  fiche(a) { return { asn: a, nom: this.nom(a), pays: this.pays(a) }; }
  #cle(a) { return this.m.has(a) ? this.nom(a).toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).find(x => x.length >= 4 && !VIDES.has(x)) : undefined; }
  memeOrganisation(a, b) { const x = this.#cle(a); return x !== undefined && x === this.#cle(b); }
}

export class Relations {
  constructor(texte) {
    const idx = new Map(), as = []; const id = a => { let i = idx.get(a); if (i === undefined) { idx.set(a, (i = as.length)); as.push(a); } return i; };
    const clients = [], fournisseurs = [], pairs = []; const lier = (t, a, b) => (t[a] ??= []).push(b);
    for (const l of texte.split('\n')) {
      if (!l || l[0] === '#') continue;
      const [x, y, r] = l.split('|').map(Number), a = id(x), b = id(y);
      if (r === -1) { lier(clients, a, b); lier(fournisseurs, b, a); } else if (r === 0) { lier(pairs, a, b); lier(pairs, b, a); }
    }
    Object.assign(this, { idx, as, clients, fournisseurs, pairs });
  }
  fournit(a, b) { const x = this.idx.get(a), y = this.idx.get(b); return x !== undefined && y !== undefined && !!this.fournisseurs[y]?.includes(x); }
  lies(a, b) { const x = this.idx.get(a), y = this.idx.get(b); return x !== undefined && y !== undefined && !!(this.fournisseurs[y]?.includes(x) || this.fournisseurs[x]?.includes(y) || this.pairs[x]?.includes(y)); }
  // Les plus gros operateurs de transit d'abord
  classement() { return (this.rang ??= this.as.map((_, i) => i).filter(i => this.clients[i]).sort((a, b) => this.clients[b].length - this.clients[a].length || this.as[a] - this.as[b])); }
}
