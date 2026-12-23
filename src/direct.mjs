// Flux mondial en direct du RIPE NCC (RIS Live), avec reconnexion automatique
export function ecouter({ surMessage, surEtat = () => {}, url = 'wss://ris-live.ripe.net/v1/ws/?client=vigie-bgp' }) {
  let ws, attente = 1000, dernier = 0, arrete = false;
  const ouvrir = () => {
    ws = new WebSocket(url);
    ws.onopen = () => { attente = 1000; dernier = Date.now(); surEtat('connecté'); ws.send(JSON.stringify({ type: 'ris_subscribe', data: { type: 'UPDATE', socketOptions: { includeRaw: false } } })); };
    ws.onmessage = e => {
      dernier = Date.now();
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type !== 'ris_message' || m.data.type !== 'UPDATE') return;
      const d = m.data;
      surMessage({ t: d.timestamp, pair: `${d.host}|${d.peer}`, pairAsn: Number(d.peer_asn), chemin: d.path ?? [], annonces: (d.announcements ?? []).flatMap(a => a.prefixes), retraits: d.withdrawals ?? [] });
    };
    ws.onclose = () => { if (arrete) return; surEtat('reconnexion'); setTimeout(ouvrir, attente); attente = Math.min(attente * 2, 60000); };
    ws.onerror = () => {};
  };
  ouvrir();
  const garde = setInterval(() => { if (ws.readyState === 1 && Date.now() - dernier > 30000) ws.close(); }, 10000);
  return () => { arrete = true; clearInterval(garde); ws.close(); };
}
