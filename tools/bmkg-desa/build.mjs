// Build src/app/data/bmkg-desa.json: compact nearest-village index for /api/weather (BMKG adm4 by GPS position).
// Source: npm package "geografis" 1.3.2 by drizki (https://github.com/drizki/geografis) — 83,449 desa/kelurahan with
// Kemendagri codes (Permendagri 72/2019 and 146.1-4717/2020) and coordinates. The package's code is MIT; its README
// asks that the data not be sold and lists the data sources: cahyadsn/wilayah, Kebijakan Satu Peta (satupeta.go.id),
// Open Elevation, OpenStreetMap and nomor.net. Desa coordinates may derive from OpenStreetMap (© OpenStreetMap
// contributors, ODbL) — see docs/ALNAV-DMS-WEATHER.md and THIRD_PARTY_NOTICES.md. Only code, latitude and longitude
// are kept (no names, no geometry).
// Quality filter: an entry more than OUTLIER_KM from the median point of its own kecamatan is dropped (e.g. five
// Kab. Puncak villages placed in the Java Sea). Remote island kecamatan stay intact because the filter is per
// kecamatan, not per kabupaten. The server additionally rejects a BMKG answer whose own location is far from the ship.
// Usage: npm i --prefix /tmp/geo geografis@1.3.2 && node tools/bmkg-desa/build.mjs /tmp/geo/node_modules/geografis/data/json/data.json
import { readFileSync, writeFileSync } from "node:fs";
const OUTLIER_KM = 300;
const src = process.argv[2];
if (!src) { console.error("usage: node tools/bmkg-desa/build.mjs <geografis data.json>"); process.exit(1); }
const rows = JSON.parse(readFileSync(src, "utf8"));
const valid = rows.filter(r => /^\d{2}\.\d{2}\.\d{2}\.\d{4}$/.test(r.code) && Number.isFinite(r.latitude) && Number.isFinite(r.longitude)
  && Math.abs(r.latitude) <= 15 && r.longitude >= 90 && r.longitude <= 145);
const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const km = (a, b) => {
  const r = Math.PI / 180, dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
};
const byKec = new Map();
for (const r of valid) { const k = r.code.slice(0, 8); if (!byKec.has(k)) byKec.set(k, []); byKec.get(k).push(r); }
const centre = new Map([...byKec].map(([k, a]) => [k, [median(a.map(r => r.latitude)), median(a.map(r => r.longitude))]]));
const dropped = valid.filter(r => km([r.latitude, r.longitude], centre.get(r.code.slice(0, 8))) > OUTLIER_KM);
const drop = new Set(dropped.map(r => r.code));
const ok = valid.filter(r => !drop.has(r.code));
ok.sort((a, b) => a.code.localeCompare(b.code));
const out = {
  v: 2,
  source: "geografis 1.3.2 (drizki; kode MIT, data dari cahyadsn/wilayah, satupeta.go.id, OpenStreetMap © kontributor OpenStreetMap (ODbL), nomor.net) — kode Kemendagri (Permendagri 72/2019, 146.1-4717/2020) + koordinat desa/kelurahan; titik > " + OUTLIER_KM + " km dari median kecamatannya dibuang",
  n: ok.length,
  // codes without dots ("3172021001"), coordinates as integers in 1e-5 degrees (≈ 1 m)
  codes: ok.map(r => r.code.replace(/\./g, "")).join(","),
  lat: ok.map(r => Math.round(r.latitude * 1e5)),
  lon: ok.map(r => Math.round(r.longitude * 1e5)),
};
writeFileSync(new URL("../../src/app/data/bmkg-desa.json", import.meta.url), JSON.stringify(out));
console.log("wrote", out.n, "villages; dropped", dropped.length, "outliers:", dropped.map(r => r.code).join(" "));
