/* Uji unit cuaca BMKG (Versi 2.1.7). Tanpa jaringan, tanpa Supabase, tanpa rahasia.
   Jalankan dari root repo:  node src/app/bmkg.test.mjs
   (Node ≥ 22.18 memuat .ts langsung; Node lebih lama: node --experimental-strip-types src/app/bmkg.test.mjs)
   Fixture di src/app/__fixtures__/ mengikuti bentuk JSON publik BMKG; semua nilainya SINTETIS.
   Keluar dengan kode 1 bila ada yang gagal. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseBmkgForecast, pickClosest, buildWeatherPayload, loadWeather, newWeatherCache, weatherFail, adm4Candidates,
  forecastUrl, maritimeUrl, parseBmkgMaritime, parseWaveRange, waveCodeFromHeight, waveCodeFromCategory, kmhToKnots,
  compassId, weatherIcon, tzOffsetHours, parseUtcStamp, parseLocalStamp, formatLocal, cleanNum, cleanText,
  HOMEPORT_ADM4_CANDIDATES, BMKG_ATTRIBUTION, WEATHER_FAIL_MESSAGE, FORECAST_FRESH_MS, FORECAST_STALE_MS, FAIL_MEMO_MS,
  visibilityText, metarVisibilityM, parseMetarVisibility, METAR_URL, METAR_FRESH_MS, METAR_FETCH_TIMEOUT_MS,
  parsePosition, nearestAdm4, kmBetween, metarUrl, HOMEPORT, HTTP_NOT_FOUND,
} from "./bmkg.ts";

const fx = name => JSON.parse(readFileSync(new URL("./__fixtures__/" + name, import.meta.url), "utf8"));
const OK = fx("bmkg-prakiraan-cuaca.json");
const MESSY = fx("bmkg-prakiraan-cuaca-rusak.json");
const MAR = fx("bmkg-maritim-perairan.json");
const T = iso => Date.parse(iso);
const clone = v => JSON.parse(JSON.stringify(v));

/* Kontrak klien (kunci tingkat atas respons sukses) — dipakai kartu Cuaca di Dasbor. Ubah bersama UI. */
const OK_KEYS = ["ok", "source", "attribution", "adm4", "location", "valid_at", "local_datetime", "tz", "weather_desc", "weather_desc_en",
  "weather_code", "icon", "is_day", "t", "hu", "ws", "ws_kmh", "wd_deg", "wd", "wd_id", "wd_to", "vs_text", "vs_m", "vs_source", "position", "near_km", "tcc", "tp",
  "analysis_date", "fetched_at", "stale", "marine"];

test("pengurai: fixture BMKG lengkap → lokasi + 10 entri terurut", () => {
  const fc = parseBmkgForecast(OK);
  assert.ok(fc);
  assert.deepEqual(fc.location, { adm4: "31.72.02.1001", desa: "Tanjung Priok", kecamatan: "Tanjung Priok", kotkab: "Kota Adm. Jakarta Utara",
    provinsi: "DKI Jakarta", lat: -6.1097, lon: 106.8805, timezone: "Asia/Jakarta" });
  assert.equal(fc.entries.length, 10);
  assert.equal(fc.tzOffsetH, 7);
  assert.equal(fc.analysisDate, "2026-11-30T00:00:00");
  for (let i = 1; i < fc.entries.length; i++) assert.ok(fc.entries[i].validAt > fc.entries[i - 1].validAt);
  const e = fc.entries[3];
  assert.equal(e.validAt, T("2026-11-30T09:00:00Z"));
  assert.equal(e.localDatetime, "2026-11-30 16:00:00");
  assert.equal(e.weatherDesc, "Hujan Sedang");
  assert.equal(e.weatherCode, 61);
  assert.equal(e.wsKmh, 18.5);
  assert.equal(e.wd, "SE");
  assert.equal(e.vsText, "< 8 km");
});

test("entri terdekat ke sekarang; seri → yang lebih awal; terlalu jauh → null", () => {
  const { entries } = parseBmkgForecast(OK);
  assert.equal(pickClosest(entries, T("2026-11-30T08:10:00Z")).validAt, T("2026-11-30T09:00:00Z"));
  assert.equal(pickClosest(entries, T("2026-11-30T07:20:00Z")).validAt, T("2026-11-30T06:00:00Z"));
  assert.equal(pickClosest(entries, T("2026-11-30T07:30:00Z")).validAt, T("2026-11-30T06:00:00Z")); // tepat di tengah
  assert.equal(pickClosest(entries, T("2026-11-29T19:00:00Z")).validAt, T("2026-11-30T00:00:00Z")); // 5 jam sebelum entri pertama
  assert.equal(pickClosest(entries, T("2026-11-29T17:00:00Z")), null);                              // 7 jam: terlalu jauh
  assert.equal(pickClosest(entries, T("2026-12-01T10:00:00Z")), null);
  assert.equal(pickClosest([], Date.now()), null);
});

test("respons sukses: kontrak klien, knot, mata angin, ikon, WIB", () => {
  const fc = parseBmkgForecast(OK);
  const now = T("2026-11-30T08:10:00Z");
  const p = buildWeatherPayload(fc, now, { adm4: "31.72.02.1001", fetchedAt: now - 60_000, stale: false, marine: null });
  assert.deepEqual(Object.keys(p), OK_KEYS);
  assert.equal(p.ok, true);
  assert.equal(p.source, "BMKG");
  assert.equal(p.attribution, BMKG_ATTRIBUTION);
  assert.deepEqual(p.location, { desa: "Tanjung Priok", kecamatan: "Tanjung Priok", kotkab: "Kota Adm. Jakarta Utara", provinsi: "DKI Jakarta", lat: -6.1097, lon: 106.8805 });
  assert.equal(p.valid_at, "2026-11-30T09:00:00.000Z");
  assert.equal(p.local_datetime, "2026-11-30 16:00:00");
  assert.equal(p.tz, "WIB");
  assert.equal(p.weather_desc, "Hujan Sedang");
  assert.equal(p.icon, "hujan");
  assert.equal(p.is_day, true);
  assert.equal(p.t, 30);
  assert.equal(p.hu, 72);
  assert.equal(p.ws_kmh, 18.5);
  assert.equal(p.ws, 10);            // 18,5 km/jam ÷ 1,852 = 9,99 → 10,0 kn
  assert.equal(p.wd_deg, 135);
  assert.equal(p.wd, "SE");
  assert.equal(p.wd_id, "tenggara");
  assert.equal(p.vs_text, "< 8 km");
  assert.equal(p.vs_m, 7300);
  assert.equal(p.fetched_at, new Date(now - 60_000).toISOString());
  assert.equal(p.stale, false);
  assert.equal(p.marine, null);
  // malam: ikon kode 100-an, is_day false
  const night = buildWeatherPayload(fc, T("2026-11-30T21:00:00Z"), { adm4: "x", fetchedAt: 0, stale: false, marine: null });
  assert.equal(night.local_datetime, "2026-12-01 04:00:00");
  assert.equal(night.weather_desc, "Cerah");
  assert.equal(night.icon, "cerah");
  assert.equal(night.is_day, false);
  assert.equal(night.wd_id, "barat daya");
  // JSON aman (tanpa undefined/NaN/Infinity)
  const s = JSON.stringify(p);
  assert.ok(!/NaN|Infinity|undefined/.test(s));
  assert.deepEqual(JSON.parse(s), p);
});

test("konversi km/jam → knot (1 desimal)", () => {
  assert.equal(kmhToKnots(0), 0);
  assert.equal(kmhToKnots(1.852), 1);
  assert.equal(kmhToKnots(11.1), 6);
  assert.equal(kmhToKnots(7.2), 3.9);
  assert.equal(kmhToKnots(22.2), 12);
  assert.equal(kmhToKnots(100), 54);
});

