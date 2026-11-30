"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { friendlyError } from "./displayId";
import { EMPTY_SENSOR_VIEW, parseNmeaSentence, sensorView, type SensorRow, type SensorView } from "./nmea";
import { generateSimNmea, simSensorsFromNmea } from "./nmeaSim";
import { IS_WEB_DEMO } from "./demo/mode";

/* App-level navigation runtime. Lives in the authenticated shell, so Admin
   Master GPS and the demo simulation keep running when the user switches
   modules, until they are stopped explicitly.
   - Master GPS posts the Admin device position to /api/gps every 30 s as
     source "admin_device_gps" (a proxy position, not onboard hardware GPS).
   - Simulation is a synthetic track kept in memory only; it is never sent
     to /api/gps or written to the database. COG is never called heading.
   - Onboard sensors (2.1.5, read-only): latest gyro true heading (fresh ≤ 120 s),
     echo-sounder depth and weather (fresh ≤ 10 min) from vessel_sensor_readings,
     written only by the onboard hardware ingest. Missing/stale → null ("—").
     Before the table exists (migration not applied) this stays empty and quiet.
   - Simulated NMEA (2.1.5 delta D3, owner decision): while the simulation runs, every tick turns the
     sim state into real NMEA 0183 sentences ($HEHDT from the sim heading, $SDDPT/$SDDBT, $WIMDA,
     $WIMWV; src/app/nmeaSim.ts) and parses them with the same parseNmeaSentence the hardware ingest
     uses. The parsed values are exposed as `simSensors` — memory only, labelled "SIMULASI NMEA",
     never sent to /api/gps and never written to vessel_sensor_readings. `sensors` (real DB readings)
     stays separate and unchanged. 2.1.6 (owner): the raw sentences and the explanatory simulation notes
     are no longer shown (haluanView note for the simulation is ""); the "SIMULASI NMEA" labels stay.
   UI text is Bahasa Indonesia (owner decision P2). */

export type Fix = {
  position_at: string; latitude: number; longitude: number;
  speed_knots: number | null; course_degrees: number | null;
  source: string | null; accuracy_m: number | null;
  /** Simulation only: synthetic gyro heading (DEMO), source of the simulated $HEHDT. Never set for real data. */
  heading_demo?: number | null;
};
export type TrackState = "STOPPED" | "ACQUIRING" | "ACTIVE" | "ERROR" | "UNAVAILABLE";
type Ctx = {
  gps: Fix | null; gpsError: string; reload: () => void;
  canMaster: boolean; tracking: boolean; trackState: TrackState; lastSentAt: string | null; trackError: string;
  startMaster: () => void; stopMaster: () => void;
  sim: Fix | null; startSim: () => void; stopSim: () => void;
  /** Onboard sensors: only fresh values (gyro ≤ 120 s, depth/weather ≤ 10 min); null = "—". */
  sensors: SensorView;
  /** "unavailable" = table not present yet (migration not applied) or not offered (demo); shown as "—" without an error. */
  sensorsState: SensorsState;
  reloadSensors: () => void;
  /** Simulation only: values parsed from the simulated NMEA sentences (memory only, never real, never saved); null when sim is off. */
  simSensors: SensorView | null;
};
export type SensorsState = "loading" | "ok" | "unavailable" | "error";
const NavCtx = createContext<Ctx | null>(null);
export function useNav() {
  const c = useContext(NavCtx);
  if (!c) throw new Error("useNav must be used inside NavRuntimeProvider");
  return c;
}

const n = (v: any) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const toFix = (r: any): Fix => ({ position_at: r.position_at, latitude: Number(r.latitude), longitude: Number(r.longitude), speed_knots: n(r.speed_knots), course_degrees: n(r.course_degrees), source: r.source ?? null, accuracy_m: n(r.accuracy_m) });

