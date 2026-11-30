# ALNAV DMS — Cuaca dari BMKG (version 2.1.7)

Owner decision (30 Nov 2026): the dashboard "Cuaca" card shows the **current BMKG data only** (not ship sensors, not the
navigation simulation) and always shows BMKG's own weather description ("Kondisi cuaca"). It must never be left as a bare
"—" or empty: when BMKG cannot be reached the card says **"Data BMKG tidak dapat dimuat"**.

## Source

| What | Endpoint | Notes |
|---|---|---|
| Weather forecast per kelurahan (adm4) | `GET https://api.bmkg.go.id/publik/prakiraan-cuaca?adm4=<kode>` | Public, no key. 3-hourly entries for ~3 days. |
| Maritime forecast per sea area (optional) | `GET https://peta-maritim.bmkg.go.id/public_api/perairan/<area>.json` | Public, no key. Only fetched when `BMKG_MARITIME_AREA` is set. |

Documented forecast JSON (fields the parser uses; everything else is ignored):

```
{ "lokasi": { "adm4", "desa", "kecamatan", "kotkab", "provinsi", "lat", "lon", "timezone" },
  "data": [ { "lokasi": {...}, "cuaca": [ [ { "datetime" (UTC ISO), "utc_datetime", "local_datetime",
      "t" (°C), "hu" (%), "weather" (code), "weather_desc", "weather_desc_en", "ws" (km/h), "wd_deg", "wd", "wd_to",
      "vs" (m), "vs_text", "tcc" (%), "tp" (mm), "analysis_date" }, ... ], [ ...next day... ] ] } ] }
```

Maritime JSON (fields used): top level `name`, `code`; `data[]` with `valid_from`, `valid_to` (`"YYYY-MM-DD HH:mm UTC"`),
`weather`, `wave_cat`, `wave_desc` (e.g. `"0.5 - 1.25 m"`), `wind_from`, `wind_to`, `wind_speed_min/max` (knots),
`warning_desc` (`"NIL"` = none).

