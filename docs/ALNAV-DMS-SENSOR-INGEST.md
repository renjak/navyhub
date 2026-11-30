# ALNAV DMS — Ingest sensor onboard (gyro, echo sounder, cuaca)

Versi 2.1.5. Haluan sejati dari gyro repeater (NMEA `HDT`), kedalaman dari echo sounder (`DPT`/`DBT`) dan
cuaca/angin (`MDA`/`MWV`) masuk lewat jalur ingest perangkat keras yang sudah ada: `POST /api/gps` dengan token
perangkat keras onboard. Tidak ada endpoint, token, atau rahasia baru.

Aturan yang berlaku (CLAUDE.md):

- **COG bukan haluan.** Haluan hanya dari `$--HDT` (gyro/AHRS) atau `sensors.heading_true` yang berasal dari
  gyro/AHRS. `$--HDG`/`$--HDM` (haluan magnetik) dan COG GPS tidak pernah dipakai sebagai haluan.
- **Tidak ada data karangan.** Yang disimpan hanya angka yang benar-benar dikirim jembatan onboard, dengan
  konversi satuan baku. Nilai yang hilang atau basi tampil sebagai `—`.
- **Simulasi DEMO tidak pernah ditulis.** Hanya server (`service_role`) dengan token perangkat keras yang dapat
  menulis; klien hanya membaca. Jalur posisi perangkat Admin (`admin_device_gps`) tidak pernah menulis sensor.
- Token perangkat keras (`VESSEL_GPS_INGEST_TOKEN`) hanya ada di jembatan onboard dan di environment server
  Vercel. Jangan pernah menaruhnya di kode browser, log, commit, atau dokumen.

## Komponen

| Bagian | Berkas |
|---|---|
| Tabel `public.vessel_sensor_readings` + fungsi `public.ingest_vessel_sensor` | `supabase/migrations/20261130120200_v215_sensor_readings.sql` (belum dipasang oleh agen) |
| Parser NMEA + validasi rentang + tampilan segar (murni) | `src/app/nmea.ts`, uji: `node src/app/nmea.test.mjs` |
| Ingest server | `src/app/api/gps/route.ts` (jalur perangkat keras saja) |
| Pembacaan di aplikasi | `src/app/NavRuntime.tsx` (`useNav().sensors`, `useHaluan()`) |
| Kartu ringkas Haluan (Gyro) · Kedalaman · Cuaca | `src/app/SensorReadout.tsx` |

## Kontrak `/api/gps` (tidak berubah + dua kunci opsional)

Permintaan dan respons GPS yang sudah ada **tidak berubah sama sekali**: kunci, status (200/400/401/403/503),
pesan galat, dan validasi lintang/bujur tetap sama. Body tanpa `sensors`/`nmea` menghasilkan respons yang persis
sama seperti sebelum versi 2.1.5.

Tambahan pada jalur perangkat keras (header `Authorization: Bearer <VESSEL_GPS_INGEST_TOKEN>`):

| Kunci body | Tipe | Isi |
|---|---|---|
| `sensors` | objek, opsional | `heading_true`, `depth_m`, `air_temp_c`, `humidity_pct`, `pressure_hpa`, `wind_speed_kn`, `wind_dir_deg` (angka atau teks angka; `null`/kosong = tidak ada), `reading_at` (ISO 8601, opsional) |
| `nmea` | daftar teks, opsional | Maksimal 20 kalimat per kiriman (teks multi-baris juga diterima). Kalimat ke-21 dst. tidak diproses dan dilaporkan. |

Urutan di server:

1. Posisi GPS diproses persis seperti sebelumnya (`ingest_vessel_gps`).
2. Bila GPS **gagal**, respons galat dikembalikan seperti sebelumnya dan **sensor tidak ditulis**.
3. Bila GPS berhasil dan body memuat `sensors`/`nmea`, pengukuran diurai (`src/app/nmea.ts`), divalidasi, lalu
   disimpan lewat `public.ingest_vessel_sensor` dengan token yang sama. Satu baris per sumber per kiriman:
   `gyro` (haluan), `echo_sounder` (kedalaman), `weather_station` (suhu, kelembapan, tekanan, angin).
4. Respons sukses mendapat kunci tambahan `sensors`. Kegagalan sensor **tidak pernah** mengubah status HTTP
   atau `ok` milik GPS.

