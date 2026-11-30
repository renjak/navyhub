// Build src/app/data/bmkg-desa.json: compact nearest-village index for /api/weather (BMKG adm4 by GPS position).
// Source: npm package "geografis" 1.3.2 (MIT) — 83,449 desa/kelurahan with Kemendagri codes (Permendagri 72/2019 and
// 146.1-4717/2020) and coordinates. Only code, latitude and longitude are kept (no names, no geometry).
// Usage: npm i --prefix /tmp/geo geografis@1.3.2 && node tools/bmkg-desa/build.mjs /tmp/geo/node_modules/geografis/data/json/data.json
import { readFileSync, writeFileSync } from "node:fs";
const src = process.argv[2];
if (!src) { console.error("usage: node tools/bmkg-desa/build.mjs <geografis data.json>"); process.exit(1); }
const rows = JSON.parse(readFileSync(src, "utf8"));
const ok = rows.filter(r => /^\d{2}\.\d{2}\.\d{2}\.\d{4}$/.test(r.code) && Number.isFinite(r.latitude) && Number.isFinite(r.longitude)
  && Math.abs(r.latitude) <= 15 && r.longitude >= 90 && r.longitude <= 145);
ok.sort((a, b) => a.code.localeCompare(b.code));
const out = {
  v: 1,
  source: "geografis 1.3.2 (MIT) — kode Kemendagri (Permendagri 72/2019, 146.1-4717/2020) + koordinat desa/kelurahan",
  n: ok.length,
  // codes without dots ("3172021001"), coordinates as integers in 1e-5 degrees (≈ 1 m)
  codes: ok.map(r => r.code.replace(/\./g, "")).join(","),
  lat: ok.map(r => Math.round(r.latitude * 1e5)),
  lon: ok.map(r => Math.round(r.longitude * 1e5)),
};
writeFileSync(new URL("../../src/app/data/bmkg-desa.json", import.meta.url), JSON.stringify(out));
console.log("wrote", out.n, "villages");
