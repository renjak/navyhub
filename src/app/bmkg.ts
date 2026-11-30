/* ALNAV DMS 2.1.7 — Cuaca dari BMKG (Badan Meteorologi, Klimatologi, dan Geofisika).
   Modul murni tanpa jaringan dan tanpa rahasia: pengurai JSON publik BMKG (prakiraan cuaca per kelurahan/adm4 dan,
   opsional, prakiraan wilayah perairan dari peta-maritim.bmkg.go.id) serta perakit respons /api/weather.
   Jaringan hanya lewat `fetchJson` yang disuntikkan oleh src/app/api/weather/route.ts, sehingga semuanya dapat diuji
   tanpa jaringan:  node src/app/bmkg.test.mjs
   Pengurai sengaja toleran: field hilang, angka berupa string, bentuk larik berbeda, nilai di luar rentang → null,
   tidak pernah melempar. Nilai yang tidak dikirim BMKG tidak pernah ditebak.
   Atribusi wajib pada tampilan: "Sumber: BMKG". Lihat docs/ALNAV-DMS-WEATHER.md. */

export const BMKG_FORECAST_URL = "https://api.bmkg.go.id/publik/prakiraan-cuaca";
export const BMKG_MARITIME_URL = "https://peta-maritim.bmkg.go.id/public_api/perairan/";
export const BMKG_ATTRIBUTION = "BMKG (Badan Meteorologi, Klimatologi, dan Geofisika)";
export const WEATHER_FAIL_MESSAGE = "Data BMKG tidak dapat dimuat";

/** Kandidat kode wilayah tingkat IV (kelurahan, Kepmendagri) untuk pangkalan KRI ALAMANG-644 di Tanjung Priok,
    Jakarta Utara, diurutkan dari yang paling diharapkan. Dicoba berurutan; yang pertama memberi data dipakai.
    Kode terakhir (Kemayoran, Jakarta Pusat) adalah contoh resmi dokumentasi BMKG — cadangan bila kode Jakarta Utara
    berubah; nama lokasi selalu diambil dari respons BMKG sehingga tampilan tetap jujur. Timpa dengan env BMKG_ADM4. */
export const HOMEPORT_ADM4_CANDIDATES: readonly string[] = ["31.72.02.1001", "31.72.03.1001", "31.72.02.1002", "31.71.03.1001"];
export const ADM4_RE = /^\d{2}\.\d{2}\.\d{2}\.\d{4}$/;
/** Nama berkas wilayah perairan BMKG Maritim (tanpa ".json"), mis. "<kode>_<nama perairan>". Hanya karakter aman. */
export const MARITIME_AREA_RE = /^[A-Za-z0-9][A-Za-z0-9._ ()-]{2,79}$/;

export const KMH_PER_KNOT = 1.852;
/** Entri prakiraan yang lebih jauh dari ini terhadap waktu sekarang tidak dipakai (data usang/tidak relevan). */
export const MAX_ENTRY_DISTANCE_MS = 6 * 3600_000;
/** Data segar di memori instance server; setelah itu diambil ulang dari BMKG. */
export const FORECAST_FRESH_MS = 15 * 60_000;
/** Bila BMKG gagal, data terakhir yang berhasil masih boleh dipakai (ditandai stale: true) selama ini. */
export const FORECAST_STALE_MS = 6 * 3600_000;
export const MARINE_FRESH_MS = 30 * 60_000;
export const FETCH_TIMEOUT_MS = 5000;
export const FETCH_BUDGET_MS = 8000;
/** Setelah satu putaran pengambilan BMKG gagal, instance ini tidak menghubungi BMKG lagi selama ini (memo kegagalan;
    berlaku sejak awal putaran yang gagal). Permintaan di antaranya langsung dijawab dari cache/stale atau {ok:false}
    dengan checked_at = waktu percobaan itu. Cukup singkat agar "Coba lagi" di Dasbor segera berarti percobaan baru. */
export const FAIL_MEMO_MS = 20_000;
export const MAX_ADM4_ATTEMPTS = 4;

/* ------------------------------------------------------------------ tipe */

export type BmkgLocation = {
  adm4: string | null; desa: string | null; kecamatan: string | null; kotkab: string | null; provinsi: string | null;
  lat: number | null; lon: number | null; timezone: string | null;
};

export type BmkgEntry = {
  validAt: number;               // epoch ms (UTC) saat prakiraan berlaku
  localDatetime: string;         // "YYYY-MM-DD HH:mm:ss" waktu lokal lokasi (dari BMKG, atau dihitung dari UTC)
  weatherDesc: string;           // kondisi cuaca (Indonesia) dari BMKG; entri tanpa kondisi tidak dipakai
  weatherDescEn: string | null;
  weatherCode: number | null;
  t: number | null;              // °C
  hu: number | null;             // %
  wsKmh: number | null;          // km/jam (satuan BMKG)
  wdDeg: number | null;          // derajat arah ASAL angin
  wd: string | null;             // kode mata angin arah asal (BMKG, mis. "SE")
  wdTo: string | null;           // kode mata angin arah tujuan
  vsText: string | null;         // jarak pandang, teks BMKG (mis. "< 10 km")
  vsM: number | null;            // jarak pandang, meter
  tcc: number | null;            // tutupan awan %
  tp: number | null;             // curah hujan mm
};

export type BmkgForecast = { location: BmkgLocation; entries: BmkgEntry[]; analysisDate: string | null; tzOffsetH: number };

export type WeatherIcon = "cerah" | "cerah-berawan" | "berawan" | "berawan-tebal" | "kabut" | "hujan-ringan" | "hujan" | "hujan-lebat" | "petir";

export type MarineView = {
  source: "BMKG Maritim";
  area: string | null;           // nama wilayah perairan dari BMKG
  area_code: string | null;
  valid_from: string | null;     // ISO UTC
  valid_to: string | null;       // ISO UTC
  wave_cat: string | null;       // kategori gelombang BMKG (mis. "Rendah")
  wave_desc: string | null;      // teks rentang BMKG (mis. "0.5 - 1.25 m")
  wave_min_m: number | null;
  wave_max_m: number | null;
  sea_state: number | null;      // kode WMO 0..9 dari tinggi gelombang maksimum (atau kategori BMKG)
  weather: string | null;        // kondisi cuaca perairan (BMKG)
  wind_from: string | null;
  wind_to: string | null;
  wind_kn_min: number | null;    // knot (satuan BMKG Maritim)
  wind_kn_max: number | null;
  warning: string | null;        // peringatan BMKG (null bila "NIL"/kosong)
};

export type WeatherOk = {
  ok: true;
  source: "BMKG";
  attribution: string;
  adm4: string;
  location: { desa: string | null; kecamatan: string | null; kotkab: string | null; provinsi: string | null; lat: number | null; lon: number | null };
  valid_at: string;              // ISO UTC entri prakiraan terpilih
  local_datetime: string;        // "YYYY-MM-DD HH:mm:ss" waktu lokal
  tz: string;                    // "WIB" | "WITA" | "WIT" | "UTC+7" …
  weather_desc: string;          // kondisi cuaca BMKG (Indonesia) — selalu terisi bila ok
  weather_desc_en: string | null;
  weather_code: number | null;
  icon: WeatherIcon | null;
  is_day: boolean | null;
  t: number | null;              // °C
  hu: number | null;             // %
  ws: number | null;             // KNOT (dikonversi dari km/jam BMKG, 1 desimal)
  ws_kmh: number | null;
  wd_deg: number | null;         // arah asal angin, derajat
  wd: string | null;             // kode mata angin arah asal (BMKG)
  wd_id: string | null;          // nama mata angin arah asal dalam bahasa Indonesia, mis. "timur-tenggara"
  wd_to: string | null;
  vs_text: string | null;
  vs_m: number | null;
  /** Asal jarak pandang (2.1.8): "forecast" = entri prakiraan terdekat, "forecast-nearby" = entri BMKG lain ≤ 3 jam,
      "metar:<ICAO>" = pengamatan METAR bandara terdekat (stasiun meteorologi BMKG), null = tidak ada. */
  vs_source: string | null;
  /** 2.1.8: titik acuan (posisi kapal terbulatkan) atau null = pangkalan; jarak titik itu ke desa/kelurahan BMKG (km). */
  position: GeoPoint | null;
  near_km: number | null;
  tcc: number | null;
  tp: number | null;
  analysis_date: string | null;
  fetched_at: string;            // ISO UTC saat data diambil dari BMKG
  stale: boolean;                // true = BMKG sedang gagal, dipakai data terakhir yang berhasil (≤ 6 jam)
  marine: MarineView | null;
};

