import test from 'node:test';
import assert from 'node:assert/strict';
import { lirePrefixe, ecrirePrefixe, Table } from '../src/ip.mjs';
import { decompresser } from '../src/bz2.mjs';
import { Rpki, creerSlurm } from '../src/rpki.mjs';
import { Noms, Relations } from '../src/reseaux.mjs';
import { Detecteur } from '../src/detecteur.mjs';
import { simuler } from '../src/simulateur.mjs';
import { rejouer } from '../src/rejeu.mjs';

const BZ2 = 'QlpoOTFBWSZTWSsm52AASubZAAAQQAB/4CKlQAHbgAhTTIxMTEKaZGJiYgmqoJgTJkClVT/Kqab3qqPSMYVCF9qELqoQuFS+Kl58wmQnkJ0J+oT+Qn9hPiE9QnzCfCJ0J0JkJ0J0J0J0J0J0J0J+0ToToToTYToToToTITITIToToToT1CeQnkJ5CZCaibCbCYki2E2ExE2E9qSLYTYTYTRCbCbCbCbCbCbCbCbCe0JsJsJsJkJkJkJkJkJiEyEyE9CRQ0VKn2oQvKhC9qELyoQvahC/i7kinChIFZNzsAA=';
const noms = new Noms('10 VICTIME - Victime Exemple SA, FR\n20 PIRATE - Pirate Corp, BR\n30 VICTIME2 - Victime Exemple Mobile, FR\n40 TRANSIT - Grand Transit, US');
const table = o => { const t = new Table(); for (const [p, a] of Object.entries(o)) t.set(lirePrefixe(p), a); return t; };
const detecteur = (extra = {}) => { const j = []; const d = new Detecteur({ base: table({ '198.18.0.0/16': 10, '2001:db8::/32': 10 }), rpki: new Rpki(), noms, surAlerte: (a, q) => j.push([q, a.prefixe, a.niveau, a.type]), ...extra }); return { d, j }; };
const annoncer = (d, prefixe, chemin, n = 3, t = 1000) => { for (let i = 0; i < n; i++) d.traiter({ t: t + i, pair: `p${i}`, pairAsn: 100 + i, chemin: [100 + i, ...chemin], annonces: [prefixe], retraits: [] }); };

