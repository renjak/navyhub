import { NextResponse } from "next/server";
import { loadWeather, newWeatherCache, type WeatherCache } from "../../bmkg";

/* ALNAV DMS 2.1.7 — GET /api/weather: cuaca terkini dari BMKG untuk kartu "Cuaca" di Dasbor.
   Publik dan hanya-baca: tanpa login, tanpa rahasia, tanpa data unit/pengguna. Server mengambil API publik BMKG
   (prakiraan cuaca per kelurahan; opsional prakiraan wilayah perairan BMKG Maritim), mengurai secara defensif
   (src/app/bmkg.ts) dan mengembalikan JSON ringkas. Gagal → HTTP 200 {ok:false, message:"Data BMKG tidak dapat
   dimuat"}; rincian galat tidak pernah dikirim ke klien. Lihat docs/ALNAV-DMS-WEATHER.md.
   Env (opsional, bukan rahasia): BMKG_ADM4 (kode kelurahan, boleh daftar dipisah koma), BMKG_MARITIME_AREA. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

const MAX_BYTES = 1_000_000;
/* CDN: segar 15 menit, boleh disajikan basi 30 menit sambil diperbarui. Gagal: hanya 1 menit agar cepat pulih. */
const CACHE_OK = "public, max-age=300, s-maxage=900, stale-while-revalidate=1800";
const CACHE_FAIL = "public, max-age=30, s-maxage=60, stale-while-revalidate=60";

/* Cache per instance fungsi (data BMKG publik, bukan data pengguna). */
const cache: WeatherCache = newWeatherCache();

async function fetchJson(url: string, timeoutMs: number): Promise<unknown | null> {
  try {
    const res = await fetch(url, {
      headers: { accept: "application/json", "user-agent": "Mozilla/5.0 (compatible; dms-weather/1.0)" },
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) { await res.body?.cancel().catch(() => undefined); return null; }
    const len = Number(res.headers.get("content-length") || 0);
    if (len > MAX_BYTES) { await res.body?.cancel().catch(() => undefined); return null; }
    const text = await res.text();
    if (text.length > MAX_BYTES) return null;
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export async function GET() {
  const body = await loadWeather({
    fetchJson,
    nowMs: Date.now(),
    cache,
    adm4Env: process.env.BMKG_ADM4 ?? null,
    marineAreaEnv: process.env.BMKG_MARITIME_AREA ?? null,
  });
  return NextResponse.json(body, {
    status: 200,
    headers: { "cache-control": body.ok ? CACHE_OK : CACHE_FAIL, "x-content-type-options": "nosniff" },
  });
}