test("pengurai toleran: angka string, tanpa zona, deskripsi dari kode, sampah diabaikan, rentang divalidasi", () => {
  const fc = parseBmkgForecast(MESSY);
  assert.ok(fc);
  assert.equal(fc.location.desa, "Tanjung Priok");
  assert.equal(fc.location.lat, -6.1097);
  assert.equal(fc.location.lon, 106.8805);
  assert.equal(fc.location.timezone, null);
  assert.equal(fc.tzOffsetH, 7);
  assert.deepEqual(fc.entries.map(e => e.localDatetime), ["2026-11-30 13:00:00", "2026-11-30 16:00:00", "2026-11-30 22:00:00"]);
  const [a, b, c] = fc.entries;
  assert.equal(a.validAt, T("2026-11-30T06:00:00Z"));
  assert.equal(a.weatherDesc, "Cerah Berawan");   // dari kode "1"
  assert.equal(a.weatherCode, 1);
  assert.equal(a.t, 31);
  assert.equal(a.hu, 68);
  assert.equal(a.wsKmh, 11.1);                    // "11,1"
  assert.equal(a.wdDeg, 101);
  assert.equal(b.weatherDesc, "Berawan");         // duplikat waktu yang sama diabaikan
  assert.equal(b.t, null);                        // 999 di luar rentang
  assert.equal(b.hu, null);
  assert.equal(b.wsKmh, null);
  assert.equal(b.wdDeg, null);                    // 720
  assert.equal(compassId(b.wd, b.wdDeg), null);   // "??" tanpa derajat
  assert.equal(c.wd, "SW");
  const p = buildWeatherPayload(fc, T("2026-11-30T06:30:00Z"), { adm4: "31.72.02.1001", fetchedAt: 0, stale: false, marine: null });
  assert.equal(p.weather_desc, "Cerah Berawan");
  assert.equal(p.ws, 6);
  assert.equal(p.wd_id, "timur");
});

test("pengurai: masukan sampah tidak pernah melempar dan memberi null", () => {
  const junk = [null, undefined, 0, 42, "", "x", [], {}, { data: "x" }, { data: [] }, { data: [{}] }, { data: [{ cuaca: "x" }] },
    { data: [{ cuaca: [[null, 1, "a", {}]] }] }, { data: [{ cuaca: [[{ datetime: "2026-11-30T00:00:00Z" }]] }] },
    { lokasi: { adm4: "<script>" }, data: [{ cuaca: [[{ datetime: "2026-11-30T00:00:00Z", weather_desc: "x".repeat(500) }]] }] }];
  for (const j of junk) assert.equal(parseBmkgForecast(j), null, JSON.stringify(j));
  assert.equal(parseBmkgMaritime(null, 0), null);
  assert.equal(parseBmkgMaritime({ data: [{ wave_cat: "" }] }, 0), null);
  // entri tanpa kondisi cuaca (deskripsi dan kode) tidak dipakai, entri lain tetap
  const one = clone(OK);
  for (const day of one.data[0].cuaca) for (const e of day) { delete e.weather_desc; delete e.weather; }
  one.data[0].cuaca[0][2].weather_desc = "Berawan";
  const fc = parseBmkgForecast(one);
  assert.equal(fc.entries.length, 1);
  assert.equal(fc.entries[0].weatherDesc, "Berawan");
});

test("lokasi berbahaya/aneh dibersihkan; adm4 tidak sah → null", () => {
  const j = clone(OK);
  j.lokasi.adm4 = "31.72.02.1001; drop";
  j.data[0].lokasi.adm4 = "abc";
  j.lokasi.desa = "Tanjung\u0000Priok\u0007";
  const fc = parseBmkgForecast(j);
  assert.equal(fc.location.adm4, null);
  assert.equal(fc.location.desa, "Tanjung Priok");
});

test("zona waktu: WIB/WITA/WIT dan offset; local_datetime dihitung bila tidak dikirim", () => {
  assert.equal(tzOffsetHours("Asia/Jakarta"), 7);
  assert.equal(tzOffsetHours("Asia/Makassar"), 8);
  assert.equal(tzOffsetHours("Asia/Jayapura"), 9);
  assert.equal(tzOffsetHours("+0700"), 7);
  assert.equal(tzOffsetHours("UTC+8"), 8);
  assert.equal(tzOffsetHours("Europe/Nowhere"), null);
  assert.equal(tzOffsetHours(7), null);
  const j = clone(OK);
  j.lokasi.timezone = "Asia/Makassar"; j.data[0].lokasi.timezone = "Asia/Makassar";
  for (const day of j.data[0].cuaca) for (const e of day) delete e.local_datetime;
  const fc = parseBmkgForecast(j);
  assert.equal(fc.entries[0].localDatetime, "2026-11-30 08:00:00");
  const p = buildWeatherPayload(fc, T("2026-11-30T00:00:00Z"), { adm4: "x", fetchedAt: 0, stale: false, marine: null });
  assert.equal(p.tz, "WITA");
  // hanya local_datetime (tanpa datetime/utc_datetime) → UTC dihitung dari zona
  const k = clone(OK);
  for (const day of k.data[0].cuaca) for (const e of day) { delete e.datetime; delete e.utc_datetime; }
  assert.equal(parseBmkgForecast(k).entries[0].validAt, T("2026-11-30T00:00:00Z"));
});

test("stempel waktu", () => {
  assert.equal(parseUtcStamp("2026-11-30T09:00:00Z"), T("2026-11-30T09:00:00Z"));
  assert.equal(parseUtcStamp("2026-11-30T16:00:00+07:00"), T("2026-11-30T09:00:00Z"));
  assert.equal(parseUtcStamp("2026-11-30 09:00:00"), T("2026-11-30T09:00:00Z"));
  assert.equal(parseUtcStamp("2026-11-30 12:00 UTC"), T("2026-11-30T12:00:00Z"));
  assert.equal(parseUtcStamp("2026-02-30 12:00"), null);
  assert.equal(parseUtcStamp("1999-12-31 12:00"), null);
  assert.equal(parseUtcStamp("x"), null);
  assert.equal(parseUtcStamp(1700000000000), null);
  assert.equal(parseLocalStamp("2026-11-30 16:00:00", 7), T("2026-11-30T09:00:00Z"));
  assert.equal(formatLocal(T("2026-11-30T17:30:00Z"), 7), "2026-12-01 00:30:00");
});

test("angka & teks bersih", () => {
  assert.equal(cleanNum("26", 0, 50), 26);
  assert.equal(cleanNum(" 3,9 ", 0, 50), 3.9);
  assert.equal(cleanNum("1e3", 0, 5000), null);
  assert.equal(cleanNum(NaN, 0, 1), null);
  assert.equal(cleanNum(Infinity, 0, 1), null);
  assert.equal(cleanNum(true, 0, 1), null);
  assert.equal(cleanNum(51, 0, 50), null);
  assert.equal(cleanText("  a \n b  "), "a b");
  assert.equal(cleanText(""), null);
  assert.equal(cleanText({}), null);
  assert.equal(cleanText("x".repeat(121)), null);
});

test("mata angin Indonesia (16 arah) dari kode BMKG atau derajat", () => {
  assert.equal(compassId("N", null), "utara");
  assert.equal(compassId("ese", null), "timur-tenggara");
  assert.equal(compassId("NW", 10), "barat laut");   // kode BMKG diutamakan
  assert.equal(compassId("TG", null), "tenggara");    // singkatan Indonesia
  assert.equal(compassId("VARIABLE", null), "berubah-ubah");
  assert.equal(compassId(null, 111), "timur-tenggara");
  assert.equal(compassId("", 359), "utara");
  assert.equal(compassId(null, null), null);
});

test("ikon dari kode BMKG atau teks", () => {
  assert.equal(weatherIcon(0, null), "cerah");
  assert.equal(weatherIcon(102, null), "cerah-berawan");
  assert.equal(weatherIcon(4, null), "berawan-tebal");
  assert.equal(weatherIcon(45, null), "kabut");
  assert.equal(weatherIcon(80, null), "hujan-ringan");
  assert.equal(weatherIcon(63, null), "hujan-lebat");
  assert.equal(weatherIcon(97, null), "petir");
  assert.equal(weatherIcon(null, "Hujan Petir"), "petir");
  assert.equal(weatherIcon(null, "Berawan Tebal"), "berawan-tebal");
  assert.equal(weatherIcon(999, "Cerah Berawan"), "cerah-berawan");
  assert.equal(weatherIcon(null, "Udara Kabur"), "kabut");
  assert.equal(weatherIcon(null, "??"), null);
});