test('préfixes IPv4 et IPv6', () => {
  for (const p of ['198.18.0.0/16', '0.0.0.0/0', '255.255.255.0/24', '2001:db8::/32', '2a02:26f7:c0::/48']) assert.equal(ecrirePrefixe(lirePrefixe(p)), p);
  assert.equal(ecrirePrefixe(lirePrefixe('10.1.2.3/8')), '10.0.0.0/8');
  for (const p of ['300.1.1.1/8', '1.2.3/8', '1.2.3.4/33', 'abc', '1:2:3/32']) assert.equal(lirePrefixe(p), null);
  const t = table({ '10.0.0.0/8': 'a', '10.1.0.0/16': 'b' });
  assert.deepEqual([...t.couvrants(lirePrefixe('10.1.2.0/24'), 24)].map(x => x.valeur), ['b', 'a']);
  assert.equal([...t.couvrants(lirePrefixe('11.0.0.0/24'), 24)].length, 0);
});
test('bzip2', () => {
  const attendu = Array.from({ length: 3000 }, (_, i) => `ligne ${(i + 1) % 37} ${'a'.repeat(36)}\n`).join('');
  assert.equal(decompresser(Buffer.from(BZ2, 'base64')).toString(), attendu);
});
test("validation RPKI de l'origine", () => {
  const r = new Rpki({ roas: [{ prefix: '198.18.0.0/16', asn: 10, maxLength: 20 }, { prefix: '203.0.113.0/24', asn: 0, maxLength: 24 }] }), e = (p, a) => r.origine(lirePrefixe(p), a);
  assert.equal(e('198.18.0.0/16', 10), 'valide'); assert.equal(e('198.18.16.0/20', 10), 'valide');
  assert.equal(e('198.18.1.0/24', 10), 'invalide'); assert.equal(e('198.18.0.0/16', 20), 'invalide');
  assert.equal(e('203.0.113.0/24', 0), 'invalide'); assert.equal(e('192.0.2.0/24', 10), 'inconnu');
});
test('validation ASPA du chemin', () => {
  const r = new Rpki({ aspas: [{ customer_asid: 10, providers: [40] }, { customer_asid: 40, providers: [50] }, { customer_asid: 20, providers: [60] }] });
  assert.equal(r.chemin([50, 40, 10]), 'inconnu');
  assert.equal(r.chemin([60, 20, 40, 10]), 'inconnu');           // montee 10>40, puis descente 20<60 possible par un lien entre pairs
  assert.equal(r.chemin([99, 20, 40, 10]), 'inconnu');
  assert.equal(r.chemin([99, 98, 40, 99, 20, 10]), 'invalide');    // montee 1, descente 3, pour 6 reseaux
  assert.equal(new Rpki({ aspas: [{ customer_asid: 10, providers: [40] }, { customer_asid: 30, providers: [70] }] }).chemin([30, 20, 25, 10]), 'invalide');
});
test('sous-préfixe pirate : alerte, puis fin au retrait', () => {
  const { d, j } = detecteur(); annoncer(d, '198.18.5.0/24', [40, 20]);
  assert.deepEqual(j[0], ['nouvelle', '198.18.5.0/24', 'eleve', 'sous-prefixe']);
  for (let i = 0; i < 3; i++) d.traiter({ t: 1100, pair: `p${i}`, pairAsn: 100 + i, chemin: [], annonces: [], retraits: ['198.18.5.0/24'] });
  assert.equal(j.at(-1)[0], 'fin');
});
test('une annonce contraire à une signature est critique', () => {
  const { d, j } = detecteur({ rpki: new Rpki({ roas: [{ prefix: '198.18.0.0/16', asn: 10, maxLength: 16 }] }) }); annoncer(d, '198.18.5.0/24', [40, 20]); assert.equal(j[0][2], 'critique');
});
test('annonces légitimes : aucune alerte', () => {
  for (const [p, c, extra] of [['198.18.0.0/16', [40, 10]], ['198.18.5.0/24', [40, 10]], ['198.18.5.0/24', [40, 30]], ['198.18.5.0/24', [40, 10, 20]], ['198.18.5.0/24', [40, 20], { rpki: new Rpki({ roas: [{ prefix: '198.18.5.0/24', asn: 20, maxLength: 24 }] }) }], ['192.0.2.0/24', [40, 20]]]) { const { d, j } = detecteur(extra); annoncer(d, p, c, 5); assert.equal(j.length, 0, p + ' ' + c); }
});
test('noms : identifiant technique ignoré, même organisation reconnue', () => {
  const n = new Noms('1 ALPHA-AS Netexemple International, BG\n2 BetaLLC Netexemple International, BG\n3 AS3 Orange S.A., FR\n4 Seul, FR');
  assert.equal(n.memeOrganisation(1, 2), true); assert.equal(n.memeOrganisation(1, 3), false); assert.equal(n.nom(3), 'Orange S.A.'); assert.equal(n.nom(4), 'Seul');
});
test('il faut plusieurs observateurs, sauf pour mes propres réseaux', () => {
  const a = detecteur(); annoncer(a.d, '198.18.5.0/24', [40, 20], 2); assert.equal(a.j.length, 0);
  const b = detecteur({ options: { surveiller: ['AS10'] } }); annoncer(b.d, '198.18.5.0/24', [40, 20], 1); assert.equal(b.j[0][2], 'critique');
  const c = detecteur({ options: { surveiller: ['2001:db8::/32'] } }); annoncer(c.d, '2001:db8:5::/48', [40, 20], 1); assert.equal(c.j.length, 1);
});
test('simulateur : règles commerciales, filtrage et trafic qui suit un voisin détourné', () => {
  // 1 et 2 sont des geants relies entre eux ; 10 est client de 1 ; 20 de 2 ; 3 est client de 1, 4 de 2
  const rel = new Relations('1|2|0\n1|10|-1\n2|20|-1\n1|3|-1\n2|4|-1\n1|5|-1');
  assert.equal(simuler(rel, { victime: 10, attaquant: 20 }).part, 1);
  const memes = simuler(rel, { victime: 10, attaquant: 20, sousPrefixe: false }); assert.equal(memes.detournes, 2); // 2 et 4
  const filtre = simuler(rel, { victime: 10, attaquant: 20, adoptants: 1 }); assert.equal(rel.as[rel.classement()[0]], 1); assert.equal(filtre.detournes, 2);
  assert.equal(simuler(rel, { victime: 10, attaquant: 20, adoptants: 1, protege: false }).part, 1);
  assert.throws(() => simuler(rel, { victime: 999, attaquant: 20 }), /absent/);
});
test('signatures locales : seulement quand l’historique est net', () => {
  const r = creerSlurm({ prefixes: ['198.18.0.0/16', '203.0.113.0/24', '192.0.2.0/24', 'x'], base: table({ '198.18.0.0/16': 10, '203.0.113.0/24': [10, 20] }), rpki: new Rpki() });
  assert.deepEqual(r.slurm.locallyAddedAssertions.prefixAssertions.map(x => [x.asn, x.prefix, x.maxPrefixLength]), [[10, '198.18.0.0/16', 16]]); assert.equal(r.refuses.length, 3);
});
test('YouTube 2008 : détecté en 12 secondes sur les archives réelles', () => {
  const r = rejouer(new Noms('17557 PKTELECOM-AS-PK - Pakistan Telecommunication Company Limited, PK\n36561 YOUTUBE - Google LLC, US')), a = r.journal[0];
  assert.equal(a.prefixe, '208.65.153.0/24'); assert.equal(a.suspect.asn, 17557); assert.equal(Math.round(a.detectee - r.premiere), 12);
  assert.equal(r.journal.filter(x => x.quoi === 'nouvelle').length, 1);
});
