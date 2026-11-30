import { NextResponse, after } from "next/server";
import { createFetchJson, kmBetween, loadWeather, newWeatherCache, parsePosition, weatherFail, type DesaIndex, type GeoPoint, type MetarStations, type WeatherCache, type WeatherResponse } from "../../bmkg";
import desaIndexJson from "../../data/bmkg-desa.json";
import metarStationsJson from "../../data/metar-stations.json";
import { latestShipFix } from "../../shipFix.server";

/* ALNAV DMS 2.1.7 — GET /api/weather: cuaca terkini dari BMKG untuk kartu "Cuaca" di Dasbor.
   Publik dan hanya-baca: tanpa login, tanpa rahasia, tanpa data unit/pengguna. Server mengambil API publik BMKG
   (prakiraan cuaca per kelurahan; opsional prakiraan wilayah perairan BMKG Maritim), mengurai secara defensif
   (src/app/bmkg.ts) dan mengembalikan JSON ringkas. Gagal → HTTP 200 {ok:false, message:"Data BMKG tidak dapat
   dimuat"}; rincian galat tidak pernah dikirim ke klien. Lihat docs/ALNAV-DMS-WEATHER.md.
   Env (opsional, bukan rahasia): BMKG_ADM4 (kode kelurahan, boleh daftar dipisah koma), BMKG_MARITIME_AREA.
   2.1.8: jarak pandang tidak kosong — entri BMKG terdekat, entri BMKG lain ≤ 3 jam, lalu METAR WIHH/WIII (stasiun
   meteorologi BMKG; lewat API data publik aviationweather.gov, tanpa kunci); asal dicatat di `vs_source`.
   2.1.8 (pemilik: "Data BMKG-nya sesuai lokasi GPS Admin"): cuaca mengikuti posisi kapal tersimpan (GPS Admin),
   dibulatkan ke 0,02°; prakiraan dari desa/kelurahan BMKG terdekat (src/app/data/bmkg-desa.json) dan METAR dari
   bandara terdekat. Posisi dibaca SERVER dari basis data (src/app/shipFix.server.ts) — koordinat dari klien tidak
   dipercaya di produksi, sehingga URL dengan koordinat acak tidak dapat membuat server memanggil BMKG untuk
   tempat lain; `?lat=&lon=` dari Dasbor hanya kunci cache (agar peramban memuat ulang saat kapal berpindah).
   Hanya bila server tidak punya akses posisi DAN bukan produksi (Preview/lokal), koordinat klien dipakai.
   Belum pernah ada posisi tersimpan → pangkalan Tanjung Priok; server tidak dapat memastikan posisi (galat basis data)
   → {ok:false, reason:"position_unavailable"}; posisi diketahui tetapi di luar jangkauan → {ok:false,
   reason:"out_of_range"}. Posisi kapal sudah publik di web demo (/api/demo-position), jadi tidak ada data baru
   yang terbuka. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/* 25 s: respons tetap ≤ ±10 s (anggaran bmkg.ts); METAR yang lambat boleh selesai sesudahnya di latar belakang. */
export const maxDuration = 25;

/* CDN: segar 15 menit, boleh disajikan basi 30 menit sambil diperbarui. Gagal: tidak disimpan di browser maupun CDN
   (no-store), agar "Coba lagi" benar-benar sampai ke server; perlindungan ke BMKG dipegang memo kegagalan per instance
   (FAIL_MEMO_MS) dan satu pemuatan bersama untuk permintaan serentak di src/app/bmkg.ts. */
const CACHE_OK = "public, max-age=300, s-maxage=900, stale-while-revalidate=1800";
const CACHE_FAIL = "no-store";
/* 2.1.8: sukses tetapi jarak pandang belum ada (BMKG kosong dan METAR gagal) → simpan sebentar saja, agar CDN tidak
   menahan jarak pandang kosong selama 15 menit. */
const CACHE_OK_NO_VS = "public, max-age=60, s-maxage=60";
/* Di luar jangkauan: tetap untuk posisi itu, tetapi kapal bisa bergerak masuk jangkauan — simpan 2 menit. */
const CACHE_OUT = "public, max-age=120, s-maxage=120";

let warnedNoKey = false;