**Attribution (required by BMKG's public data terms):** BMKG must be named as the data source wherever the data is shown.
The card shows `Sumber: BMKG · <desa/kecamatan> · prakiraan <HH.MM WIB>`; the API returns `attribution`
("BMKG (Badan Meteorologi, Klimatologi, dan Geofisika)") and the location names from BMKG's own response.
BMKG's public data page also states a request limit (60 requests per minute per IP at the time of writing) — the caching
below keeps the app far below it. Re-check the current terms at data.bmkg.go.id before changing caching.

## Location (adm4) choice

The homeport of KRI ALAMANG-644 is Tanjung Priok, Jakarta Utara. `adm4` is the Kemendagri level-IV code (kelurahan).
The route tries, in order (first one that returns usable data wins, at most 4 attempts):

1. `BMKG_ADM4` (Vercel env, optional; one code or a comma-separated list; only the format `NN.NN.NN.NNNN` is accepted),
2. `31.72.02.1001` — expected: Kel. Tanjung Priok, Kec. Tanjung Priok, Kota Adm. Jakarta Utara,
3. `31.72.03.1001` — Jakarta Utara, neighbouring port kecamatan (fallback if the kecamatan numbering differs),
4. `31.72.02.1002` — expected: Kel. Kebon Bawang, Kec. Tanjung Priok,
5. `31.71.03.1001` — Kel. Kemayoran, Jakarta Pusat (BMKG's own documentation example; last-resort fallback, ~7 km inland).

A response whose `lokasi.adm4` differs from the requested code is rejected. The code that worked is remembered per server
instance and tried first next time. **Which code is used is visible in every response (`adm4`, `location.desa`,
`location.kecamatan`)**, and the card shows BMKG's location name, so the display stays honest even if a fallback is used.

Verification status: **verified live on the Vercel Preview of 2.1.7 (30 Nov 2026, 19.46 WIB)** — `GET /api/weather`
returned `ok: true`, `adm4: "31.72.02.1001"`, `location`: Tanjung Priok / Tanjung Priok / Kota Adm. Jakarta Utara / DKI
Jakarta, forecast 20.00 WIB "Cerah", 27 °C, 88 %, wind 3.6 kn from tenggara (147°), `vs_text: null` (BMKG gave no
visibility for that entry; the card then shows "—" for Jarak pandang only). Because the verified code is the first
built-in candidate, `BMKG_ADM4` is not set (optional; set it only to change the location). The build container itself
still cannot reach BMKG hosts (network policy).

## API: `GET /api/weather` (src/app/api/weather/route.ts)

Public, read-only, no auth, no secrets, no unit/user data. Always HTTP 200 with JSON.

Success:

```json
{
  "ok": true, "source": "BMKG", "attribution": "BMKG (Badan Meteorologi, Klimatologi, dan Geofisika)",
  "adm4": "31.72.02.1001",
  "location": { "desa": "…", "kecamatan": "…", "kotkab": "…", "provinsi": "…", "lat": -6.1, "lon": 106.88 },
  "valid_at": "2026-11-30T09:00:00.000Z", "local_datetime": "2026-11-30 16:00:00", "tz": "WIB",
  "weather_desc": "Hujan Sedang", "weather_desc_en": "Rain", "weather_code": 61, "icon": "hujan", "is_day": true,
  "t": 30, "hu": 72, "ws": 10, "ws_kmh": 18.5, "wd_deg": 135, "wd": "SE", "wd_id": "tenggara", "wd_to": "NW",
  "vs_text": "< 8 km", "vs_m": 7300, "tcc": 100, "tp": 3.4,
  "analysis_date": "2026-11-30T00:00:00", "fetched_at": "2026-11-30T08:09:00.000Z", "stale": false,
  "marine": null
}
```

(values above come from the synthetic test fixture, not from BMKG)

- `weather_desc` — BMKG's Indonesian description; always present when `ok` (entries without a description or a known
  BMKG weather code are discarded; a known code is mapped to BMKG's own wording).
- `ws` — **knots**, converted from BMKG's km/h (`÷ 1.852`, 1 decimal); `ws_kmh` is the original value.
- `wd_deg`, `wd`, `wd_id` — direction the wind blows **from** (degrees, BMKG compass code, Indonesian 16-point name as used
  on the dashboard, e.g. "Dari timur-tenggara"). `wd_to` is BMKG's "towards" code.
- `icon` — one of `cerah`, `cerah-berawan`, `berawan`, `berawan-tebal`, `kabut`, `hujan-ringan`, `hujan`, `hujan-lebat`,
  `petir`, or `null`; `is_day` from the local hour (06–18). No BMKG image URL is passed to the browser.
- `local_datetime` + `tz` — local time of the chosen forecast entry ("prakiraan 16.00 WIB"); `valid_at` is the same in UTC.
- Any numeric field may be `null` when BMKG did not send it or it was out of range — show "—" for that single value only.
- `stale: true` — BMKG is failing right now and the last good forecast (≤ 6 h old) is served; the entry is still re-picked
  for the current time. Show the forecast time as usual (optionally "data terakhir").
- `marine` — `null`, or `{ source: "BMKG Maritim", area, area_code, valid_from, valid_to, wave_cat, wave_desc,
  wave_min_m, wave_max_m, sea_state (WMO 0–9), weather, wind_from, wind_to, wind_kn_min, wind_kn_max, warning }`.

Failure (BMKG unreachable, timeout, bad/empty data, no forecast within ±6 h of now):

```json
{ "ok": false, "source": "BMKG", "reason": "unavailable", "message": "Data BMKG tidak dapat dimuat", "checked_at": "…" }
```

No error details, URLs or stack traces are ever returned.

### Sea state (Hidrografi bar)

`marine.sea_state` is the WMO sea-state code (table 3700) from the upper bound of BMKG's wave range:
0 = 0 m, 1 ≤ 0.1, 2 ≤ 0.5, 3 ≤ 1.25, 4 ≤ 2.5, 5 ≤ 4, 6 ≤ 6, 7 ≤ 9, 8 ≤ 14, 9 > 14 m. Without a range, BMKG's category
is mapped: Tenang 2, Rendah 3, Sedang 4, Tinggi 5, Sangat Tinggi 6, Ekstrem 7, Sangat Ekstrem 8. Show BMKG's own
`wave_cat` / `wave_desc` next to the bar. The dashboard names the WMO codes after WMO 3700 (`SEA_STATES` in
`src/app/nmeaSim.ts`): 0 tenang, 1 beriak, 2 halus, 3 ombak ringan (slight, 0.5–1.25 m = BMKG "Rendah"), 4 sedang
(moderate, 1.25–2.5 m = BMKG "Sedang"), 5 kasar, 6 sangat kasar, 7 tinggi, 8 sangat tinggi, 9 ekstrem.

The maritime area is **opt-in**: set `BMKG_MARITIME_AREA` to the area file name used by peta-maritim.bmkg.go.id
(`<kode>_<nama perairan>`, e.g. the area covering Teluk Jakarta / Kepulauan Seribu; only `A–Z a–z 0–9 . _ - ( )` and
spaces, no `/` or `..`). The area code was not verifiable from the build container; until it is set, `marine` is `null`
and the Hidrografi bar falls back to the labelled simulation (only while the navigation simulation runs) or "—".

## Caching, timeouts, failure behaviour

- CDN: success `Cache-Control: public, max-age=300, s-maxage=900, stale-while-revalidate=1800`;
  failure `no-store` (neither the browser nor the CDN keeps a failure, so the dashboard's "Coba lagi" really reaches the
  server; the button also requests with `cache: "no-store"`).
- Failure memo (per server instance, `FAIL_MEMO_MS` = 20 s from the start of the failed attempt): after a failed BMKG
  round the instance does not contact BMKG again for 20 s; requests in between are answered at once from the stale copy
  or with `{ok:false}` whose `checked_at` is the time of the real attempt (the card shows "dicoba HH.MM.SS WIB").
  Concurrent requests on one instance share a single in-flight load. Together these stop repeated or cache-busting
  requests (e.g. `/api/weather?x=<random>`, which bypasses the CDN key) from multiplying BMKG requests or function time.
- Server instance memory: a good forecast is reused for 15 min (maritime 30 min); if BMKG then fails, the last good forecast
  is served for up to 6 h with `stale: true`.
- Each BMKG request: 5 s timeout (`AbortSignal.timeout`), whole forecast lookup ≤ 8 s, at most 4 adm4 attempts; maritime is
  fetched in parallel and its failure never fails the weather response. `maxDuration` 15 s.
- Responses larger than 1 MB, non-2xx statuses and invalid JSON are treated as "no data". No cookies or credentials are sent.
- Route is `force-dynamic` (never pre-rendered at build time, so builds never call BMKG).

## Security

- No API key exists or is needed; nothing secret is stored. `BMKG_ADM4` / `BMKG_MARITIME_AREA` are plain configuration.
- Outbound hosts are fixed in code (`api.bmkg.go.id`, `peta-maritim.bmkg.go.id`); env values are validated against strict
  patterns and URL-encoded, so they cannot redirect requests elsewhere.
- All BMKG text is cleaned (control characters removed, length-limited) and rendered by React as text.

## Files and tests

- `src/app/bmkg.ts` — pure parser + service (`parseBmkgForecast`, `pickClosest`, `parseBmkgMaritime`, `loadWeather`,
  `createFetchJson`, …). Network is injected.
- `src/app/api/weather/route.ts` — the route.
- `src/app/bmkg.test.mjs` — `node src/app/bmkg.test.mjs` (23 tests: parsing, tolerance to malformed data, knots, compass,
  icons, time zones, closest entry, adm4 fallback/order, stale fallback, time budget, maritime, and the real fetch path
  against a local HTTP server: non-2xx, bad JSON, oversize, timeout).
- `src/app/__fixtures__/bmkg-prakiraan-cuaca.json`, `bmkg-prakiraan-cuaca-rusak.json`, `bmkg-maritim-perairan.json` —
  fixtures in BMKG's documented shape; **all values are synthetic** (marked `_catatan`), never shown as weather.

Verified on the Vercel Preview (30 Nov 2026): live BMKG response and adm4 `31.72.02.1001` (Tanjung Priok); the
browser-facing header on a success was `cache-control: public, max-age=300` (Vercel's CDN consumes `s-maxage`).
Not verified yet: the maritime area file name (`BMKG_MARITIME_AREA` unset, so `marine` is `null`).

## Visibility never empty (2.1.8, owner: "Jarak pandang jangan kosong")
On 30 Nov 2026 the BMKG forecast entry closest to now had no `vs`/`vs_text`, so the card showed "—". The server now fills
`vs_text`/`vs_m` from real sources only, in this order, and records which one in `vs_source`:
1. `forecast` — the closest BMKG forecast entry (as before);
2. `forecast-nearby` — another BMKG forecast entry with visibility, at most 3 h from the closest entry;
3. `metar:WIHH` / `metar:WIII` — the latest METAR (≤ 3 h old) of Halim Perdanakusuma, then Soekarno-Hatta. METARs at
   Indonesian airports are issued by BMKG meteorological stations; they are read from the public, key-less NOAA data API
   `https://aviationweather.gov/api/data/metar?ids=WIHH,WIII&format=json&hours=3` (fetched only when 1–2 give nothing;
   3 s timeout; cached 20 min per instance; 20 s failure memo). Visibility group after the wind group (`9999`/`CAVOK` →
   "> 10 km", e.g. `8000` → "8 km", `0800` → "0,8 km"), else the `visib` field (statute miles; "6+" → "> 10 km").
If none is available the card shows "—" (no value is ever invented). Tests: `node src/app/bmkg.test.mjs` (33/33).

## Weather follows the ship's GPS (2.1.8, owner: "Data BMKG-nya sesuai lokasi GPS Admin")
- The Dashboard calls `GET /api/weather?lat=<lat>&lon=<lon>` with the stored ship position (the Admin's Master GPS fix,
  or onboard GPS), rounded to 0.02° (≈ 2 km) so server and CDN caches stay effective. Invalid/missing/outside Indonesia
  (lat −12…7, lon 94…142) → homeport behaviour as before.
- The public BMKG API only accepts `adm4` (verified 30 Nov 2026: `adm1/adm2/adm3` queries redirect to the
  Cloudflare-protected cuaca.bmkg.go.id; the coordinate API there returns a browser challenge, unusable server-side).
  So the position is mapped to the nearest desa/kelurahan with `src/app/data/bmkg-desa.json` (83,449 points; code +
  coordinates only), built by `tools/bmkg-desa/build.mjs` from the npm package `geografis` 1.3.2 (MIT; Kemendagri codes
  per Permendagri 72/2019 and 146.1-4717/2020). The 4 nearest codes (≤ 300 km) are tried in order; a code BMKG does not
  know is skipped. Forecasts are cached per adm4 (max 48 entries, 15 min fresh / 6 h stale).
- Visibility fallback METAR: `bbox` ±1.5° around the position, nearest station with a fresh observation ≤ 200 km.
- Response adds `position` (rounded point or null) and `near_km` (distance to the BMKG desa).
- Live check from the container (30 Nov 2026, real BMKG + aviationweather): no position → Tanjung Priok, "8 km"
  (WIHH); −5.76/106.5 (sea near Kep. Seribu) → Pulau Tidung 5.1 km, "4,5 km" (WIII); Bandung → Kebon Pisang 0.3 km;
  Surabaya → Ujung 1.3 km, "8 km" (WARR). Note: Node's built-in fetch ignores the container proxy — start the local
  server with `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt` to test against real hosts.
- Not covered: BMKG maritime sea-state per area (needs the area polygons; `marine` stays null unless BMKG_MARITIME_AREA).

