#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { Donnees } from './donnees.mjs';

const AIDE = `Vigie BGP

  vigie-bgp serveur                                  surveille Internet en direct, avec l'interface web
  vigie-bgp simuler <victime> <attaquant> [N]        simule un détournement, N opérateurs filtrent
  vigie-bgp slurm <préfixe> [préfixe...]             crée des signatures locales (SLURM, RFC 8416)
  vigie-bgp rejeu                                    rejoue le détournement de YouTube de 2008

Options : --config <fichier>   (par défaut : config.json s'il existe)`;

const args = process.argv.slice(2), i = args.indexOf('--config');
const fichier = i >= 0 ? args.splice(i, 2)[1] : 'config.json';
if (i >= 0 && !fs.existsSync(fichier)) { console.error(`Configuration introuvable : ${fichier}`); process.exit(1); }
const config = { adresse: '127.0.0.1', port: 8179, donnees: path.join(import.meta.dirname, '../donnees'), ...(fs.existsSync(fichier) ? JSON.parse(fs.readFileSync(fichier, 'utf8')) : {}) };
const journal = x => console.error(`${new Date().toISOString().slice(11, 19)} ${x}`);
const donnees = new Donnees(config.donnees, journal);
const [commande, ...reste] = args;

if (commande === 'serveur') {
  const { demarrer } = await import('./serveur.mjs');
  const arreter = await demarrer({ donnees, config, journal });
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { arreter(); process.exit(0); });
} else if (commande === 'simuler' && reste.length >= 2) {
  const { simuler } = await import('./simulateur.mjs');
  const [rel, noms] = await Promise.all([donnees.relations(), donnees.noms()]);
  const [victime, attaquant, n] = reste.map(x => Number(x.replace(/^AS/i, '')));
  for (const adoptants of n === undefined ? [0, 10, 50, 100, 250, 500, 1000, 2000] : [n]) { const s = simuler(rel, { victime, attaquant, adoptants }); console.log(`${String(adoptants).padStart(5)} opérateurs filtrent : ${(s.part * 100).toFixed(1)} % des réseaux envoient le trafic de ${noms.nom(victime)} vers ${noms.nom(attaquant)}`); }
} else if (commande === 'slurm' && reste.length) {
  const { creerSlurm } = await import('./rpki.mjs');
  const [base, rpki] = await Promise.all([donnees.base(), donnees.rpki()]);
  const r = creerSlurm({ prefixes: reste, base, rpki });
  for (const x of r.refuses) journal(`refusé : ${x.prefixe}, ${x.raison}`);
  console.log(JSON.stringify(r.slurm, null, 2));
} else if (commande === 'rejeu') {
  const { rejouer } = await import('./rejeu.mjs');
  const r = rejouer(await donnees.noms()), h = t => new Date(t * 1000).toISOString().slice(11, 19);
  console.log(`${h(r.premiere)}  première annonce suspecte`);
  for (const a of r.journal) if (a.quoi !== 'maj') console.log(`${h(a.fin ?? a.detectee)}  ${a.quoi === 'fin' ? 'fin' : 'ALERTE'} : ${a.prefixe} annoncé par AS${a.suspect.asn} ${a.suspect.nom}`);
} else { console.log(AIDE); process.exitCode = commande ? 1 : 0; }