test("adm4: env (koma, validasi) lalu kandidat pangkalan; tanpa duplikat; URL ter-encode", () => {
  assert.deepEqual(adm4Candidates(null), [...HOMEPORT_ADM4_CANDIDATES]);
  assert.equal(HOMEPORT_ADM4_CANDIDATES[0], "31.72.02.1001");
  assert.deepEqual(adm4Candidates(" 31.72.05.1001, bad, 31.72.02.1001 ;x"), ["31.72.05.1001", ...HOMEPORT_ADM4_CANDIDATES]);
  assert.deepEqual(adm4Candidates("31.72.05.1001&x=1"), [...HOMEPORT_ADM4_CANDIDATES]);
  assert.deepEqual(adm4Candidates(null, "31.71.03.1001")[0], "31.71.03.1001");
  assert.equal(forecastUrl("31.72.02.1001"), "https://api.bmkg.go.id/publik/prakiraan-cuaca?adm4=31.72.02.1001");
  assert.equal(maritimeUrl(null), null);
  assert.equal(maritimeUrl("../etc/passwd"), null);
  assert.equal(maritimeUrl("a/b"), null);
  assert.equal(maritimeUrl("X.01_Perairan Uji"), "https://peta-maritim.bmkg.go.id/public_api/perairan/X.01_Perairan%20Uji.json");
});

test("gelombang: rentang, kode WMO, kategori BMKG", () => {
  assert.deepEqual(parseWaveRange("0.5 - 1.25 m"), { min: 0.5, max: 1.25 });
  assert.deepEqual(parseWaveRange("0,5–1,25 m"), { min: 0.5, max: 1.25 });
  assert.deepEqual(parseWaveRange("1.25 s.d. 2.5 m"), { min: 1.25, max: 2.5 });
  assert.deepEqual(parseWaveRange("2 m"), { min: 2, max: 2 });
  assert.equal(parseWaveRange("2.5 - 1.0 m"), null);
  assert.equal(parseWaveRange(""), null);
  assert.deepEqual([0, 0.05, 0.1, 0.3, 0.5, 1.25, 2, 2.5, 4, 6, 9, 14, 20].map(waveCodeFromHeight), [0, 1, 1, 2, 2, 3, 4, 4, 5, 6, 7, 8, 9]);
  assert.equal(waveCodeFromHeight(-1), null);
  assert.equal(waveCodeFromCategory("Rendah"), 3);
  assert.equal(waveCodeFromCategory("Sangat Tinggi"), 6);
  assert.equal(waveCodeFromCategory("Sangat Ekstrem"), 8);
  assert.equal(waveCodeFromCategory("Ekstrem"), 7);
  assert.equal(waveCodeFromCategory("?"), null);
});

test("maritim: entri yang berlaku sekarang, kode WMO, peringatan, angin knot", () => {
  const day = parseBmkgMaritime(MAR, T("2026-11-30T05:00:00Z"));
  assert.equal(day.source, "BMKG Maritim");
  assert.equal(day.area, "Perairan Uji Teluk Jakarta");
  assert.equal(day.wave_cat, "Rendah");
  assert.equal(day.wave_max_m, 1.25);
  assert.equal(day.sea_state, 3);
  assert.equal(day.warning, null);              // "NIL"
  assert.equal(day.wind_kn_max, 12);
  assert.equal(day.valid_from, "2026-11-30T00:00:00.000Z");
  const night = parseBmkgMaritime(MAR, T("2026-11-30T15:00:00Z"));
  assert.equal(night.sea_state, 4);
  assert.equal(night.warning, "Waspada hujan disertai angin kencang");
  const next = parseBmkgMaritime(MAR, T("2026-12-01T03:00:00Z"));
  assert.equal(next.wave_desc, null);
  assert.equal(next.sea_state, 2);              // dari kategori "Tenang"
  assert.equal(next.wind_kn_min, 2);
  const before = parseBmkgMaritime(MAR, T("2026-11-29T20:00:00Z"));
  assert.equal(before.wave_cat, "Rendah");      // belum berlaku → entri berikutnya yang terdekat
  assert.equal(parseBmkgMaritime(MAR, T("2026-12-02T00:00:00Z")), null);
});

/* ---------------------------------------------------------------- layanan dengan fetch palsu */

function fakeFetch(map) {
  const calls = [];
  const fn = async (url, timeoutMs) => {
    calls.push({ url, timeoutMs });
    const v = map(url);
    if (v instanceof Error) throw v;
    return v === undefined ? null : clone(v);
  };
  fn.calls = calls;
  return fn;
}

test("layanan: kandidat pertama berhasil → ok, tersimpan di cache, permintaan berikut tanpa jaringan", async () => {
  const cache = newWeatherCache();
  const now = T("2026-11-30T08:10:00Z");
  const f = fakeFetch(() => OK);
  const r = await loadWeather({ fetchJson: f, nowMs: now, cache });
  assert.equal(r.ok, true);
  assert.equal(r.adm4, "31.72.02.1001");
  assert.equal(r.weather_desc, "Hujan Sedang");
  assert.equal(r.stale, false);
  assert.equal(f.calls.length, 1);
  assert.ok(f.calls[0].timeoutMs <= 5000 && f.calls[0].timeoutMs > 0);
  const r2 = await loadWeather({ fetchJson: f, nowMs: now + 5 * 60_000, cache });
  assert.equal(r2.ok, true);
  assert.equal(f.calls.length, 1);
  await loadWeather({ fetchJson: f, nowMs: now + FORECAST_FRESH_MS + 1, cache });
  assert.equal(f.calls.length, 2);
});

test("layanan: kandidat gagal/lain wilayah dilewati, yang pertama yang memberi data dipakai", async () => {
  const cache = newWeatherCache();
  const withAdm4 = (adm4, desa) => { const j = clone(OK); j.lokasi.adm4 = adm4; j.lokasi.desa = desa; j.data[0].lokasi = { ...j.lokasi }; return j; };
  const wrongArea = withAdm4("31.99.99.9999", "Wilayah lain");   // jawaban untuk wilayah lain → dilewati
  const kebonBawang = withAdm4("31.72.02.1002", "Kebon Bawang");
  const f = fakeFetch(url => url.endsWith("31.72.02.1001") ? new Error("timeout")
    : url.endsWith("31.72.03.1001") ? wrongArea
    : url.endsWith("31.72.02.1002") ? kebonBawang : undefined);
  const r = await loadWeather({ fetchJson: f, nowMs: T("2026-11-30T08:10:00Z"), cache });
  assert.equal(r.ok, true);
  assert.equal(r.adm4, "31.72.02.1002");
  assert.equal(r.location.desa, "Kebon Bawang");
  assert.deepEqual(f.calls.map(c => c.url.split("adm4=")[1]), ["31.72.02.1001", "31.72.03.1001", "31.72.02.1002"]);
  assert.equal(cache.preferredAdm4, "31.72.02.1002");
  // berikutnya (setelah cache kedaluwarsa) kode yang berhasil dicoba lebih dulu
  await loadWeather({ fetchJson: f, nowMs: T("2026-11-30T08:10:00Z") + FORECAST_FRESH_MS + 1, cache });
  assert.equal(f.calls[3].url.split("adm4=")[1], "31.72.02.1002");
});

test("layanan: env BMKG_ADM4 dicoba lebih dulu", async () => {
  const f = fakeFetch(() => OK);
  const cache = newWeatherCache();
  const r = await loadWeather({ fetchJson: f, nowMs: T("2026-11-30T08:10:00Z"), cache, adm4Env: "31.72.02.1001" });
  assert.equal(r.ok, true);
  const f2 = fakeFetch(() => undefined);
  await loadWeather({ fetchJson: f2, nowMs: T("2026-11-30T08:10:00Z"), cache: newWeatherCache(), adm4Env: "31.72.05.1001" });
  assert.equal(f2.calls[0].url.split("adm4=")[1], "31.72.05.1001");
  assert.equal(f2.calls.length, 4);           // paling banyak 4 percobaan
});