const SENSOR_COLS = "reading_at,source,heading_true_deg,depth_m,air_temp_c,humidity_pct,pressure_hpa,wind_speed_kn,wind_dir_deg";
const SENSOR_POLL_MS = 30000, SENSOR_UNAVAILABLE_POLL_MS = 300000, SENSOR_TICK_MS = 15000;
/** Missing table/function (42P01, PGRST205/PGRST202) or HTTP 404: the sensor table is not there yet. */
const sensorTableMissing = (error: { code?: string } | null, status: number) =>
  status === 404 || (!!error && ["42P01", "PGRST205", "PGRST202"].includes(String(error.code || "")));

/** Live = onboard ≤ 15 min, Admin proxy ≤ 2 min (same thresholds everywhere). */
export function fixState(f: Fix | null): "live" | "proxy" | "stale" | "none" {
  if (!f) return "none";
  const age = (Date.now() - new Date(f.position_at).getTime()) / 60000;
  if (f.source === "onboard_gps" && age <= 15) return "live";
  if ((f.source === "admin_device_gps" || f.source === DEVICE_GPS_SOURCE) && age <= 2) return "proxy";
  return "stale";
}

/* ---------- GPS perangkat ini (2.1.8, pemilik: "GPS-nya pakai device saya ini, jadi GPS tetap asli; kalau saya sedang
   offline berarti pakai lokasi terakhir") — hanya web demo. Lokasi dibaca dari layanan lokasi perangkat (watchPosition,
   akurasi tinggi), TIDAK dikirim ke server mana pun; lokasi terakhir disimpan hanya di perangkat ini (localStorage)
   sehingga saat offline / GPS tidak merespons / halaman dimuat ulang tetap tampil lokasi terakhir. ---------- */
export const DEVICE_GPS_SOURCE = "device_gps";
const DEVICE_FIX_KEY = "alnav-dms-device-fix";
const DEVICE_MIN_MS = 5000, DEVICE_MIN_M = 10;
function readStoredDeviceFix(): Fix | null {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(DEVICE_FIX_KEY) : null;
    const f = raw ? JSON.parse(raw) : null;
    if (!f || !Number.isFinite(f.latitude) || !Number.isFinite(f.longitude) || Math.abs(f.latitude) > 90 || Math.abs(f.longitude) > 180 || !Number.isFinite(Date.parse(f.position_at))) return null;
    return { position_at: f.position_at, latitude: f.latitude, longitude: f.longitude, speed_knots: n(f.speed_knots), course_degrees: n(f.course_degrees), source: DEVICE_GPS_SOURCE, accuracy_m: n(f.accuracy_m) };
  } catch { return null; }
}
const metersBetween = (a: Fix, b: Fix) => {
  const r = Math.PI / 180, x = (b.longitude - a.longitude) * r * Math.cos(((a.latitude + b.latitude) / 2) * r), y = (b.latitude - a.latitude) * r;
  return Math.hypot(x, y) * 6371000;
};