/** reason: "unavailable" = BMKG gagal/tidak terjangkau (boleh dicoba lagi); "out_of_range" = posisi kapal diketahui tetapi
    di luar jangkauan prakiraan desa/kelurahan BMKG (tidak ada nilai yang ditampilkan, bukan cuaca pangkalan);
    "position_unavailable" = klien mengirim posisi tetapi server tidak dapat memastikan posisi kapal. */
export type WeatherFailReason = "unavailable" | "out_of_range" | "position_unavailable";
export type WeatherFail = { ok: false; source: "BMKG"; reason: WeatherFailReason; message: string; checked_at: string };
export type WeatherResponse = WeatherOk | WeatherFail;

/* ------------------------------------------------------------------ util aman */

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** String bersih (tanpa karakter kendali, spasi diringkas) atau null; terlalu panjang → null. */
export function cleanText(v: unknown, max = 120): string | null {
  if (typeof v !== "string" && !(typeof v === "number" && Number.isFinite(v))) return null;
  const s = String(v).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return s && s.length <= max ? s : null;
}

/** Angka berhingga dalam rentang [min, max] atau null. Menerima string angka ("26", "3,9"). */
export function cleanNum(v: unknown, min: number, max: number): number | null {
  let n: number;
  if (typeof v === "number") n = v;
  else if (typeof v === "string") {
    const t = v.trim().replace(",", ".");
    if (!/^[-+]?\d+(\.\d+)?$/.test(t)) return null;
    n = Number(t);
  } else return null;
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

const round1 = (v: number) => Math.round(v * 10) / 10;
export const kmhToKnots = (kmh: number) => round1(kmh / KMH_PER_KNOT);

/* ------------------------------------------------------------------ waktu */

const TZ_OFFSETS: Record<string, number> = { "Asia/Jakarta": 7, "Asia/Pontianak": 7, "Asia/Makassar": 8, "Asia/Jayapura": 9 };
const TZ_LABELS: Record<number, string> = { 7: "WIB", 8: "WITA", 9: "WIT" };

/** Selisih jam zona dari nama IANA Indonesia atau bentuk "+0700"/"UTC+7"; tak dikenal → null. */
export function tzOffsetHours(tz: unknown): number | null {
  if (typeof tz !== "string") return null;
  const s = tz.trim();
  if (Object.prototype.hasOwnProperty.call(TZ_OFFSETS, s)) return TZ_OFFSETS[s];
  const m = /^(?:UTC|GMT)?\s*([+-])(\d{1,2})(?::?(\d{2}))?$/i.exec(s);
  if (!m) return null;
  const h = Number(m[2]) + Number(m[3] || 0) / 60;
  return h <= 14 ? (m[1] === "-" ? -h : h) : null;
}
export const tzLabel = (offsetH: number) => TZ_LABELS[offsetH] ?? "UTC" + (offsetH >= 0 ? "+" : "") + offsetH;

const DT_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/;
const YEAR_MIN = Date.UTC(2000, 0, 1), YEAR_MAX = Date.UTC(2100, 0, 1);

/** Komponen tanggal-jam → epoch ms seolah UTC, dengan validasi kalender. */
function partsToUtc(s: string): number | null {
  const m = DT_RE.exec(s);
  if (!m) return null;
  const [y, mo, d, h, mi, se] = [m[1], m[2], m[3], m[4], m[5], m[6] || "0"].map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) return null;
  const t = Date.UTC(y, mo - 1, d, h, mi, se);
  const back = new Date(t);
  if (back.getUTCDate() !== d || back.getUTCMonth() !== mo - 1) return null;
  return t >= YEAR_MIN && t < YEAR_MAX ? t : null;
}

/** Stempel waktu UTC BMKG: ISO dengan Z/offset ("2026-11-30T09:00:00Z"), atau "YYYY-MM-DD HH:mm[:ss]" (dianggap UTC),
    boleh diakhiri " UTC" (format BMKG Maritim). */
export function parseUtcStamp(v: unknown): number | null {
  if (typeof v !== "string") return null;
  let s = v.trim();
  if (!s) return null;
  s = s.replace(/\s*UTC$/i, "");
  if (/(Z|[+-]\d{2}:?\d{2})$/.test(s) && /^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const t = Date.parse(s);
    return Number.isFinite(t) && t >= YEAR_MIN && t < YEAR_MAX ? t : null;
  }
  return partsToUtc(s);
}

/** "YYYY-MM-DD HH:mm[:ss]" waktu lokal (selisih offsetH jam) → epoch ms UTC. */
export function parseLocalStamp(v: unknown, offsetH: number): number | null {
  if (typeof v !== "string") return null;
  const t = partsToUtc(v.trim());
  return t == null ? null : t - offsetH * 3600_000;
}