/** Koordinat klien yang berbeda > 5 km dari posisi server: jawaban tidak disimpan di CDN (URL itu bukan posisi kapal
    sekarang; tanpa ini siapa pun bisa "mengisi" cache sel yang belum dicapai kapal dengan cuaca posisi lama). */
const CLIENT_MISMATCH_KM = 5; // titik acuan Dasbor (histeresis 1,5 km) + dua pembulatan 0,02° ≤ ± 5 km
const CACHE_PRIVATE = "private, max-age=60";

/** Posisi acuan cuaca: posisi kapal dari server; koordinat klien hanya di luar produksi tanpa akses server.
    "unknown" = belum pernah ada posisi tersimpan (pangkalan); "out" = posisi ada tetapi di luar kotak perairan
    Indonesia; "unverified" = server tidak dapat memastikan posisi kapal (galat/lebih dari 2 s, atau kunci tidak ada di
    produksi) — tidak pernah dijawab dengan cuaca pangkalan. */
/** mismatch = jawaban tidak boleh disimpan di CDN di bawah URL ini: posisinya ditentukan server, sedangkan URL membawa
    koordinat klien yang tidak cocok (atau tidak dipakai sama sekali, mis. posisi di luar kotak / belum ada posisi). */
type Resolved = { kind: "ok"; p: GeoPoint; mismatch: boolean } | { kind: "unknown"; mismatch: boolean } | { kind: "out"; mismatch: boolean } | { kind: "unverified" };
async function resolvePosition(q: URLSearchParams): Promise<Resolved> {
  const clientHas = (q.get("lat") ?? "") !== "" || (q.get("lon") ?? "") !== "";
  const client = clientHas ? parsePosition(q.get("lat"), q.get("lon")) : null;
  const fx = await latestShipFix();
  if (fx.state === "ok") {
    const p = parsePosition(fx.fix.latitude, fx.fix.longitude);
    if (!p) return { kind: "out", mismatch: clientHas };
    return { kind: "ok", p, mismatch: clientHas && (!client || kmBetween(client, p) > CLIENT_MISMATCH_KM) };
  }
  if (fx.state === "none") return { kind: "unknown", mismatch: clientHas };
  if (fx.state === "unconfigured" && process.env.VERCEL_ENV !== "production") {
    if (!clientHas) return { kind: "unknown", mismatch: false };
    return client ? { kind: "ok", p: client, mismatch: false } : { kind: "out", mismatch: false };
  }
  if (fx.state === "unconfigured" && !warnedNoKey) { warnedNoKey = true; console.warn("[weather] SUPABASE_SERVICE_ROLE_KEY belum diatur: posisi kapal tidak dapat dibaca server."); }
  return { kind: "unverified" };
}

/* Cache per instance fungsi (data BMKG publik, bukan data pengguna). */
const cache: WeatherCache = newWeatherCache();
const fetchJson = createFetchJson();

const desaIndex = desaIndexJson as unknown as DesaIndex;
const metarStations = metarStationsJson as unknown as MetarStations;

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const nowMs = Date.now();
  const startedAt = Date.now();
  const pos = await resolvePosition(q);
  const body: WeatherResponse =
    pos.kind === "out" ? weatherFail(nowMs, "out_of_range")
    : pos.kind === "unverified" ? weatherFail(nowMs, "position_unavailable")
    : await loadWeather({
      position: pos.kind === "ok" ? pos.p : null,
      desaIndex,
      metarStations,
      background: p => after(() => p.then(() => undefined, () => undefined)),
      startedAt,
      fetchJson,
      nowMs,
      cache,
      adm4Env: process.env.BMKG_ADM4 ?? null,
      marineAreaEnv: process.env.BMKG_MARITIME_AREA ?? null,
    });
  return NextResponse.json(body, {
    status: 200,
    headers: {
      "cache-control": !body.ok ? (body.reason === "out_of_range" ? (pos.kind !== "unverified" && pos.mismatch ? CACHE_PRIVATE : CACHE_OUT) : CACHE_FAIL)
        : pos.kind !== "unverified" && pos.mismatch ? CACHE_PRIVATE
        : body.vs_text === null && body.vs_m === null ? CACHE_OK_NO_VS : CACHE_OK,
    },
  });
}
