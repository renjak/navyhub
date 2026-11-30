/* Simulasi NMEA (Versi 2.1.5, keputusan pemilik 30 Nov 2026): "Haluan Gyro, Kedalaman dan Cuaca disimulasikan
   langsung saja, anggap mendapat data dari NMEA."

   Modul murni (tanpa React/DOM/Node, tanpa Date.now/Math.random) yang, dari keadaan simulasi navigasi
   {nowMs, lat, lon, cogDeg, sogKn, headingDeg}, membuat kalimat NMEA 0183 sungguhan dengan checksum XOR yang benar:
     $HEHDT  haluan sejati (gyro)                 ← headingDeg (haluan simulasi, bukan COG)
     $SDDPT  kedalaman di bawah transduser (m)
     $SDDBT  kedalaman di bawah transduser (kaki / meter / fathom)
     $WIMDA  tekanan (inHg + bar), suhu udara, kelembapan, arah & kecepatan angin sejati
     $WIMWV  angin relatif (R) dari angin sejati, haluan dan gerak kapal (COG/SOG), status A
   Nilai bervariasi halus dan masuk akal untuk perairan pesisir tropis (udara 27–31 °C, kelembapan 70–88 %,
   tekanan 1008–1012 hPa, angin 5–15 kn dominan timur–tenggara, kedalaman 18–45 m). Semuanya SINTETIS:
   bukan batimetri atau cuaca nyata, dan tidak pernah dikirim ke /api/gps atau ditulis ke database.

   Jalur "seolah dari NMEA": kalimat ini diurai oleh parser yang sama dengan ingest asli
   (parseNmeaSentence di nmea.ts) dan hasil uraian itulah yang ditampilkan. Parser dioper sebagai argumen
   ke simSensorsFromNmea agar modul ini tetap dapat dimuat langsung oleh `node` (impor nmea.ts hanya tipe).
   $WIMWV berstatus angin semu (R): parser mengenalinya dan, sesuai rancangan, tidak memakai nilainya;
   kalimat itu hanya tampil di daftar kalimat mentah. Uji: src/app/nmeaSim.test.mjs.
   Hanya sintaks TypeScript yang dapat dihapus (tanpa enum/namespace). */

import type { NmeaParsed, SensorView, Timed } from "./nmea";

export type SimNmeaState = {
  /** Waktu simulasi (epoch ms). Semua variasi lingkungan hanya bergantung pada nilai ini dan posisi. */
  nowMs: number;
  lat: number;
  lon: number;
  /** Arah gerak di atas dasar laut (COG); hanya untuk gerak kapal pada hitungan angin relatif, bukan haluan. */
  cogDeg: number | null;
  sogKn: number | null;
  /** Haluan simulasi (sumber $HEHDT). null → tidak ada HDT dan MWV. */
  headingDeg: number | null;
};

/** Nilai lingkungan sintetis sebelum dibulatkan ke kalimat. */
export type SimEnvironment = {
  depthM: number;
  airTempC: number;
  humidityPct: number;
  pressureHpa: number;
  /** Arah asal angin sejati, derajat terhadap utara sejati. */
  windDirTrueDeg: number;
  windSpeedTrueKn: number;
};

export type SimNmeaType = "HDT" | "DPT" | "DBT" | "MDA" | "MWV";
/** Urutan kalimat yang dihasilkan (satu per jenis). */
export const SIM_NMEA_TYPES: readonly SimNmeaType[] = ["HDT", "DPT", "DBT", "MDA", "MWV"];

/** Rentang rancangan simulasi (dipakai uji dan dokumen). */
export const SIM_RANGES = {
  depthM: { min: 18, max: 45 },
  airTempC: { min: 27, max: 31 },
  humidityPct: { min: 70, max: 88 },
  pressureHpa: { min: 1008, max: 1012 },
  windSpeedTrueKn: { min: 5, max: 15 },
  /** "dominan timur–tenggara": seluruh arah asal angin berada di antara ENE dan SSE. */
  windDirTrueDeg: { min: 67.5, max: 157.5 },
} as const;