test("layanan: semua gagal → {ok:false} dengan pesan UI, tanpa rincian galat", async () => {
  const f = fakeFetch(() => new Error("ECONNRESET secret-detail"));
  const r = await loadWeather({ fetchJson: f, nowMs: T("2026-11-30T08:10:00Z"), cache: newWeatherCache() });
  assert.deepEqual(Object.keys(r), ["ok", "source", "reason", "message", "checked_at"]);
  assert.equal(r.ok, false);
  assert.equal(r.message, WEATHER_FAIL_MESSAGE);
  assert.equal(r.message, "Data BMKG tidak dapat dimuat");
  assert.ok(!JSON.stringify(r).includes("secret"));
  assert.deepEqual(weatherFail(0).ok, false);
  // JSON valid tapi data terlalu jauh dari sekarang → gagal juga
  const r2 = await loadWeather({ fetchJson: fakeFetch(() => OK), nowMs: T("2027-01-01T00:00:00Z"), cache: newWeatherCache() });
  assert.equal(r2.ok, false);
});

test("layanan: BMKG gagal → data terakhir ≤ 6 jam dipakai dengan stale:true; lebih tua → gagal", async () => {
  const cache = newWeatherCache();
  const t0 = T("2026-11-30T06:00:00Z");
  assert.equal((await loadWeather({ fetchJson: fakeFetch(() => OK), nowMs: t0, cache })).ok, true);
  const down = fakeFetch(() => undefined);
  const r = await loadWeather({ fetchJson: down, nowMs: t0 + 2 * 3600_000, cache });
  assert.equal(r.ok, true);
  assert.equal(r.stale, true);
  assert.equal(r.fetched_at, new Date(t0).toISOString());
  assert.equal(r.valid_at, "2026-11-30T09:00:00.000Z");   // entri dipilih ulang terhadap waktu sekarang
  const r2 = await loadWeather({ fetchJson: down, nowMs: t0 + FORECAST_STALE_MS + 1, cache });
  assert.equal(r2.ok, false);
});

test("layanan: anggaran waktu menghentikan percobaan", async () => {
  let clock = 0;
  const f = async () => { clock += 4000; return null; };
  const r = await loadWeather({ fetchJson: f, nowMs: T("2026-11-30T08:10:00Z"), cache: newWeatherCache(), clock: () => clock, budgetMs: 8000 });
  assert.equal(r.ok, false);
  assert.equal(clock, 8000);   // dua percobaan × 4 s lalu berhenti (sisa < 0,5 s)
});

test("layanan: maritim opsional (env BMKG_MARITIME_AREA); gagal maritim tidak menggagalkan cuaca", async () => {
  const now = T("2026-11-30T08:10:00Z");
  const f = fakeFetch(url => url.includes("peta-maritim") ? MAR : OK);
  const r = await loadWeather({ fetchJson: f, nowMs: now, cache: newWeatherCache(), marineAreaEnv: "X.00_Perairan Uji Teluk Jakarta" });
  assert.equal(r.ok, true);
  assert.equal(r.marine.sea_state, 3);
  assert.equal(r.marine.wave_cat, "Rendah");
  assert.ok(f.calls.some(c => c.url === "https://peta-maritim.bmkg.go.id/public_api/perairan/X.00_Perairan%20Uji%20Teluk%20Jakarta.json"));
  const g = fakeFetch(url => url.includes("peta-maritim") ? new Error("down") : OK);
  const r2 = await loadWeather({ fetchJson: g, nowMs: now, cache: newWeatherCache(), marineAreaEnv: "X.00_Perairan Uji" });
  assert.equal(r2.ok, true);
  assert.equal(r2.marine, null);
  const h = fakeFetch(() => OK);
  const r3 = await loadWeather({ fetchJson: h, nowMs: now, cache: newWeatherCache(), marineAreaEnv: "../bad" });
  assert.equal(r3.marine, null);
  assert.equal(h.calls.length, 1);             // area tidak sah → tidak ada permintaan maritim
});

test("layanan: memo kegagalan — selama FAIL_MEMO_MS BMKG tidak dihubungi lagi; checked_at = percobaan terakhir", async () => {
  const cache = newWeatherCache();
  const t0 = T("2026-11-30T08:10:00Z");
  let virt = 0;
  const down = fakeFetch(() => undefined);
  const timed = async (u, t) => { virt += t; return down(u, t); };   // setiap percobaan menghabiskan batas waktunya
  const r1 = await loadWeather({ fetchJson: timed, nowMs: t0, cache, clock: () => virt });
  assert.equal(r1.ok, false);
  const n1 = down.calls.length;
  assert.ok(n1 >= 1 && n1 <= 2, "putaran pertama dibatasi anggaran 8 s");
  for (const dt of [1, 5_000, FAIL_MEMO_MS - 1]) {
    const r = await loadWeather({ fetchJson: timed, nowMs: t0 + dt, cache, clock: () => virt });
    assert.equal(r.ok, false);
    assert.equal(r.checked_at, new Date(t0).toISOString());          // waktu percobaan BMKG yang sebenarnya
  }
  assert.equal(down.calls.length, n1);                               // tidak ada permintaan BMKG baru selama memo
  const back = fakeFetch(() => OK);
  const r2 = await loadWeather({ fetchJson: back, nowMs: t0 + FAIL_MEMO_MS, cache });
  assert.equal(r2.ok, true);                                         // memo habis → percobaan baru berhasil
  assert.equal(back.calls.length, 1);
  assert.equal(cache.forecastFailAt, null);
  assert.ok(FAIL_MEMO_MS >= 10_000 && FAIL_MEMO_MS <= 60_000);
});

test("layanan: memo kegagalan tetap menyajikan data terakhir (stale) tanpa menghubungi BMKG", async () => {
  const cache = newWeatherCache();
  const t0 = T("2026-11-30T06:00:00Z");
  assert.equal((await loadWeather({ fetchJson: fakeFetch(() => OK), nowMs: t0, cache })).ok, true);
  const down = fakeFetch(() => undefined);
  const a = await loadWeather({ fetchJson: down, nowMs: t0 + FORECAST_FRESH_MS + 1, cache });
  assert.equal(a.stale, true);
  const n = down.calls.length;
  const b = await loadWeather({ fetchJson: down, nowMs: t0 + FORECAST_FRESH_MS + 5_000, cache });
  assert.equal(b.ok, true);
  assert.equal(b.stale, true);
  assert.equal(down.calls.length, n);
});

test("layanan: memo kegagalan maritim per area", async () => {
  const cache = newWeatherCache();
  const now = T("2026-11-30T08:10:00Z");
  const f = fakeFetch(url => url.includes("peta-maritim") ? undefined : OK);
  const r = await loadWeather({ fetchJson: f, nowMs: now, cache, marineAreaEnv: "X.00_Perairan Uji" });
  assert.equal(r.ok, true);
  assert.equal(r.marine, null);
  const marineCalls = () => f.calls.filter(c => c.url.includes("peta-maritim")).length;
  assert.equal(marineCalls(), 1);
  await loadWeather({ fetchJson: f, nowMs: now + 1_000, cache, marineAreaEnv: "X.00_Perairan Uji" });
  assert.equal(marineCalls(), 1);                                    // memo: tidak diulang
  await loadWeather({ fetchJson: f, nowMs: now + 2_000, cache, marineAreaEnv: "X.01_Perairan Lain" });
  assert.equal(marineCalls(), 2);                                    // area lain: dicoba
});

test("layanan: permintaan serentak berbagi satu pemuatan (tanpa pengambilan ganda ke BMKG)", async () => {
  const cache = newWeatherCache();
  const now = T("2026-11-30T08:10:00Z");
  let release;
  const gate = new Promise(r => { release = r; });
  const calls = [];
  const slow = async (url, t) => { calls.push(url); await gate; return null; };
  const ps = Array.from({ length: 5 }, () => loadWeather({ fetchJson: slow, nowMs: now, cache }));
  assert.equal(cache.inflight.size, 1, "satu pemuatan sedang berjalan");
  assert.equal(new Set(ps).size, 1, "semua pemanggil menerima promise yang sama");
  release();
  const rs = await Promise.all(ps);
  assert.ok(rs.every(r => r.ok === false));
  assert.ok(calls.length >= 1 && calls.length <= 4, "hanya satu putaran kandidat untuk lima permintaan: " + calls.length);
  assert.equal(cache.inflight.size, 0);                              // dilepas setelah selesai
  const ok = fakeFetch(() => OK);
  assert.equal((await loadWeather({ fetchJson: ok, nowMs: now + FAIL_MEMO_MS, cache })).ok, true);
});