export function NavRuntimeProvider({ supabase, unitId, isAdmin, autoSim = false, deviceGps = false, children }: { supabase: SupabaseClient; unitId: string; isAdmin: boolean; autoSim?: boolean;
  /** Web demo: posisi dari GPS perangkat ini (lokal, tidak dikirim), lokasi terakhir dipakai saat offline. */
  deviceGps?: boolean; children: React.ReactNode }) {
  const [dbGps, setGps] = useState<Fix | null>(null), [gpsError, setGpsError] = useState("");
  const [deviceFix, setDeviceFix] = useState<Fix | null>(null);
  const lastDevice = useRef<Fix | null>(null);
  useEffect(() => {
    if (!deviceGps) return;
    const stored = readStoredDeviceFix();
    if (stored) { lastDevice.current = stored; setDeviceFix(stored); }
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    const id = navigator.geolocation.watchPosition(pos => {
      const c = pos.coords;
      if (!Number.isFinite(c.latitude) || !Number.isFinite(c.longitude)) return;
      const fix: Fix = {
        position_at: new Date(pos.timestamp || Date.now()).toISOString(), latitude: c.latitude, longitude: c.longitude,
        speed_knots: c.speed == null || !Number.isFinite(c.speed) ? null : Math.max(0, c.speed * 1.943844),
        course_degrees: c.heading == null || !Number.isFinite(c.heading) ? null : ((c.heading % 360) + 360) % 360,
        source: DEVICE_GPS_SOURCE, accuracy_m: Number.isFinite(c.accuracy) ? c.accuracy : null,
      };
      const prev = lastDevice.current;
      if (prev && Date.parse(fix.position_at) - Date.parse(prev.position_at) < DEVICE_MIN_MS && metersBetween(prev, fix) < DEVICE_MIN_M) return;
      lastDevice.current = fix; setDeviceFix(fix);
      try { localStorage.setItem(DEVICE_FIX_KEY, JSON.stringify(fix)); } catch { /* penyimpanan tidak tersedia: tetap di memori */ }
    }, () => { /* izin ditolak / offline / belum ada fix: tetap lokasi terakhir */ }, { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [deviceGps]);
  /* Posisi yang dipakai semua tampilan: GPS perangkat ini (atau lokasi terakhirnya) bila ada, selain itu posisi tercatat. */
  const gps = deviceGps && deviceFix ? deviceFix : dbGps;
  const [tracking, setTracking] = useState(false), [trackState, setTrackState] = useState<TrackState>("STOPPED");
  const [lastSentAt, setLastSentAt] = useState<string | null>(null), [trackError, setTrackError] = useState("");
  const [sim, setSim] = useState<Fix | null>(null);
  const timer = useRef<number | null>(null), enabled = useRef(false), pending = useRef(false);
  const [sensorRows, setSensorRows] = useState<SensorRow[]>([]), [sensorsState, setSensorsState] = useState<SensorsState>("loading");
  const [sensorNow, setSensorNow] = useState(() => Date.now()), [sensors, setSensors] = useState<SensorView>(EMPTY_SENSOR_VIEW);
  const sensorBusy = useRef(false), sensorLastAt = useRef(0), sensorStateRef = useRef<SensorsState>("loading");

  const reload = useCallback(async () => {
    if (!unitId) return;
    const { data, error } = await supabase.from("vessel_gps_positions").select("position_at,latitude,longitude,speed_knots,course_degrees,source,accuracy_m").eq("unit_id", unitId).order("position_at", { ascending: false }).limit(1).maybeSingle();
    if (error) { setGpsError(friendlyError(error)); return; }
    setGpsError(""); setGps(data ? toFix(data) : null);
  }, [supabase, unitId]);
  useEffect(() => { void reload(); const t = window.setInterval(() => void reload(), 60000); return () => window.clearInterval(t); }, [reload]);

  /* onboard sensors — read-only; three small queries (latest gyro heading, latest depth, recent weather) */
  const loadSensors = useCallback(async () => {
    if (!unitId || sensorBusy.current) return;
    sensorBusy.current = true; sensorLastAt.current = Date.now();
    const done = (state: SensorsState, rows?: SensorRow[]) => {
      sensorStateRef.current = state; setSensorsState(state);
      if (rows) setSensorRows(rows);
      setSensorNow(Date.now());
    };
    try {
      const base = () => supabase.from("vessel_sensor_readings").select(SENSOR_COLS).eq("unit_id", unitId);
      const [g, d, w] = await Promise.all([
        base().eq("source", "gyro").not("heading_true_deg", "is", null).order("reading_at", { ascending: false }).limit(1),
        base().not("depth_m", "is", null).order("reading_at", { ascending: false }).limit(1),
        base().in("source", ["weather_station", "onboard_sensor"]).order("reading_at", { ascending: false }).limit(60)
      ]);
      const failed = [g, d, w].find(r => r.error);
      if (failed) { if (sensorTableMissing(failed.error, failed.status)) done("unavailable", []); else done("error"); return; }
      done("ok", [...(g.data || []), ...(d.data || []), ...(w.data || [])] as SensorRow[]);
    } catch { done("error"); }
    finally { sensorBusy.current = false; }
  }, [supabase, unitId]);
  useEffect(() => {
    void loadSensors();
    const poll = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const wait = sensorStateRef.current === "unavailable" ? SENSOR_UNAVAILABLE_POLL_MS : SENSOR_POLL_MS;
      if (Date.now() - sensorLastAt.current >= wait - 1000) void loadSensors();
    }, SENSOR_POLL_MS);
    const tick = window.setInterval(() => setSensorNow(Date.now()), SENSOR_TICK_MS);
    const onVisible = () => { if (document.visibilityState === "visible" && sensorStateRef.current !== "unavailable") void loadSensors(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearInterval(poll); window.clearInterval(tick); document.removeEventListener("visibilitychange", onVisible); };
  }, [loadSensors]);
  /* keep the same object while nothing visible changed, so consumers do not re-render on every freshness tick */
  useEffect(() => {
    const next = sensorView(sensorRows, sensorNow);
    setSensors(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [sensorRows, sensorNow]);

  const publish = useCallback(async (pos: GeolocationPosition) => {
    if (pending.current) return;
    pending.current = true; setTrackError("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error("Sesi Admin tidak tersedia. Silakan masuk kembali.");
      const position_at = new Date(pos.timestamp).toISOString();
      const speed = pos.coords.speed == null ? null : Math.max(0, pos.coords.speed * 1.943844);
      const course = pos.coords.heading == null || Number.isNaN(pos.coords.heading) ? null : ((pos.coords.heading % 360) + 360) % 360;
      const accuracy = pos.coords.accuracy ?? null;
      const res = await fetch("/api/gps", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + session.access_token },
        body: JSON.stringify({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, speed_knots: speed, course_degrees: course, accuracy_m: accuracy, position_at, fix_quality: "Lokasi perangkat Admin; bukan GPS kapal", source: "admin_device_gps" })
      });
      const body = await res.json().catch(() => ({ error: "Respons server tidak valid." }));
      if (!res.ok) throw new Error(body.error || "Lokasi perangkat gagal dikirim.");
      if (!enabled.current) return;
      setGps({ position_at, latitude: pos.coords.latitude, longitude: pos.coords.longitude, speed_knots: speed, course_degrees: course, source: "admin_device_gps", accuracy_m: accuracy });
      setLastSentAt(position_at); setTrackState("ACTIVE");
    } catch (e: any) {
      setTrackState("ERROR"); setTrackError(friendlyError(e, "Posisi perangkat gagal dikirim."));
    } finally { pending.current = false; }
  }, [supabase]);

  const requestFix = useCallback(() => {
    if (!enabled.current || pending.current) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) { setTrackState("UNAVAILABLE"); setTrackError("Perangkat ini tidak menyediakan layanan lokasi."); return; }
    setTrackState(s => (s === "ACTIVE" ? s : "ACQUIRING"));
    navigator.geolocation.getCurrentPosition(p => void publish(p), err => {
      setTrackState("ERROR");
      setTrackError(err.code === 1 ? "Izin lokasi ditolak. Izinkan ALNAV DMS mengakses lokasi di pengaturan browser." : err.code === 2 ? "Lokasi perangkat belum tersedia. Periksa GPS dan layanan lokasi." : "GPS perangkat belum merespons. Akan dicoba lagi.");
    }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
  }, [publish]);

  const startMaster = useCallback(() => {
    if (!isAdmin || enabled.current) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) { setTrackState("UNAVAILABLE"); setTrackError("Perangkat ini tidak menyediakan layanan lokasi."); return; }
    enabled.current = true; setTracking(true); setTrackState("ACQUIRING"); setTrackError("");
    requestFix();
    timer.current = window.setInterval(requestFix, 30000);
  }, [isAdmin, requestFix]);
  const stopMaster = useCallback(() => {
    enabled.current = false;
    if (timer.current !== null) { window.clearInterval(timer.current); timer.current = null; }
    setTracking(false); setTrackState("STOPPED");
  }, []);
  useEffect(() => () => { enabled.current = false; if (timer.current !== null) window.clearInterval(timer.current); }, []);

  /* simulation — memory only */
  const startSim = useCallback(() => {
    setSim(prev => prev || {
      position_at: new Date().toISOString(),
      latitude: gps?.latitude ?? -6.042, longitude: gps?.longitude ?? 106.887,
      speed_knots: 12, course_degrees: gps?.course_degrees != null ? Math.round(gps.course_degrees) : 55,
      source: "SIMULATION", accuracy_m: null,
      heading_demo: gps?.course_degrees != null ? Math.round(gps.course_degrees) : 55
    });
  }, [gps]);
  const stopSim = useCallback(() => setSim(null), []);
  /* web demo: start the (memory-only) simulation by itself, from the last known position */
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoSim || autoStarted.current) return;
    if (gps) { autoStarted.current = true; startSim(); return; }
    const t = window.setTimeout(() => { if (!autoStarted.current) { autoStarted.current = true; startSim(); } }, 4000);
    return () => window.clearTimeout(t);
  }, [autoSim, gps, startSim]);
  /* simulated NMEA: regenerated on every sim tick (sim changes every 2 s); memory only */
  const simOut = useMemo(() => simulatedSensors(sim), [sim]);
  const simOn = sim !== null;
  useEffect(() => {
    if (!simOn) return;
    const t = window.setInterval(() => setSim(p => {
      if (!p) return p;
      const now = Date.now();
      const cog = ((Number(p.course_degrees) + Math.sin(now / 11000) * 2.2) % 360 + 360) % 360;
      const sog = 12 + Math.sin(now / 9000) * 1.5;
      const dNm = sog * (2 / 3600), r = (cog * Math.PI) / 180;
      const drift = Math.sin(now / 13000) * 5 + Math.sin(now / 4100) * 1.2; // synthetic set/leeway, degrees
      return {
        ...p, position_at: new Date(now).toISOString(), speed_knots: Math.round(sog * 10) / 10, course_degrees: cog,
        heading_demo: ((cog + drift) % 360 + 360) % 360,
        latitude: p.latitude + (dNm / 60) * Math.cos(r),
        longitude: p.longitude + (dNm / (60 * Math.max(0.2, Math.cos((p.latitude * Math.PI) / 180)))) * Math.sin(r)
      };
    }), 2000);
    return () => window.clearInterval(t);
  }, [simOn]);

  const value = useMemo<Ctx>(() => ({ gps, gpsError, reload: () => void reload(), canMaster: isAdmin, tracking, trackState, lastSentAt, trackError, startMaster, stopMaster, sim, startSim, stopSim, sensors, sensorsState, reloadSensors: () => void loadSensors(), simSensors: simOut?.view ?? null }),
    [gps, gpsError, reload, isAdmin, tracking, trackState, lastSentAt, trackError, startMaster, stopMaster, sim, startSim, stopSim, sensors, sensorsState, loadSensors, simOut]);
  return <NavCtx.Provider value={value}>{children}</NavCtx.Provider>;
}

