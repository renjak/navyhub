import { NextResponse } from "next/server";
import { latestShipFix } from "../../shipFix.server";

/* Public, read-only position for the no-login KABUZEN web demo (owner decision, Nov 2026):
   returns ONLY the latest vessel fix (time, lat/lon, SOG, COG, source, accuracy) — no unit,
   user, personnel or any other data. The service key stays on the server (src/app/shipFix.server.ts). */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const r = await latestShipFix();
  if (r.state === "unconfigured") return NextResponse.json({ error: "Position is not available." }, { status: 503 });
  /* Basis data gagal (termasuk posisi baik terakhir dari cache instance): 404 no-store seperti sebelumnya — web demo
     lalu memakai posisi cadangannya sendiri. */
  if (r.state !== "ok" || r.stale) return NextResponse.json({ error: "Position is not available." }, { status: 404, headers: { "cache-control": "no-store" } });
  const f = r.fix;
  return NextResponse.json({
    position_at: f.position_at, latitude: f.latitude, longitude: f.longitude,
    speed_knots: f.speed_knots, course_degrees: f.course_degrees, source: f.source, accuracy_m: f.accuracy_m,
  }, { headers: { "cache-control": "public, max-age=30, s-maxage=30" } });
}