/* ---------------------------------------------------------------- fetch nyata ke server HTTP lokal (bukan BMKG) */

test("createFetchJson: 200 JSON, non-2xx, JSON rusak, terlalu besar, waktu habis → null tanpa melempar; 404 → HTTP_NOT_FOUND", async () => {
  const { createServer } = await import("node:http");
  const { createFetchJson, MAX_RESPONSE_BYTES } = await import("./bmkg.ts");
  const okBody = JSON.stringify(OK);
  const server = createServer((req, res) => {
    if (req.headers.authorization || req.headers.cookie) { res.writeHead(400); res.end(); return; } // tidak boleh ada kredensial
    if (req.url === "/ok") { res.writeHead(200, { "content-type": "application/json" }); res.end(okBody); return; }
    if (req.url === "/500") { res.writeHead(500); res.end("{}"); return; }
    if (req.url === "/bad") { res.writeHead(200); res.end("<html>bukan json</html>"); return; }
    if (req.url === "/big-declared") { res.writeHead(200, { "content-length": String(MAX_RESPONSE_BYTES + 1) }); res.end(); return; }
    if (req.url === "/big-stream") {
      res.writeHead(200, { "content-type": "application/json" });
      const chunk = "x".repeat(64 * 1024); let sent = 0;
      const pump = () => { while (sent <= MAX_RESPONSE_BYTES + chunk.length) { sent += chunk.length; if (!res.write(chunk)) { res.once("drain", pump); return; } } res.end(); };
      pump(); return;
    }
    if (req.url === "/slow") { setTimeout(() => { res.writeHead(200); res.end(okBody); }, 1500); return; }
    res.writeHead(404); res.end();
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const fj = createFetchJson();
    const ok = await fj(base + "/ok", 3000);
    assert.equal(parseBmkgForecast(ok).location.desa, "Tanjung Priok");
    assert.equal(await fj(base + "/500", 3000), null);
    assert.equal(await fj(base + "/bad", 3000), null);
    assert.equal(await fj(base + "/big-declared", 3000), null);
    assert.equal(await fj(base + "/big-stream", 5000), null);
    assert.equal(await fj(base + "/404", 3000), HTTP_NOT_FOUND, "404 dibedakan dari gangguan sementara");
    const t0 = Date.now();
    assert.equal(await fj(base + "/slow", 200), null);
    assert.ok(Date.now() - t0 < 1400, "timeout dihormati");
    assert.equal(await fj("http://127.0.0.1:1/tidak-ada", 1000), null);
  } finally {
    server.closeAllConnections?.();
    await new Promise(r => server.close(r));
  }
});

/* ---------------------------------------------------------------- jarak pandang tidak kosong (2.1.8) */

/** Salinan fixture tanpa jarak pandang; `keep(entry)` = entri yang tetap memuatnya. */
function withoutVs(json, keep = () => false) {
  const c = clone(json);
  const walk = v => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (v && typeof v === "object") {
      if ("vs_text" in v || "vs" in v) { if (!keep(v)) { delete v.vs_text; delete v.vs; } }
      else Object.values(v).forEach(walk);
    }
  };
  walk(c);
  return c;
}
const metarObs = (icaoId, atIso, rawOb, visib = "6+") => ({ icaoId, obsTime: Date.parse(atIso) / 1000, reportTime: atIso, rawOb, visib });

test("jarak pandang: teks gaya BMKG dari meter", () => {
  assert.equal(visibilityText(10000), "> 10 km");
  assert.equal(visibilityText(9999), "> 10 km");
  assert.equal(visibilityText(8000), "8 km");
  assert.equal(visibilityText(4500), "4,5 km");
  assert.equal(visibilityText(800), "0,8 km");
});

test("METAR mentah: grup jarak pandang sesudah angin", () => {
  assert.equal(metarVisibilityM("METAR WIHH 301400Z 13004KT 8000 FEW020 27/24 Q1009 NOSIG"), 8000);
  assert.equal(metarVisibilityM("WIHH 301400Z VRB02KT CAVOK 27/24 Q1009 NOSIG"), 10000);
  assert.equal(metarVisibilityM("WIII 301400Z 14005KT 100V180 9999 SCT020 28/24 Q1009"), 10000);
  assert.equal(metarVisibilityM("WIHH 301400Z 13004KT 0800NDV FG 25/25 Q1010"), 800);
  assert.equal(metarVisibilityM("WIHH 301400Z 13004KT ////// 27/24"), null);
  assert.equal(metarVisibilityM("bukan metar"), null);
  // tren tidak dipakai sebagai pengamatan; angin tak terbaca tetap jangkar
  assert.equal(metarVisibilityM("WIHH 301400Z ///// 27/24 Q1009 TEMPO 27015KT 3000 TSRA"), null);
  assert.equal(metarVisibilityM("WIHH 301400Z /////KT 6000 FEW020 27/24 Q1009 TEMPO 27015KT 3000 TSRA"), 6000);
  assert.equal(metarVisibilityM("WIHH 301400Z 13004KT 9999 FEW020 27/24 Q1009 BECMG 2000 BR"), 10000);
});

test("METAR JSON: urutan stasiun, data basi diabaikan, cadangan visib", () => {
  const now = T("2026-11-30T14:10:00Z");
  const both = [metarObs("WIII", "2026-11-30T14:00:00Z", "WIII 301400Z 14005KT 9999 SCT020 28/24 Q1009"),
    metarObs("WIHH", "2026-11-30T13:30:00Z", "WIHH 301330Z 13004KT 7000 FEW020 27/24 Q1009")];
  assert.deepEqual(parseMetarVisibility(both, now), { vsM: 7000, vsText: "7 km", station: "WIHH", at: T("2026-11-30T13:30:00Z"), km: 18 });
  const staleHalim = [metarObs("WIHH", "2026-11-30T09:00:00Z", "WIHH 300900Z 13004KT 6000 27/24"), both[0]];
  assert.equal(parseMetarVisibility(staleHalim, now).station, "WIII");
  const visibOnly = [metarObs("WIHH", "2026-11-30T14:00:00Z", "WIHH 301400Z ///// 27/24", "6+")];
  assert.equal(parseMetarVisibility(visibOnly, now).vsText, "> 10 km");
  const visibNum = [metarObs("WIHH", "2026-11-30T14:00:00Z", "rusak", 3)];
  assert.equal(parseMetarVisibility(visibNum, now).vsM, 4828);
  assert.equal(parseMetarVisibility({ error: "x" }, now), null);
  assert.equal(parseMetarVisibility([], now), null);
});

test("prakiraan: entri terdekat tanpa jarak pandang → entri BMKG lain ≤ 3 jam; tidak ada → null", () => {
  const now = T("2026-11-30T08:10:00Z"); // entri terdekat 09:00Z
  const keepNeighbor = withoutVs(OK, e => e.utc_datetime?.startsWith("2026-11-30 06:00") || e.datetime?.startsWith("2026-11-30T06:00"));
  const p = buildWeatherPayload(parseBmkgForecast(keepNeighbor), now, { adm4: "31.72.02.1001", fetchedAt: now, stale: false, marine: null });
  assert.equal(p.valid_at, "2026-11-30T09:00:00.000Z");
  assert.ok(p.vs_text, "jarak pandang diisi dari entri tetangga");
  assert.equal(p.vs_source, "forecast-nearby");
  const none = buildWeatherPayload(parseBmkgForecast(withoutVs(OK)), now, { adm4: "31.72.02.1001", fetchedAt: now, stale: false, marine: null });
  assert.equal(none.vs_text, null);
  assert.equal(none.vs_m, null);
  assert.equal(none.vs_source, null);
  const own = buildWeatherPayload(parseBmkgForecast(OK), now, { adm4: "31.72.02.1001", fetchedAt: now, stale: false, marine: null });
  assert.equal(own.vs_source, "forecast");
});

