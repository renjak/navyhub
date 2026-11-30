/* Sensor onboard (Versi 2.1.5): kalimat NMEA 0183 dan objek JSON "sensors" dari jembatan onboard.
   Modul murni tanpa React/DOM/Node agar dipakai bersama oleh /api/gps (server) dan NavRuntime (klien)
   serta dapat diuji langsung dengan Node (src/app/nmea.test.mjs).

   Aturan (CLAUDE.md):
   - Haluan sejati hanya dari $--HDT (gyro/AHRS). $--HDG/$--HDM (magnetik) dan COG GPS BUKAN haluan sejati
     dan tidak pernah dipakai sebagai haluan.
   - Tidak ada nilai yang dikarang: hanya angka yang benar-benar ada di kalimat/JSON, dengan konversi satuan
     standar (kaki/fathom → meter, inHg/bar → hPa, km/j·m/d·mph → knot). Nilai di luar rentang ditolak.
   - Setiap kalimat wajib memiliki checksum XOR yang cocok.
   Rentang sama dengan public.ingest_vessel_sensor (migrasi 20261130120200_v215_sensor_readings.sql).
   Hanya sintaks TypeScript yang dapat dihapus (tanpa enum/namespace) supaya `node` dapat memuatnya langsung. */

export type SensorSource = "gyro" | "echo_sounder" | "weather_station";
export type SensorField = "heading" | "depth" | "airTemp" | "humidity" | "pressure" | "windSpeed" | "windDir";
export type SensorFields = Partial<Record<SensorField, number>>;
export type SensorIssue = { input: string; reason: string };

/** Rentang yang diterima (sama dengan CHECK di database). Haluan: 0 ≤ x < 360 (tepat 360 dibaca 0). */
export const SENSOR_LIMITS: Record<SensorField, { min: number; max: number; maxExclusive?: boolean; label: string }> = {
  heading: { min: 0, max: 360, maxExclusive: true, label: "haluan" },
  depth: { min: 0, max: 12000, label: "kedalaman" },
  airTemp: { min: -50, max: 70, label: "suhu udara" },
  humidity: { min: 0, max: 100, label: "kelembapan" },
  pressure: { min: 800, max: 1100, label: "tekanan udara" },
  windSpeed: { min: 0, max: 200, label: "kecepatan angin" },
  windDir: { min: 0, max: 360, label: "arah angin" },
};

/** Kolom sumber per jenis pengukuran (satu baris database per sumber per kiriman). */
export const FIELD_SOURCE: Record<SensorField, SensorSource> = {
  heading: "gyro", depth: "echo_sounder",
  airTemp: "weather_station", humidity: "weather_station", pressure: "weather_station", windSpeed: "weather_station", windDir: "weather_station",
};

/** Kunci objek JSON "sensors" → pengukuran. */
export const JSON_SENSOR_KEYS: Record<string, SensorField> = {
  heading_true: "heading", depth_m: "depth", air_temp_c: "airTemp", humidity_pct: "humidity",
  pressure_hpa: "pressure", wind_speed_kn: "windSpeed", wind_dir_deg: "windDir",
};

export const MAX_NMEA_SENTENCES = 20;
/** Panjang maksimum satu kalimat (standar NMEA: 82 karakter termasuk CRLF; diberi kelonggaran). */
export const MAX_NMEA_LENGTH = 100;
export const MAX_RAW_LENGTH = 200;

const round = (v: number, digits: number) => { const f = 10 ** digits; return Math.round(v * f) / f; };

/** Checksum NMEA: XOR semua karakter antara '$' dan '*', dua digit heksadesimal huruf besar. */
export function nmeaChecksum(body: string): string {
  let x = 0;
  for (let i = 0; i < body.length; i++) x ^= body.charCodeAt(i);
  return x.toString(16).toUpperCase().padStart(2, "0");
}

