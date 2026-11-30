// Build src/app/data/metar-stations.json: METAR stations in and around Indonesian waters (ICAO, lat, lon) so that
// /api/weather can ask aviationweather.gov for the few stations nearest to the ship by `ids=` (short, well-cached URLs)
// instead of a bounding-box query (slow when not cached upstream, measured 6–9 s on 30 Nov 2026).
// Source: NOAA Aviation Weather Center station info API (US government work, public domain):
//   https://aviationweather.gov/api/data/stationinfo?bbox=-13,92,8,142&format=json
// Usage: curl -s "<url above>" -o /tmp/stations.json && node tools/metar-stations/build.mjs /tmp/stations.json
import { readFileSync, writeFileSync } from "node:fs";
const src = process.argv[2];
if (!src) { console.error("usage: node tools/metar-stations/build.mjs <stationinfo.json>"); process.exit(1); }
const rows = JSON.parse(readFileSync(src, "utf8"));
const ok = rows
  .filter(r => /^[A-Z0-9]{4}$/.test(r.icaoId || "") && Array.isArray(r.siteType) && r.siteType.includes("METAR")
    && Number.isFinite(r.lat) && Number.isFinite(r.lon))
  .map(r => [r.icaoId, Math.round(r.lat * 1000) / 1000, Math.round(r.lon * 1000) / 1000])
  .sort((a, b) => a[0].localeCompare(b[0]));
const out = { v: 1, source: "NOAA Aviation Weather Center stationinfo (public domain), bbox -13,92,8,142, METAR sites", n: ok.length, stations: ok };
writeFileSync(new URL("../../src/app/data/metar-stations.json", import.meta.url), JSON.stringify(out));
console.log("wrote", ok.length, "stations");
