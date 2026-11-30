import { createClient } from "@supabase/supabase-js";

/* ALNAV DMS 2.1.8 — posisi kapal terakhir yang tersimpan (GPS Admin / GPS kapal), dibaca di SERVER saja.
   Dipakai /api/demo-position (web demo) dan /api/weather (cuaca BMKG mengikuti posisi kapal, sehingga server tidak
   memercayai koordinat dari klien). Kunci service hanya dibaca dari env server dan tidak pernah dikirim ke klien;
   hasil hanya berisi waktu, posisi, SOG, COG, sumber dan akurasi — tanpa unit, pengguna atau data lain.
   JANGAN impor modul ini dari komponen klien. */

export type ShipFix = {
  position_at: string; latitude: number; longitude: number;
  speed_knots: number | null; course_degrees: number | null; source: string | null; accuracy_m: number | null;
};
/** "unconfigured" = kunci/URL server tidak ada (Preview, lokal); "none" = belum ada posisi tersimpan;
    "error" = basis data tidak terjangkau (atau > 2 s) dan tidak ada posisi baik terakhir yang masih dapat dipakai;
    ok.stale = basis data sedang gagal dan ini posisi baik terakhir di instance ini (≤ 6 jam). */
export type ShipFixLookup = { state: "ok"; fix: ShipFix; stale: boolean } | { state: "none" } | { state: "unconfigured" } | { state: "error" };

const FIELDS = "position_at,latitude,longitude,speed_knots,course_degrees,source,accuracy_m";
/** Sumber posisi sah (bukan simulasi — simulasi tidak pernah disimpan). */
const SOURCES = ["admin_device_gps", "onboard_gps"];
/** Hasil dibaca ulang paling cepat tiap 30 s (irama kirim Master GPS Admin). */
export const SHIP_FIX_FRESH_MS = 30_000;
/** Bila basis data sedang gagal, posisi baik terakhir di instance ini masih dipakai sampai 6 jam. */
export const SHIP_FIX_LAST_GOOD_MS = 6 * 3600_000;
/** Kueri posisi dibatasi 2 s: kueri yang macet tidak boleh menahan /api/weather dan /api/demo-position. */
export const SHIP_FIX_TIMEOUT_MS = 2000;

const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

let last: { at: number; fix: ShipFix | null } | null = null;
let inflight: Promise<ShipFixLookup> | null = null;

export function shipFixConfigured(): boolean {
  return !!(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL) && !!process.env.SUPABASE_SERVICE_ROLE_KEY;
}

async function query(): Promise<ShipFix | null> {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const db = createClient(url!, key!, { auth: { persistSession: false, autoRefreshToken: false } });
  const unitId = process.env.DEMO_POSITION_UNIT_ID;
  let q = db.from("vessel_gps_positions").select(FIELDS).in("source", SOURCES).order("position_at", { ascending: false }).limit(1);
  if (unitId) q = q.eq("unit_id", unitId);
  const { data, error } = await q.abortSignal(AbortSignal.timeout(SHIP_FIX_TIMEOUT_MS)).maybeSingle();
  if (error) throw new Error("ship fix query failed");
  if (!data) return null;
  const lat = Number(data.latitude), lon = Number(data.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return {
    position_at: String(data.position_at), latitude: lat, longitude: lon,
    speed_knots: num(data.speed_knots), course_degrees: num(data.course_degrees),
    source: typeof data.source === "string" ? data.source : null, accuracy_m: num(data.accuracy_m),
  };
}

/** Posisi kapal terakhir (cache 30 s per instance; satu kueri bersama untuk permintaan serentak). Tidak pernah melempar. */
export function latestShipFix(nowMs = Date.now()): Promise<ShipFixLookup> {
  if (!shipFixConfigured()) return Promise.resolve({ state: "unconfigured" });
  if (last && nowMs - last.at >= 0 && nowMs - last.at < SHIP_FIX_FRESH_MS)
    return Promise.resolve(last.fix ? { state: "ok", fix: last.fix, stale: false } : { state: "none" });
  if (inflight) return inflight;
  const p: Promise<ShipFixLookup> = (async (): Promise<ShipFixLookup> => {
    try {
      const fix = await query();
      last = { at: nowMs, fix };
      return fix ? { state: "ok", fix, stale: false } : { state: "none" };
    } catch {
      if (last?.fix && nowMs - last.at >= 0 && nowMs - last.at < SHIP_FIX_LAST_GOOD_MS) return { state: "ok", fix: last.fix, stale: true };
      return { state: "error" };
    }
  })().finally(() => { if (inflight === p) inflight = null; });
  inflight = p;
  return p;
}