/** Validasi rentang satu pengukuran. Mengembalikan nilai (dinormalisasi) atau alasan penolakan. */
export function checkSensorValue(field: SensorField, value: number): { ok: true; value: number } | { ok: false; reason: string } {
  const lim = SENSOR_LIMITS[field];
  if (!Number.isFinite(value)) return { ok: false, reason: `Nilai ${lim.label} bukan angka.` };
  let v = value;
  if (field === "heading" && v === 360) v = 0;
  const tooHigh = lim.maxExclusive ? v >= lim.max : v > lim.max;
  if (v < lim.min || tooHigh) return { ok: false, reason: `Nilai ${lim.label} di luar rentang ${lim.min}–${lim.max}${lim.maxExclusive ? " (tidak termasuk " + lim.max + ")" : ""}.` };
  return { ok: true, value: v };
}

const NUM_RE = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;
/** Angka dari field NMEA; "" → undefined (tidak ada data); bukan angka → NaN. */
function num(field: string | undefined): number | undefined {
  if (field === undefined) return undefined;
  const t = field.trim();
  if (t === "") return undefined;
  return NUM_RE.test(t) ? Number(t) : NaN;
}
const unitIs = (field: string | undefined, want: string) => { const u = (field ?? "").trim().toUpperCase(); return u === "" || u === want; };

export type NmeaParsed =
  | { status: "ok"; type: string; source: SensorSource; fields: SensorFields; issues: SensorIssue[]; raw: string }
  | { status: "ignored"; type: string | null; reason: string }
  | { status: "rejected"; type: string | null; reason: string };

const FRAME_RE = /^\$([A-Z0-9]{2,10}),?([^$*!\r\n]*)\*([0-9A-Fa-f]{2})$/;

