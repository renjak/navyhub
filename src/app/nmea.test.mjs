/* Uji unit sensor onboard / NMEA (Versi 2.1.5). Tanpa jaringan, tanpa Supabase, tanpa rahasia.
   Jalankan dari root repo:  node src/app/nmea.test.mjs
   (Node ≥ 22.18 memuat .ts langsung; Node lebih lama: node --experimental-strip-types src/app/nmea.test.mjs)
   Keluar dengan kode 1 bila ada yang gagal. */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  nmeaChecksum, parseNmeaSentence, checkSensorValue, buildSensorBatch, sensorRpcArgs, sensorView,
  SENSOR_FRESHNESS, MAX_NMEA_SENTENCES, EMPTY_SENSOR_VIEW,
} from "./nmea.ts";

/** Buat kalimat dengan checksum benar (independen dari modul yang diuji). */
const S = body => { let c = 0; for (const ch of body) c ^= ch.charCodeAt(0); return "$" + body + "*" + c.toString(16).toUpperCase().padStart(2, "0"); };

test("checksum XOR sesuai contoh baku NMEA", () => {
  assert.equal(nmeaChecksum("GPRMC,123519,A,4807.038,N,01131.000,E,022.4,084.4,230394,003.1,W"), "6A");
  assert.equal(nmeaChecksum("HEHDT,123.4,T"), "2B");
  assert.equal(nmeaChecksum(""), "00");
});

test("HDT → haluan sejati gyro", () => {
  const p = parseNmeaSentence("$HEHDT,123.4,T*2B");
  assert.equal(p.status, "ok");
  assert.equal(p.source, "gyro");
  assert.deepEqual(p.fields, { heading: 123.4 });
  assert.equal(p.raw, "$HEHDT,123.4,T*2B");
  // checksum huruf kecil, spasi/CRLF di ujung, talker lain
  assert.deepEqual(parseNmeaSentence("  $HEHDT,123.4,T*2b\r\n").fields, { heading: 123.4 });
  assert.deepEqual(parseNmeaSentence(S("INHDT,0.0,T")).fields, { heading: 0 });
  assert.deepEqual(parseNmeaSentence(S("HEHDT,359.99,T")).fields, { heading: 359.99 });
  assert.deepEqual(parseNmeaSentence("$HEHDT,360.0,T*2A").fields, { heading: 0 }, "360 = 0");
});

test("HDT tidak valid ditolak", () => {
  assert.equal(parseNmeaSentence("$HEHDT,123.4,T*2C").status, "rejected", "checksum salah");
  assert.match(parseNmeaSentence("$HEHDT,123.4,T*2C").reason, /Checksum/);
  assert.equal(parseNmeaSentence("$HEHDT,123.4,T").status, "rejected", "tanpa checksum");
  assert.equal(parseNmeaSentence("$HEHDT,,T*01").status, "rejected", "tanpa nilai");
  assert.equal(parseNmeaSentence("$HEHDT,90.0,M*0F").status, "rejected", "bukan T");
  assert.equal(parseNmeaSentence(S("HEHDT,360.5,T")).status, "rejected", "di atas 360");
  assert.equal(parseNmeaSentence(S("HEHDT,-1,T")).status, "rejected", "negatif");
  assert.equal(parseNmeaSentence(S("HEHDT,abc,T")).status, "rejected", "bukan angka");
  assert.equal(parseNmeaSentence(S("HEHDT,1e2,T")).status, "rejected", "notasi eksponen ditolak");
});

test("HDG/HDM (magnetik) dan kalimat lain diabaikan, bukan dipakai sebagai haluan", () => {
  for (const s of ["$HCHDG,98.3,0.0,E,12.6,W*57", "$HCHDM,98.3,M*1B"]) {
    const p = parseNmeaSentence(s);
    assert.equal(p.status, "ignored", s);
    assert.match(p.reason, /magnetik/);
  }
  assert.equal(parseNmeaSentence("$GPRMC,123519,A,4807.038,N,01131.000,E,022.4,084.4,230394,003.1,W*6A").status, "ignored");
  assert.equal(parseNmeaSentence(S("GPVTG,084.4,T,,M,022.4,N,041.5,K")).status, "ignored", "COG (VTG) bukan haluan");
  assert.equal(parseNmeaSentence(S("PGRMZ,93,f,3")).status, "ignored", "proprietary");
  assert.equal(parseNmeaSentence("!AIVDM,1,1,,A,13aEOK?P00PD2wVMdLDRhgvL289?,0*26").status, "ignored", "AIS");
});

