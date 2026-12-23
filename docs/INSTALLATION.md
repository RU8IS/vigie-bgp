# Installer Vigie BGP dans une infrastructure

[English version](INSTALL.md)

Trois étapes, de la moins risquée à la plus engageante. On peut s'arrêter à la première.

1. **Observer** : Vigie écoute et alerte. Rien ne change sur le réseau.
2. **Filtrer** : les routeurs rejettent les annonces contraires aux signatures officielles (RPKI).
3. **Compléter** : des signatures locales protègent les adresses importantes que leur propriétaire n'a pas signées.

```
flux mondial RIPE RIS  ->  Vigie BGP  ->  validateur RPKI  ->  routeurs
      (lecture)          alertes, SLURM   Routinator, FORT,     rejet des
                                          StayRTR               annonces fausses
```

**État des essais.** Vigie a été testé sur Windows 11 avec Node.js 26. Le service systemd, l'image Docker et les exemples de routeurs de ce guide n'ont pas encore été essayés sur du matériel : passe par une maquette avant la production.

## Étape 1 : observer

Il faut Node.js 22 ou plus, 1 Go de mémoire libre et un accès sortant en HTTPS. Aucun port n'est à ouvrir depuis Internet.

### Serveur Linux

```sh
sudo cp -r vigie-bgp /opt/vigie-bgp
sudo mkdir -p /etc/vigie-bgp
sudo cp /opt/vigie-bgp/deploy/config.exemple.json /etc/vigie-bgp/config.json
sudo cp /opt/vigie-bgp/deploy/vigie-bgp.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now vigie-bgp
curl http://127.0.0.1:8179/sante
```

Remplace d'abord, dans `/etc/vigie-bgp/config.json`, les valeurs d'exemple de `surveiller` par tes propres numéros d'AS et préfixes.

### Docker

```sh
docker compose up -d
```

### Réglages

| Clé | Rôle |
|---|---|
| `detection.surveiller` | Tes AS et préfixes. Le moindre écart devient critique, même vu par un seul réseau. |
| `detection.pairsMin` | Nombre de réseaux qui doivent voir l'annonce avant d'alerter (3 par défaut). |
| `detection.seuil` | Score minimal d'une alerte, sur 100 (30 par défaut). |
| `webhook` | Adresse HTTPS qui reçoit chaque alerte en JSON, avec un champ `text` lisible. |
| `webhookNiveau` | Niveau minimal envoyé : `surveiller`, `eleve` ou `critique`. |
| `journal` | Fichier où chaque événement est ajouté, une ligne JSON par événement. |
| `signer` | Préfixes à publier dans `/slurm.json` (étape 3). |

### Supervision

`/metrics` parle le format Prometheus, `/sante` répond 503 si le flux mondial est coupé.

```yaml
scrape_configs:
  - job_name: vigie-bgp
    static_configs: [{ targets: ["127.0.0.1:8179"] }]
```

L'interface n'a pas de mot de passe. Garde-la sur `127.0.0.1` et place devant un proxy avec authentification (nginx, Caddy) pour la partager.

## Étape 2 : filtrer avec les signatures officielles

Installe un validateur, par exemple Routinator, qui fournit les signatures aux routeurs par le protocole RTR :

```sh
routinator server --rtr 192.0.2.10:3323
```

Garde deux validateurs en production : si le seul validateur tombe, les routeurs finissent par tout considérer comme inconnu, donc par tout accepter.

Commence par **compter** les annonces invalides avant de les rejeter, puis rejette-les sur un seul voisin, puis sur tous.

### FRRouting

Ajoute `-M rpki` aux options de `bgpd` dans `/etc/frr/daemons`, puis :

```
rpki
 rpki cache tcp 192.0.2.10 3323 preference 1
exit
!
route-map ENTREE deny 10
 match rpki invalid
exit
route-map ENTREE permit 20
exit
!
router bgp 64500
 address-family ipv4 unicast
  neighbor 198.51.100.1 route-map ENTREE in
```

Contrôle : `show rpki cache-connection`, puis `show bgp ipv4 unicast rpki invalid`.

### BIRD 2

```
roa4 table roa_v4;
roa6 table roa_v6;

protocol rpki validateur {
  roa4 { table roa_v4; };
  roa6 { table roa_v6; };
  remote "192.0.2.10" port 3323;
}

filter entree_v4 {
  if roa_check(roa_v4, net, bgp_path.last_nonaggregated) = ROA_INVALID then reject;
  accept;
}
```

### Cisco IOS XE

```
router bgp 64500
 bgp rpki server tcp 192.0.2.10 port 3323 refresh 600
!
route-map ENTREE deny 10
 match rpki invalid
route-map ENTREE permit 20
```

### Juniper Junos

```
set routing-options validation group rpki session 192.0.2.10 port 3323
set policy-options policy-statement ENTREE term invalides from protocol bgp
set policy-options policy-statement ENTREE term invalides from validation-database invalid
set policy-options policy-statement ENTREE term invalides then validation-state invalid
set policy-options policy-statement ENTREE term invalides then reject
```

Ces règles s'ajoutent à la politique d'entrée existante, elles ne la remplacent pas.

## Étape 3 : compléter avec des signatures locales

Une signature locale dit à **tes** routeurs : « cette adresse vient toujours de ce réseau ». Elle ne concerne que toi et suit le format standard SLURM ([RFC 8416](https://www.rfc-editor.org/rfc/rfc8416)).

```sh
node src/cli.mjs slurm 192.0.2.0/24 198.51.100.0/24 > slurm.json
```

Vigie refuse un préfixe absent de l'historique, annoncé par plusieurs réseaux, ou déjà signé officiellement. **Relis le fichier**, puis donne-le au validateur :

```sh
routinator --exceptions /etc/vigie-bgp/slurm.json server --rtr 192.0.2.10:3323
stayrtr -slurm /etc/vigie-bgp/slurm.json
fort --slurm=/etc/vigie-bgp/slurm.json
```

### Le risque à connaître

Si le vrai propriétaire change d'hébergeur ou découpe son bloc, ta signature locale fera rejeter sa nouvelle annonce **légitime** : tu perdras l'accès à ce réseau. Donc :

- signe seulement les quelques adresses dont tu dépends vraiment (DNS, paiement, partenaires) ;
- préviens le propriétaire et demande-lui une ROA officielle, qui protège tout le monde ;
- relis la liste chaque mois, et retire une entrée dès qu'une ROA existe ;
- ne branche jamais une mise à jour automatique du fichier sans relecture.

Pour revenir en arrière, retire l'entrée du fichier et enregistre un fichier SLURM valide. Avec Routinator, supprimer le fichier ne suffit pas : l'ancienne version reste active.

## Et pour ses propres adresses ?

Crée des ROA officielles chez ton registre (RIPE NCC en Europe). C'est gratuit pour ses membres et c'est la meilleure protection : les signatures locales ne servent qu'à combler les trous des autres.