/** Uraikan satu kalimat NMEA 0183. Hanya HDT, DPT, DBT, MDA dan MWV yang dipakai; jenis lain diabaikan. */
export function parseNmeaSentence(input: unknown, label = "nmea"): NmeaParsed {
  if (typeof input !== "string") return { status: "rejected", type: null, reason: "Kalimat NMEA harus berupa teks." };
  const raw = input.trim();
  if (raw === "") return { status: "rejected", type: null, reason: "Kalimat NMEA kosong." };
  if (raw.length > MAX_NMEA_LENGTH) return { status: "rejected", type: null, reason: `Kalimat NMEA lebih dari ${MAX_NMEA_LENGTH} karakter.` };
  if (!/^[\x20-\x7E]+$/.test(raw)) return { status: "rejected", type: null, reason: "Kalimat NMEA berisi karakter tidak valid." };
  if (raw.startsWith("!")) return { status: "ignored", type: null, reason: "Kalimat enkapsulasi (!) tidak dipakai." };
  const m = FRAME_RE.exec(raw);
  if (!m) return { status: "rejected", type: null, reason: "Format kalimat NMEA tidak valid (wajib $…*hh dengan checksum)." };
  const address = m[1];
  const body = raw.slice(1, raw.lastIndexOf("*"));
  if (nmeaChecksum(body) !== m[3].toUpperCase()) return { status: "rejected", type: address, reason: "Checksum NMEA tidak cocok." };
  if (address.length !== 5 || address.startsWith("P")) return { status: "ignored", type: address, reason: `Jenis kalimat ${address} tidak dipakai.` };
  const type = address.slice(2);
  const f = body.split(",").slice(1);
  const fields: SensorFields = {};
  const issues: SensorIssue[] = [];
  const put = (field: SensorField, value: number | undefined, digits = 2) => {
    if (value === undefined) return;
    if (Number.isNaN(value)) { issues.push({ input: label, reason: `Nilai ${SENSOR_LIMITS[field].label} bukan angka.` }); return; }
    const c = checkSensorValue(field, round(value, digits));
    if (c.ok) fields[field] = c.value; else issues.push({ input: label, reason: c.reason });
  };
  let source: SensorSource;

  switch (type) {
    case "HDT": {
      // $--HDT,x.x,T : haluan sejati dari gyro. Tanpa penanda T → bukan haluan sejati.
      if ((f[1] ?? "").trim().toUpperCase() !== "T") return { status: "rejected", type: address, reason: "HDT tanpa penanda T (haluan sejati) tidak dipakai." };
      source = "gyro";
      put("heading", num(f[0]), 2);
      break;
    }
    case "DPT": {
      // $--DPT,depth_m,offset_m[,range] : kedalaman di bawah transduser (meter). Offset tidak diterapkan.
      source = "echo_sounder";
      put("depth", num(f[0]), 2);
      break;
    }
    case "DBT": {
      // $--DBT,feet,f,metres,M,fathoms,F : kedalaman di bawah transduser. Meter diutamakan.
      source = "echo_sounder";
      const metres = num(f[2]), feet = num(f[0]), fathoms = num(f[4]);
      if (metres !== undefined && (f[3] ?? "").trim().toUpperCase() === "M") put("depth", metres, 2);
      else if (feet !== undefined && (f[1] ?? "").trim().toLowerCase() === "f") put("depth", Number.isNaN(feet) ? NaN : feet * 0.3048, 2);
      else if (fathoms !== undefined && (f[5] ?? "").trim().toUpperCase() === "F") put("depth", Number.isNaN(fathoms) ? NaN : fathoms * 1.8288, 2);
      break;
    }
    case "MDA": {
      // $--MDA,inHg,I,bar,B,air,C,water,C,rh,abs,dew,C,dirT,T,dirM,M,kn,N,ms,M : cuaca meteorologi.
      source = "weather_station";
      const bar = num(f[2]), inHg = num(f[0]);
      if (bar !== undefined && unitIs(f[3], "B")) put("pressure", Number.isNaN(bar) ? NaN : bar * 1000, 1);
      else if (inHg !== undefined && unitIs(f[1], "I")) put("pressure", Number.isNaN(inHg) ? NaN : inHg * 33.8639, 1);
      if (unitIs(f[5], "C")) put("airTemp", num(f[4]), 1);
      put("humidity", num(f[8]), 1);
      // Arah angin sejati (asal angin, terhadap utara sejati). Arah magnetik tidak dipakai.
      if (unitIs(f[13], "T")) put("windDir", num(f[12]), 1);
      const kn = num(f[16]), ms = num(f[18]);
      if (kn !== undefined && unitIs(f[17], "N")) put("windSpeed", kn, 1);
      else if (ms !== undefined && unitIs(f[19], "M")) put("windSpeed", Number.isNaN(ms) ? NaN : ms * 1.943844, 1);
      break;
    }
    case "MWV": {
      // $--MWV,angle,R|T,speed,unit,A|V : sudut angin relatif terhadap haluan kapal (bukan arah kompas),
      // sehingga hanya kecepatan angin sejati (T) yang disimpan; angin semu (R) relatif kapal yang bergerak.
      if ((f[4] ?? "").trim().toUpperCase() !== "A") return { status: "rejected", type: address, reason: "MWV berstatus tidak valid (bukan A)." };
      const ref = (f[1] ?? "").trim().toUpperCase();
      if (ref === "R") return { status: "ignored", type: address, reason: "MWV angin semu (R) relatif terhadap kapal tidak disimpan." };
      if (ref !== "T") return { status: "rejected", type: address, reason: "MWV tanpa referensi T/R." };
      source = "weather_station";
      const speed = num(f[2]);
      const unit = (f[3] ?? "").trim().toUpperCase();
      const factor = unit === "N" ? 1 : unit === "M" ? 1.943844 : unit === "K" ? 1 / 1.852 : unit === "S" ? 0.868976 : null;
      if (speed !== undefined && factor === null) return { status: "rejected", type: address, reason: "Satuan kecepatan MWV tidak dikenal." };
      put("windSpeed", speed === undefined || Number.isNaN(speed) ? speed : speed * (factor as number), 1);
      break;
    }
    default:
      return { status: "ignored", type: address, reason: type === "HDG" || type === "HDM" ? `${address} adalah haluan magnetik, bukan haluan sejati; tidak dipakai.` : `Jenis kalimat ${address} tidak dipakai.` };
  }

  if (Object.keys(fields).length === 0) {
    return { status: "rejected", type: address, reason: issues.length ? issues.map(i => i.reason).join(" ") : "Kalimat tanpa nilai ukur." };
  }
  return { status: "ok", type: address, source, fields, issues, raw };
}

