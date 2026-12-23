import { Table, lirePrefixe, ecrirePrefixe } from './ip.mjs';

// Validation de l'origine (RFC 6811) et du chemin (ASPA, algorithme "downstream" du brouillon IETF)
export class Rpki {
  roas = new Table(); aspa = new Map(); nombre = 0;
  constructor(json = {}) {
    for (const r of json.roas ?? []) this.ajouter(r.prefix, Number(String(r.asn).replace(/^AS/i, '')), r.maxLength);
    for (const a of json.aspas ?? []) this.aspa.set(Number(a.customer_asid), new Set((a.providers ?? []).map(Number)));
  }
  ajouter(prefixe, asn, maxLen) {
    const p = typeof prefixe === 'string' ? lirePrefixe(prefixe) : prefixe;
    if (!p) return;
    const l = this.roas.get(p);
    if (l) l.push(asn, maxLen ?? p.len); else this.roas.set(p, [asn, maxLen ?? p.len]);
    this.nombre++;
  }
  // "valide", "invalide" ou "inconnu"
  origine(p, asn) {
    let couvert = false;
    for (const { valeur: l } of this.roas.couvrants(p, p.len)) {
      couvert = true;
      for (let i = 0; i < l.length; i += 2) if (l[i] === asn && asn !== 0 && p.len <= l[i + 1]) return 'valide';
    }
    return couvert ? 'invalide' : 'inconnu';
  }
  // chemin sans repetitions, du collecteur vers l'origine
  chemin(chemin) {
    const n = chemin.length;
    if (n < 3 || !this.aspa.size) return 'inconnu';
    const as = i => chemin[n - i]; // as(1) = origine
    const refuse = (client, fournisseur) => { const f = this.aspa.get(client); return f ? !f.has(fournisseur) : false; };
    let montee = n, descente = n;
    for (let i = 1; i < n; i++) if (refuse(as(i), as(i + 1))) { montee = i; break; }
    for (let j = n; j > 1; j--) if (refuse(as(j), as(j - 1))) { descente = n - j + 1; break; }
    return montee + descente < n ? 'invalide' : 'inconnu';
  }
}

// Signatures locales au format SLURM (RFC 8416), lues par Routinator, FORT et StayRTR.
// On ne signe que ce qui est demande, que si l'historique est net, et que si aucune ROA officielle n'existe.
export function creerSlurm({ prefixes, base, rpki }) {
  const ajoutes = [], refuses = [];
  for (const texte of prefixes) {
    const p = lirePrefixe(texte);
    if (!p) { refuses.push({ prefixe: texte, raison: 'préfixe illisible' }); continue; }
    const o = base.get(p);
    if (o === undefined) refuses.push({ prefixe: texte, raison: "absent de l'historique" });
    else if (Array.isArray(o)) refuses.push({ prefixe: texte, raison: `plusieurs origines connues (${o.map(x => 'AS' + x).join(', ')})` });
    else if (rpki.origine(p, o) !== 'inconnu') refuses.push({ prefixe: texte, raison: 'déjà couvert par une ROA officielle' });
    else ajoutes.push({ asn: o, prefix: ecrirePrefixe(p), maxPrefixLength: p.len, comment: 'Vigie BGP : origine observée, à relire avant usage' });
  }
  return { slurm: { slurmVersion: 1, validationOutputFilters: { prefixFilters: [], bgpsecFilters: [] }, locallyAddedAssertions: { prefixAssertions: ajoutes, bgpsecAssertions: [] } }, refuses };
}
