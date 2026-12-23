# Deploying Vigie BGP

[Version française](INSTALLATION.md)

Three steps, from the safest to the most committing. You can stop after the first.

1. **Observe**: Vigie listens and alerts. Nothing changes on the network.
2. **Filter**: routers reject announcements that contradict official signatures (RPKI).
3. **Complete**: local signatures protect important addresses their owner has not signed.

**Test status.** Vigie was tested on Windows 11 with Node.js 26. The systemd service, the Docker image and the router examples below have not been tried yet: use a lab before production.

## Step 1: observe

You need Node.js 22 or later, 1 GB of free memory and outbound HTTPS. No inbound port is needed from the Internet.

### Linux server

```sh
sudo cp -r vigie-bgp /opt/vigie-bgp
sudo mkdir -p /etc/vigie-bgp
sudo cp /opt/vigie-bgp/deploy/config.exemple.json /etc/vigie-bgp/config.json
sudo cp /opt/vigie-bgp/deploy/vigie-bgp.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now vigie-bgp
curl http://127.0.0.1:8179/sante
```

First replace the sample values of `surveiller` in `/etc/vigie-bgp/config.json` with your own AS numbers and prefixes.

### Docker

```sh
docker compose up -d
```

### Settings

| Key | Purpose |
|---|---|
| `detection.surveiller` | Your ASNs and prefixes. Any mismatch becomes critical, even if one network sees it. |
| `detection.pairsMin` | Networks that must see an announcement before an alert (default 3). |
| `detection.seuil` | Minimum alert score out of 100 (default 30). |
| `webhook` | HTTPS address that receives each alert as JSON, with a readable `text` field. |
| `webhookNiveau` | Minimum level sent: `surveiller` (watch), `eleve` (high) or `critique` (critical). |
| `journal` | File that receives one JSON line per event. |
| `signer` | Prefixes to publish in `/slurm.json` (step 3). |

`/metrics` uses the Prometheus format. `/sante` returns 503 when the global feed is down.

The interface has no password. Keep it on `127.0.0.1` and put an authenticating proxy (nginx, Caddy) in front to share it.

## Step 2: filter with official signatures

Install a validator, for example Routinator, which feeds signatures to routers over RTR:

```sh
routinator server --rtr 192.0.2.10:3323
```

Run two validators in production. **Count** invalid announcements before you reject them, then reject them on one neighbor, then on all.

### FRRouting

Add `-M rpki` to the `bgpd` options in `/etc/frr/daemons`, then:

```
rpki
 rpki cache tcp 192.0.2.10 3323 preference 1
exit
!
route-map INBOUND deny 10
 match rpki invalid
exit
route-map INBOUND permit 20
exit
!
router bgp 64500
 address-family ipv4 unicast
  neighbor 198.51.100.1 route-map INBOUND in
```

### BIRD 2

```
roa4 table roa_v4;
roa6 table roa_v6;

protocol rpki validator {
  roa4 { table roa_v4; };
  roa6 { table roa_v6; };
  remote "192.0.2.10" port 3323;
}

filter inbound_v4 {
  if roa_check(roa_v4, net, bgp_path.last_nonaggregated) = ROA_INVALID then reject;
  accept;
}
```

### Cisco IOS XE

```
router bgp 64500
 bgp rpki server tcp 192.0.2.10 port 3323 refresh 600
!
route-map INBOUND deny 10
 match rpki invalid
route-map INBOUND permit 20
```

### Juniper Junos

```
set routing-options validation group rpki session 192.0.2.10 port 3323
set policy-options policy-statement INBOUND term invalid from protocol bgp
set policy-options policy-statement INBOUND term invalid from validation-database invalid
set policy-options policy-statement INBOUND term invalid then validation-state invalid
set policy-options policy-statement INBOUND term invalid then reject
```

Add these rules to your existing inbound policy. They do not replace it.

## Step 3: complete with local signatures

A local signature tells **your** routers: "this address always comes from this network". It affects only you and uses the standard SLURM format ([RFC 8416](https://www.rfc-editor.org/rfc/rfc8416)).

```sh
node src/cli.mjs slurm 192.0.2.0/24 198.51.100.0/24 > slurm.json
```

Vigie refuses a prefix that is missing from history, announced by several networks, or already officially signed. **Review the file**, then give it to the validator:

```sh
routinator --exceptions /etc/vigie-bgp/slurm.json server --rtr 192.0.2.10:3323
stayrtr -slurm /etc/vigie-bgp/slurm.json
fort --slurm=/etc/vigie-bgp/slurm.json
```

### The risk

If the real owner changes provider or splits the block, your local signature will reject the new **legitimate** announcement and you will lose access to that network. So:

- sign only the few addresses you truly depend on;
- ask the owner for an official ROA, which protects everyone;
- review the list monthly, and remove an entry once a ROA exists;
- never automate updates of this file without review.

To roll back, remove the entry and save a valid SLURM file. With Routinator, deleting the file is not enough: the previous version stays active.

## Your own addresses

Create official ROAs at your registry (RIPE NCC, ARIN, APNIC, LACNIC or AFRINIC). It is the best protection: local signatures only fill the gaps left by others.