const pad2 = (n: number) => String(n).padStart(2, "0");
/** epoch ms → "YYYY-MM-DD HH:mm:ss" pada selisih offsetH jam. */
export function formatLocal(ms: number, offsetH: number): string {
  const d = new Date(ms + offsetH * 3600_000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
}

/* ------------------------------------------------------------------ kosakata BMKG */

/** Kode cuaca BMKG → keterangan resmi BMKG (dipakai hanya bila weather_desc tidak dikirim). */
export const BMKG_WEATHER_CODES: Readonly<Record<number, string>> = {
  0: "Cerah", 1: "Cerah Berawan", 2: "Cerah Berawan", 3: "Berawan", 4: "Berawan Tebal", 5: "Udara Kabur", 10: "Asap",
  45: "Kabut", 60: "Hujan Ringan", 61: "Hujan Sedang", 63: "Hujan Lebat", 80: "Hujan Lokal", 95: "Hujan Petir", 97: "Hujan Petir",
  100: "Cerah", 101: "Cerah Berawan", 102: "Cerah Berawan", 103: "Berawan", 104: "Berawan Tebal",
};

/** Ikon sederhana dari kode BMKG, atau dari teks kondisi bila kode tidak dikenal. */
export function weatherIcon(code: number | null, desc: string | null): WeatherIcon | null {
  switch (code) {
    case 0: case 100: return "cerah";
    case 1: case 2: case 101: case 102: return "cerah-berawan";
    case 3: case 103: return "berawan";
    case 4: case 104: return "berawan-tebal";
    case 5: case 10: case 45: return "kabut";
    case 60: case 80: return "hujan-ringan";
    case 61: return "hujan";
    case 63: return "hujan-lebat";
    case 95: case 97: return "petir";
  }
  const s = (desc || "").toLowerCase();
  if (!s) return null;
  if (/petir|badai|thunder/.test(s)) return "petir";
  if (/lebat|heavy/.test(s)) return "hujan-lebat";
  if (/ringan|gerimis|lokal|light|drizzle|isolated/.test(s)) return "hujan-ringan";
  if (/hujan|rain|shower/.test(s)) return "hujan";
  if (/kabut|kabur|asap|fog|haze|smoke|mist/.test(s)) return "kabut";
  if (/berawan tebal|mendung|overcast/.test(s)) return "berawan-tebal";
  if (/cerah berawan|partly/.test(s)) return "cerah-berawan";
  if (/berawan|cloud/.test(s)) return "berawan";
  if (/cerah|clear|sunny/.test(s)) return "cerah";
  return null;
}

/** 16 mata angin (sama dengan nama di Dasbor). */
export const COMPASS_ID = ["utara", "utara-timur laut", "timur laut", "timur-timur laut", "timur", "timur-tenggara", "tenggara", "selatan-tenggara",
  "selatan", "selatan-barat daya", "barat daya", "barat-barat daya", "barat", "barat-barat laut", "barat laut", "utara-barat laut"] as const;
const COMPASS_EN = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
/** Singkatan Indonesia yang kadang dipakai BMKG (U, TL, T, TG, S, BD, B, BL). */
const COMPASS_ID_ABBR: Record<string, number> = { U: 0, TL: 2, T: 4, TG: 6, S: 8, BD: 10, B: 12, BL: 14 };

/** Kode mata angin (BMKG: "SE", "ESE", atau singkatan Indonesia) → nama Indonesia; selain itu dari derajat. */
export function compassId(code: string | null, deg: number | null): string | null {
  const c = (code || "").trim().toUpperCase();
  if (c) {
    const i = COMPASS_EN.indexOf(c);
    if (i >= 0) return COMPASS_ID[i];
    if (Object.prototype.hasOwnProperty.call(COMPASS_ID_ABBR, c)) return COMPASS_ID[COMPASS_ID_ABBR[c]];
    if (c === "VARIABLE" || c === "VAR" || c === "VRB") return "berubah-ubah";
  }
  if (deg == null || !Number.isFinite(deg)) return null;
  return COMPASS_ID[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}

/* ------------------------------------------------------------------ prakiraan cuaca (adm4) */

function parseLocation(v: unknown): BmkgLocation {
  const o = isObj(v) ? v : {};
  const adm4 = cleanText(o.adm4, 20);
  return {
    adm4: adm4 && ADM4_RE.test(adm4) ? adm4 : null,
    desa: cleanText(o.desa, 80),
    kecamatan: cleanText(o.kecamatan, 80),
    kotkab: cleanText(o.kotkab, 80),
    provinsi: cleanText(o.provinsi, 80),
    lat: cleanNum(o.lat, -90, 90),
    lon: cleanNum(o.lon, -180, 180),
    timezone: cleanText(o.timezone, 40),
  };
}

const mergeLocation = (a: BmkgLocation, b: BmkgLocation): BmkgLocation => ({
  adm4: a.adm4 ?? b.adm4, desa: a.desa ?? b.desa, kecamatan: a.kecamatan ?? b.kecamatan, kotkab: a.kotkab ?? b.kotkab,
  provinsi: a.provinsi ?? b.provinsi, lat: a.lat ?? b.lat, lon: a.lon ?? b.lon, timezone: a.timezone ?? b.timezone,
});

const LOCAL_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/;

function parseEntry(e: unknown, offsetH: number): BmkgEntry | null {
  if (!isObj(e)) return null;
  const localRaw = typeof e.local_datetime === "string" && LOCAL_RE.test(e.local_datetime.trim()) ? e.local_datetime.trim() : null;
  let validAt = parseUtcStamp(e.datetime) ?? parseUtcStamp(e.utc_datetime);
  if (validAt == null && localRaw) validAt = parseLocalStamp(localRaw, offsetH);
  if (validAt == null) return null;
  const codeRaw = cleanNum(e.weather, 0, 999);
  const weatherCode = codeRaw != null && Number.isInteger(codeRaw) ? codeRaw : null;
  const weatherDesc = cleanText(e.weather_desc, 60) ?? (weatherCode != null ? BMKG_WEATHER_CODES[weatherCode] ?? null : null);
  if (!weatherDesc) return null;
  const local = localRaw ? (localRaw.replace("T", " ") + (localRaw.length === 16 ? ":00" : "")) : formatLocal(validAt, offsetH);
  const wdDegRaw = cleanNum(e.wd_deg, 0, 360);
  return {
    validAt,
    localDatetime: local,
    weatherDesc,
    weatherDescEn: cleanText(e.weather_desc_en, 60),
    weatherCode,
    t: cleanNum(e.t, -30, 60),
    hu: cleanNum(e.hu, 0, 100),
    wsKmh: cleanNum(e.ws, 0, 400),
    wdDeg: wdDegRaw == null ? null : wdDegRaw % 360,
    wd: cleanText(e.wd, 12),
    wdTo: cleanText(e.wd_to, 12),
    vsText: cleanText(e.vs_text, 40),
    vsM: cleanNum(e.vs, 0, 100000),
    tcc: cleanNum(e.tcc, 0, 100),
    tp: cleanNum(e.tp, 0, 1000),
  };
}

/** Kumpulkan objek entri dari `cuaca` (larik dari larik per hari, atau larik datar), maksimum 2 tingkat. */
function collectEntries(cuaca: unknown, out: unknown[], depth = 0): void {
  if (!Array.isArray(cuaca) || depth > 2 || out.length > 500) return;
  for (const x of cuaca) {
    if (Array.isArray(x)) collectEntries(x, out, depth + 1);
    else if (isObj(x)) out.push(x);
  }
}

/** JSON publik BMKG prakiraan-cuaca?adm4=… → lokasi + entri terurut waktu (tanpa duplikat). null bila tak terpakai. */
export function parseBmkgForecast(json: unknown): BmkgForecast | null {
  if (!isObj(json)) return null;
  const blocks = Array.isArray(json.data) ? json.data.filter(isObj) : isObj(json.data) ? [json.data] : [];
  let location = parseLocation(json.lokasi);
  for (const b of blocks) location = mergeLocation(location, parseLocation(b.lokasi));
  const offsetH = tzOffsetHours(location.timezone) ?? 7; // lokasi pangkalan (Jakarta) = WIB bila BMKG tidak menyebut zona
  const raw: unknown[] = [];
  for (const b of blocks) collectEntries(b.cuaca, raw);
  if (!blocks.length) collectEntries(json.cuaca, raw);
  const byTime = new Map<number, BmkgEntry>();
  for (const r of raw) {
    const e = parseEntry(r, offsetH);
    if (e && !byTime.has(e.validAt)) byTime.set(e.validAt, e);
  }
  const entries = [...byTime.values()].sort((a, b) => a.validAt - b.validAt);
  if (!entries.length) return null;
  const analysisFirst = raw.find(r => isObj(r) && typeof r.analysis_date === "string") as Record<string, unknown> | undefined;
  return { location, entries, analysisDate: cleanText(analysisFirst?.analysis_date, 40), tzOffsetH: offsetH };
}

/** Entri prakiraan terdekat ke `nowMs` (seri → yang lebih awal); null bila yang terdekat lebih jauh dari maxDistanceMs. */
export function pickClosest(entries: readonly BmkgEntry[], nowMs: number, maxDistanceMs = MAX_ENTRY_DISTANCE_MS): BmkgEntry | null {
  let best: BmkgEntry | null = null, bestD = Infinity;
  for (const e of entries) {
    const d = Math.abs(e.validAt - nowMs);
    if (d < bestD || (d === bestD && best && e.validAt < best.validAt)) { best = e; bestD = d; }
  }
  return best && bestD <= maxDistanceMs ? best : null;
}

/* ------------------------------------------------------------------ prakiraan maritim (opsional) */

/** Kode keadaan laut WMO (tabel 3700) dari tinggi gelombang (m). */
export function waveCodeFromHeight(h: number): number | null {
  if (!Number.isFinite(h) || h < 0 || h > 50) return null;
  if (h === 0) return 0;
  const limits = [0.1, 0.5, 1.25, 2.5, 4, 6, 9, 14];
  for (let i = 0; i < limits.length; i++) if (h <= limits[i]) return i + 1;
  return 9;
}

/** Kategori gelombang BMKG → kode WMO (dipakai hanya bila rentang meter tidak ada). */
export function waveCodeFromCategory(cat: string | null): number | null {
  const s = (cat || "").toLowerCase().replace(/\s+/g, " ").trim();
  if (!s) return null;
  if (s.includes("sangat ekstrem")) return 8;
  if (s.includes("ekstrem")) return 7;
  if (s.includes("sangat tinggi")) return 6;
  if (s.includes("tinggi")) return 5;
  if (s.includes("sedang")) return 4;
  if (s.includes("rendah")) return 3;
  if (s.includes("tenang")) return 2;
  return null;
}

/** "0.5 - 1.25 m", "0,5–1,25 m", "1.25 s.d. 2.5 m", "2 m" → {min, max} (meter). */
export function parseWaveRange(v: unknown): { min: number; max: number } | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/,/g, ".");
  const m = /(\d+(?:\.\d+)?)\s*(?:-|–|—|s\.?\s?d\.?|sampai|hingga|to)\s*(\d+(?:\.\d+)?)/i.exec(s);
  if (m) {
    const a = Number(m[1]), b = Number(m[2]);
    if (Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b >= a && b <= 50) return { min: a, max: b };
    return null;
  }
  const one = /(\d+(?:\.\d+)?)\s*m\b/i.exec(s);
  if (one) { const a = Number(one[1]); if (Number.isFinite(a) && a >= 0 && a <= 50) return { min: a, max: a }; }
  return null;
}

