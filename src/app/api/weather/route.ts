import { NextResponse } from "next/server";
import { createFetchJson, loadWeather, newWeatherCache, parsePosition, type DesaIndex, type WeatherCache } from "../../bmkg";
import desaIndexJson from "../../data/bmkg-desa.json";

/* ALNAV DMS 2.1.7 — GET /api/weather: cuaca terkini dari BMKG untuk kartu "Cuaca" di Dasbor.
   Publik dan hanya-baca: tanpa login, tanpa rahasia, tanpa data unit/pengguna. Server mengambil API publik BMKG
   (prakiraan cuaca per kelurahan; opsional prakiraan wilayah perairan BMKG Maritim), mengurai secara defensif
   (src/app/bmkg.ts) dan mengembalikan JSON ringkas. Gagal → HTTP 200 {ok:false, message:"Data BMKG tidak dapat
   dimuat"}; rincian galat tidak pernah dikirim ke klien. Lihat docs/ALNAV-DMS-WEATHER.md.
   Env (opsional, bukan rahasia): BMKG_ADM4 (kode kelurahan, boleh daftar dipisah koma), BMKG_MARITIME_AREA.
   2.1.8: jarak pandang tidak kosong — entri BMKG terdekat, entri BMKG lain ≤ 3 jam, lalu METAR WIHH/WIII (stasiun
   meteorologi BMKG; lewat API data publik aviationweather.gov, tanpa kunci); asal dicatat di `vs_source`.
   2.1.8 (pemilik: "Data BMKG-nya sesuai lokasi GPS Admin"): `?lat=&lon=` = posisi kapal (GPS Admin tersimpan),
   dibulatkan ke 0,02°; prakiraan dari desa/kelurahan BMKG terdekat (src/app/data/bmkg-desa.json) dan METAR dari
   bandara terdekat. Tanpa/tidak sah → pangkalan Tanjung Priok seperti sebelumnya. Posisi kapal sudah publik di web
   demo (/api/demo-position), jadi tidak ada data baru yang terbuka. */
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

/* Cache per instance fungsi (data BMKG publik, bukan data pengguna). */
const cache: WeatherCache = newWeatherCache();
const fetchJson = createFetchJson();

const desaIndex = desaIndexJson as unknown as DesaIndex;

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const position = parsePosition(q.get("lat"), q.get("lon"));
  const body = await loadWeather({
    position,
    desaIndex,
    fetchJson,
    nowMs: Date.now(),
    cache,
    adm4Env: process.env.BMKG_ADM4 ?? null,
    marineAreaEnv: process.env.BMKG_MARITIME_AREA ?? null,
  });
  return NextResponse.json(body, {
    status: 200,
    headers: { "cache-control": !body.ok ? CACHE_FAIL : body.vs_text === null && body.vs_m === null ? CACHE_OK_NO_VS : CACHE_OK },
  });
}