Catatan: sensor hanya disimpan bersama posisi GPS yang diterima. Kiriman tanpa lintang/bujur tetap ditolak
`400 Lintang/bujur di luar rentang.` seperti sebelumnya. Bila GPS onboard kehilangan fix, haluan/kedalaman/cuaca
juga tidak masuk sampai fix kembali (lihat "Belum tersedia").

### Contoh JSON

```http
POST /api/gps
Authorization: Bearer <VESSEL_GPS_INGEST_TOKEN>
Content-Type: application/json

{
  "latitude": -6.1052, "longitude": 106.8811,
  "speed_knots": 8.4, "course_degrees": 92.0, "satellites": 11,
  "fix_quality": "GPS fix", "position_at": "2026-11-30T03:00:00Z",
  "sensors": {
    "heading_true": 95.6,
    "depth_m": 18.4,
    "air_temp_c": 29.1, "humidity_pct": 78, "pressure_hpa": 1009.8,
    "wind_speed_kn": 12.5, "wind_dir_deg": 140
  }
}
```

### Contoh NMEA

```json
{
  "latitude": -6.1052, "longitude": 106.8811, "position_at": "2026-11-30T03:00:00Z",
  "nmea": [
    "$HEHDT,95.6,T*15",
    "$SDDPT,18.4,0.5*6F",
    "$SDDBT,60.4,f,18.40,M,10.1,F*09",
    "$WIMDA,29.82,I,1.0098,B,29.1,C,,C,78.0,,24.9,C,140.0,T,139.0,M,12.5,N,6.4,M*1B",
    "$WIMWV,35.0,T,12.5,N,A*25"
  ]
}
```

`*hh` di akhir kalimat = checksum XOR dua digit heksadesimal dari semua karakter di antara `$` dan `*`
(wajib dan harus cocok; checksum contoh di atas benar). Nilai contoh hanya ilustrasi format, bukan data kapal.

### Contoh respons

```json
{
  "ok": true,
  "result": { "ok": true, "position_id": 123, "unit_id": "…" },
  "received_at": "2026-11-30T03:00:00.412Z",
  "sensors": {
    "ok": false,
    "stored": [ { "source": "gyro", "reading_id": 501 }, { "source": "echo_sounder", "reading_id": 502 } ],
    "failed": [],
    "rejected": [ { "input": "nmea[3]", "reason": "Checksum NMEA tidak cocok." } ],
    "ignored": [ { "input": "nmea[4]", "reason": "HCHDG adalah haluan magnetik, bukan haluan sejati; tidak dipakai." } ]
  }
}
```

- `sensors.ok` = `true` hanya bila minimal satu baris tersimpan, tidak ada yang gagal disimpan, dan tidak ada
  input yang ditolak.
- `stored`: baris yang tersimpan (`reading_id` dari database).
- `failed`: galat database per sumber (mis. migrasi belum dipasang: `Could not find the function …`, atau
  `Invalid sensor reading time` bila waktu > 5 menit di masa depan). GPS tetap tersimpan.
- `rejected`: input yang tidak valid (format, checksum, rentang, tipe). `ignored`: kalimat valid yang bukan
  jenis yang dipakai (RMC, GGA, VTG, HDG, HDM, proprietary `$P…`, AIS `!…`, MWV angin semu).

## Kalimat NMEA yang dipakai

| Kalimat | Sumber | Yang disimpan | Catatan |
|---|---|---|---|
| `$--HDT,x.x,T` | `gyro` | haluan sejati (°) | Wajib penanda `T`. 360,0 dibaca 0. Talker apa pun (HE, HN, IN, GP, …). |
| `$--DPT,d,o[,r]` | `echo_sounder` | kedalaman (m) di bawah transduser | Offset `o` tidak diterapkan (disimpan di kalimat mentah). |
| `$--DBT,ft,f,m,M,fa,F` | `echo_sounder` | kedalaman (m) di bawah transduser | Meter diutamakan; bila kosong, kaki × 0,3048 atau fathom × 1,8288. |
| `$--MDA,…` | `weather_station` | tekanan (hPa), suhu udara (°C), kelembapan (%), arah angin sejati (°, asal angin), kecepatan angin (kn) | Tekanan dari bar × 1000 (atau inHg × 33,8639). Arah angin magnetik tidak dipakai. Kecepatan dari knot (atau m/d × 1,943844). |
| `$--MWV,a,T,s,u,A` | `weather_station` | kecepatan angin sejati (kn) | Sudut MWV relatif terhadap haluan kapal, bukan arah kompas, sehingga **tidak** disimpan sebagai arah angin. `R` (angin semu) diabaikan; status `V` ditolak. Satuan `N`/`M`/`K`/`S` dikonversi ke knot. |

