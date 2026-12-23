# Vigie BGP

**Watch Internet route hijacks live, and protect your network from them.**

[Français](README.fr.md) · [Deployment guide](docs/INSTALL.md)

![Vigie replaying the 2008 YouTube hijack](docs/youtube-2008.png)

About 82,000 networks make up the Internet. They tell each other which addresses they can reach with a protocol called BGP, which does not check by itself whether an announcement is true. A network can therefore attract someone else's traffic, by mistake or on purpose.

Vigie listens to global announcements, flags the ones that do not add up, explains why, and helps you filter the false ones. The interface is in French for now.

## Results

**The YouTube hijack of 24 February 2008**, replayed from the raw RIPE RIS archives:

| UTC | Event |
|---|---|
| 18:47:57 | Pakistan Telecom announces a YouTube address |
| 18:48:09 | **Vigie raises the alert, 12 seconds later** |
| 18:48:29 | All 11 observing networks are hijacked |
| 20:07:25 | YouTube responds, 79 minutes after the start |

**The same attack, simulated** on the current map of network operators (December 2026), when the target address is signed:

| Large networks that filter | Networks hijacked |
|---:|---:|
| 0 | 100% |
| 100 | 85.9% |
| 500 | 62.8% |
| 1,000 | 1.9% |
| 2,000 | 0.6% |

| Nobody filters | 2,000 networks filter |
|---|---|
| ![Simulation without filtering](docs/simulation-sans-filtrage.png) | ![Simulation with filtering](docs/simulation-avec-filtrage.png) |

Raw outputs: [tests](docs/preuves/tests.txt), [replay](docs/preuves/rejeu-youtube-2008.txt), [simulation](docs/preuves/simulation.txt), [live run](docs/preuves/direct.txt).

## Try it

You need [Node.js](https://nodejs.org) 22 or later. There is nothing else to install.

```sh
node src/cli.mjs serveur                    # live monitor
node src/cli.mjs rejeu                      # replay the 2008 hijack
node src/cli.mjs simuler AS43515 AS17557    # simulate a hijack: target, attacker
node src/cli.mjs slurm 192.0.2.0/24         # build local signatures
node --test                                 # run the tests
```

The live monitor opens on http://127.0.0.1:8179. The first start downloads about 130 MB of public data.

## How it works

1. **Baseline.** Who normally announces what: 1.4 million prefixes seen by RIPE RIS.
2. **Live feed.** Every global announcement is compared with that baseline, several thousand messages per second.
3. **Explained score.** More specific than the real route, contradicts an RPKI signature, path contrary to ASPA records, reach: each point is justified. Ordinary cases (customer, same organization, DDoS protection service) lower the score.
4. **Protection.** 26% of routed prefixes have no signature, so standard filtering cannot help them. Vigie proposes local signatures built from history, in the standard SLURM format (RFC 8416) that Routinator, StayRTR and FORT read.

## Limits

- An alert is a mismatch to investigate, **not proof of an attack**. Many come from legitimate changes.
- A hijacker who keeps the real owner at the end of the path evades origin checks. ASPA helps, but few networks publish it.
- A very local hijack may be invisible to RIPE's observers.
- The simulator uses simplified routing policies. It gives an order of magnitude, not a prediction.
- Countries shown are where networks are registered, not where they physically are.
- The project is young. It has not been audited and has not run in production.

## Prior art

Vigie builds on known ideas and does not claim to have invented them. [BGPalerter](https://github.com/nttgin/BGPalerter) monitors your own prefixes, and [ARTEMIS](https://github.com/FORTH-ICS-INSPIRE/artemis) detects and mitigates hijacks. Vigie brings an explained global view, replay, simulation and local signatures together, with no dependencies.

## Data

[RIPE NCC RIS](https://ris.ripe.net), [CAIDA AS Relationships](https://www.caida.org/catalog/datasets/as-relationships/), [rpki-client](https://console.rpki-client.org), [Natural Earth](https://www.naturalearthdata.com). Each source keeps its own terms of use. Data is downloaded at startup and not redistributed here, except the 2008 extract.

[MIT License](LICENSE)