/** JSON BMKG Maritim (wilayah perairan) → entri yang berlaku sekarang (atau yang terdekat berikutnya). */
export function parseBmkgMaritime(json: unknown, nowMs: number): MarineView | null {
  if (!isObj(json)) return null;
  const rows = Array.isArray(json.data) ? json.data : Array.isArray(json) ? json : [];
  type Row = { from: number | null; to: number | null; r: Record<string, unknown> };
  const parsed: Row[] = [];
  for (const r of rows) {
    if (!isObj(r)) continue;
    const waveCat = cleanText(r.wave_cat, 40), waveDesc = cleanText(r.wave_desc, 60);
    if (!waveCat && !parseWaveRange(waveDesc)) continue;
    parsed.push({ from: parseUtcStamp(r.valid_from), to: parseUtcStamp(r.valid_to), r });
  }
  if (!parsed.length) return null;
  const current = parsed.find(p => p.from != null && p.to != null && p.from <= nowMs && nowMs < p.to)
    ?? parsed.filter(p => p.from != null && p.from > nowMs).sort((a, b) => (a.from as number) - (b.from as number))[0]
    ?? null;
  if (!current) return null;
  const r = current.r;
  const waveCat = cleanText(r.wave_cat, 40), waveDesc = cleanText(r.wave_desc, 60);
  const range = parseWaveRange(waveDesc);
  const warn = cleanText(r.warning_desc, 300);
  const wMin = cleanNum(r.wind_speed_min, 0, 200), wMax = cleanNum(r.wind_speed_max, 0, 200);
  return {
    source: "BMKG Maritim",
    area: cleanText(json.name, 80) ?? cleanText(json.wilayah, 80),
    area_code: cleanText(json.code, 20),
    valid_from: current.from != null ? new Date(current.from).toISOString() : null,
    valid_to: current.to != null ? new Date(current.to).toISOString() : null,
    wave_cat: waveCat,
    wave_desc: waveDesc,
    wave_min_m: range?.min ?? null,
    wave_max_m: range?.max ?? null,
    sea_state: range ? waveCodeFromHeight(range.max) : waveCodeFromCategory(waveCat),
    weather: cleanText(r.weather, 60),
    wind_from: cleanText(r.wind_from, 30),
    wind_to: cleanText(r.wind_to, 30),
    wind_kn_min: wMin,
    wind_kn_max: wMax != null && (wMin == null || wMax >= wMin) ? wMax : null,
    warning: warn && !/^(nil|tidak ada|-)$/i.test(warn) ? warn : null,
  };
}

/* ------------------------------------------------------------------ posisi kapal → wilayah BMKG (2.1.8) */
/* Pemilik: "Data BMKG-nya sesuai lokasi GPS Admin". API publik BMKG hanya menerima kode desa/kelurahan (adm4), jadi
   posisi kapal (GPS Admin tersimpan) dipetakan ke adm4 terdekat memakai indeks titik desa/kelurahan
   (src/app/data/bmkg-desa.json, dari paket geografis 1.3.2 — asal data & atribusi: docs/ALNAV-DMS-WEATHER.md) —
   kandidat berikutnya dicoba bila kode terdekat tidak dikenal BMKG atau lokasi yang dijawab BMKG jauh dari kapal.
   Tanpa posisi diketahui: kandidat pangkalan (Tanjung Priok). Posisi diketahui tetapi di luar jangkauan (tidak ada
   desa ≤ NEAREST_MAX_KM, atau di luar kotak ZEE) → {ok:false, reason:"out_of_range"}, bukan cuaca pangkalan. */
export type GeoPoint = { lat: number; lon: number };
/** Pangkalan (Kel. Tanjung Priok, koordinat BMKG) — titik acuan bila posisi kapal tidak diketahui. */
export const HOMEPORT: GeoPoint = { lat: -6.1088734921, lon: 106.8791491018 };
/** Posisi dibulatkan ke 0,02° (≈ 2 km) agar cache server/CDN tetap efektif saat kapal bergerak. */
export const POSITION_STEP = 0.02;
/** Desa/kelurahan terdekat yang dicoba (berurutan) dan jarak terjauhnya; NEAREST_POOL = kandidat yang dihitung
    sebelum kode yang tercatat buruk (badAdm4) disisihkan. */
export const NEAREST_ADM4 = 4;
export const NEAREST_POOL = 10;
export const NEAREST_MAX_KM = 200;
/** Lokasi jawaban BMKG untuk satu adm4 boleh berbeda dari titik indeks sejauh ini (+ jarak kapal ke titik indeks). */
export const LOCATION_SLACK_KM = 25;
export const LOCATION_MIN_KM = 50;
/** Kode adm4 yang terbukti buruk (tidak dikenal BMKG saat kandidat lain berhasil, atau lokasinya jauh dari kapal)
    tidak dicoba lagi selama BAD_ADM4_MS. */
export const BAD_ADM4_MS = 6 * 3600_000;

/** Kotak perairan Indonesia (± ZEE): lintang −13…8, bujur 92…142. */
export const POSITION_BOX = { latMin: -13, latMax: 8, lonMin: 92, lonMax: 142 } as const;
/** lat/lon (string/angka) → titik terbulatkan di kotak perairan Indonesia, atau null bila tidak sah/di luar kotak. */
export function parsePosition(lat: unknown, lon: unknown): GeoPoint | null {
  if (lat === null || lat === undefined || lat === "" || lon === null || lon === undefined || lon === "") return null;
  const a = cleanNum(lat, POSITION_BOX.latMin, POSITION_BOX.latMax), b = cleanNum(lon, POSITION_BOX.lonMin, POSITION_BOX.lonMax);
  if (a === null || b === null) return null;
  const r = (v: number) => Number((Math.round(v / POSITION_STEP) * POSITION_STEP).toFixed(2));
  return { lat: r(a), lon: r(b) };
}