const TAU = Math.PI * 2;
const norm360 = (v: number) => ((v % 360) + 360) % 360;
const wave = (tSec: number, periodSec: number, phase = 0) => Math.sin((TAU * tSec) / periodSec + phase);

/** Checksum NMEA: XOR semua karakter antara '$' dan '*', dua digit heksadesimal huruf besar
    (sama dengan nmeaChecksum di nmea.ts; uji membandingkan keduanya). */
export function simChecksum(body: string): string {
  let x = 0;
  for (let i = 0; i < body.length; i++) x ^= body.charCodeAt(i);
  return x.toString(16).toUpperCase().padStart(2, "0");
}
/** Bingkai lengkap "$<body>*hh". */
export const frame = (body: string) => "$" + body + "*" + simChecksum(body);

/** Angka tetap n desimal; arah 360,0 dibaca 0,0. */
const fx = (v: number, digits: number) => v.toFixed(digits);
const fxDeg = (v: number) => { const s = norm360(v).toFixed(1); return s === "360.0" ? "0.0" : s; };

/** Lingkungan sintetis: fungsi halus dari waktu (dan posisi untuk kedalaman). Deterministik. */
export function simEnvironment(nowMs: number, lat: number, lon: number): SimEnvironment {
  const t = nowMs / 1000;
  // jam WIB (UTC+7) untuk siklus harian
  const hourWib = (((nowMs / 3_600_000 + 7) % 24) + 24) % 24;
  const diurnal = Math.cos((TAU * (hourWib - 14)) / 24); // puncak panas ±14.00 WIB
  const semidiurnal = Math.cos((TAU * (hourWib - 10)) / 12); // pasang atmosfer: puncak ±10.00 dan ±22.00
  const la = Number.isFinite(lat) ? lat : 0, lo = Number.isFinite(lon) ? lon : 0;

  const depthM = 31.5 + 7.5 * wave(t, 420) + 3.5 * Math.sin(la * 310 + lo * 270) + 1.5 * wave(t, 95, 1.3); // 19,0–44,0
  const airTempC = 29 + 1.3 * diurnal + 0.4 * wave(t, 1800) + 0.2 * wave(t, 300, 0.9); // 27,1–30,9
  const humidityPct = 79 - 6 * diurnal + 2 * wave(t, 2400, 0.7) + 0.8 * wave(t, 420, 2.1); // 70,2–87,8
  const pressureHpa = 1010 + 1.1 * semidiurnal + 0.6 * wave(t, 19_800) + 0.15 * wave(t, 900, 0.3); // 1008,15–1011,85
  const windDirTrueDeg = norm360(112 + 16 * wave(t, 11_160) + 7 * wave(t, 1300, 0.4) + 3 * wave(t, 170)); // 86–138
  const windSpeedTrueKn = 10 + 3 * wave(t, 8280, 1.1) + 1.3 * wave(t, 600) + 0.5 * wave(t, 47, 0.5); // 5,2–14,8
  return { depthM, airTempC, humidityPct, pressureHpa, windDirTrueDeg, windSpeedTrueKn };
}

/** Angin relatif (semu) yang diukur anemometer kapal.
    Angin sejati (asal windDirTrueDeg, kecepatan windSpeedKn) dikurangi gerak kapal di atas dasar laut (COG/SOG);
    sudut diukur searah jarum jam dari haluan. Hasil: sudut 0–360 (0 = dari depan) dan kecepatan knot. */
