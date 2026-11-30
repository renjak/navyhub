// Build src/app/data/metar-stations.json: Indonesian METAR stations (ICAO WA/WI/WR) that ACTUALLY REPORT, with
// coordinates, so that /api/weather can ask aviationweather.gov for the few reporting stations nearest to the ship by
// `ids=` (short, well-cached URLs) instead of a bounding-box query (slow when not cached upstream, 6–9 s on
// 30 Nov 2026). The server falls back to a bounding-box query when the listed stations give no usable observation.
// Source: NOAA Aviation Weather Center data API (US government work, public domain).
//   1. Station catalogue:  curl -s "https://aviationweather.gov/api/data/stationinfo?bbox=-13,92,8,142&format=json" -o stationinfo.json
//   2. Which stations report: for every WA/WI/WR icaoId of the catalogue (plus any known missing one such as WAHI),
//      in batches of 5 (the API returns at most 400 rows per call):
//        curl -s "https://aviationweather.gov/api/data/metar?ids=<5 ids>&format=json&hours=24" -o metar-<n>.json
//      Run it over a full day so that daytime-only airports are included.
//   3. node tools/metar-stations/build.mjs stationinfo.json metar-*.json
// A station is kept only if it appears in the METAR files; coordinates come from the catalogue, else from the METAR rows.
import { readFileSync, writeFileSync } from "node:fs";
const [catalogue, ...metarFiles] = process.argv.slice(2);
if (!catalogue || !metarFiles.length) { console.error("usage: node tools/metar-stations/build.mjs <stationinfo.json> <metar.json>..."); process.exit(1); }
const ID = /^W[AIR][A-Z0-9]{2}$/;
const cat = new Map(JSON.parse(readFileSync(catalogue, "utf8")).filter(r => ID.test(r.icaoId || "")).map(r => [r.icaoId, r]));
const reporting = new Map();
for (const f of metarFiles) {
  const rows = JSON.parse(readFileSync(f, "utf8"));
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!ID.test(r.icaoId || "")) continue;
    const c = cat.get(r.icaoId);
    const lat = Number.isFinite(c?.lat) ? c.lat : r.lat, lon = Number.isFinite(c?.lon) ? c.lon : r.lon;
    if (Number.isFinite(lat) && Number.isFinite(lon)) reporting.set(r.icaoId, [r.icaoId, Math.round(lat * 1000) / 1000, Math.round(lon * 1000) / 1000]);
  }
}
const stations = [...reporting.values()].sort((a, b) => a[0].localeCompare(b[0]));
const out = { v: 2, source: "NOAA Aviation Weather Center (public domain): stationinfo + METAR seen within 24 h; Indonesian (WA/WI/WR) reporting stations only", n: stations.length, stations };
writeFileSync(new URL("../../src/app/data/metar-stations.json", import.meta.url), JSON.stringify(out));
console.log("wrote", stations.length, "reporting stations:", stations.map(s => s[0]).join(" "));