test("format, tipe dan panjang", () => {
  for (const v of [null, undefined, 12, {}, [], ""]) assert.equal(parseNmeaSentence(v).status, "rejected", String(v));
  assert.equal(parseNmeaSentence("HEHDT,123.4,T*2B").status, "rejected", "tanpa $");
  assert.equal(parseNmeaSentence("$HEHDT,1" + "0".repeat(120) + ",T*00").status, "rejected", "terlalu panjang");
  assert.equal(parseNmeaSentence("$HEHDT,12é,T*00").status, "rejected", "non-ASCII");
  assert.equal(parseNmeaSentence("$HEHDT,123.4,T*2B$HEHDT,1,T*00").status, "rejected", "dua kalimat digabung");
});

test("DPT dan DBT → kedalaman echo sounder (meter di bawah transduser)", () => {
  const dpt = parseNmeaSentence("$SDDPT,12.5,0.3*62");
  assert.equal(dpt.status, "ok");
  assert.equal(dpt.source, "echo_sounder");
  assert.deepEqual(dpt.fields, { depth: 12.5 }, "offset tidak diterapkan");
  assert.deepEqual(parseNmeaSentence("$SDDBT,41.0,f,12.50,M,6.8,F*3B").fields, { depth: 12.5 }, "meter diutamakan");
  assert.deepEqual(parseNmeaSentence("$SDDBT,32.81,f,,M,,F*0E").fields, { depth: 10 }, "kaki → meter");
  assert.deepEqual(parseNmeaSentence(S("SDDBT,,f,,M,5.0,F")).fields, { depth: 9.14 }, "fathom → meter");
  assert.equal(parseNmeaSentence("$SDDPT,13000,0.0*4B").status, "rejected", "di atas 12000 m");
  assert.equal(parseNmeaSentence(S("SDDPT,-2.0,0.0")).status, "rejected", "negatif");
  assert.equal(parseNmeaSentence(S("SDDBT,,f,,M,,F")).status, "rejected", "kosong");
});

test("MDA → cuaca (tekanan, suhu, kelembapan, angin sejati)", () => {
  const p = parseNmeaSentence("$WIMDA,29.92,I,1.0132,B,28.5,C,,C,80.0,,24.8,C,45.0,T,44.0,M,12.0,N,6.2,M*14");
  assert.equal(p.status, "ok");
  assert.equal(p.source, "weather_station");
  assert.deepEqual(p.fields, { pressure: 1013.2, airTemp: 28.5, humidity: 80, windDir: 45, windSpeed: 12 });
  // hanya inHg dan m/s
  assert.deepEqual(parseNmeaSentence(S("WIMDA,29.92,I,,B,,C,,C,,,,C,,T,,M,,N,5.0,M")).fields, { pressure: 1013.2, windSpeed: 9.7 });
  // arah angin magnetik saja → tidak dipakai
  assert.equal(parseNmeaSentence(S("WIMDA,,I,,B,,C,,C,,,,C,,T,44.0,M,,N,,M")).status, "rejected");
  // suhu di luar rentang ditolak per kolom; kolom lain tetap dipakai
  const partial = parseNmeaSentence(S("WIMDA,,I,1.0100,B,99.0,C,,C,70.0,,,C,,T,,M,,N,,M"));
  assert.equal(partial.status, "ok");
  assert.deepEqual(partial.fields, { pressure: 1010, humidity: 70 });
  assert.equal(partial.issues.length, 1);
  assert.match(partial.issues[0].reason, /suhu udara/);
  // semua kolom tidak valid → ditolak
  assert.equal(parseNmeaSentence("$WIMDA,,I,,B,99.0,C,,C,,,,C,,T,,M,,N,,M*1A").status, "rejected");
  // tekanan tidak masuk akal (bar ditulis sebagai hPa) ditolak
  assert.equal(parseNmeaSentence(S("WIMDA,,I,1013.2,B,,C,,C,,,,C,,T,,M,,N,,M")).status, "rejected");
});