/** Simulated NMEA for one simulation state: generate the sentences (nmeaSim.ts) and parse them with the real
    ingest parser. Pure and deterministic for a given Fix; null when sim is off. Memory only. */
export function simulatedSensors(sim: Fix | null): { view: SensorView; nmea: string[] } | null {
  if (!sim) return null;
  const nowMs = Date.parse(sim.position_at);
  if (!Number.isFinite(nowMs) || !Number.isFinite(sim.latitude) || !Number.isFinite(sim.longitude)) return null;
  const nmea = generateSimNmea({ nowMs, lat: sim.latitude, lon: sim.longitude, cogDeg: sim.course_degrees, sogKn: sim.speed_knots, headingDeg: sim.heading_demo ?? null });
  return { view: simSensorsFromNmea(nmea, nowMs, s => parseNmeaSentence(s, "simulasi")), nmea };
}

const deg3 = (v: number) => String(((Math.round(v) % 360) + 360) % 360).padStart(3, "0") + "°";
export const timeWibSec = (iso: string) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(new Date(iso)) + " WIB";

export type HaluanView = { kind: "demo" | "gyro" | "none"; label: string; value: string; note: string; at: string | null;
  /** Numeric heading (degrees true) for a compass dial; null = no heading ("—", no needle). Never COG. */
  deg: number | null };