/** Jarak lingkaran besar (km). */
export function kmBetween(a: GeoPoint, b: GeoPoint): number {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Indeks ringkas: kode adm4 tanpa titik (dipisah koma) dan koordinat dalam 1e-5 derajat. */
export type DesaIndex = { codes: string; lat: number[]; lon: number[] };
const desaCodes = new WeakMap<DesaIndex, string[]>();
const dotted = (c: string) => c.slice(0, 2) + "." + c.slice(2, 4) + "." + c.slice(4, 6) + "." + c.slice(6);

/** k kode adm4 terdekat dari titik p (terurut dekat → jauh), maksimum NEAREST_MAX_KM. */
export function nearestAdm4(index: DesaIndex | null | undefined, p: GeoPoint, k = NEAREST_ADM4): { adm4: string; km: number }[] {
  if (!index || typeof index.codes !== "string" || !Array.isArray(index.lat) || !Array.isArray(index.lon)) return [];
  let codes = desaCodes.get(index);
  if (!codes) { codes = index.codes.split(","); desaCodes.set(index, codes); }
  const n = Math.min(codes.length, index.lat.length, index.lon.length);
  const cosLat = Math.cos((p.lat * Math.PI) / 180);
  const best: { i: number; d: number }[] = [];
  for (let i = 0; i < n; i++) {
    const dy = index.lat[i] / 1e5 - p.lat, dx = (index.lon[i] / 1e5 - p.lon) * cosLat, d = dx * dx + dy * dy;
    if (best.length < k || d < best[best.length - 1].d) {
      best.push({ i, d }); best.sort((x, y) => x.d - y.d);
      if (best.length > k) best.pop();
    }
  }
  return best
    .map(b => ({ adm4: dotted(codes![b.i]), km: kmBetween(p, { lat: index.lat[b.i] / 1e5, lon: index.lon[b.i] / 1e5 }) }))
    .filter(x => ADM4_RE.test(x.adm4) && x.km <= NEAREST_MAX_KM);
}

/* ------------------------------------------------------------------ jarak pandang: cadangan (2.1.8) */

/** Entri BMKG lain yang dipakai bila entri terdekat tidak memuat jarak pandang: paling jauh 3 jam darinya. */
export const VS_NEIGHBOR_MS = 3 * 3600_000;
/** Cadangan terakhir: pengamatan METAR bandara terdekat pangkalan — diterbitkan stasiun meteorologi BMKG, disalurkan
    API data publik aviationweather.gov (tanpa kunci): Halim Perdanakusuma (WIHH), lalu Soekarno-Hatta (WIII). */
export const METAR_STATIONS: readonly string[] = ["WIHH", "WIII"];
export const METAR_URL = "https://aviationweather.gov/api/data/metar?ids=" + METAR_STATIONS.join(",") + "&format=json&hours=3";
/** Koordinat stasiun bawaan (dipakai bila respons tidak memuat lat/lon). */
const METAR_COORDS: Readonly<Record<string, GeoPoint>> = { WIHH: { lat: -6.2666, lon: 106.891 }, WIII: { lat: -6.125, lon: 106.659 } };
/** Dengan posisi kapal: semua METAR dalam kotak ±METAR_BOX_DEG di sekitar titik grid METAR_GRID_DEG terdekat (posisi
    yang berdekatan berbagi satu respons tersimpan); dipilih stasiun terdekat dari posisi kapal ≤ METAR_MAX_KM. */
export const METAR_GRID_DEG = 0.5;
export const METAR_BOX_DEG = 2.1; // ≥ 0,25° + 200 km di lintang 13°: kotak selalu menjangkau METAR_MAX_KM
export const METAR_MAX_KM = 200;
/** Daftar stasiun METAR (ICAO, lintang, bujur) — src/app/data/metar-stations.json (NOAA, domain publik). */
export type MetarStations = { stations: [string, number, number][] };
/** Paling banyak sekian stasiun terdekat (≤ METAR_MAX_KM) diminta lewat `ids=` (URL pendek, cepat dan mudah di-cache). */
export const METAR_NEAR_N = 4;
/** Hanya stasiun Indonesia (prefiks ICAO WA/WI/WR) — METAR-nya diterbitkan stasiun meteorologi BMKG, sesuai atribusi
    "BMKG" pada kartu Cuaca. Stasiun negara tetangga (mis. WSSS Changi) tidak dipakai. */
export const METAR_ID_RE = /^W[AIR][A-Z0-9]{2}$/;
/** URL METAR untuk posisi kapal. Dengan daftar stasiun: `ids=` stasiun terdekat (urut abjad agar kunci cache stabil);
    tidak ada stasiun ≤ 200 km → null (tidak ada panggilan). Tanpa daftar: kotak ±2° di grid 0,5°. Tanpa posisi: WIHH/WIII. */
export function metarUrl(p: GeoPoint | null | undefined, list?: MetarStations | null): string | null {
  if (!p) return METAR_URL;
  if (list && Array.isArray(list.stations)) {
    const near = list.stations
      .filter(s => Array.isArray(s) && METAR_ID_RE.test(String(s[0])) && Number.isFinite(s[1]) && Number.isFinite(s[2]))
      .map(s => ({ id: s[0], km: kmBetween(p, { lat: s[1], lon: s[2] }) }))
      .filter(x => x.km <= METAR_MAX_KM)
      .sort((a, b) => a.km - b.km)
      .slice(0, METAR_NEAR_N)
      .map(x => x.id)
      .sort();
    return near.length ? "https://aviationweather.gov/api/data/metar?ids=" + near.join(",") + "&format=json&hours=3" : null;
  }
  const g = (v: number) => Math.round(v / METAR_GRID_DEG) * METAR_GRID_DEG;
  const f = (v: number) => v.toFixed(2);
  const lat = g(p.lat), lon = g(p.lon);
  return `https://aviationweather.gov/api/data/metar?bbox=${f(lat - METAR_BOX_DEG)},${f(lon - METAR_BOX_DEG)},${f(lat + METAR_BOX_DEG)},${f(lon + METAR_BOX_DEG)}&format=json&hours=3`;
}
export const METAR_MAX_AGE_MS = 3 * 3600_000;
export const METAR_FRESH_MS = 20 * 60_000;
/** Waktu tunggu METAR dalam satu respons = sisa anggaran (TOTAL_BUDGET_MS sejak permintaan masuk, termasuk pembacaan
    posisi kapal dan prakiraan BMKG), paling lama 6 s. aviationweather.gov kadang menjawab 0,1–9 s (diukur
    30 Nov 2026): pengambilan yang lebih lama selesai di latar belakang dan mengisi cache. */
export const METAR_TIMEOUT_MS = 6000;
/** Batas satu pengambilan METAR; bagian yang melewati waktu tunggu selesai di latar belakang (route: `after`, dengan
    maxDuration 25 s) dan mengisi cache untuk permintaan berikutnya (Dasbor mencoba lagi setelah 90 s). */
export const METAR_FETCH_TIMEOUT_MS = 12_000;
/** Anggaran tunggu METAR, dihitung sejak permintaan masuk (startedAt: termasuk pembacaan posisi ≤ 2 s dan prakiraan
    BMKG). Prakiraan sendiri punya anggaran FETCH_BUDGET_MS (8 s) dari awal pemuatannya, jadi kasus terburuk respons
    ± 2 + 8 = 10 s — tetap di bawah batas klien Dasbor (15 s). */
export const TOTAL_BUDGET_MS = 9500;

/** Meter → teks gaya BMKG: ≥ 9999 m "> 10 km", ≥ 5 km dibulatkan km, di bawahnya satu desimal ("4,5 km"). */
export function visibilityText(m: number): string {
  if (m >= 9999) return "> 10 km";
  if (m >= 5000) return Math.round(m / 1000) + " km";
  return String(Math.round(m / 100) / 10).replace(".", ",") + " km";
}

/** Jarak pandang (meter) dari METAR mentah: grup sesudah angin (dan sesudah grup arah angin berubah dddVddd);
    "9999" → 10000, "CAVOK" → 10000; selain itu null. Hanya bagian pengamatan (sebelum TEMPO/BECMG/NOSIG/RMK) —
    prakiraan tren tidak pernah dipakai sebagai pengamatan. Angin tak terbaca ("/////KT") tetap diterima sebagai jangkar. */
export function metarVisibilityM(raw: string): number | null {
  const all = raw.trim().split(/\s+/);
  const cut = all.findIndex(t => /^(TEMPO|BECMG|NOSIG|RMK|FM\d{4,6}|TL\d{4}|AT\d{4})$/.test(t));
  const toks = cut < 0 ? all : all.slice(0, cut);
  const wi = toks.findIndex(t => /^((\d{3}|VRB)\d{2,3}(G\d{2,3})?|\/{5})(KT|MPS)$/.test(t));
  if (wi < 0) return null;
  for (let i = wi + 1; i < Math.min(toks.length, wi + 3); i++) {
    const t = toks[i];
    if (/^\d{3}V\d{3}$/.test(t)) continue;
    if (t === "CAVOK") return 10000;
    const m = /^(\d{4})(NDV)?$/.exec(t);
    return m ? (Number(m[1]) >= 9999 ? 10000 : Number(m[1])) : null;
  }
  return null;
}

const metarTime = (o: Record<string, unknown>): number | null => {
  const s = cleanNum(o.obsTime, 946684800, 4102444800);
  return s !== null ? s * 1000 : parseUtcStamp(o.reportTime);
};

/** Jarak pandang dari respons JSON aviationweather.gov: stasiun terdekat dari titik acuan (posisi kapal; bawaan
    pangkalan) lebih dulu, maksimum METAR_MAX_KM; pengamatan terbaru ≤ METAR_MAX_AGE_MS; rawOb diutamakan, lalu
    "visib" (mil statuta; "6+"/"10+" = > 10 km). */
export function parseMetarVisibility(json: unknown, nowMs: number, at: GeoPoint = HOMEPORT): { vsM: number; vsText: string; station: string; at: number; km: number | null } | null {
  if (!Array.isArray(json)) return null;
  const rows = json.filter(isObj).filter(o => typeof o.icaoId === "string" && METAR_ID_RE.test(o.icaoId));
  const where = (st: string): GeoPoint | null => {
    const o = rows.find(r => r.icaoId === st && cleanNum(r.lat, -90, 90) !== null && cleanNum(r.lon, -180, 180) !== null);
    return o ? { lat: Number(o.lat), lon: Number(o.lon) } : METAR_COORDS[st] ?? null;
  };
  const stations = [...new Set(rows.map(r => r.icaoId as string))]
    .map(st => { const p = where(st); return { st, km: p ? kmBetween(at, p) : null }; })
    .filter(x => x.km === null ? METAR_STATIONS.includes(x.st) : x.km <= METAR_MAX_KM)
    .sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9) || METAR_STATIONS.indexOf(a.st) - METAR_STATIONS.indexOf(b.st));
  for (const { st, km } of stations) {
    const obs = rows.filter(o => o.icaoId === st)
      .map(o => ({ o, at: metarTime(o) }))
      .filter((x): x is { o: Record<string, unknown>; at: number } => x.at !== null && nowMs - x.at >= -600_000 && nowMs - x.at <= METAR_MAX_AGE_MS)
      .sort((a, b) => b.at - a.at);
    for (const { o, at } of obs) {
      let m = typeof o.rawOb === "string" ? metarVisibilityM(o.rawOb) : null;
      if (m === null) {
        if (o.visib === "6+" || o.visib === "10+") m = 10000;
        else { const sm = cleanNum(o.visib, 0, 60); if (sm !== null) m = Math.round(sm * 1609.344); }
      }
      if (m !== null && m >= 0 && m <= 100000) return { vsM: m, vsText: visibilityText(m), station: st, at, km: km === null ? null : Math.round(km) };
    }
  }
  return null;
}

