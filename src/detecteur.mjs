import { lirePrefixe, ecrirePrefixe } from './ip.mjs';

const TIER1 = new Set([174, 209, 701, 1239, 1299, 2914, 3257, 3320, 3356, 3491, 5511, 6453, 6461, 6762, 6830, 7018, 12956]);
// Reseaux qui annoncent les adresses de leurs clients pour les proteger des attaques par saturation
const ANTI_DDOS = new Set([13335, 19551, 19905, 20940, 32787, 3223, 48851, 198949, 396998, 209242, 12222]);
const reserve = a => !(a > 0) || a === 23456 || (a >= 64496 && a <= 131071) || a >= 4200000000;
const liste = x => (Array.isArray(x) ? x : [x]);
export const NIVEAUX = [['critique', 70], ['eleve', 50], ['surveiller', 30]];

export class Detecteur {
  constructor({ base, rpki, noms, relations = null, options = {}, surAlerte = () => {} }) {
    Object.assign(this, { base, rpki, noms, relations, surAlerte });
    this.o = { pairsMin: 3, seuil: 30, oubliS: 3600, apprentissageS: 86400, surveiller: [], ...options };
    this.suivis = new Map();   // prefixe -> Map(origine -> suivi)
    this.fuites = new Map();   // AS qui fuit -> suivi
    this.alertes = new Map();
    this.stats = { messages: 0, annonces: 0, retraits: 0, rpki: { valide: 0, invalide: 0, inconnu: 0 }, aspaInvalides: 0 };
    this.mienPrefixes = this.o.surveiller.map(String).filter(x => x.includes('/')).map(lirePrefixe).filter(Boolean);
    this.mienAs = new Set(this.o.surveiller.map(String).filter(x => /^(AS)?\d+$/i.test(x)).map(x => Number(x.replace(/^AS/i, ''))));
    this.numero = 0; this.horloge = 0; this.menage = 0;
  }

  traiter({ t, pair, pairAsn, chemin, annonces, retraits }) {
    this.horloge = Math.max(this.horloge, t); this.stats.messages++;
    for (const x of retraits) { this.stats.retraits++; const s = this.suivis.get(x); if (s) for (const c of s.values()) this.#perdre(c, pair, t); }
    if (annonces.length && chemin.length) {
      const net = []; for (const a of chemin) if (!Array.isArray(a) && a !== net.at(-1)) net.push(a);
      const origine = chemin.at(-1);
      if (!Array.isArray(origine) && !reserve(origine)) {
        const aspa = this.rpki.chemin(net);
        if (aspa === 'invalide') this.stats.aspaInvalides++;
        this.#fuite(net, annonces, pair, pairAsn, t);
        for (const x of annonces) this.#annonce(x, origine, net, pair, pairAsn, t, aspa);
      }
    }
    if (t - this.menage > 60) { this.menage = t; this.#nettoyer(t); }
  }

  #annonce(texte, origine, chemin, pair, pairAsn, t, aspa) {
    this.stats.annonces++;
    const p = lirePrefixe(texte);
    if (!p || p.len > (p.v === 4 ? 24 : 48) || p.len < (p.v === 4 ? 8 : 16)) return;
    const etat = this.rpki.origine(p, origine);
    this.stats.rpki[etat]++;
    const dejaSuivi = this.suivis.get(texte);
    if (dejaSuivi) for (const [o, c] of dejaSuivi) if (o !== origine) this.#perdre(c, pair, t);
    const connu = this.base.get(p);
    let type, legitimes, reference = p;
    if (connu !== undefined) {
      if (liste(connu).includes(origine)) return;
      type = 'origine'; legitimes = liste(connu);
    } else {
      for (const { prefixe, valeur } of this.base.couvrants(p, p.len - 1)) {
        if (prefixe.len < (p.v === 4 ? 8 : 16)) break;
        if (liste(valeur).includes(origine)) return;
        if (!legitimes) { type = 'sous-prefixe'; legitimes = liste(valeur); reference = prefixe; }
      }
      if (!legitimes) return; // espace jamais vu : rien a comparer
    }
    if (etat === 'valide') return; // le proprietaire a signe cette annonce
    let s = this.suivis.get(texte); if (!s) this.suivis.set(texte, (s = new Map()));
    let c = s.get(origine);
    if (!c) s.set(origine, (c = { prefixe: texte, p, origine, type, legitimes, reference: ecrirePrefixe(reference), rpki: etat, debut: t, pairs: new Map(), max: 0, chemin, aspa, alerte: null }));
    c.vu = t; c.pairs.set(pair, pairAsn);
    if (chemin.length < c.chemin.length) c.chemin = chemin;
    if (aspa === 'invalide') c.aspa = aspa;
    this.#evaluer(c, t);
  }

  #mien(c) { return c.legitimes.some(a => this.mienAs.has(a)) || this.mienPrefixes.some(m => m.v === c.p.v && ((c.p.len >= m.len && this.#dans(c.p, m)) || (m.len >= c.p.len && this.#dans(m, c.p)))); }
  #dans(petit, grand) { const w = petit.v === 4 ? 32 : 48, d = 2 ** (w - grand.len); return Math.floor(petit.val / d) === Math.floor(grand.val / d); }

  // Score de 0 a 100, avec les raisons en clair
  noter(c) {
    const r = []; let n = 0; const plus = (v, texte) => { n += v; r.push({ points: v, texte }); };
    const { noms } = this, L = c.legitimes[0];
    if (c.type === 'sous-prefixe') plus(45, `Annonce plus précise que ${c.reference} : les routeurs la préfèrent partout`);
    else plus(35, "Une nouvelle origine annonce un préfixe déjà attribué à un autre réseau");
    if (c.rpki === 'invalide') plus(35, 'Contredit une signature RPKI du propriétaire');
    if (c.aspa === 'invalide') plus(15, 'Chemin contraire aux fournisseurs déclarés (ASPA)');
    const as = new Set(c.pairs.values()).size;
    if (as >= 50) plus(15, `Vue par ${as} réseaux`); else if (as >= 10) plus(10, `Vue par ${as} réseaux`);
    if (c.legitimes.some(a => c.chemin.includes(a))) plus(-40, 'Le propriétaire habituel est sur le chemin : probablement un client');
    if (c.legitimes.some(a => noms.memeOrganisation(a, c.origine))) plus(-60, 'Les deux réseaux semblent appartenir à la même organisation');
    else if (this.relations && c.legitimes.some(a => this.relations.lies(a, c.origine))) plus(-30, 'Les deux réseaux sont directement reliés');
    if (ANTI_DDOS.has(c.origine) || c.legitimes.some(a => ANTI_DDOS.has(a))) plus(-45, 'Service anti-saturation connu');
    const pa = noms.pays(L), pb = noms.pays(c.origine);
    if (pa && pb) plus(pa === pb ? -10 : 5, pa === pb ? 'Même pays' : `Pays différents (${pa} et ${pb})`);
    return { score: Math.max(0, Math.min(100, n)), raisons: r };
  }

  #evaluer(c, t) {
    const as = new Set(c.pairs.values()).size;
    const croit = as > c.max; if (croit) c.max = as;
    if (!croit && c.alerte) return;
    const mien = this.#mien(c);
    if (as < (mien ? 1 : this.o.pairsMin)) return;
    const { score, raisons } = this.noter(c);
    const niveau = mien ? 'critique' : NIVEAUX.find(([, s]) => score >= s)?.[0];
    if (!niveau || (!mien && score < this.o.seuil)) return;
    const nouvelle = !c.alerte;
    if (nouvelle) { c.alerte = { id: `${t.toFixed(0)}-${++this.numero}`, debut: c.debut, detectee: t, fin: null }; this.alertes.set(c.alerte.id, c.alerte); }
    else if (Math.floor(Math.log2(as)) === Math.floor(Math.log2(c.alerte.reseaux)) && niveau === c.alerte.niveau) { c.alerte.reseaux = as; return; }
    Object.assign(c.alerte, { type: c.type, niveau, score, raisons, surveille: mien, prefixe: c.prefixe, reference: c.reference, rpki: c.rpki, reseaux: as, chemin: c.chemin,
      suspect: this.noms.fiche(c.origine), legitime: this.noms.fiche(c.legitimes[0]) });
    this.surAlerte(c.alerte, nouvelle ? 'nouvelle' : 'maj');
  }