/** Satu baris yang akan dikirim ke public.ingest_vessel_sensor. */
export type SensorReading = { source: SensorSource; fields: SensorFields; raw: string | null };
export type SensorBatch = {
  /** true bila kiriman memuat "sensors" atau "nmea" (selain null). */
  requested: boolean;
  readings: SensorReading[];
  rejected: SensorIssue[];
  ignored: SensorIssue[];
  /** Waktu pembacaan: sensors.reading_at, lalu position_at, lalu null (= waktu server). */
  readingAt: string | null;
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const validIso = (v: unknown): v is string => typeof v === "string" && v.trim() !== "" && !Number.isNaN(Date.parse(v));

/** Kumpulkan pengukuran dari body /api/gps (jalur perangkat keras onboard). Murni; tidak pernah melempar. */
export function buildSensorBatch(body: unknown, maxSentences = MAX_NMEA_SENTENCES): SensorBatch {
  const out: SensorBatch = { requested: false, readings: [], rejected: [], ignored: [], readingAt: null };
  if (!isObj(body)) return out;
  const sensors = body.sensors, nmea = body.nmea;
  out.requested = (sensors !== undefined && sensors !== null) || (nmea !== undefined && nmea !== null);
  if (!out.requested) return out;

  // nilai akhir per pengukuran (yang terakhir menang) + kalimat asal untuk raw_sentence
  const acc: Partial<Record<SensorField, { value: number; raw: string | null }>> = {};

  if (sensors !== undefined && sensors !== null) {
    if (!isObj(sensors)) out.rejected.push({ input: "sensors", reason: "sensors harus berupa objek." });
    else {
      for (const [key, field] of Object.entries(JSON_SENSOR_KEYS)) {
        const v = sensors[key];
        if (v === undefined || v === null || v === "") continue;
        const n = typeof v === "number" ? v : typeof v === "string" && NUM_RE.test(v.trim()) ? Number(v.trim()) : NaN;
        const c = checkSensorValue(field, n);
        if (c.ok) acc[field] = { value: c.value, raw: null };
        else out.rejected.push({ input: "sensors." + key, reason: c.reason });
      }
      if (sensors.reading_at !== undefined && sensors.reading_at !== null) {
        if (validIso(sensors.reading_at)) out.readingAt = new Date(sensors.reading_at).toISOString();
        else out.rejected.push({ input: "sensors.reading_at", reason: "Stempel waktu sensors.reading_at tidak valid; dipakai position_at/waktu server." });
      }
    }
  }

  if (nmea !== undefined && nmea !== null) {
    const list: unknown[] | null = Array.isArray(nmea) ? nmea : typeof nmea === "string" ? nmea.split(/\r?\n/).filter(s => s.trim() !== "") : null;
    if (!list) out.rejected.push({ input: "nmea", reason: "nmea harus berupa daftar kalimat." });
    else {
      if (list.length > maxSentences) out.rejected.push({ input: "nmea", reason: `${list.length - maxSentences} kalimat melebihi batas ${maxSentences} dan tidak diproses.` });
      list.slice(0, maxSentences).forEach((s, i) => {
        const label = `nmea[${i}]`;
        const p = parseNmeaSentence(s, label);
        if (p.status === "rejected") { out.rejected.push({ input: label, reason: p.reason }); return; }
        if (p.status === "ignored") { out.ignored.push({ input: label, reason: p.reason }); return; }
        out.rejected.push(...p.issues);
        for (const [field, value] of Object.entries(p.fields) as Array<[SensorField, number]>) acc[field] = { value, raw: p.raw };
      });
    }
  }

  if (out.readingAt === null && validIso(body.position_at)) out.readingAt = new Date(body.position_at).toISOString();

  const order: SensorSource[] = ["gyro", "echo_sounder", "weather_station"];
  for (const source of order) {
    const fields: SensorFields = {};
    const raws: string[] = [];
    for (const [field, item] of Object.entries(acc) as Array<[SensorField, { value: number; raw: string | null }]>) {
      if (FIELD_SOURCE[field] !== source) continue;
      fields[field] = item.value;
      if (item.raw && !raws.includes(item.raw)) raws.push(item.raw);
    }
    if (Object.keys(fields).length === 0) continue;
    const raw = raws.join(" ").slice(0, MAX_RAW_LENGTH);
    out.readings.push({ source, fields, raw: raw || null });
  }
  return out;
}

/** Argumen RPC public.ingest_vessel_sensor tanpa token (token ditambahkan oleh server). */
export function sensorRpcArgs(r: SensorReading, readingAt: string | null) {
  const v = (k: SensorField) => (r.fields[k] === undefined ? null : r.fields[k]);
  return {
    p_reading_at: readingAt, p_source: r.source,
    p_heading: v("heading"), p_depth: v("depth"), p_air_temp: v("airTemp"), p_humidity: v("humidity"),
    p_pressure: v("pressure"), p_wind_speed: v("windSpeed"), p_wind_dir: v("windDir"), p_raw: r.raw,
  };
}

/* ---------------------------------------------------------------------------------------------------
   Tampilan (klien): nilai terbaru yang masih segar dari public.vessel_sensor_readings.
   Haluan gyro ≤ 120 detik; kedalaman dan cuaca ≤ 10 menit. Lebih lama → null (tampil "—").
   --------------------------------------------------------------------------------------------------- */
export const SENSOR_FRESHNESS = { headingMs: 120_000, environmentMs: 600_000, futureToleranceMs: 300_000 } as const;

export type SensorRow = {
  reading_at: string; source: string;
  heading_true_deg?: number | string | null; depth_m?: number | string | null; air_temp_c?: number | string | null;
  humidity_pct?: number | string | null; pressure_hpa?: number | string | null; wind_speed_kn?: number | string | null;
  wind_dir_deg?: number | string | null;
};
export type Timed = { value: number; at: string };
export type SensorView = {
  heading: Timed | null;
  depth: Timed | null;
  weather: { airTemp: Timed | null; humidity: Timed | null; pressure: Timed | null; windSpeed: Timed | null; windDir: Timed | null; at: string | null };
};
export const EMPTY_SENSOR_VIEW: SensorView = { heading: null, depth: null, weather: { airTemp: null, humidity: null, pressure: null, windSpeed: null, windDir: null, at: null } };

const numOrNull = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

/** Nilai terbaru yang segar per pengukuran. Haluan hanya dari baris bersumber "gyro". */
export function sensorView(rows: readonly SensorRow[] | null | undefined, nowMs: number): SensorView {
  if (!rows || rows.length === 0) return EMPTY_SENSOR_VIEW;
  const sorted = rows
    .map(r => ({ r, t: Date.parse(r.reading_at) }))
    .filter(x => Number.isFinite(x.t))
    .sort((a, b) => b.t - a.t);
  const pick = (col: keyof SensorRow, limit: number, onlySource?: string): Timed | null => {
    for (const { r, t } of sorted) {
      if (onlySource && r.source !== onlySource) continue;
      if (t - nowMs > SENSOR_FRESHNESS.futureToleranceMs) continue; // jam sumber terlalu maju: abaikan baris ini
      const v = numOrNull(r[col]);
      if (v === null) continue;
      return nowMs - t <= limit ? { value: v, at: r.reading_at } : null; // urut terbaru dulu: sisanya lebih lama
    }
    return null;
  };
  const env = SENSOR_FRESHNESS.environmentMs;
  const weather = {
    airTemp: pick("air_temp_c", env), humidity: pick("humidity_pct", env), pressure: pick("pressure_hpa", env),
    windSpeed: pick("wind_speed_kn", env), windDir: pick("wind_dir_deg", env), at: null as string | null,
  };
  const times = [weather.airTemp, weather.humidity, weather.pressure, weather.windSpeed, weather.windDir].filter((x): x is Timed => x !== null).map(x => x.at);
  weather.at = times.length ? times.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a)) : null;
  return { heading: pick("heading_true_deg", SENSOR_FRESHNESS.headingMs, "gyro"), depth: pick("depth_m", env), weather };
}