export function relativeWind(windDirTrueDeg: number, windSpeedKn: number, headingDeg: number, cogDeg: number | null, sogKn: number | null): { angleDeg: number; speedKn: number } {
  const d = (windDirTrueDeg * Math.PI) / 180;
  // vektor gerak udara (menuju), komponen timur/utara
  const we = -windSpeedKn * Math.sin(d), wn = -windSpeedKn * Math.cos(d);
  const sog = sogKn != null && Number.isFinite(sogKn) && sogKn > 0 ? sogKn : 0;
  const c = cogDeg != null && Number.isFinite(cogDeg) ? (cogDeg * Math.PI) / 180 : 0;
  const se = sog * Math.sin(c), sn = sog * Math.cos(c);
  const ae = we - se, an = wn - sn;
  const speedKn = Math.hypot(ae, an);
  if (speedKn < 1e-9) return { angleDeg: 0, speedKn: 0 };
  const fromTrue = norm360((Math.atan2(-ae, -an) * 180) / Math.PI);
  return { angleDeg: norm360(fromTrue - headingDeg), speedKn };
}

/** Kalimat NMEA simulasi untuk satu keadaan, urut HDT, DPT, DBT, MDA, MWV (HDT/MWV tanpa haluan dilewati). */
export function generateSimNmea(state: SimNmeaState): string[] {
  const env = simEnvironment(state.nowMs, state.lat, state.lon);
  const out: string[] = [];
  const heading = state.headingDeg != null && Number.isFinite(state.headingDeg) ? norm360(state.headingDeg) : null;

  if (heading !== null) out.push(frame(`HEHDT,${fxDeg(heading)},T`));

  const m = Math.round(env.depthM * 10) / 10;
  out.push(frame(`SDDPT,${fx(m, 1)},0.0`));
  out.push(frame(`SDDBT,${fx(m / 0.3048, 1)},f,${fx(m, 1)},M,${fx(m / 1.8288, 1)},F`));

  const hPa = env.pressureHpa;
  const kn = Math.round(env.windSpeedTrueKn * 10) / 10;
  // $--MDA,inHg,I,bar,B,air,C,water,C,rh,abs,dew,C,dirT,T,dirM,M,kn,N,ms,M — suhu air, kelembapan absolut,
  // titik embun dan arah magnetik dikosongkan (tidak disimulasikan).
  out.push(frame(`WIMDA,${fx(hPa / 33.8639, 2)},I,${fx(hPa / 1000, 4)},B,${fx(env.airTempC, 1)},C,,C,${fx(env.humidityPct, 1)},,,C,${fxDeg(env.windDirTrueDeg)},T,,M,${fx(kn, 1)},N,${fx(kn / 1.943844, 1)},M`));

  if (heading !== null) {
    const rel = relativeWind(env.windDirTrueDeg, env.windSpeedTrueKn, heading, state.cogDeg, state.sogKn);
    out.push(frame(`WIMWV,${fxDeg(rel.angleDeg)},R,${fx(rel.speedKn, 1)},N,A`));
  }
  return out;
}

/* Keadaan laut (Versi 2.1.7, C7): skala WMO 0–9 (tabel kode 3700) dengan nama Indonesia yang mengikuti istilah WMO
   (0 calm-glassy, 1 calm-rippled, 2 smooth, 3 slight, 4 moderate, 5 rough, 6 very rough, 7 high, 8 very high,
   9 phenomenal) dan rentang tinggi gelombang WMO (meter; null = tanpa batas atas). Kode 3 = "ombak ringan" (slight,
   0,5–1,25 m) seperti gambar acuan pemilik, sehingga sejalan dengan kategori BMKG "Rendah" untuk rentang yang sama
   (sebelumnya nama bergeser satu tingkat: 3 "sedang", padahal BMKG memakai "Sedang" untuk 1,25–2,5 m = kode 4).
   Dipakai kartu Hidrografi Dasbor: nilai dari BMKG Maritim bila ada (dipetakan dari tinggi gelombang/kategori), atau
   dari simulasi navigasi lewat simSeaState. */