test("prakiraan: hanya vs (meter) tanpa vs_text → teks dihitung", () => {
  const now = T("2026-11-30T08:10:00Z");
  const c = clone(OK);
  const walk = v => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === "object") { if ("vs_text" in v) { delete v.vs_text; v.vs = 4500; } else Object.values(v).forEach(walk); } };
  walk(c);
  const p = buildWeatherPayload(parseBmkgForecast(c), now, { adm4: "31.72.02.1001", fetchedAt: now, stale: false, marine: null });
  assert.equal(p.vs_text, "4,5 km");
  assert.equal(p.vs_m, 4500);
});

test("layanan: tanpa jarak pandang BMKG → METAR (cache 20 menit, memo gagal); ada di BMKG → METAR tidak diambil", async () => {
  const now = T("2026-11-30T08:10:00Z");
  const metar = [metarObs("WIHH", "2026-11-30T08:00:00Z", "WIHH 300800Z 13008KT 9000 SCT020 31/24 Q1008")];
  const noVs = withoutVs(OK);
  const f = fakeFetch(url => (url === METAR_URL ? metar : url.includes("prakiraan-cuaca") ? noVs : undefined));
  const cache = newWeatherCache();
  const r = await loadWeather({ fetchJson: f, nowMs: now, cache });
  assert.equal(r.ok, true);
  assert.equal(r.vs_text, "9 km");
  assert.equal(r.vs_m, 9000);
  assert.equal(r.vs_source, "metar:WIHH");
  const metarCalls = () => f.calls.filter(c => c.url === METAR_URL).length;
  assert.equal(metarCalls(), 1);
  assert.equal(f.calls.find(c => c.url === METAR_URL).timeoutMs, METAR_FETCH_TIMEOUT_MS, "satu pengambilan METAR ≤ 12 s (sisa di latar belakang)");
  await loadWeather({ fetchJson: f, nowMs: now + 5 * 60_000, cache });
  assert.equal(metarCalls(), 1, "METAR dari cache selama 20 menit");
  await loadWeather({ fetchJson: f, nowMs: now + METAR_FRESH_MS + 60_000, cache });
  assert.equal(metarCalls(), 2);

  const down = fakeFetch(url => (url === METAR_URL ? null : url.includes("prakiraan-cuaca") ? noVs : undefined));
  const c2 = newWeatherCache();
  const r2 = await loadWeather({ fetchJson: down, nowMs: now, cache: c2 });
  assert.equal(r2.ok, true);
  assert.equal(r2.vs_text, null);
  assert.equal(r2.vs_source, null);
  await loadWeather({ fetchJson: down, nowMs: now + 5_000, cache: c2 });
  assert.equal(down.calls.filter(c => c.url === METAR_URL).length, 1, "memo kegagalan METAR");

  const withVs = fakeFetch(url => (url.includes("prakiraan-cuaca") ? OK : url === METAR_URL ? metar : undefined));
  const r3 = await loadWeather({ fetchJson: withVs, nowMs: now, cache: newWeatherCache() });
  assert.equal(r3.vs_source, "forecast");
  assert.equal(withVs.calls.filter(c => c.url === METAR_URL).length, 0);
});

test("layanan: METAR lambat (7 s) tetap mengisi jarak pandang — menunggu sisa anggaran, bukan 3 s", async () => {
  const now = T("2026-11-30T08:10:00Z");
  const metar = [metarObs("WIHH", "2026-11-30T08:00:00Z", "WIHH 300800Z 13008KT 7000 SCT020 31/24 Q1008")];
  const noVs = withoutVs(OK);
  let clock = 0;
  // BMKG menjawab dalam 1 s, METAR dalam 7 s (jam palsu); batas METAR = 9,5 − 1 = 8,5 s.
  const f = async (url, timeoutMs) => {
    if (url === METAR_URL) { if (timeoutMs < 7000) return null; clock += 7000; return metar; }
    if (url.includes("prakiraan-cuaca")) { clock += 1000; return noVs; }
    return null;
  };
  const r = await loadWeather({ fetchJson: f, nowMs: now, cache: newWeatherCache(), clock: () => clock });
  assert.equal(r.vs_text, "7 km");
  assert.equal(r.vs_source, "metar:WIHH");
});

/* ---------------------------------------------------------------- cuaca mengikuti posisi GPS kapal (2.1.8) */

/** Indeks kecil sintetis (format sama dengan src/app/data/bmkg-desa.json). */
/** Salinan fixture untuk kode adm4 lain, dengan lokasi BMKG (lat/lon) yang sesuai. */
const asAdm4 = (code, lat = -6.1097, lon = 106.8805) => {
  const c = clone(OK);
  if (c.lokasi) c.lokasi = { ...c.lokasi, adm4: code, lat, lon };
  if (c.data?.[0]?.lokasi) c.data[0].lokasi = { ...c.data[0].lokasi, adm4: code, lat, lon };
  return c;
};
const IDX = {
  codes: ["3172021001", "3172021002", "3101011001", "1271011001"].join(","),
  lat: [-610975, -611500, -575000, 358000],   // 1e-5 derajat
  lon: [10687669, 10690000, 10650000, 9867000],
};

test("posisi: query lat/lon → titik terbulatkan 0,02° di wilayah Indonesia; selain itu null", () => {
  assert.deepEqual(parsePosition("-6.1091", "106.8770"), { lat: -6.1, lon: 106.88 });
  assert.deepEqual(parsePosition(-5.7512, 106.5013), { lat: -5.76, lon: 106.5 });
  assert.equal(parsePosition(null, null), null);
  assert.equal(parsePosition("abc", "106"), null);
  assert.equal(parsePosition("-6.1", "150"), null);      // di luar Indonesia
  assert.equal(parsePosition("40", "106"), null);
  assert.equal(parsePosition("", ""), null);
  // kotak perairan Indonesia (± ZEE): lintang −13…8, bujur 92…142
  assert.deepEqual(parsePosition("-12.5", "93"), { lat: -12.5, lon: 93 });
  assert.deepEqual(parsePosition("7.5", "108"), { lat: 7.5, lon: 108 });
  assert.equal(parsePosition("8.5", "108"), null);
  assert.equal(parsePosition("-6", "91.5"), null);
});

test("posisi: adm4 terdekat berurutan, berformat BMKG, dalam batas jarak", () => {
  const near = nearestAdm4(IDX, { lat: -6.11, lon: 106.88 }, 3);
  assert.deepEqual(near.map(x => x.adm4), ["31.72.02.1001", "31.72.02.1002", "31.01.01.1001"]);
  assert.ok(near[0].km < 1 && near[1].km < near[2].km);
  assert.deepEqual(nearestAdm4(IDX, { lat: 3.6, lon: 98.7 }, 1).map(x => x.adm4), ["12.71.01.1001"]);
  assert.deepEqual(nearestAdm4(IDX, { lat: -10, lon: 125 }, 2), [], "lebih dari 200 km → tidak ada");
  assert.deepEqual(nearestAdm4(IDX, { lat: -6.11, lon: 109.0 }, 2), [], "± 235 km dari desa terdekat → tidak ada");
  assert.deepEqual(nearestAdm4(null, { lat: -6.11, lon: 106.88 }), []);
  assert.ok(Math.abs(kmBetween(HOMEPORT, { lat: -6.2666, lon: 106.891 }) - 17.5) < 1);
});

test("layanan: dengan posisi → prakiraan desa terdekat; tanpa posisi → pangkalan (perilaku lama)", async () => {
  const now = T("2026-11-30T08:10:00Z");
  const f = fakeFetch(url => (url.includes("adm4=31.72.02.1001") ? OK : undefined));
  const cache = newWeatherCache();
  const r = await loadWeather({ fetchJson: f, nowMs: now, cache, position: { lat: -6.12, lon: 106.88 }, desaIndex: IDX });
  assert.equal(r.ok, true);
  assert.equal(r.adm4, "31.72.02.1001");
  assert.deepEqual(r.position, { lat: -6.12, lon: 106.88 });
  assert.ok(r.near_km !== null && r.near_km < 2, String(r.near_km));
  assert.ok(f.calls[0].url.includes("adm4=31.72.02.1001"));
  // kode terdekat tidak dikenal BMKG → kandidat berikutnya
  const g = fakeFetch(url => (url.includes("adm4=31.72.02.1002") ? (() => { const c = clone(OK); c.lokasi = { ...c.lokasi, adm4: "31.72.02.1002" }; if (c.data?.[0]?.lokasi) c.data[0].lokasi.adm4 = "31.72.02.1002"; return c; })() : null));
  const r2 = await loadWeather({ fetchJson: g, nowMs: now, cache: newWeatherCache(), position: { lat: -6.12, lon: 106.88 }, desaIndex: IDX });
  assert.equal(r2.ok, true);
  assert.equal(r2.adm4, "31.72.02.1002");
  // tanpa posisi: env/pangkalan dan position null
  const h = fakeFetch(url => (url.includes("prakiraan-cuaca") ? OK : undefined));
  const r3 = await loadWeather({ fetchJson: h, nowMs: now, cache: newWeatherCache() });
  assert.equal(r3.position, null);
  assert.equal(r3.near_km, null);
});

