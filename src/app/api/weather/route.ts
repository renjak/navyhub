import { NextResponse } from "next/server";
import { createFetchJson, loadWeather, newWeatherCache, parsePosition, weatherFail, type DesaIndex, type GeoPoint, type WeatherCache, type WeatherResponse } from "../../bmkg";
import desaIndexJson from "../../data/bmkg-desa.json";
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
   Posisi tidak diketahui → pangkalan Tanjung Priok; posisi diketahui tetapi di luar jangkauan → {ok:false,
   reason:"out_of_range"}. Posisi kapal sudah publik di web demo (/api/demo-position), jadi tidak ada data baru
   yang terbuka. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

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

/** Posisi acuan cuaca: posisi kapal dari server; koordinat klien hanya di luar produksi tanpa akses server.
    "unknown" = tidak ada posisi (pangkalan); "out" = posisi ada tetapi di luar kotak perairan Indonesia;
    "unverified" = klien mengirim posisi tetapi server tidak dapat memastikan posisi kapal. */
async function resolvePosition(q: URLSearchParams): Promise<{ kind: "ok"; p: GeoPoint } | { kind: "unknown" } | { kind: "out" } | { kind: "unverified" }> {
  const clientHas = (q.get("lat") ?? "") !== "" || (q.get("lon") ?? "") !== "";
  const fx = await latestShipFix();
  if (fx.state === "ok") {
    const p = parsePosition(fx.fix.latitude, fx.fix.longitude);
    return p ? { kind: "ok", p } : { kind: "out" };
  }
  if (fx.state === "none") return { kind: "unknown" };
  if (fx.state === "unconfigured" && process.env.VERCEL_ENV !== "production") {
    if (!clientHas) return { kind: "unknown" };
    const p = parsePosition(q.get("lat"), q.get("lon"));
    return p ? { kind: "ok", p } : { kind: "out" };
  }
  if (fx.state === "unconfigured" && !warnedNoKey) { warnedNoKey = true; console.warn("[weather] SUPABASE_SERVICE_ROLE_KEY belum diatur: posisi kapal tidak dapat dibaca server."); }
  return clientHas ? { kind: "unverified" } : { kind: "unknown" };
}

/* Cache per instance fungsi (data BMKG publik, bukan data pengguna). */
const cache: WeatherCache = newWeatherCache();
const fetchJson = createFetchJson();

const desaIndex = desaIndexJson as unknown as DesaIndex;

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const nowMs = Date.now();
  const pos = await resolvePosition(q);
  const body: WeatherResponse =
    pos.kind === "out" ? weatherFail(nowMs, "out_of_range")
    : pos.kind === "unverified" ? weatherFail(nowMs, "position_unavailable")
    : await loadWeather({
      position: pos.kind === "ok" ? pos.p : null,
      desaIndex,
      fetchJson,
      nowMs,
      cache,
      adm4Env: process.env.BMKG_ADM4 ?? null,
      marineAreaEnv: process.env.BMKG_MARITIME_AREA ?? null,
    });
  return NextResponse.json(body, {
    status: 200,
    headers: {
      "cache-control": !body.ok ? (body.reason === "out_of_range" ? CACHE_OUT : CACHE_FAIL)
        : body.vs_text === null && body.vs_m === null ? CACHE_OK_NO_VS : CACHE_OK,
    },
  });
}
