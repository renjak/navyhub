/* Uji unit simulasi NMEA (Versi 2.1.5, DELTA D3). Tanpa jaringan, tanpa Supabase, tanpa rahasia.
   Jalankan dari root repo:  node src/app/nmeaSim.test.mjs
   (Node ≥ 22.18 memuat .ts langsung; Node lebih lama: node --experimental-strip-types src/app/nmeaSim.test.mjs)
   Membuktikan: checksum benar, setiap kalimat lolos parser ingest asli (parseNmeaSentence), nilai hasil uraian
   dalam rentang rancangan, deterministik, halus antar-detik, dan angin relatif dihitung benar.
   Keluar dengan kode 1 bila ada yang gagal. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { nmeaChecksum, parseNmeaSentence, MAX_NMEA_LENGTH } from "./nmea.ts";
import {
  generateSimNmea, simEnvironment, relativeWind, simSensorsFromNmea, simChecksum, sentenceType,
  SIM_RANGES, SIM_NMEA_TYPES, SEA_STATES, seaStateFromWaveHeight, simSeaState,
} from "./nmeaSim.ts";
import { waveCodeFromCategory, waveCodeFromHeight } from "./bmkg.ts";

const T0 = Date.parse("2026-11-30T03:00:00Z"); // 10.00 WIB
const base = { nowMs: T0, lat: -6.042, lon: 106.887, cogDeg: 55, sogKn: 12, headingDeg: 58.4 };
const fieldsOf = s => s.slice(1, s.lastIndexOf("*")).split(",");
const within = (v, r, label) => assert.ok(v >= r.min && v <= r.max, `${label} ${v} di luar ${r.min}–${r.max}`);

/** Sapuan 48 jam (langkah 7 menit 13 detik) di sepanjang lintasan bergerak, termasuk melintasi 0°/360°. */
function* sweep() {
  for (let i = 0; i < 400; i++) {
    const nowMs = T0 + i * 433_000;
    yield { nowMs, lat: -6.042 + i * 0.0021, lon: 106.887 + i * 0.0017, cogDeg: (i * 37) % 360, sogKn: (i % 28), headingDeg: (i * 41.3) % 360 };
  }
}

test("checksum sama dengan nmeaChecksum di nmea.ts dan contoh baku", () => {
  assert.equal(simChecksum("HEHDT,123.4,T"), "2B");
  assert.equal(simChecksum("GPRMC,123519,A,4807.038,N,01131.000,E,022.4,084.4,230394,003.1,W"), "6A");
  for (const s of generateSimNmea(base)) {
    const m = /^\$(.+)\*([0-9A-F]{2})$/.exec(s);
    assert.ok(m, "bingkai $…*hh: " + s);
    assert.equal(m[2], nmeaChecksum(m[1]), "checksum " + s);
  }
});

test("lima jenis kalimat, urut HDT·DPT·DBT·MDA·MWV, talker HE/SD/WI, panjang ≤ batas parser", () => {
  const out = generateSimNmea(base);
  assert.deepEqual(out.map(sentenceType), [...SIM_NMEA_TYPES]);
  assert.deepEqual(out.map(s => s.slice(1, 6)), ["HEHDT", "SDDPT", "SDDBT", "WIMDA", "WIMWV"]);
  for (const s of out) { assert.ok(s.length <= MAX_NMEA_LENGTH, "panjang " + s); assert.match(s, /^[\x20-\x7E]+$/); }
});

test("round-trip lewat parseNmeaSentence: HDT/DPT/DBT/MDA ok, MWV(R) dikenali dan diabaikan sesuai rancangan", () => {
  const out = generateSimNmea(base);
  const env = simEnvironment(base.nowMs, base.lat, base.lon);
  const [hdt, dpt, dbt, mda, mwv] = out.map(s => parseNmeaSentence(s));
  assert.equal(hdt.status, "ok"); assert.equal(hdt.source, "gyro"); assert.deepEqual(hdt.fields, { heading: 58.4 });
  assert.equal(dpt.status, "ok"); assert.equal(dpt.source, "echo_sounder");
  assert.equal(dbt.status, "ok"); assert.equal(dbt.source, "echo_sounder");
  assert.equal(dpt.fields.depth, dbt.fields.depth, "DPT dan DBT sepakat");
  assert.equal(dpt.fields.depth, Math.round(env.depthM * 10) / 10);
  assert.equal(mda.status, "ok"); assert.equal(mda.source, "weather_station");
  assert.deepEqual(Object.keys(mda.fields).sort(), ["airTemp", "humidity", "pressure", "windDir", "windSpeed"]);
  assert.ok(Math.abs(mda.fields.pressure - env.pressureHpa) <= 0.06, "tekanan dari bar");
  assert.ok(Math.abs(mda.fields.airTemp - env.airTempC) <= 0.05);
  assert.ok(Math.abs(mda.fields.humidity - env.humidityPct) <= 0.05);
  assert.ok(Math.abs(mda.fields.windSpeed - env.windSpeedTrueKn) <= 0.05);
  assert.ok(Math.abs(mda.fields.windDir - env.windDirTrueDeg) <= 0.05);
  for (const p of [hdt, dpt, dbt, mda]) assert.deepEqual(p.issues, []);
  // MWV angin semu: checksum dan bingkai sah (bukan "rejected"); parser tidak memakai nilainya (tidak dilemahkan)
  assert.equal(mwv.status, "ignored"); assert.equal(mwv.type, "WIMWV"); assert.match(mwv.reason, /\(R\)/);
  const f = fieldsOf(out[4]);
  assert.equal(f[2], "R"); assert.equal(f[4], "N"); assert.equal(f[5], "A");
});