test("layanan: posisi berbeda memakai cache prakiraan masing-masing", async () => {
  const now = T("2026-11-30T08:10:00Z");
  const two = url => (url.includes("adm4=31.72.02.1001") ? OK : url.includes("adm4=12.71.01.1001") ? asAdm4("12.71.01.1001", 3.58, 98.67) : null);
  const f = fakeFetch(two);
  const cache = newWeatherCache();
  await loadWeather({ fetchJson: f, nowMs: now, cache, position: { lat: -6.12, lon: 106.88 }, desaIndex: IDX });
  const r = await loadWeather({ fetchJson: f, nowMs: now + 1000, cache, position: { lat: 3.58, lon: 98.68 }, desaIndex: IDX });
  assert.equal(r.adm4, "12.71.01.1001");
  await loadWeather({ fetchJson: f, nowMs: now + 2000, cache, position: { lat: -6.12, lon: 106.88 }, desaIndex: IDX });
  assert.equal(f.calls.filter(c => c.url.includes("prakiraan-cuaca")).length, 2, "kembali ke posisi lama: dari cache");
});

test("METAR: kotak ±2° di sekitar titik grid 0,5° terdekat (posisi berdekatan berbagi cache), stasiun terdekat ≤ 200 km", () => {
  assert.equal(metarUrl(null), METAR_URL);
  assert.equal(metarUrl({ lat: -5.76, lon: 106.5 }), "https://aviationweather.gov/api/data/metar?bbox=-8.10,104.40,-3.90,108.60&format=json&hours=3");
  assert.equal(metarUrl({ lat: -5.84, lon: 106.62 }), metarUrl({ lat: -5.76, lon: 106.5 }), "sel grid yang sama → URL sama");
  assert.notEqual(metarUrl({ lat: -5.24, lon: 106.5 }), metarUrl({ lat: -5.76, lon: 106.5 }));
  const now = T("2026-11-30T14:10:00Z");
  const obs = (icaoId, lat, lon, raw) => ({ icaoId, lat, lon, obsTime: T("2026-11-30T14:00:00Z") / 1000, rawOb: raw });
  const list = [obs("WIII", -6.125, 106.659, "WIII 301400Z 14005KT 4500 HZ 27/25 Q1013"), obs("WICC", -6.9, 107.576, "WICC 301400Z 00000KT 6000 27/22 Q1012"), obs("WIHH", -6.2666, 106.891, "WIHH 301400Z 13004KT 8000 27/24 Q1009")];
  assert.equal(parseMetarVisibility(list, now, { lat: -6.9, lon: 107.6 }).station, "WICC");     // dekat Bandung
  assert.equal(parseMetarVisibility(list, now, { lat: -6.12, lon: 106.66 }).station, "WIII");    // dekat Soekarno-Hatta
  assert.equal(parseMetarVisibility(list, now, { lat: -6.11, lon: 106.88 }).station, "WIHH");    // pangkalan
  assert.equal(parseMetarVisibility(list, now, { lat: -1.0, lon: 120.0 }), null, "> 200 km → tidak dipakai");
});


test("layanan: posisi di luar jangkauan → ok:false out_of_range, tanpa memanggil BMKG (bukan cuaca pangkalan)", async () => {
  const now = T("2026-11-30T08:10:00Z");
  const f = fakeFetch(() => OK);
  const r = await loadWeather({ fetchJson: f, nowMs: now, cache: newWeatherCache(), position: { lat: -10, lon: 125 }, desaIndex: IDX });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "out_of_range");
  assert.equal(f.calls.length, 0);
  assert.equal(weatherFail(now).reason, "unavailable");
});

test("layanan: lokasi jawaban BMKG jauh dari kapal → ditolak, dicatat buruk, kandidat berikutnya; tidak dicoba lagi", async () => {
  const now = T("2026-11-30T08:10:00Z");
  // indeks menaruh 31.72.02.1001 dekat kapal, tetapi BMKG menjawab lokasinya di Laut Jawa jauh (indeks salah titik)
  const f = fakeFetch(url => (url.includes("adm4=31.72.02.1001") ? asAdm4("31.72.02.1001", -4.6, 116.5)
    : url.includes("adm4=31.72.02.1002") ? asAdm4("31.72.02.1002", -6.115, 106.9) : null));
  const cache = newWeatherCache();
  const pos = { lat: -6.12, lon: 106.88 };
  const r = await loadWeather({ fetchJson: f, nowMs: now, cache, position: pos, desaIndex: IDX });
  assert.equal(r.ok, true);
  assert.equal(r.adm4, "31.72.02.1002");
  assert.ok(cache.badAdm4.has("31.72.02.1001"));
  const before = f.calls.length;
  const r2 = await loadWeather({ fetchJson: f, nowMs: now + FORECAST_FRESH_MS + 60_000, cache, position: pos, desaIndex: IDX });
  assert.equal(r2.adm4, "31.72.02.1002");
  assert.ok(!f.calls.slice(before).some(c => c.url.includes("adm4=31.72.02.1001")), "kode buruk tidak diambil lagi");
});

test("layanan: kode tidak dikenal BMKG (HTTP 404) saat kandidat lain berhasil → dicatat buruk; jawaban segar langsung dipakai", async () => {
  const now = T("2026-11-30T08:10:00Z");
  const f = fakeFetch(url => (url.includes("adm4=31.72.02.1002") ? asAdm4("31.72.02.1002", -6.115, 106.9) : HTTP_NOT_FOUND));
  const cache = newWeatherCache();
  const pos = { lat: -6.12, lon: 106.88 };
  await loadWeather({ fetchJson: f, nowMs: now, cache, position: pos, desaIndex: IDX });
  assert.ok(cache.badAdm4.has("31.72.02.1001"));
  const before = f.calls.length;
  const r = await loadWeather({ fetchJson: f, nowMs: now + 60_000, cache, position: pos, desaIndex: IDX });
  assert.equal(r.adm4, "31.72.02.1002");
  assert.equal(f.calls.length - before, 0, "tanpa panggilan ke BMKG (cache segar, kode buruk dilewati)");
  // BMKG mati total: tidak ada yang dicatat buruk
  const down = newWeatherCache();
  await loadWeather({ fetchJson: fakeFetch(() => null), nowMs: now, cache: down, position: pos, desaIndex: IDX });
  assert.equal(down.badAdm4.size, 0);
});

const STATIONS = { stations: [["WIHH", -6.267, 106.891], ["WIII", -6.125, 106.659], ["WICC", -6.901, 107.576], ["WARR", -7.38, 112.787], ["WALL", -1.268, 116.894]] };

test("METAR: dengan daftar stasiun → ids= stasiun terdekat ≤ 200 km (urut abjad); tidak ada → tanpa panggilan", () => {
  assert.equal(metarUrl({ lat: -6.12, lon: 106.88 }, STATIONS), "https://aviationweather.gov/api/data/metar?ids=WICC,WIHH,WIII&format=json&hours=3");
  assert.equal(metarUrl({ lat: -7.24, lon: 112.74 }, STATIONS), "https://aviationweather.gov/api/data/metar?ids=WARR&format=json&hours=3");
  assert.equal(metarUrl({ lat: -11.0, lon: 100.0 }, STATIONS), null);
  assert.equal(metarUrl(null, STATIONS), METAR_URL);
});

