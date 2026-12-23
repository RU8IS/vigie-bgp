// Terres en pointilles, chaque point rattache a son pays, et position de chaque pays pour tracer les arcs
const PETITS = { SG: [103.8, 1.35], HK: [114.2, 22.3], MO: [113.5, 22.2], MT: [14.4, 35.9], BH: [50.5, 26], MU: [57.5, -20.3], SC: [55.5, -4.7], EU: [4.4, 50.8], AP: [134, -25], LI: [9.5, 47.2], MC: [7.4, 43.7], AD: [1.5, 42.5], GI: [-5.3, 36.1], VG: [-64.6, 18.4], KY: [-81.3, 19.3], BM: [-64.8, 32.3], BB: [-59.5, 13.2], CW: [-69, 12.2], GG: [-2.6, 49.5], JE: [-2.1, 49.2], IM: [-4.5, 54.2], MV: [73.5, 4.2], GU: [144.8, 13.4], RE: [55.5, -21.1], SM: [12.5, 43.9], CV: [-23.6, 15.1], WS: [-172, -13.8], TO: [-175, -21.2], GP: [-61.5, 16.2], MQ: [-61, 14.6], GF: [-53, 4], PF: [-149.5, -17.6], AW: [-70, 12.5], AG: [-61.8, 17.1], LC: [-61, 13.9], GD: [-61.7, 12.1], VC: [-61.2, 13.2], KN: [-62.7, 17.3], DM: [-61.4, 15.4] };
const dedans = (x, y, a) => { let r = false; for (let i = 0, j = a.length - 1; i < a.length; j = i++) { const [xi, yi] = a[i], [xj, yj] = a[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) r = !r; } return r; };

export function preparerCarte(geo, pas = 1.5) {
  const positions = { ...PETITS }, formes = [];
  for (const f of geo.features) {
    const c = f.properties.ISO_A2_EH ?? f.properties.ISO_A2; if (c && c !== '-99') positions[c] = [f.properties.LABEL_X, f.properties.LABEL_Y];
    if (c === 'AQ') continue;
    for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) { const xs = poly[0].map(p => p[0]), ys = poly[0].map(p => p[1]); formes.push({ c, poly, b: [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] }); }
  }
  const points = [];
  for (let lat = -58; lat <= 84; lat += pas) { const dl = pas / Math.cos((lat * Math.PI) / 180); for (let lon = -180; lon < 180; lon += dl) { const f = formes.find(({ poly, b }) => lon >= b[0] && lon <= b[1] && lat >= b[2] && lat <= b[3] && dedans(lon, lat, poly[0]) && !poly.slice(1).some(t => dedans(lon, lat, t))); if (f) points.push([+lon.toFixed(2), +lat.toFixed(2), f.c]); } }
  return { positions, points };
}