/* ------------------------------------------------------------------ respons */

/** Rakit respons sukses dari prakiraan; null bila tidak ada entri yang cukup dekat dengan sekarang. */
export function buildWeatherPayload(fc: BmkgForecast, nowMs: number,
  meta: { adm4: string; fetchedAt: number; stale: boolean; marine: MarineView | null; position?: GeoPoint | null }): WeatherOk | null {
  const e = pickClosest(fc.entries, nowMs);
  if (!e) return null;
  /* Jarak pandang: entri terdekat; bila kosong, entri BMKG lain yang memuatnya dalam ±3 jam (tetap data BMKG). */
  const hasVs = (x: BmkgEntry) => x.vsText !== null || x.vsM !== null;
  const vsEntry = hasVs(e) ? e : pickClosest(fc.entries.filter(hasVs), e.validAt, VS_NEIGHBOR_MS);
  const hour = Number(e.localDatetime.slice(11, 13));
  return {
    ok: true,
    source: "BMKG",
    attribution: BMKG_ATTRIBUTION,
    adm4: meta.adm4,
    location: { desa: fc.location.desa, kecamatan: fc.location.kecamatan, kotkab: fc.location.kotkab, provinsi: fc.location.provinsi, lat: fc.location.lat, lon: fc.location.lon },
    valid_at: new Date(e.validAt).toISOString(),
    local_datetime: e.localDatetime,
    tz: tzLabel(fc.tzOffsetH),
    weather_desc: e.weatherDesc,
    weather_desc_en: e.weatherDescEn,
    weather_code: e.weatherCode,
    icon: weatherIcon(e.weatherCode, e.weatherDesc),
    is_day: Number.isFinite(hour) ? hour >= 6 && hour < 18 : null,
    t: e.t,
    hu: e.hu,
    ws: e.wsKmh == null ? null : kmhToKnots(e.wsKmh),
    ws_kmh: e.wsKmh,
    wd_deg: e.wdDeg,
    wd: e.wd,
    wd_id: compassId(e.wd, e.wdDeg),
    wd_to: e.wdTo,
    vs_text: vsEntry ? vsEntry.vsText ?? (vsEntry.vsM !== null ? visibilityText(vsEntry.vsM) : null) : null,
    vs_m: vsEntry ? vsEntry.vsM : null,
    vs_source: vsEntry ? (vsEntry === e ? "forecast" : "forecast-nearby") : null,
    position: meta.position ?? null,
    near_km: meta.position && fc.location.lat !== null && fc.location.lon !== null
      ? Math.round(kmBetween(meta.position, { lat: fc.location.lat, lon: fc.location.lon }) * 10) / 10 : null,
    tcc: e.tcc,
    tp: e.tp,
    analysis_date: fc.analysisDate,
    fetched_at: new Date(meta.fetchedAt).toISOString(),
    stale: meta.stale,
    marine: meta.marine,
  };
}

export const weatherFail = (nowMs: number, reason: WeatherFailReason = "unavailable"): WeatherFail =>
  ({ ok: false, source: "BMKG", reason, message: WEATHER_FAIL_MESSAGE, checked_at: new Date(nowMs).toISOString() });

/** Daftar adm4 yang dicoba: env (boleh dipisah koma, hanya format sah) lalu kandidat bawaan; tanpa duplikat. */
export function adm4Candidates(env?: string | null, preferred?: string | null): string[] {
  const fromEnv = (env || "").split(/[,\s;]+/).map(s => s.trim()).filter(s => ADM4_RE.test(s));
  const list = [...(preferred && ADM4_RE.test(preferred) ? [preferred] : []), ...fromEnv, ...HOMEPORT_ADM4_CANDIDATES];
  return [...new Set(list)];
}

export const forecastUrl = (adm4: string) => `${BMKG_FORECAST_URL}?adm4=${encodeURIComponent(adm4)}`;
export function maritimeUrl(area: string | null | undefined): string | null {
  const a = (area || "").trim();
  if (!a || !MARITIME_AREA_RE.test(a) || a.includes("..")) return null;
  return BMKG_MARITIME_URL + encodeURIComponent(a) + ".json";
}

/* ------------------------------------------------------------------ layanan (jaringan disuntikkan) */

export type FetchJson = (url: string, timeoutMs: number) => Promise<unknown | null>;
/** Jawaban HTTP 404 (BMKG: "Data cuaca tidak ditemukan" = kode adm4 tidak dikenal) — dibedakan dari gangguan sementara
    (batas waktu, 5xx, 429, jaringan, JSON rusak → null). */
export const HTTP_NOT_FOUND: Readonly<{ httpStatus: 404 }> = Object.freeze({ httpStatus: 404 as const });

export const MAX_RESPONSE_BYTES = 1_000_000;

/** fetch → JSON dengan batas waktu dan batas ukuran (dibaca bertahap; berhenti bila > MAX_RESPONSE_BYTES).
    Status selain 2xx, JSON rusak, waktu habis atau galat jaringan → null (tidak pernah melempar). Tanpa kredensial. */