  #perdre(c, pair, t) {
    if (!c.pairs.delete(pair) || c.pairs.size) return;
    this.#oublier(c, t);
  }
  #oublier(c, t) {
    const s = this.suivis.get(c.prefixe); s?.delete(c.origine); if (s && !s.size) this.suivis.delete(c.prefixe);
    if (c.alerte && !c.alerte.fin) { c.alerte.fin = t; this.surAlerte(c.alerte, 'fin'); }
  }

  // Fuite de route : un reseau client relie deux geants entre eux (tier 1, client, tier 1)
  #fuite(ch, annonces, pair, pairAsn, t) {
    if (!this.relations) return;
    for (let i = 1; i < ch.length - 1; i++) {
      const x = ch[i];
      if (TIER1.has(x) || !TIER1.has(ch[i - 1]) || !TIER1.has(ch[i + 1])) continue;
      if (!this.relations.fournit(ch[i - 1], x) || !this.relations.fournit(ch[i + 1], x)) continue;
      let f = this.fuites.get(x);
      if (!f) this.fuites.set(x, (f = { debut: t, prefixes: new Set(), pairs: new Set(), alerte: null }));
      f.vu = t; f.pairs.add(pairAsn); for (const a of annonces) if (f.prefixes.size < 5000) f.prefixes.add(a);
      if (!f.alerte && f.prefixes.size >= 20 && f.pairs.size >= 5) {
        f.alerte = { id: `${t.toFixed(0)}-${++this.numero}`, type: 'fuite', niveau: 'surveiller', score: 40, debut: f.debut, detectee: t, fin: null, prefixe: annonces[0], reseaux: f.pairs.size, chemin: ch, rpki: 'inconnu',
          suspect: this.noms.fiche(x), legitime: this.noms.fiche(ch.at(-1)), raisons: [{ points: 40, texte: `Fait transiter ${f.prefixes.size} préfixes ou plus entre deux opérateurs mondiaux dont il est le client` }] };
        this.alertes.set(f.alerte.id, f.alerte); this.surAlerte(f.alerte, 'nouvelle');
      }
      return;
    }
  }

  #nettoyer(t) {
    for (const s of [...this.suivis.values()]) for (const c of [...s.values()]) {
      if (!c.alerte && t - c.vu > this.o.oubliS) this.#oublier(c, t);
      else if (t - c.debut > this.o.apprentissageS && !this.#mien(c)) { // une annonce stable un jour entier entre dans la reference
        const k = this.base.get(c.p); this.base.set(c.p, k === undefined ? c.origine : [...liste(k), c.origine]); this.#oublier(c, t);
      }
    }
    for (const [x, f] of this.fuites) if (t - f.vu > this.o.oubliS) { if (f.alerte) { f.alerte.fin = t; this.surAlerte(f.alerte, 'fin'); } this.fuites.delete(x); }
    if (this.alertes.size > 2000) for (const [id, a] of this.alertes) { if (this.alertes.size <= 1500) break; if (a.fin) this.alertes.delete(id); }
  }
}
