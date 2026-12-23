# Vigie BGP

**Voir les détournements d'Internet en direct, et s'en protéger.**

[English](README.md) · [Guide d'installation](docs/INSTALLATION.md)

![Capture de Vigie rejouant le détournement de YouTube de 2008](docs/youtube-2008.png)

Internet relie environ 82 000 réseaux. Pour savoir par où passer, ils s'annoncent leurs adresses avec un protocole, BGP, qui ne vérifie pas à lui seul si une annonce est vraie. Un réseau peut donc, par erreur ou exprès, attirer le trafic d'un autre.

Vigie écoute les annonces mondiales, repère celles qui ne collent pas, explique pourquoi, et aide à filtrer les fausses.

## Ce que ça donne

**Le détournement de YouTube du 24 février 2008**, rejoué avec les archives brutes du RIPE RIS :

| Heure UTC | Événement |
|---|---|
| 18:47:57 | Pakistan Telecom annonce une adresse de YouTube |
| 18:48:09 | **Vigie donne l'alerte, 12 secondes plus tard** |
| 18:48:29 | Les 11 réseaux observateurs sont tous détournés |
| 20:07:25 | YouTube réplique, au bout de 79 minutes |

**La même attaque, simulée** sur la carte réelle des opérateurs (décembre 2026), quand l'adresse visée est signée :

| Gros opérateurs qui filtrent | Réseaux détournés |
|---:|---:|
| 0 | 100 % |
| 100 | 85,9 % |
| 500 | 62,8 % |
| 1 000 | 1,9 % |
| 2 000 | 0,6 % |

| Personne ne filtre | 2 000 opérateurs filtrent |
|---|---|
| ![Simulation sans filtrage](docs/simulation-sans-filtrage.png) | ![Simulation avec filtrage](docs/simulation-avec-filtrage.png) |

Sorties brutes : [tests](docs/preuves/tests.txt), [rejeu](docs/preuves/rejeu-youtube-2008.txt), [simulation](docs/preuves/simulation.txt), [direct](docs/preuves/direct.txt).

Pour refaire ces mesures : `node src/cli.mjs rejeu` et `node src/cli.mjs simuler AS43515 AS17557`.

## Essayer

Il faut [Node.js](https://nodejs.org) 22 ou plus. Rien d'autre à installer.

```sh
node src/cli.mjs serveur
```

Puis ouvre http://127.0.0.1:8179. Le premier lancement télécharge environ 130 Mo de données publiques.

## Comment ça marche

1. **Référence.** Vigie charge qui annonce quoi habituellement : 1,4 million de préfixes vus par le RIPE RIS.
2. **Direct.** Chaque annonce mondiale est comparée à cette référence, soit plusieurs milliers de messages par seconde.
3. **Score expliqué.** Annonce plus précise que la vraie, signature RPKI contredite, chemin contraire aux déclarations ASPA, ampleur : chaque point est justifié. Les cas banals (client, même organisation, service anti-saturation) font baisser le score.
4. **Protection.** 26 % des préfixes routés n'ont aucune signature, donc le filtrage habituel ne peut rien pour eux. Vigie propose des signatures locales tirées de l'historique, au format standard SLURM (RFC 8416), que Routinator, StayRTR et FORT savent lire.

## Ce que Vigie ne fait pas

- Une alerte est un écart à vérifier, **pas la preuve d'une attaque** : beaucoup viennent de changements légitimes.
- Un pirate qui garde le vrai propriétaire en bout de chemin échappe à la détection d'origine. ASPA aide, mais peu de réseaux le déclarent.
- Un détournement très local peut rester invisible des observateurs du RIPE.
- La simulation suit des règles commerciales simplifiées. Elle donne un ordre de grandeur, pas une prédiction.
- Les pays affichés sont ceux d'enregistrement des réseaux, pas leur position physique.
- Projet jeune : il n'a été audité par personne et n'a pas encore tourné en production.

## Déjà existant

Vigie s'appuie sur des idées connues et ne prétend pas les avoir inventées. [BGPalerter](https://github.com/nttgin/BGPalerter) surveille ses propres préfixes, [ARTEMIS](https://github.com/FORTH-ICS-INSPIRE/artemis) détecte et atténue les détournements. L'apport de Vigie est de réunir au même endroit la vue mondiale expliquée, le rejeu, la simulation et les signatures locales, sans dépendance.

## Développer

```sh
node --test                     # les tests
node exemples/extraire-youtube-2008.mjs   # refait le jeu de données de 2008
```

## Données

[RIPE NCC RIS](https://ris.ripe.net), [CAIDA AS Relationships](https://www.caida.org/catalog/datasets/as-relationships/), [rpki-client](https://console.rpki-client.org), [Natural Earth](https://www.naturalearthdata.com). Chaque source garde ses propres conditions d'utilisation. Elles sont téléchargées au lancement et ne sont pas redistribuées ici, sauf l'extrait de 2008.

Licence [MIT](LICENSE).