test("satuan alternatif dalam kalimat konsisten (kaki/fathom, inHg, m/s)", () => {
  const out = generateSimNmea(base);
  const dbt = fieldsOf(out[2]), mda = fieldsOf(out[3]);
  const m = Number(dbt[3]);
  assert.ok(Math.abs(Number(dbt[1]) * 0.3048 - m) < 0.04, "kaki");
  assert.ok(Math.abs(Number(dbt[5]) * 1.8288 - m) < 0.1, "fathom");
  assert.ok(Math.abs(Number(mda[1]) * 33.8639 - Number(mda[3]) * 1000) < 0.2, "inHg vs bar");
  assert.ok(Math.abs(Number(mda[19]) * 1.943844 - Number(mda[17])) < 0.11, "m/s vs knot");
  // parser memakai satuan cadangan dengan hasil yang sama bila satuan utama dihapus
  const S = body => "$" + body + "*" + nmeaChecksum(body);
  const feetOnly = S(`SDDBT,${dbt[1]},f,,,${dbt[5]},F`);
  assert.ok(Math.abs(parseNmeaSentence(feetOnly).fields.depth - m) < 0.04);
});

test("nilai hasil uraian selalu dalam rentang rancangan (sapuan 48 jam, posisi bergerak)", () => {
  let dirSum = 0, n = 0;
  for (const st of sweep()) {
    const view = simSensorsFromNmea(generateSimNmea(st), st.nowMs, s => parseNmeaSentence(s));
    within(view.depth.value, SIM_RANGES.depthM, "kedalaman");
    within(view.weather.airTemp.value, SIM_RANGES.airTempC, "suhu");
    within(view.weather.humidity.value, SIM_RANGES.humidityPct, "kelembapan");
    within(view.weather.pressure.value, SIM_RANGES.pressureHpa, "tekanan");
    within(view.weather.windSpeed.value, SIM_RANGES.windSpeedTrueKn, "kecepatan angin");
    within(view.weather.windDir.value, SIM_RANGES.windDirTrueDeg, "arah angin");
    assert.ok(view.heading.value >= 0 && view.heading.value < 360);
    assert.ok(Math.abs(((view.heading.value - st.headingDeg + 540) % 360) - 180) <= 0.05, "HDT = haluan simulasi");
    dirSum += view.weather.windDir.value; n++;
  }
  const mean = dirSum / n;
  assert.ok(mean >= 90 && mean <= 135, `arah angin rata-rata ${mean} (timur–tenggara)`);
});

test("deterministik: keadaan sama → kalimat identik; tidak bergantung jam perangkat", () => {
  assert.deepEqual(generateSimNmea(base), generateSimNmea({ ...base }));
  const a = generateSimNmea(base);
  const realNow = Date.now;
  try { Date.now = () => 0; assert.deepEqual(generateSimNmea(base), a); } finally { Date.now = realNow; }
  assert.notDeepEqual(generateSimNmea({ ...base, nowMs: T0 + 3_600_000 }), a, "berubah menurut waktu");
});

test("halus: langkah 2 detik (detak simulasi) hanya mengubah nilai sedikit", () => {
  let prev = null;
  for (let i = 0; i < 1800; i++) {
    const nowMs = T0 + i * 2000;
    const lat = -6.042 + i * 0.000111, lon = 106.887 + i * 0.00009; // ±12 kn
    const e = simEnvironment(nowMs, lat, lon);
    if (prev) {
      assert.ok(Math.abs(e.depthM - prev.depthM) < 0.7, "kedalaman melompat " + i);
      assert.ok(Math.abs(e.airTempC - prev.airTempC) < 0.05, "suhu melompat " + i);
      assert.ok(Math.abs(e.humidityPct - prev.humidityPct) < 0.1, "kelembapan melompat " + i);
      assert.ok(Math.abs(e.pressureHpa - prev.pressureHpa) < 0.02, "tekanan melompat " + i);
      assert.ok(Math.abs(e.windSpeedTrueKn - prev.windSpeedTrueKn) < 0.2, "angin melompat " + i);
      assert.ok(Math.abs(e.windDirTrueDeg - prev.windDirTrueDeg) < 1, "arah angin melompat " + i);
    }
    prev = e;
  }
});

