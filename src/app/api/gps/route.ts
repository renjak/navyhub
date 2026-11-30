import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { buildSensorBatch, sensorRpcArgs, type SensorIssue, type SensorSource } from "../../nmea";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* Teks fix_quality untuk posisi perangkat Admin (proksi, bukan GPS kapal). Baris lama berbahasa Inggris
   ("Admin device location; not onboard GPS") tidak diubah; tampilannya dipetakan di displayId.legacyText. */
const ADMIN_FIX_QUALITY = "Lokasi perangkat Admin; bukan GPS kapal";

function sameSecret(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/* Sensor onboard (Versi 2.1.5) — hanya jalur perangkat keras onboard (token), setelah posisi GPS diterima.
   Body boleh memuat "sensors" {heading_true, depth_m, air_temp_c, humidity_pct, pressure_hpa, wind_speed_kn,
   wind_dir_deg, reading_at?} dan/atau "nmea" [≤ 20 kalimat: $--HDT, $--DPT/$--DBT, $--MDA, $--MWV]; diurai oleh
   src/app/nmea.ts lalu disimpan lewat public.ingest_vessel_sensor dengan token yang sama seperti ingest_vessel_gps.
   Kegagalan sensor TIDAK pernah menggagalkan penulisan GPS: status, kunci dan nilai respons GPS tetap sama, dan
   hanya bila sensor dikirim ada tambahan kunci opsional "sensors" pada respons sukses. Jalur posisi perangkat
   Admin tidak pernah menulis sensor. Lihat docs/ALNAV-DMS-SENSOR-INGEST.md. */
type SensorReport = {
  ok: boolean;
  stored: Array<{ source: SensorSource; reading_id: number | null }>;
  failed: Array<{ source: SensorSource | null; error: string }>;
  rejected: SensorIssue[];
  ignored: SensorIssue[];
};

async function ingestSensors(rpcClient: SupabaseClient, token: string, body: Record<string, unknown>): Promise<SensorReport | null> {
  try {
    const batch = buildSensorBatch(body);
    if (!batch.requested) return null;
    const report: SensorReport = { ok: false, stored: [], failed: [], rejected: batch.rejected, ignored: batch.ignored };
    type Outcome = { source: SensorSource; reading_id: number | null } | { source: SensorSource; error: string };
    const results = await Promise.all(batch.readings.map(async (reading): Promise<Outcome> => {
      try {
        const { data, error } = await rpcClient.rpc("ingest_vessel_sensor", { p_token: token, ...sensorRpcArgs(reading, batch.readingAt) });
        if (error) return { source: reading.source, error: error.message || "Data sensor gagal disimpan." };
        const id = data && typeof data === "object" && "reading_id" in data ? Number((data as { reading_id: unknown }).reading_id) : NaN;
        return { source: reading.source, reading_id: Number.isFinite(id) ? id : null };
      } catch {
        return { source: reading.source, error: "Data sensor gagal disimpan." };
      }
    }));
    for (const r of results) {
      if ("error" in r) report.failed.push({ source: r.source, error: r.error });
      else report.stored.push({ source: r.source, reading_id: r.reading_id });
    }
    report.ok = report.stored.length > 0 && report.failed.length === 0 && report.rejected.length === 0;
    return report;
  } catch {
    return { ok: false, stored: [], failed: [{ source: null, error: "Data sensor gagal diproses." }], rejected: [], ignored: [] };
  }
}

export async function POST(request: NextRequest) {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const ingestToken = process.env.VESSEL_GPS_INGEST_TOKEN;
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !ingestToken) {
    return NextResponse.json({ error: "Penerimaan data GPS belum dikonfigurasi di server." }, { status: 503 });
  }

  const authHeader = request.headers.get("authorization") || "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!bearer) return NextResponse.json({ error: "Otorisasi diperlukan." }, { status: 401 });

  let isHardware = sameSecret(bearer, ingestToken);
  let userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: isHardware ? {} : { Authorization: `Bearer ${bearer}` } }
  });

  let adminFix: { userId: string; unitId: string } | null = null;
  if (!isHardware) {
    const { data: authData, error: authError } = await userClient.auth.getUser(bearer);
    if (authError || !authData.user) return NextResponse.json({ error: "Sesi tidak valid." }, { status: 401 });
    const { data: profile, error: profileError } = await userClient
      .from("profiles")
      .select("role,is_active,unit_id")
      .eq("id", authData.user.id)
      .maybeSingle();
    if (profileError || !profile || profile.role !== "admin" || !profile.is_active) {
      return NextResponse.json({ error: "Hanya Admin ALNAV DMS yang aktif yang dapat mengirim posisi GPS manual/perangkat." }, { status: 403 });
    }
    if (!profile.unit_id) return NextResponse.json({ error: "Akun Admin belum ditautkan ke unit." }, { status: 403 });
    adminFix = { userId: authData.user.id, unitId: profile.unit_id };
  }

  let body: Record<string, unknown>;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Isi JSON tidak valid." }, { status: 400 }); }

  const latitude = Number(body.latitude);
  const longitude = Number(body.longitude);
  const speed = body.speed_knots == null ? null : Number(body.speed_knots);
  const course = body.course_degrees == null ? null : Number(body.course_degrees);
  const satellites = body.satellites == null ? null : Number(body.satellites);
  const positionAt = typeof body.position_at === "string" ? body.position_at : null;
  const source = isHardware ? "onboard_gps" : "admin_device_gps";

  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return NextResponse.json({ error: "Lintang/bujur di luar rentang." }, { status: 400 });
  }
  if (speed !== null && (!Number.isFinite(speed) || speed < 0)) return NextResponse.json({ error: "speed_knots tidak valid." }, { status: 400 });
  if (course !== null && (!Number.isFinite(course) || course < 0 || course > 360)) return NextResponse.json({ error: "course_degrees tidak valid." }, { status: 400 });
  if (satellites !== null && (!Number.isInteger(satellites) || satellites < 0)) return NextResponse.json({ error: "satellites tidak valid." }, { status: 400 });
  if (positionAt && Number.isNaN(Date.parse(positionAt))) return NextResponse.json({ error: "Stempel waktu position_at tidak valid." }, { status: 400 });

  // Admin device position: written with the Admin's own session, so database RLS (active Admin of the
  // same unit, reporter = caller) is the check. It does not depend on the onboard hardware token.
  if (adminFix) {
    const now = new Date().toISOString();
    const { data, error } = await userClient.from("vessel_gps_positions").upsert({
      unit_id: adminFix.unitId, position_at: positionAt || now, latitude, longitude, speed_knots: speed, course_degrees: course,
      satellites, fix_quality: ADMIN_FIX_QUALITY, source: "admin_device_gps", received_at: now, reporter_user_id: adminFix.userId
    }, { onConflict: "unit_id" }).select("id").maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: error.code === "42501" ? 403 : 400 });
    return NextResponse.json({ ok: true, result: { ok: true, position_id: data?.id ?? null, unit_id: adminFix.unitId }, received_at: now });
  }

  const rpcClient = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await rpcClient.rpc("ingest_vessel_gps", {
    p_token: ingestToken,
    p_latitude: latitude,
    p_longitude: longitude,
    p_speed_knots: speed,
    p_course_degrees: course,
    p_satellites: satellites,
    p_fix_quality: isHardware ? (typeof body.fix_quality === "string" ? body.fix_quality.slice(0, 80) : null) : ADMIN_FIX_QUALITY,
    p_position_at: positionAt,
    p_source: source
  });

  if (error) return NextResponse.json({ error: error.message }, { status: error.code === "42501" ? 403 : 400 });
  const receivedAt = new Date().toISOString();
  const sensors = await ingestSensors(rpcClient, ingestToken, body);
  if (!sensors) return NextResponse.json({ ok: true, result: data, received_at: receivedAt });
  return NextResponse.json({ ok: true, result: data, received_at: receivedAt, sensors });
}