test("MWV: hanya kecepatan angin sejati (T, status A); sudut relatif haluan tidak disimpan", () => {
  const p = parseNmeaSentence("$WIMWV,45.0,T,10.0,M,A*26");
  assert.equal(p.status, "ok");
  assert.deepEqual(p.fields, { windSpeed: 19.4 }, "m/s → knot; tanpa arah");
  assert.deepEqual(parseNmeaSentence(S("WIMWV,45.0,T,18.52,K,A")).fields, { windSpeed: 10 });
  assert.deepEqual(parseNmeaSentence(S("WIMWV,45.0,T,11.5,S,A")).fields, { windSpeed: 10 });
  assert.equal(parseNmeaSentence("$WIMWV,45.0,R,10.0,N,A*23").status, "ignored", "angin semu");
  assert.equal(parseNmeaSentence("$WIMWV,45.0,T,10.0,N,V*32").status, "rejected", "status V");
  assert.equal(parseNmeaSentence(S("WIMWV,45.0,T,10.0,X,A")).status, "rejected", "satuan tidak dikenal");
  assert.equal(parseNmeaSentence(S("WIMWV,45.0,T,250.0,N,A")).status, "rejected", "di atas 200 kn");
});

test("checkSensorValue sama dengan CHECK database", () => {
  const ok = (f, v) => assert.equal(checkSensorValue(f, v).ok, true, `${f}=${v}`);
  const bad = (f, v) => assert.equal(checkSensorValue(f, v).ok, false, `${f}=${v}`);
  ok("heading", 0); ok("heading", 359.9); ok("heading", 360); bad("heading", 360.1); bad("heading", -0.1);
  ok("depth", 0); ok("depth", 12000); bad("depth", 12000.1); bad("depth", -1);
  ok("airTemp", -50); ok("airTemp", 70); bad("airTemp", 70.1); bad("airTemp", -50.1);
  ok("humidity", 0); ok("humidity", 100); bad("humidity", 100.5);
  ok("pressure", 800); ok("pressure", 1100); bad("pressure", 799); bad("pressure", 1101);
  ok("windSpeed", 0); ok("windSpeed", 200); bad("windSpeed", 201);
  ok("windDir", 0); ok("windDir", 360); bad("windDir", 361);
  bad("depth", NaN); bad("depth", Infinity);
  assert.deepEqual(checkSensorValue("heading", 360), { ok: true, value: 0 });
});

test("buildSensorBatch: tanpa sensors/nmea → tidak diminta (respons GPS tidak berubah)", () => {
  for (const body of [{}, { latitude: 1, longitude: 2 }, { sensors: null, nmea: null }, null, "x", []]) {
    const b = buildSensorBatch(body);
    assert.equal(b.requested, false, JSON.stringify(body));
    assert.deepEqual(b.readings, []);
  }
});

test("buildSensorBatch: JSON sensors dipisah per sumber, nilai tidak valid dilaporkan", () => {
  const b = buildSensorBatch({
    position_at: "2026-11-30T03:00:00Z",
    sensors: { heading_true: 87.5, depth_m: "14.2", air_temp_c: 29, humidity_pct: 120, pressure_hpa: 1009.5, wind_speed_kn: null, wind_dir_deg: "", unknown_key: 5 },
  });
  assert.equal(b.requested, true);
  assert.equal(b.readingAt, "2026-11-30T03:00:00.000Z", "position_at sebagai waktu pembacaan");
  assert.deepEqual(b.readings, [
    { source: "gyro", fields: { heading: 87.5 }, raw: null },
    { source: "echo_sounder", fields: { depth: 14.2 }, raw: null },
    { source: "weather_station", fields: { airTemp: 29, pressure: 1009.5 }, raw: null },
  ]);
  assert.deepEqual(b.rejected.map(r => r.input), ["sensors.humidity_pct"]);
  // bukan objek
  assert.deepEqual(buildSensorBatch({ sensors: [1, 2] }).rejected.map(r => r.input), ["sensors"]);
  assert.deepEqual(buildSensorBatch({ sensors: { heading_true: true } }).rejected.map(r => r.input), ["sensors.heading_true"]);
  assert.deepEqual(buildSensorBatch({ sensors: { heading_true: "12abc" } }).readings, []);
});