test("angin relatif: diam, haluan ke angin, buritan, dari lambung kanan", () => {
  const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
  let r = relativeWind(120, 10, 30, 30, 0); close(r.angleDeg, 90); close(r.speedKn, 10); // diam: sudut = arah angin − haluan
  r = relativeWind(90, 10, 90, 90, 6); close(r.angleDeg, 0); close(r.speedKn, 16); // menyongsong angin
  r = relativeWind(90, 10, 270, 270, 6); close(r.angleDeg, 180); close(r.speedKn, 4); // angin dari buritan, lebih cepat dari kapal
  r = relativeWind(90, 10, 0, 0, 10); close(r.angleDeg, 45); close(r.speedKn, Math.SQRT2 * 10); // angin timur, kapal ke utara
  r = relativeWind(90, 6, 270, 270, 6); close(r.speedKn, 0); close(r.angleDeg, 0); // tanpa angin semu
  // kalimat MWV memuat hasil ini (dibulatkan 0,1)
  const env = simEnvironment(base.nowMs, base.lat, base.lon);
  const exp = relativeWind(env.windDirTrueDeg, env.windSpeedTrueKn, base.headingDeg, base.cogDeg, base.sogKn);
  const f = fieldsOf(generateSimNmea(base)[4]);
  assert.ok(Math.abs(Number(f[1]) - exp.angleDeg) <= 0.05 || Math.abs(Number(f[1]) - exp.angleDeg) >= 359.95);
  assert.ok(Math.abs(Number(f[3]) - exp.speedKn) <= 0.05);
});

test("tanpa haluan: tidak ada HDT/MWV (haluan tidak pernah diturunkan dari COG)", () => {
  const out = generateSimNmea({ ...base, headingDeg: null });
  assert.deepEqual(out.map(sentenceType), ["DPT", "DBT", "MDA"]);
  const view = simSensorsFromNmea(out, base.nowMs, s => parseNmeaSentence(s));
  assert.equal(view.heading, null);
  assert.notEqual(view.depth, null);
});

test("haluan 359,96° dibulatkan ke 0,0 (bukan 360,0) dan tetap lolos parser", () => {
  const hdt = generateSimNmea({ ...base, headingDeg: 359.96 })[0];
  assert.equal(fieldsOf(hdt)[1], "0.0");
  assert.deepEqual(parseNmeaSentence(hdt).fields, { heading: 0 });
  assert.deepEqual(parseNmeaSentence(generateSimNmea({ ...base, headingDeg: -10 })[0]).fields, { heading: 350 });
});

test("simSensorsFromNmea: waktu = waktu simulasi, kalimat rusak diabaikan", () => {
  const out = generateSimNmea(base);
  const at = new Date(T0).toISOString();
  const view = simSensorsFromNmea(out, T0, s => parseNmeaSentence(s));
  assert.equal(view.heading.at, at); assert.equal(view.depth.at, at); assert.equal(view.weather.at, at);
  const broken = out.map(s => s.slice(0, -2) + (s.endsWith("00") ? "01" : "00"));
  const none = simSensorsFromNmea(broken, T0, s => parseNmeaSentence(s));
  assert.equal(none.heading, null); assert.equal(none.depth, null); assert.equal(none.weather.at, null);
});

test("keadaan laut: nama & rentang mengikuti WMO 3700; kategori BMKG memetakan ke nama yang sejalan", () => {
  assert.deepEqual(SEA_STATES.map(x => x.code), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(SEA_STATES.map(x => x.name), ["tenang", "beriak", "halus", "ombak ringan", "sedang", "kasar", "sangat kasar", "tinggi", "sangat tinggi", "ekstrem"]);
  assert.deepEqual(SEA_STATES.map(x => x.waveM[1]), [0, 0.1, 0.5, 1.25, 2.5, 4, 6, 9, 14, null]);
  // WMO 3 "slight" 0,5–1,25 m = BMKG "Rendah"; WMO 4 "moderate" 1,25–2,5 m = BMKG "Sedang"
  assert.equal(SEA_STATES[waveCodeFromCategory("Rendah")].name, "ombak ringan");
  assert.equal(SEA_STATES[waveCodeFromCategory("Sedang")].name, "sedang");
  assert.equal(seaStateFromWaveHeight(1.25).code, 3);
  assert.equal(seaStateFromWaveHeight(1.3).name, "sedang");
  for (const h of [0, 0.05, 0.3, 0.8, 2, 3, 5, 7, 12, 20]) assert.equal(seaStateFromWaveHeight(h).code, waveCodeFromHeight(h), "h=" + h);
  assert.equal(simSeaState(8).name, "ombak ringan");                  // Beaufort 3 → WMO 3
  assert.equal(simSeaState(null), null);
});