/** Haluan for every telemetry surface: simulation → simulated NMEA $HEHDT (parsed, labelled "SIMULASI NMEA";
    note "" since 2.1.6 — surfaces render no note when it is empty); a fresh gyro reading (≤ 120 s) → "Gyro";
    otherwise "—". Never derived from COG.
    `simSensors` = the context's parsed simulated values; when omitted it is computed from `sim`. */
export function haluanView(sim: Fix | null, sensors: SensorView, simSensors?: SensorView | null): HaluanView {
  if (sim) {
    const h = (simSensors === undefined ? simulatedSensors(sim)?.view : simSensors)?.heading ?? null;
    return { kind: "demo", label: "Haluan · Gyro (SIMULASI NMEA)", value: h ? deg3(h.value) : "—", note: "", at: h ? h.at : null, deg: h ? h.value : null };
  }
  if (sensors.heading) return { kind: "gyro", label: "Haluan · Gyro", value: deg3(sensors.heading.value), note: "Gyro kapal · " + timeWibSec(sensors.heading.at), at: sensors.heading.at, deg: sensors.heading.value };
  return { kind: "none", label: "Haluan", value: "—", note: "Memerlukan gyro/AHRS; COG bukan haluan.", at: null, deg: null };
}
export function useHaluan(): HaluanView {
  const { sim, sensors, simSensors } = useNav();
  return useMemo(() => haluanView(sim, sensors, simSensors), [sim, sensors, simSensors]);
}