test("buildSensorBatch: reading_at", () => {
  assert.equal(buildSensorBatch({ sensors: { depth_m: 5, reading_at: "2026-11-30T03:00:05+07:00" }, position_at: "2026-11-30T03:00:00Z" }).readingAt, "2026-11-29T20:00:05.000Z");
  const bad = buildSensorBatch({ sensors: { depth_m: 5, reading_at: "kemarin" }, position_at: "2026-11-30T03:00:00Z" });
  assert.equal(bad.readingAt, "2026-11-30T03:00:00.000Z");
  assert.deepEqual(bad.rejected.map(r => r.input), ["sensors.reading_at"]);
  assert.equal(buildSensorBatch({ sensors: { depth_m: 5 } }).readingAt, null, "null = waktu server");
});

test("buildSensorBatch: NMEA digabung per sumber, terakhir menang, raw disimpan", () => {
  const hdt1 = S("HEHDT,10.0,T"), hdt2 = S("HEHDT,11.0,T"), mda = "$WIMDA,29.92,I,1.0132,B,28.5,C,,C,80.0,,24.8,C,45.0,T,44.0,M,12.0,N,6.2,M*14", mwv = S("WIMWV,45.0,T,15.0,N,A");
  const b = buildSensorBatch({ sensors: { heading_true: 9 }, nmea: [hdt1, "$SDDPT,12.5,0.3*62", hdt2, mda, mwv, "$HCHDG,98.3,0.0,E,12.6,W*57", "$HEHDT,123.4,T*2C", 42] });
  assert.deepEqual(b.readings, [
    { source: "gyro", fields: { heading: 11 }, raw: hdt2 },
    { source: "echo_sounder", fields: { depth: 12.5 }, raw: "$SDDPT,12.5,0.3*62" },
    { source: "weather_station", fields: { pressure: 1013.2, airTemp: 28.5, humidity: 80, windDir: 45, windSpeed: 15 }, raw: mda + " " + mwv },
  ]);
  assert.deepEqual(b.ignored.map(i => i.input), ["nmea[5]"]);
  assert.deepEqual(b.rejected.map(i => i.input), ["nmea[6]", "nmea[7]"]);
});

test("buildSensorBatch: nmea sebagai teks multi-baris, batas 20 kalimat, tipe salah", () => {
  const two = buildSensorBatch({ nmea: "$HEHDT,123.4,T*2B\r\n$SDDPT,12.5,0.3*62\n" });
  assert.equal(two.readings.length, 2);
  const many = Array.from({ length: MAX_NMEA_SENTENCES + 5 }, (_, i) => S(`HEHDT,${i}.0,T`));
  const capped = buildSensorBatch({ nmea: many });
  assert.deepEqual(capped.readings, [{ source: "gyro", fields: { heading: MAX_NMEA_SENTENCES - 1 }, raw: many[MAX_NMEA_SENTENCES - 1] }]);
  assert.equal(capped.rejected.length, 1);
  assert.match(capped.rejected[0].reason, /^5 kalimat melebihi batas 20/);
  assert.deepEqual(buildSensorBatch({ nmea: { a: 1 } }).rejected.map(r => r.input), ["nmea"]);
  assert.equal(buildSensorBatch({ nmea: [] }).requested, true);
  assert.deepEqual(buildSensorBatch({ nmea: [] }).readings, []);
});

test("buildSensorBatch: raw dipotong 200 karakter", () => {
  const a = S("WIMDA,29.92,I,1.0132,B,28.5,C,,C,80.0,,24.8,C,45.0,T,44.0,M,12.0,N,6.2,M");
  const b = S("WIMWV,45.0,T,15.0,N,A"), c = S("WIMDA,,I,,B,27.0,C,,C,,,,C,,T,,M,,N,,M"), d = S("WIMDA,,I,,B,,C,,C,75.0,,,C,,T,,M,,N,,M");
  const e = S("WIMDA,,I,1.0100,B,,C,,C,,,,C,,T,,M,,N,,M");
  const r = buildSensorBatch({ nmea: [a, b, c, d, e] }).readings[0];
  assert.ok(r.raw.length <= 200);
});