export function createFetchJson(fetchImpl?: typeof fetch): FetchJson {
  return async (url, timeoutMs) => {
    try {
      const f = fetchImpl ?? globalThis.fetch;
      const res = await f(url, {
        headers: { accept: "application/json", "user-agent": "Mozilla/5.0 (compatible; dms-weather/1.0)" },
        cache: "no-store",
        redirect: "follow",
        signal: AbortSignal.timeout(Math.max(1, Math.min(timeoutMs, 30_000))),
      });
      if (!res.ok || !res.body) { await res.body?.cancel().catch(() => undefined); return res.status === 404 ? HTTP_NOT_FOUND : null; }
      if (Number(res.headers.get("content-length") || 0) > MAX_RESPONSE_BYTES) { await res.body.cancel().catch(() => undefined); return null; }
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_RESPONSE_BYTES) { await reader.cancel().catch(() => undefined); return null; }
        chunks.push(value);
      }
      const buf = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) { buf.set(c, off); off += c.byteLength; }
      return JSON.parse(new TextDecoder("utf-8").decode(buf)) as unknown;
    } catch {
      return null;
    }
  };
}

export type WeatherCache = {
  /** Prakiraan per adm4 (2.1.8: posisi kapal berpindah-pindah; paling banyak CACHE_MAX entri). */
  forecasts: Map<string, { at: number; adm4: string; fc: BmkgForecast }>;
  marine: { at: number; area: string; json: unknown } | null;
  preferredAdm4: string | null;
  /** Awal putaran prakiraan terakhir yang gagal (memo kegagalan, FAIL_MEMO_MS) dan daftar kandidat yang gagal. */
  forecastFailAt: number | null;
  forecastFailKey: string | null;
  /** Awal pengambilan maritim terakhir yang gagal, per area. */
  marineFailAt: { area: string; at: number } | null;
  /** Pemuatan yang sedang berjalan per titik acuan; permintaan serentak untuk titik yang sama menunggu hasil yang sama. */
  inflight: Map<string, Promise<WeatherResponse>>;
  /** METAR per URL (kotak di sekitar posisi) dan memo kegagalannya. */
  metars: Map<string, { at: number; json: unknown }>;
  metarFail: Map<string, number>;
  /** Pengambilan METAR yang sedang berjalan per URL (dibagi antarpermintaan, juga yang berlanjut di latar belakang). */
  metarInflight: Map<string, Promise<unknown>>;
  /** adm4 buruk → waktu dicatat (BAD_ADM4_MS); paling banyak BAD_MAX entri. */
  badAdm4: Map<string, number>;
};
export const CACHE_MAX = 48;
export const BAD_MAX = 256;
export const newWeatherCache = (): WeatherCache =>
  ({ forecasts: new Map(), marine: null, preferredAdm4: null, forecastFailAt: null, forecastFailKey: null, marineFailAt: null, inflight: new Map(), metars: new Map(), metarFail: new Map(), metarInflight: new Map(), badAdm4: new Map() });
/** Simpan ke Map dengan batas ukuran (entri tertua dibuang). */
function putLimited<V>(m: Map<string, V>, k: string, v: V, max = CACHE_MAX) {
  m.delete(k); m.set(k, v);
  while (m.size > max) { const first = m.keys().next().value; if (first === undefined) break; m.delete(first); }
}
const isBadAdm4 = (c: WeatherCache, adm4: string, nowMs: number) => {
  const at = c.badAdm4.get(adm4);
  return at != null && nowMs - at >= 0 && nowMs - at < BAD_ADM4_MS;
};
/** Memo kegagalan masih berlaku? Selisih negatif kecil (jam tidak sinkron) dianggap masih berlaku — lebih hemat ke BMKG. */
const failMemoActive = (at: number | null | undefined, nowMs: number) =>
  at != null && Math.abs(nowMs - at) < FAIL_MEMO_MS;

type LoadOpts = {
  fetchJson: FetchJson;
  nowMs: number;
  cache: WeatherCache;
  adm4Env?: string | null;
  marineAreaEnv?: string | null;
  /** Jam dinding untuk anggaran waktu (bawaan Date.now). */
  clock?: () => number;
  budgetMs?: number;
  /** 2.1.8: posisi kapal (terbulatkan, lihat parsePosition) dan indeks desa/kelurahan untuk adm4 terdekat. */
  position?: GeoPoint | null;
  desaIndex?: DesaIndex | null;
  /** Daftar stasiun METAR (opsional; tanpa daftar → kotak bbox). */
  metarStations?: MetarStations | null;
  /** Pekerjaan yang boleh selesai setelah respons dikirim (route: next/server `after`). Dipakai agar METAR yang lambat
      tetap tersimpan di cache untuk permintaan berikutnya. */
  background?: (p: Promise<unknown>) => void;
  /** Nilai jam (clock) saat permintaan masuk — waktu sebelum loadWeather (mis. membaca posisi kapal) ikut anggaran. */
  startedAt?: number;
};

type ForecastHit = { adm4: string; fc: BmkgForecast; at: number; stale: boolean };
async function loadForecast(o: LoadOpts): Promise<ForecastHit | "out_of_range" | null> {
  /* Kandidat: adm4 terdekat dari posisi kapal (kode yang tercatat buruk disisihkan); tanpa posisi → env + pangkalan.
     Posisi diketahui tetapi tidak ada desa ≤ NEAREST_MAX_KM → "out_of_range" (bukan cuaca pangkalan). */
  const pool = o.position ? nearestAdm4(o.desaIndex, o.position, NEAREST_POOL) : [];
  if (o.position && o.desaIndex && pool.length === 0) return "out_of_range";
  const near = pool.filter(x => !isBadAdm4(o.cache, x.adm4, o.nowMs));
  const byPosition = !!o.position && pool.length > 0;
  const nearKm = new Map(near.map(x => [x.adm4, x.km]));
  const list = (byPosition ? near.map(x => x.adm4) : adm4Candidates(o.adm4Env, o.cache.preferredAdm4)).slice(0, MAX_ADM4_ATTEMPTS);
  if (byPosition && list.length === 0) return null; // semua desa dalam jangkauan tercatat buruk → "tidak dapat dimuat"
  const fresh = (adm4: string) => {
    const c = o.cache.forecasts.get(adm4);
    return c && o.nowMs - c.at >= 0 && o.nowMs - c.at < FORECAST_FRESH_MS && pickClosest(c.fc.entries, o.nowMs) ? c : null;
  };
  const first = list.find(a => fresh(a));
  if (first && first === list[0]) { const c = fresh(first)!; return { adm4: c.adm4, fc: c.fc, at: c.at, stale: false }; }
  const clock = o.clock ?? Date.now;
  const start = clock();
  const budget = o.budgetMs ?? FETCH_BUDGET_MS;
  const key = list.join(",");
  const memo = o.cache.forecastFailKey === key && failMemoActive(o.cache.forecastFailAt, o.nowMs);
  /* Kode yang PASTI tidak dikenal BMKG di putaran ini (HTTP 404, jawaban 2xx tanpa data, atau jawaban untuk wilayah
     lain). Dicatat buruk hanya bila kandidat lain berhasil diambil LANGSUNG di putaran yang sama (BMKG terbukti hidup).
     Gangguan sementara (batas waktu, 5xx, 429, jaringan) tidak pernah dicatat; jawaban dari cache tidak membuktikan apa-apa. */
  const unknownHere: string[] = [];
  const markBad = (adm4: string) => putLimited(o.cache.badAdm4, adm4, o.nowMs, BAD_MAX);
  for (const adm4 of memo ? [] : list) {
    const c = fresh(adm4);
    if (c) return { adm4: c.adm4, fc: c.fc, at: c.at, stale: false };
    const left = budget - (clock() - start);
    if (left < 500) break;
    let json: unknown = null;
    try { json = await o.fetchJson(forecastUrl(adm4), Math.min(FETCH_TIMEOUT_MS, left)); } catch { json = null; }
    const fc = parseBmkgForecast(json);
    if (!fc) { if (json !== null) unknownHere.push(adm4); continue; }
    if (fc.location.adm4 && fc.location.adm4 !== adm4) { unknownHere.push(adm4); continue; } // jawaban untuk wilayah lain
    /* Indeks desa bisa salah titik: lokasi menurut BMKG sendiri harus dekat dengan kapal. */
    if (byPosition && o.position && fc.location.lat !== null && fc.location.lon !== null) {
      const allowed = Math.max((nearKm.get(adm4) ?? 0) + LOCATION_SLACK_KM, LOCATION_MIN_KM);
      if (kmBetween(o.position, { lat: fc.location.lat, lon: fc.location.lon }) > allowed) { markBad(adm4); continue; }
    }
    if (!pickClosest(fc.entries, o.nowMs)) continue;
    putLimited(o.cache.forecasts, adm4, { at: o.nowMs, adm4, fc });
    if (!byPosition) o.cache.preferredAdm4 = adm4;
    o.cache.forecastFailAt = null; o.cache.forecastFailKey = null;
    unknownHere.forEach(markBad);
    return { adm4, fc, at: o.nowMs, stale: false };
  }
  if (!memo) { o.cache.forecastFailAt = o.nowMs; o.cache.forecastFailKey = key; }
  for (const adm4 of list) {
    const c = o.cache.forecasts.get(adm4);
    if (c && o.nowMs - c.at >= 0 && o.nowMs - c.at < FORECAST_STALE_MS && pickClosest(c.fc.entries, o.nowMs)) return { adm4: c.adm4, fc: c.fc, at: c.at, stale: true };
  }
  return null;
}