test("layanan: METAR lebih lambat dari waktu tunggu → respons tanpa jarak pandang, pengambilan selesai di latar belakang dan mengisi cache", async () => {
  const now = T("2026-11-30T08:10:00Z");
  const metar = [{ icaoId: "WARR", lat: -7.38, lon: 112.787, obsTime: T("2026-11-30T08:00:00Z") / 1000, rawOb: "WARR 300800Z 09005KT 8000 FEW020 31/24 Q1008" }];
  const noVs = withoutVs(asAdm4("35.78.12.1001", -7.2423, 112.743));
  const idx = { codes: "3578121001", lat: [-724234], lon: [11274300] };
  let metarCalls = 0;
  const f = async url => {
    if (url.includes("aviationweather")) { metarCalls++; await new Promise(r => setTimeout(r, 900)); return metar; }
    if (url.includes("prakiraan-cuaca")) return noVs;
    return null;
  };
  const cache = newWeatherCache();
  const bg = [];
  let clock = 0;
  const opts = { fetchJson: f, cache, position: { lat: -7.24, lon: 112.74 }, desaIndex: idx, metarStations: STATIONS, background: p => bg.push(p) };
  // anggaran hampir habis: sisa 600 ms < 900 ms jawaban METAR
  const r1 = await loadWeather({ ...opts, nowMs: now, clock: () => (clock += 4450) });
  assert.equal(r1.ok, true);
  assert.equal(r1.vs_text, null, "tidak menunggu melewati anggaran");
  assert.equal(bg.length, 1, "pengambilan diserahkan ke latar belakang");
  await bg[0];
  const r2 = await loadWeather({ ...opts, nowMs: now + 60_000, clock: () => 0 });
  assert.equal(r2.vs_text, "8 km");
  assert.equal(r2.vs_source, "metar:WARR");
  assert.equal(metarCalls, 1, "permintaan berikut dari cache");
});

test("layanan: tidak ada stasiun daftar ≤ 200 km → hanya kueri kotak cadangan; kosong → jarak pandang \"—\" (tidak dikarang)", async () => {
  const now = T("2026-11-30T08:10:00Z");
  const idx = { codes: "9999991001", lat: [-1050000], lon: [10500000] };
  const noVs = withoutVs(asAdm4("99.99.99.1001", -10.5, 105.0));
  const f = fakeFetch(url => (url.includes("prakiraan-cuaca") ? noVs : []));
  const r = await loadWeather({ fetchJson: f, nowMs: now, cache: newWeatherCache(), position: { lat: -10.5, lon: 105.0 }, desaIndex: idx, metarStations: { stations: [["WIII", -6.125, 106.659]] } });
  assert.equal(r.ok, true);
  assert.equal(r.vs_text, null);
  const av = f.calls.filter(c => c.url.includes("aviationweather"));
  assert.equal(av.length, 1);
  assert.ok(av[0].url.includes("bbox="), "cadangan kotak, bukan ids=");
});

test("layanan: stasiun terdekat di daftar diam (tanpa pengamatan) → cadangan kotak menemukan stasiun lain ≤ 200 km", async () => {
  const now = T("2026-11-30T08:10:00Z");
  const idx = { codes: "3404071001", lat: [-824000], lon: [11000000] };
  const noVs = withoutVs(asAdm4("34.04.07.1001", -8.24, 110.0));
  const wahs = [{ icaoId: "WAHS", lat: -6.977, lon: 110.375, obsTime: T("2026-11-30T08:00:00Z") / 1000, rawOb: "WAHS 300800Z 27005KT 9999 FEW020 31/24 Q1008" }];
  const f = fakeFetch(url => (url.includes("prakiraan-cuaca") ? noVs : url.includes("ids=") ? [] : url.includes("bbox=") ? wahs : null));
  const st = { stations: [["WAHQ", -7.516, 110.757], ["WARQ", -7.516, 110.757]] };
  const r = await loadWeather({ fetchJson: f, nowMs: now, cache: newWeatherCache(), position: { lat: -8.24, lon: 110.0 }, desaIndex: idx, metarStations: st });
  assert.equal(r.vs_text, "> 10 km");
  assert.equal(r.vs_source, "metar:WAHS");
  assert.deepEqual(f.calls.filter(c => c.url.includes("aviationweather")).map(c => (c.url.includes("ids=") ? "ids" : "bbox")), ["ids", "bbox"]);
});

test("layanan: gangguan sementara (batas waktu/5xx → null) tidak pernah mencatat kode buruk; jawaban dari cache juga tidak", async () => {
  const now = T("2026-11-30T08:10:00Z");
  const pos = { lat: -6.12, lon: 106.88 };
  // 1001 batas waktu, 1002 berhasil → 1001 tidak dicatat buruk
  const f = fakeFetch(url => (url.includes("adm4=31.72.02.1002") ? asAdm4("31.72.02.1002", -6.115, 106.9) : null));
  const c1 = newWeatherCache();
  const r = await loadWeather({ fetchJson: f, nowMs: now, cache: c1, position: pos, desaIndex: IDX });
  assert.equal(r.adm4, "31.72.02.1002");
  assert.equal(c1.badAdm4.size, 0);
  // skenario peninjau: 1002 segar di cache, BMKG mati total, kapal pindah ke sel yang terdekatnya 1001 → 1001 tidak dicatat
  const c2 = newWeatherCache();
  await loadWeather({ fetchJson: fakeFetch(url => (url.includes("adm4=31.72.02.1002") ? asAdm4("31.72.02.1002", -6.115, 106.9) : HTTP_NOT_FOUND)), nowMs: now, cache: c2, position: { lat: -6.12, lon: 106.9 }, desaIndex: IDX });
  c2.badAdm4.clear();
  await loadWeather({ fetchJson: fakeFetch(() => HTTP_NOT_FOUND), nowMs: now + 60_000, cache: c2, position: pos, desaIndex: IDX });
  assert.equal(c2.badAdm4.size, 0, "jawaban cache tidak membuktikan BMKG hidup");
});

test("METAR: hanya stasiun Indonesia (WA/WI/WR) — stasiun negara tetangga yang lebih dekat tidak dipakai", () => {
  const now = T("2026-11-30T14:10:00Z");
  const obs = (icaoId, lat, lon, raw) => ({ icaoId, lat, lon, obsTime: T("2026-11-30T14:00:00Z") / 1000, rawOb: raw });
  const list = [obs("WSSS", 1.35, 103.994, "WSSS 301400Z 18005KT 9999 FEW020 28/25 Q1009"), obs("WIDD", 1.121, 104.119, "WIDD 301400Z 18005KT 7000 FEW020 28/25 Q1009")];
  const r = parseMetarVisibility(list, now, { lat: 1.22, lon: 103.86 });
  assert.equal(r.station, "WIDD");
  assert.equal(r.vsText, "7 km");
  const st = { stations: [["WSSS", 1.35, 103.994], ["WIDD", 1.121, 104.119], ["WMKJ", 1.641, 103.67]] };
  assert.equal(metarUrl({ lat: 1.22, lon: 103.86 }, st), "https://aviationweather.gov/api/data/metar?ids=WIDD&format=json&hours=3");
});

test("layanan: waktu sebelum loadWeather (startedAt) ikut anggaran — METAR tidak ditunggu bila anggaran habis", async () => {
  const now = T("2026-11-30T08:10:00Z");
  const noVs = withoutVs(OK);
  let metarCalls = 0;
  const f = async url => { if (url === METAR_URL) { metarCalls++; return [metarObs("WIHH", "2026-11-30T08:00:00Z", "WIHH 300800Z 13008KT 9000 SCT020 31/24 Q1008")]; } return url.includes("prakiraan-cuaca") ? noVs : null; };
  const bg = [];
  const r = await loadWeather({ fetchJson: f, nowMs: now, cache: newWeatherCache(), clock: () => 10_000, startedAt: 0, background: p => bg.push(p) });
  assert.equal(r.ok, true);
  assert.equal(r.vs_text, null, "anggaran 9,5 s sudah habis → tidak menunggu");
  assert.equal(bg.length, 1, "pengambilan tetap dimulai di latar belakang");
  await bg[0];
  assert.equal(metarCalls, 1);
});