test("sensorRpcArgs: kolom kosong → null; tanpa token", () => {
  const args = sensorRpcArgs({ source: "gyro", fields: { heading: 12.5 }, raw: "$HEHDT,12.5,T*00" }, "2026-11-30T03:00:00.000Z");
  assert.deepEqual(args, {
    p_reading_at: "2026-11-30T03:00:00.000Z", p_source: "gyro", p_heading: 12.5, p_depth: null, p_air_temp: null, p_humidity: null,
    p_pressure: null, p_wind_speed: null, p_wind_dir: null, p_raw: "$HEHDT,12.5,T*00",
  });
  assert.equal("p_token" in args, false);
});

test("sensorView: haluan gyro ≤ 120 detik, kedalaman/cuaca ≤ 10 menit, selain itu kosong", () => {
  const now = Date.parse("2026-11-30T03:00:00Z");
  const at = s => new Date(now - s * 1000).toISOString();
  assert.deepEqual(sensorView([], now), EMPTY_SENSOR_VIEW);
  assert.deepEqual(sensorView(null, now), EMPTY_SENSOR_VIEW);
  const rows = [
    { reading_at: at(30), source: "gyro", heading_true_deg: 91.5 },
    { reading_at: at(10), source: "onboard_sensor", heading_true_deg: 200 }, // bukan gyro → tidak dipakai sebagai haluan
    { reading_at: at(60), source: "echo_sounder", depth_m: "18.40" },
    { reading_at: at(20), source: "weather_station", wind_speed_kn: 14 },
    { reading_at: at(300), source: "weather_station", air_temp_c: 28.5, humidity_pct: 80, pressure_hpa: 1010.2, wind_speed_kn: 9, wind_dir_deg: 45 },
    { reading_at: at(900), source: "weather_station", air_temp_c: 30 },
  ];
  const v = sensorView(rows, now);
  assert.deepEqual(v.heading, { value: 91.5, at: at(30) });
  assert.deepEqual(v.depth, { value: 18.4, at: at(60) });
  assert.deepEqual(v.weather.windSpeed, { value: 14, at: at(20) }, "nilai terbaru per kolom");
  assert.deepEqual(v.weather.airTemp, { value: 28.5, at: at(300) });
  assert.deepEqual(v.weather.windDir, { value: 45, at: at(300) });
  assert.equal(v.weather.at, at(20));
  // basi
  const stale = sensorView([
    { reading_at: at(SENSOR_FRESHNESS.headingMs / 1000 + 1), source: "gyro", heading_true_deg: 91.5 },
    { reading_at: at(601), source: "echo_sounder", depth_m: 10 },
    { reading_at: at(601), source: "weather_station", air_temp_c: 28 },
  ], now);
  assert.equal(stale.heading, null);
  assert.equal(stale.depth, null);
  assert.deepEqual(stale.weather, EMPTY_SENSOR_VIEW.weather);
  // tepat di batas masih segar
  assert.deepEqual(sensorView([{ reading_at: at(120), source: "gyro", heading_true_deg: 1 }], now).heading, { value: 1, at: at(120) });
  // baris terbaru basi tetapi lebih baru dari yang lain → tidak memakai yang lebih lama
  assert.equal(sensorView([{ reading_at: at(200), source: "gyro", heading_true_deg: 1 }, { reading_at: at(400), source: "gyro", heading_true_deg: 2 }], now).heading, null);
  // jam sumber terlalu maju (> 5 menit) diabaikan; sedikit maju (≤ 5 menit) diterima
  assert.deepEqual(sensorView([{ reading_at: at(-600), source: "gyro", heading_true_deg: 5 }, { reading_at: at(10), source: "gyro", heading_true_deg: 6 }], now).heading, { value: 6, at: at(10) });
  assert.deepEqual(sensorView([{ reading_at: at(-60), source: "gyro", heading_true_deg: 7 }], now).heading, { value: 7, at: at(-60) });
  // tanggal rusak diabaikan
  assert.equal(sensorView([{ reading_at: "bukan-tanggal", source: "gyro", heading_true_deg: 7 }], now).heading, null);
});