async function loadMarine(o: LoadOpts): Promise<MarineView | null> {
  const url = maritimeUrl(o.marineAreaEnv);
  if (!url) return null;
  const area = (o.marineAreaEnv || "").trim();
  const c = o.cache.marine;
  if (c && c.area === area && o.nowMs - c.at >= 0 && o.nowMs - c.at < MARINE_FRESH_MS) {
    const v = parseBmkgMaritime(c.json, o.nowMs);
    if (v) return v;
  }
  const mf = o.cache.marineFailAt;
  const memo = !!mf && mf.area === area && failMemoActive(mf.at, o.nowMs);
  let json: unknown = null;
  if (!memo) { try { json = await o.fetchJson(url, FETCH_TIMEOUT_MS); } catch { json = null; } }
  const v = memo ? null : parseBmkgMaritime(json, o.nowMs);
  if (v) { o.cache.marine = { at: o.nowMs, area, json }; o.cache.marineFailAt = null; return v; }
  if (!memo) o.cache.marineFailAt = { area, at: o.nowMs };
  return c && c.area === area && o.nowMs - c.at < FORECAST_STALE_MS ? parseBmkgMaritime(c.json, o.nowMs) : null;
}

/** Cadangan jarak pandang dari METAR (dipakai hanya bila prakiraan BMKG tidak memuatnya): stasiun terdekat dari
    posisi kapal (kotak ±2° di grid 0,5°; tanpa posisi: WIHH/WIII); cache 20 menit per kotak, memo gagal 20 s. */
/** Menunggu janji paling lama ms; habis waktu → TIMED_OUT (janji tetap berjalan). Timer selalu dibersihkan. */
const TIMED_OUT = Symbol("timeout");
function within<T>(p: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const timer = new Promise<typeof TIMED_OUT>(res => { t = setTimeout(() => res(TIMED_OUT), Math.max(0, ms)); });
  return Promise.race([p, timer]).finally(() => clearTimeout(t));
}

/** waitMs = berapa lama respons ini menunggu METAR. Pengambilan sendiri boleh sampai METAR_FETCH_TIMEOUT_MS dan, bila
    lebih lama dari waitMs, selesai di latar belakang (o.background) lalu mengisi cache untuk permintaan berikutnya. */
async function loadMetar(o: LoadOpts, waitMs = METAR_TIMEOUT_MS): Promise<ReturnType<typeof parseMetarVisibility>> {
  const url = metarUrl(o.position, o.metarStations);
  if (!url) return null; // tidak ada stasiun METAR ≤ 200 km dari kapal
  const ref = o.position ?? HOMEPORT;
  const c = o.cache.metars.get(url);
  const cached = () => (c ? parseMetarVisibility(c.json, o.nowMs, ref) : null);
  if (c && o.nowMs - c.at >= 0 && o.nowMs - c.at < METAR_FRESH_MS) return cached();
  if (failMemoActive(o.cache.metarFail.get(url), o.nowMs)) return cached();
  let pending = o.cache.metarInflight.get(url);
  if (!pending) {
    const at = o.nowMs;
    const p: Promise<unknown> = o.fetchJson(url, METAR_FETCH_TIMEOUT_MS).catch(() => null).then(json => {
      if (Array.isArray(json)) { putLimited(o.cache.metars, url, { at, json }); o.cache.metarFail.delete(url); }
      else putLimited(o.cache.metarFail, url, at);
      return json;
    }).finally(() => { if (o.cache.metarInflight.get(url) === p) o.cache.metarInflight.delete(url); });
    o.cache.metarInflight.set(url, p);
    pending = p;
    o.background?.(p);
  }
  if (waitMs < 500) return cached();
  const json = await within(pending, waitMs);
  if (json === TIMED_OUT) return cached();
  return parseMetarVisibility(json, o.nowMs, ref) ?? cached();
}

/** Ambil cuaca terkini BMKG (prakiraan adm4 + opsional maritim). Tidak pernah melempar. Permintaan serentak pada
    instance yang sama berbagi satu pemuatan (o.cache.inflight); setelah kegagalan, BMKG tidak dihubungi lagi selama
    FAIL_MEMO_MS — sehingga permintaan berulang (mis. URL dengan query acak yang melewati cache CDN) tidak
    melipatgandakan permintaan ke BMKG atau waktu fungsi. */
export function loadWeather(o: LoadOpts): Promise<WeatherResponse> {
  const k = o.position ? o.position.lat + "," + o.position.lon : "-";
  const running = o.cache.inflight.get(k);
  if (running) return running;
  const p: Promise<WeatherResponse> = loadWeatherOnce(o).finally(() => { if (o.cache.inflight.get(k) === p) o.cache.inflight.delete(k); });
  o.cache.inflight.set(k, p);
  return p;
}

async function loadWeatherOnce(o: LoadOpts): Promise<WeatherResponse> {
  /* checked_at pada kegagalan = awal percobaan BMKG yang benar-benar terakhir dilakukan (memo), bukan waktu permintaan. */
  const failed = () => weatherFail(failMemoActive(o.cache.forecastFailAt, o.nowMs) ? o.cache.forecastFailAt! : o.nowMs);
  const clock = o.clock ?? Date.now;
  const started = o.startedAt ?? clock();
  try {
    const [f, marine] = await Promise.all([
      loadForecast(o).catch(() => null),
      loadMarine(o).catch(() => null),
    ]);
    if (f === "out_of_range") return weatherFail(o.nowMs, "out_of_range");
    if (!f) return failed();
    const out = buildWeatherPayload(f.fc, o.nowMs, { adm4: f.adm4, fetchedAt: f.at, stale: f.stale, marine, position: o.position ?? null });
    if (!out) return failed();
    if (out.vs_text === null && out.vs_m === null) {
      const wait = () => Math.max(0, Math.min(METAR_TIMEOUT_MS, TOTAL_BUDGET_MS - (clock() - started)));
      let mt = await loadMetar(o, wait()).catch(() => null);
      /* Stasiun terdekat di daftar tidak memberi pengamatan yang dapat dipakai (stasiun diam/tutup) → kueri kotak di
         sekitar kapal sebagai cadangan (stasiun Indonesia saja, ≤ 200 km), dalam sisa waktu tunggu yang sama. */
      const idsUrl = o.position && o.metarStations ? metarUrl(o.position, o.metarStations) : null;
      const idsPending = !!idsUrl && o.cache.metarInflight.has(idsUrl); // masih berjalan di latar belakang: tunggu itu saja
      if (!mt && o.position && o.metarStations && !idsPending) mt = await loadMetar({ ...o, metarStations: null }, wait()).catch(() => null);
      if (mt) { out.vs_text = mt.vsText; out.vs_m = mt.vsM; out.vs_source = "metar:" + mt.station; }
    }
    return out;
  } catch {
    return weatherFail(o.nowMs);
  }
}