/** Header indicator shown on every module while something is running. */
export function NavRunningChips({ hideSim = false }: { hideSim?: boolean } = {}) {
  const { tracking, trackState, stopMaster, sim, stopSim } = useNav();
  const showSim = !!sim && !IS_WEB_DEMO && !hideSim;
  if (!tracking && !showSim) return null;
  return <div className="dg-running" role="status">
    {tracking && <span className={"dg-run-chip" + (trackState === "ERROR" || trackState === "UNAVAILABLE" ? " is-err" : "")}><i />Master GPS {trackState === "ACTIVE" ? "aktif" : trackState === "ACQUIRING" ? "mencari posisi" : "gangguan"}<button type="button" onClick={stopMaster} aria-label="Hentikan Master GPS">Hentikan</button></span>}
    {/* 2.1.8 (pemilik): tanpa chip simulasi di web demo dan di Dasbor utama (hideSim); di modul lain aplikasi kapal chip
        tetap tampil selama simulasi berjalan, sekaligus tombol hentinya. */}
    {showSim && <span className="dg-run-chip is-demo"><i />Simulasi berjalan<button type="button" onClick={stopSim} aria-label="Hentikan simulasi">Hentikan</button></span>}
  </div>;
}

/** Master GPS (Admin only) + simulation controls — compact footer rows of the Dashboard "Info Navigasi" card (2.1.7):
    label + one button each. 2.1.8 (owner): no explanatory notes and no simulation/source markers on the Dashboard. */
export function NavControls() {
  const { canMaster, tracking, trackError, startMaster, stopMaster, sim, startSim, stopSim } = useNav();
  return <div className="dg-navctl is-compact">
    {canMaster && <div className="dg-navctl-row">
      <div><b>Master GPS</b></div>
      <button type="button" className={"dg-btn" + (tracking ? " dg-btn-stop" : "")} onClick={tracking ? stopMaster : startMaster} aria-label={tracking ? "Hentikan Master GPS" : "Aktifkan Master GPS"}>{tracking ? "Hentikan" : "Aktifkan"}</button>
    </div>}
    <div className="dg-navctl-row">
      <div><b id="dg-sim-switch-l">Simulasi navigasi</b></div>
      {/* 2.1.8 (pemilik): tombol on/off simulasi (juga di web demo). */}
      <button type="button" role="switch" aria-checked={!!sim} aria-labelledby="dg-sim-switch-l" className={"dg-switch" + (sim ? " is-on" : "")} onClick={sim ? stopSim : startSim}>
        <span className="dg-switch-track" aria-hidden="true"><i /></span><b>{sim ? "ON" : "OFF"}</b>
      </button>
    </div>
    {trackError && tracking && <p className="dg-note dg-err">{trackError}</p>}
  </div>;
}
