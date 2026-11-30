import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

/* Public, read-only position for the no-login KABUZEN web demo (owner decision, Nov 2026):
   returns ONLY the latest vessel fix (time, lat/lon, SOG, COG, source, accuracy) — no unit,
   user, personnel or any other data. The service key stays on the server. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FIELDS = "position_at,latitude,longitude,speed_knots,course_degrees,source,accuracy_m";

export async function GET() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: "Position is not available." }, { status: 503 });
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const unitId = process.env.DEMO_POSITION_UNIT_ID;
  let q = db.from("vessel_gps_positions").select(FIELDS).in("source", ["admin_device_gps", "onboard_gps"]).order("position_at", { ascending: false }).limit(1);
  if (unitId) q = q.eq("unit_id", unitId);
  const { data, error } = await q.maybeSingle();
  if (error || !data) return NextResponse.json({ error: "Position is not available." }, { status: 404, headers: { "cache-control": "no-store" } });
  const lat = Number(data.latitude), lon = Number(data.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return NextResponse.json({ error: "Position is not available." }, { status: 404 });
  return NextResponse.json({
    position_at: data.position_at, latitude: lat, longitude: lon,
    speed_knots: data.speed_knots == null ? null : Number(data.speed_knots),
    course_degrees: data.course_degrees == null ? null : Number(data.course_degrees),
    source: data.source, accuracy_m: data.accuracy_m == null ? null : Number(data.accuracy_m),
  }, { headers: { "cache-control": "public, max-age=30, s-maxage=30" } });
}