export type SeaState = { code: number; name: string; waveM: readonly [number, number | null] };
export const SEA_STATES: readonly SeaState[] = [
  { code: 0, name: "tenang", waveM: [0, 0] },
  { code: 1, name: "beriak", waveM: [0, 0.1] },
  { code: 2, name: "halus", waveM: [0.1, 0.5] },
  { code: 3, name: "ombak ringan", waveM: [0.5, 1.25] },
  { code: 4, name: "sedang", waveM: [1.25, 2.5] },
  { code: 5, name: "kasar", waveM: [2.5, 4] },
  { code: 6, name: "sangat kasar", waveM: [4, 6] },
  { code: 7, name: "tinggi", waveM: [6, 9] },
  { code: 8, name: "sangat tinggi", waveM: [9, 14] },
  { code: 9, name: "ekstrem", waveM: [14, null] },
];

/** Kode WMO dari tinggi gelombang (m): kode terkecil yang batas atasnya ≥ tinggi itu. null bila bukan angka ≥ 0. */
export function seaStateFromWaveHeight(heightM: number | null | undefined): SeaState | null {
  if (heightM == null || !Number.isFinite(heightM) || heightM < 0) return null;
  for (const s of SEA_STATES) if (s.waveM[1] === null || heightM <= s.waveM[1] + 1e-9) return s;
  return SEA_STATES[SEA_STATES.length - 1];
}

/** HANYA SIMULASI: keadaan laut dari kecepatan angin sejati simulasi (pemetaan kasar WMO/Beaufort, knot dibulatkan):
    <1 → 0, 1–3 → 1, 4–6 → 2, 7–10 → 3, 11–16 → 4, 17–21 → 5, 22–27 → 6, 28–33 → 7, 34–40 → 8, >40 → 9.
    Tidak pernah disimpan; tampilan wajib berlabel SIMULASI. null bila kecepatan angin tidak sah. */
export function simSeaState(windSpeedKn: number | null | undefined): SeaState | null {
  if (windSpeedKn == null || !Number.isFinite(windSpeedKn) || windSpeedKn < 0) return null;
  const kn = Math.round(windSpeedKn);
  const code = kn < 1 ? 0 : kn <= 3 ? 1 : kn <= 6 ? 2 : kn <= 10 ? 3 : kn <= 16 ? 4 : kn <= 21 ? 5 : kn <= 27 ? 6 : kn <= 33 ? 7 : kn <= 40 ? 8 : 9;
  return SEA_STATES[code];
}

/** Jenis kalimat ("HDT", "MDA", …) dari "$HEHDT,…"; null bila bukan alamat 5 huruf. */
export function sentenceType(sentence: string): string | null {
  const m = /^\$[A-Z0-9]{2}([A-Z0-9]{3}),/.exec(sentence);
  return m ? m[1] : null;
}

/** Bentuk SensorView dari kalimat simulasi lewat parser yang dioper (NavRuntime memakai parseNmeaSentence asli).
    Hanya hasil "ok" yang dipakai; nilai = nilai hasil uraian, waktu = waktu simulasi. */
export function simSensorsFromNmea(sentences: readonly string[], nowMs: number, parse: (s: string) => NmeaParsed): SensorView {
  const at = new Date(nowMs).toISOString();
  const t = (v: number | undefined): Timed | null => (v === undefined ? null : { value: v, at });
  const acc: { heading?: number; depth?: number; airTemp?: number; humidity?: number; pressure?: number; windSpeed?: number; windDir?: number } = {};
  for (const s of sentences) {
    const p = parse(s);
    if (p.status !== "ok") continue;
    for (const [k, v] of Object.entries(p.fields)) if (typeof v === "number") (acc as Record<string, number>)[k] = v;
  }
  const weather = { airTemp: t(acc.airTemp), humidity: t(acc.humidity), pressure: t(acc.pressure), windSpeed: t(acc.windSpeed), windDir: t(acc.windDir), at: null as string | null };
  if (weather.airTemp || weather.humidity || weather.pressure || weather.windSpeed || weather.windDir) weather.at = at;
  return { heading: t(acc.heading), depth: t(acc.depth), weather };
}