Semua jenis lain diabaikan. Kalimat maksimal 100 karakter, ASCII cetak, format `$AAAAA,…*hh`.
Bila beberapa kalimat dalam satu kiriman mengisi pengukuran yang sama, nilai terakhir yang dipakai; nilai
NMEA menimpa nilai `sensors` untuk pengukuran yang sama. Kalimat asal disimpan di `raw_sentence` (≤ 200 karakter).

## Rentang yang diterima

Sama dengan CHECK database; nilai di luar rentang ditolak (dilaporkan di `rejected`, tidak disimpan).

| Pengukuran | Kolom | Satuan | Rentang |
|---|---|---|---|
| Haluan sejati | `heading_true_deg` | ° | 0 ≤ x < 360 (tepat 360 dibaca 0) |
| Kedalaman | `depth_m` | m | 0 – 12000 |
| Suhu udara | `air_temp_c` | °C | −50 – 70 |
| Kelembapan | `humidity_pct` | % | 0 – 100 |
| Tekanan udara | `pressure_hpa` | hPa | 800 – 1100 |
| Kecepatan angin | `wind_speed_kn` | kn | 0 – 200 |
| Arah angin | `wind_dir_deg` | ° | 0 – 360 |

Waktu pembacaan: `sensors.reading_at` bila valid, lalu `position_at`, lalu waktu server. Lebih dari 5 menit di
masa depan ditolak oleh database.

## Kesegaran di aplikasi

| Tampilan | Sumber | Segar bila | Selain itu |
|---|---|---|---|
| Haluan · Gyro | baris `source = 'gyro'` terbaru | ≤ 120 detik | `—` ("Memerlukan gyro/AHRS; COG bukan haluan.") |
| Kedalaman | baris terbaru dengan `depth_m` | ≤ 10 menit | `—` |
| Cuaca (suhu, kelembapan, tekanan, angin) | nilai terbaru per kolom dari `weather_station`/`onboard_sensor` | ≤ 10 menit per kolom | `—` per kolom |

- Usia dihitung dari `reading_at` terhadap jam perangkat; baris dengan jam sumber > 5 menit di masa depan diabaikan.
- Aplikasi membaca ulang tiap 30 detik (saat tab terlihat) dan menilai ulang kesegaran tiap 15 detik.
- Bila tabel belum ada (migrasi belum dipasang) atau tidak tersedia (demo), semua kartu tampil `—` tanpa pesan
  galat dan pembacaan diulang tiap 5 menit.
- Simulasi DEMO tidak berubah: haluan simulasi tetap berlabel "gyro DEMO", tidak ada yang ditulis.
- COG tetap ditampilkan terpisah dan tidak pernah dipakai sebagai haluan.

## Jembatan onboard (saran)

- Baca port serial gyro repeater (biasanya 4800 baud, NMEA 0183, `$HEHDT`), echo sounder, dan stasiun cuaca;
  teruskan kalimat apa adanya bersama posisi GPS setiap 1–5 detik (maksimal 20 kalimat per kiriman).
- Jangan menghitung haluan dari COG, dan jangan meneruskan `HDG`/`HDM` sebagai `heading_true`.
- Kirim lewat HTTPS ke `/api/gps`; simpan token hanya di konfigurasi jembatan (bukan di repositori).

## Belum tersedia

- Kiriman sensor tanpa posisi GPS (saat GPS kehilangan fix) — memerlukan endpoint terpisah atau aturan baru di
  `/api/gps`, yang mengubah kontrak sehingga sengaja tidak dilakukan di 2.1.5.
- Arah angin sejati dari `MWV` (perlu haluan + kecepatan kapal) dan kalimat `MWD`.
- Kedalaman di bawah lunas/permukaan (offset `DPT`), suhu air laut.
- Penandaan sensor pada model 3D.
