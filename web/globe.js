// Globe en pointilles sur canvas 2D. Tout depend de l'instant passe a dessiner(), donc la video peut le rejouer image par image.
const RAD = Math.PI / 180;
const vec = (lon, lat) => { const a = lat * RAD, o = lon * RAD; return [Math.cos(a) * Math.sin(o), Math.sin(a), Math.cos(a) * Math.cos(o)]; };
export const COULEURS = { terre: '#7b949d', sain: '#5fd0b5', pirate: '#ff5b3a', bord: '#22323a', ocean: '#0e171c' };

export class Globe {
  constructor(carte) {
    this.positions = carte.positions; this.points = carte.points.map(([lon, lat, c], i) => ({ v: vec(lon, lat), c, h: ((i * 2654435761) >>> 0) / 4294967296 }));
    Object.assign(this, { lon: 10, lat: 22, cx: 0, cy: 0, r: 100, arcs: [], ondes: [], infection: null });
  }
  position(pays) { return this.positions[pays]; }
  #base() { const a = this.lon * RAD, b = this.lat * RAD; this.m = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)]; }
  #tourner([x, y, z]) { const [ca, sa, cb, sb] = this.m, x1 = x * ca - z * sa, z1 = x * sa + z * ca; return [x1, y * cb - z1 * sb, y * sb + z1 * cb]; }
  ecran(lon, lat) { this.#base(); const [x, y, z] = this.#tourner(vec(lon, lat)); return { x: this.cx + x * this.r, y: this.cy - y * this.r, visible: z > 0 }; }
  // arc = { de, vers, t0, duree, tenue, couleur, epaisseur } ; de et vers sont des codes pays ou [lon, lat]
  arc(a) { const p = x => (Array.isArray(x) ? x : this.positions[x]); const A = p(a.de), B = p(a.vers); if (!A || !B) return null; const r = { duree: 900, tenue: 500, couleur: COULEURS.sain, epaisseur: 1.2, ...a, va: vec(...A), vb: vec(...B) }; this.arcs.push(r); return r; }
  onde(pays, t0, couleur = COULEURS.pirate, duree = 2200) { const p = Array.isArray(pays) ? pays : this.positions[pays]; if (p) this.ondes.push({ v: vec(...p), t0, couleur, duree }); }

  dessiner(ctx, t) {
    this.#base(); const { cx, cy, r } = this;
    ctx.fillStyle = COULEURS.ocean; ctx.strokeStyle = COULEURS.bord; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill(); ctx.stroke();
    const taille = Math.max(1.1, r / 175), rouges = [];
    ctx.fillStyle = COULEURS.terre;
    for (const p of this.points) {
      const [x, y, z] = this.#tourner(p.v); if (z < 0.02) continue;
      const q = this.infection?.(p.c, p.h) ? rouges : null;
      if (q) { q.push(x, y, z); continue; }
      ctx.globalAlpha = 0.3 + 0.7 * z; const s = taille * (0.6 + 0.6 * z); ctx.fillRect(cx + x * r - s / 2, cy - y * r - s / 2, s, s);
    }
    ctx.fillStyle = COULEURS.pirate;
    for (let i = 0; i < rouges.length; i += 3) { const z = rouges[i + 2], s = taille * (0.9 + 0.7 * z); ctx.globalAlpha = 0.45 + 0.55 * z; ctx.fillRect(cx + rouges[i] * r - s / 2, cy - rouges[i + 1] * r - s / 2, s, s); }
    ctx.globalAlpha = 1; ctx.lineCap = 'round';
    this.arcs = this.arcs.filter(a => t < a.t0 + a.duree * 2 + a.tenue);
    for (const a of this.arcs) if (t >= a.t0) this.#tracer(ctx, a, t);
    this.ondes = this.ondes.filter(o => t < o.t0 + o.duree);
    for (const o of this.ondes) {
      if (t < o.t0) continue; const [x, y, z] = this.#tourner(o.v); if (z <= 0) continue; const k = (t - o.t0) / o.duree;
      ctx.strokeStyle = ctx.fillStyle = o.couleur; ctx.lineWidth = Math.max(1, r / 220); ctx.globalAlpha = 1 - k; ctx.beginPath(); ctx.ellipse(cx + x * r, cy - y * r, r * 0.12 * k + 1, (r * 0.12 * k + 1) * Math.max(0.3, z), 0, 0, 7); ctx.stroke();
      ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(cx + x * r, cy - y * r, Math.max(2, r / 110), 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  #tracer(ctx, a, t) {
    const { cx, cy, r } = this, k = (t - a.t0) / a.duree, tete = Math.min(1, k), queue = Math.max(0, (t - a.t0 - a.duree - a.tenue) / a.duree);
    const w = Math.acos(Math.max(-1, Math.min(1, a.va[0] * a.vb[0] + a.va[1] * a.vb[1] + a.va[2] * a.vb[2]))) || 0.001, bosse = 0.03 + w * 0.09, n = 40;
    ctx.strokeStyle = ctx.fillStyle = a.couleur; ctx.lineWidth = a.epaisseur; ctx.beginPath(); let leve = true, fin = null;
    for (let i = 0; i <= n; i++) {
      const u = queue + (tete - queue) * (i / n), s0 = Math.sin((1 - u) * w) / Math.sin(w), s1 = Math.sin(u * w) / Math.sin(w), h = 1 + bosse * Math.sin(Math.PI * u);
      const [x, y, z] = this.#tourner([0, 1, 2].map(j => (a.va[j] * s0 + a.vb[j] * s1) * h));
      if (z < 0 && x * x + y * y < 1) { leve = true; fin = null; continue; }
      const X = cx + x * r, Y = cy - y * r; if (leve) ctx.moveTo(X, Y); else ctx.lineTo(X, Y); leve = false; fin = [X, Y];
    }
    ctx.globalAlpha = 0.85; ctx.stroke(); ctx.globalAlpha = 1;
    if (fin && queue === 0) { ctx.beginPath(); ctx.arc(...fin, a.epaisseur * 1.5, 0, 7); ctx.fill(); }
  }
}
