"use client";
import { IS_WEB_DEMO } from "./demo/mode";
import { haluanView, simulatedSensors } from "./NavRuntime";
import { EMPTY_SENSOR_VIEW, type SensorView } from "./nmea";
import { statusLabel, conditionLabel, legacyText, nfId, todayWib, friendlyError, latLonDm, PRIORITIES } from "./displayId";
import { reportMaintenanceFault, updateMaintenanceStatus, raisedCondition, conditionNotice, type PriorityId } from "./MaintenanceEditors";

/* ALNAV DMS — Modul 3D KRI ALAMANG-644.
   The ship model is the interface: nine views over the same hull, all fed by existing tables.
   Rules kept from CLAUDE.md: no fabricated values (missing data shows —), live vs proxy vs demo are
   always labelled, the hull is turned by COG only (never called heading), demo data is never saved.
   All on-screen text is Bahasa Indonesia (owner decision P2); names come from vessel3d/data.ts.
   Exceptions kept in English by owner decision: "Welcome KABUZEN" (web demo) and "Welcome aboard". */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createEngine, type Engine, type EngineMarker } from "./vessel3d/engine";
import {
  MODES, DECKN, ROOMS, ROOM, TYPEC, TYPEN, PARTS, PART, SYS, POSTS, TANKS, DRILLC, DRILLN,
  DEMO_TRACK, DEMO_LOGS, gpsTrack, trackAt, assetCode,
  type Mode, type Deck, type SysId, type TrackPoint, type Rgb
} from "./vessel3d/data";
import "./vessel3d/vessel3d.css";

type NavFix = { position_at: string; latitude: number; longitude: number; speed_knots: number | null; course_degrees: number | null; source: string | null; accuracy_m: number | null; heading_demo?: number | null };
type Props = {
  supabase: any; unitId: string; userId: string; role: string; canAccessClassV: boolean;
  /** Views offered in this placement (default: all). */
  modes?: Mode[];
  initialMode?: Mode;
  /** App-level navigation runtime (GPS + demo simulation). When given, it replaces the module's own GPS read and demo toggle. */
  /** sensors (2.1.5, opsional): pembacaan gyro/kedalaman/cuaca dari NavRuntime; tanpa itu Haluan "—" kecuali simulasi.
      simSensors (DELTA D3, opsional): nilai hasil uraian NMEA simulasi dari NavRuntime; bila tidak diberikan saat
      simulasi berjalan, dihitung dari sim dengan fungsi yang sama. Hanya tampilan; tidak pernah disimpan. */
  nav?: { gps: NavFix | null; sim: NavFix | null; sensors?: SensorView; simSensors?: SensorView | null };
  /** Extra controls rendered in the telemetry panel (e.g. Master GPS / simulation buttons). */
  telemetrySlot?: React.ReactNode;
  /** Geladak view: lets the host use the selected room (e.g. as an asset location). */
  onRoomPick?: (roomName: string) => void;
  roomPickLabel?: string;
  /** A view outside `modes` was requested (e.g. a system on the status view); the host opens the right module. */
  onExternalMode?: (mode: Mode, partId?: string) => void;
  /** Start with the info panel folded so the ship gets the space. */
  panelCollapsed?: boolean;
  /** Part preselected in the faults view. */
  initialPart?: string;
  /** Called after this component writes to the database. */
  onDataChange?: () => void;
  /** Versi 2.1.7 (Dasbor saja): model 3D murni — tanpa bilah tampilan (mode/pusatkan/layar penuh), tanpa panel info,
      tanpa spanduk, tanpa titik status dan tanpa sorotan kerusakan; data kondisi kapal tidak dimuat. Seret untuk
      memutar tetap berfungsi. Penempatan lain (Kondisi Teknis, Logbook, Stok) tidak berubah.
      Versi 2.1.8 (pemilik: "Kembalikan simulasi 3D berjalan"): bila `motion` diberikan, model berlayar seperti tampilan
      telemetri 2.1.6 — kapal menghadap haluan, laut mengalir dan buih mengikuti kecepatan, cincin arah dan penanda
      "U (utara)" tampil — tetap tanpa panel/bilah. Tanpa `motion` model diam (tampilan samping). */
  bare?: boolean;
  /** Hanya dengan `bare`: gerak kapal untuk model 3D Dasbor. `heading` WAJIB dari $HEHDT simulasi atau gyro/AHRS
      (≤ 120 s) — tidak pernah dari COG; pemanggil memberi null bila tidak ada haluan, sehingga model tidak berlayar. */
  motion?: { cog: number; sog: number; heading: number } | null;
  className?: string;
  /** Deprecated and ignored: the UI is always Bahasa Indonesia. Kept so existing callers still type-check. */
  lang?: "en" | "id";
};
type Gps = { position_at: string; latitude: number; longitude: number; speed_knots: number | null; course_degrees: number | null; source: string; accuracy_m: number | null };
type Supply = { id: string; item_name: string; category: string; capacity: number | null; stock: number | null; unit: string | null; updated_at: string | null };
type FaultStatus = "reported" | "in_progress" | "completed" | "deferred";
type Fault = { id: string; part: string | null; text: string; status: FaultStatus; report_date: string; created_at: string; completed_at: string | null };
type SysState = [Tone, string, number]; // tone, status text, open fault count (drives the marker suffix and pulse; never parse the text)
type Watch = { duty_role: string | null; watch_type: string | null; new_watch_name: string | null; new_watch_rank: string | null };
type Tone = "live" | "demo" | "info" | "warn" | "bad" | "none";
type LogPoint = { t: number; title: string };
type Drill = "api" | "bocor" | "asap";

const WIB = "Asia/Jakarta";
const localDate = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: WIB, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const fmtT = (iso: string | number) => { const d = new Date(iso); return isNaN(d.getTime()) ? "—" : d.toLocaleString("id-ID", { timeZone: WIB, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) + " WIB"; };
const fmtHM = (ms: number) => new Date(ms).toLocaleTimeString("id-ID", { timeZone: WIB, hour: "2-digit", minute: "2-digit", hour12: false });
const nf = (n: number) => nfId(Math.round(n));
const cap = (s: string) => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
const num = (v: unknown): number | null => { if (v === null || v === undefined || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const rgb = (c: Rgb) => "rgb(" + c.map(v => Math.round(v * 255)).join(",") + ")";
const deg3 = (v: number) => String(Math.round(((v % 360) + 360) % 360)).padStart(3, "0") + "°";
const COL: Record<Tone, string> = { live: "var(--v3d-ok)", demo: "var(--v3d-demo)", info: "var(--v3d-info)", warn: "var(--v3d-warn)", bad: "var(--v3d-bad)", none: "var(--v3d-none)" };
/** Titik kondisi pada kapal (Status & Kerusakan, keputusan pemilik 2.1.7): HANYA dua warna. Hijau = siap dan aman,
    merah = ada masalah. Data gagal/belum dimuat → titik disembunyikan (tidak pernah hijau tanpa data, tanpa warna ketiga). */
type Dot = "ok" | "bad";
const DOT: Record<Dot, string> = { ok: "var(--v3d-ok)", bad: "var(--v3d-bad)" };
const SRC: Record<string, string> = { onboard_gps: "GPS kapal", admin_device_gps: "Posisi perangkat Admin (proksi)", demo_fallback: "Posisi demo (cadangan), bukan GPS kapal" };
/** Jenis posisi (ambang sama dengan NavRuntime.fixState): hanya GPS kapal ≤15 menit yang "Terkini"; proksi Admin ≤2 menit;
    posisi demo cadangan selalu berlabel demo, tidak pernah "Terkini". */
type GpsKind = "live" | "proxy" | "demo" | "stale" | "none";
const GPS_SHORT: Record<GpsKind, string> = { live: "Terkini", proxy: "proksi Admin", demo: "posisi demo", stale: "data lama", none: "—" };
const OPEN: FaultStatus[] = ["reported", "in_progress", "deferred"];
const TAG = /^\[(3D-[A-Z0-9]+)\]\s*/i;
const CODE2PART: Record<string, string> = Object.fromEntries(PARTS.map(p => [assetCode(p).toUpperCase(), p.id]));
const DRILL_NEXT: Record<string, Drill | null> = { none: "api", api: "bocor", bocor: "asap", asap: null };
const REPLAY_SECONDS = 40;

const ICON: Record<Mode, React.ReactNode> = {
  status: <><rect x="3" y="3" width="7" height="9" rx="2" /><rect x="14" y="3" width="7" height="5" rx="2" /><rect x="14" y="12" width="7" height="9" rx="2" /><rect x="3" y="16" width="7" height="5" rx="2" /></>,
  telemetri: <><circle cx="12" cy="12" r="9" /><path d="M15.5 8.5l-2 5-5 2 2-5z" /></>,
  kerusakan: <><path d="M14.5 6.5a4 4 0 005 5L13 18a2.1 2.1 0 01-3-3z" /><path d="M9 15l-5 5" /></>,
  tangki: <path d="M12 3s6 6.5 6 11a6 6 0 01-12 0c0-4.5 6-11 6-11z" />,
  geladak: <><path d="M12 3l9 5-9 5-9-5z" /><path d="M3 13l9 5 9-5" /></>,
  jaga: <><circle cx="12" cy="8" r="3.5" /><path d="M5 20a7 7 0 0114 0" /></>,
  "putar-ulang": <><path d="M4 12a8 8 0 108-8" /><path d="M4 4v4h4M12 8v4l3 2" /></>,
  latihan: <path d="M12 3c3 4 6 6 6 10a6 6 0 01-12 0c0-2 1-4 3-5 0 2 1 3 2 3 0-3 0-5 1-8z" />,
  sambut: <><circle cx="12" cy="5" r="2" /><path d="M12 7v14M8 11h8M5 15c1 3 3.5 5 7 5s6-2 7-5" /></>
};
const Svg = ({ children, size = 18 }: { children: React.ReactNode; size?: number }) =>
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;

/** Legenda titik dua warna (Status & Kerusakan). */
function Legend2() {
  return <div className="v3d-legend">
    <span><i className="v3d-dot" style={{ background: DOT.ok }} />Hijau: siap dan aman</span>
    <span><i className="v3d-dot" style={{ background: DOT.bad }} />Merah: ada masalah</span>
  </div>;
}

function Gauge({ p, col }: { p: number | null; col: string }) {
  const q = Math.max(0, Math.min(1, p ?? 0)), a = Math.PI * (1 - q), x = 60 + 48 * Math.cos(a), y = 62 - 48 * Math.sin(a);
  return <svg viewBox="0 0 120 70" width="100%" height="76" aria-hidden="true">
    <path d="M12 62A48 48 0 0 1 108 62" fill="none" stroke="rgba(255,255,255,.12)" strokeWidth={10} strokeLinecap="round" />
    {p !== null && q > 0 && <path d={`M12 62A48 48 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}`} fill="none" stroke={col} strokeWidth={10} strokeLinecap="round" />}
  </svg>;
}

export default function VesselModel3D({ supabase, unitId, userId, role, canAccessClassV, modes, initialMode, nav: navRt, telemetrySlot, onRoomPick, roomPickLabel, onExternalMode, initialPart, panelCollapsed, onDataChange, bare, motion, className }: Props) {
  const isAdmin = role === "admin", canManage = role === "admin" || role === "commander";
  const canOperate = ["admin", "commander", "officer", "operator"].includes(role);

  const rootRef = useRef<HTMLDivElement>(null), canvasRef = useRef<HTMLCanvasElement>(null), marksRef = useRef<HTMLDivElement>(null);
  const modesRef = useRef<HTMLDivElement>(null), panelRef = useRef<HTMLDivElement>(null), engineRef = useRef<Engine | null>(null);
  const [glFail, setGlFail] = useState<"" | "nogl" | "lost">("");
  const [narrow, setNarrow] = useState(false);
  useEffect(() => { const el = rootRef.current; if (!el) return; const ro = new ResizeObserver(() => setNarrow(el.clientWidth < 600)); ro.observe(el); return () => ro.disconnect(); }, []);

  const [mode, setModeState] = useState<Mode>(initialMode ?? (modes && modes.length ? modes[0] : "sambut"));
  const [panelMin, setPanelMin] = useState(!!panelCollapsed);
  const [notice, setNotice] = useState<{ text: string; err?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  /* data from Supabase */
  const [gpsDb, setGps] = useState<Gps | null>(null);
  const gps: Gps | null = navRt ? (navRt.gps ? { ...navRt.gps, source: navRt.gps.source || "" } : null) : gpsDb;
  const [supply, setSupply] = useState<Supply[]>([]);
  const [faults, setFaults] = useState<Fault[]>([]);
  const [unlinkedOpen, setUnlinkedOpen] = useState(0);
  const [assetByPart, setAssetByPart] = useState<Record<string, string>>({});
  const [condByPart, setCondByPart] = useState<Record<string, string>>({});
  const [watch, setWatch] = useState<Watch | null>(null);
  const [loadErr, setLoadErr] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);

  /* per-view state */
  const [part, setPart] = useState(initialPart && PART[initialPart] ? initialPart : "m2");
  const [faultText, setFaultText] = useState(""), [faultPrio, setFaultPrio] = useState<PriorityId>("sedang");
  const [sounding, setSounding] = useState<Record<string, string>>({});
  const [deck, setDeck] = useState<"semua" | Deck>("semua"), [room, setRoom] = useState<string | null>(null);
  const [simLocal, setSim] = useState<{ cog: number; sog: number } | null>(null);
  const sim = navRt ? (navRt.sim ? { cog: Math.round(navRt.sim.course_degrees ?? 0), sog: navRt.sim.speed_knots ?? 0 } : null) : simLocal;
  /* 2.1.5: Haluan = NMEA simulasi $HEHDT (berlabel "SIMULASI NMEA") atau gyro kapal ≤ 120 s; selain itu "—".
     COG tidak pernah dipakai sebagai haluan. Kedalaman/cuaca mengikuti sumber yang sama (simulasi atau sensor nyata segar).
     Hanya tampilan: orientasi model 3D tetap memakai logika di bawah (tidak berubah).
     2.1.6 (keputusan pemilik): saat simulasi tidak ada catatan "$SDDPT/$SDDBT · bukan echo sounder kapal" / "$WIMDA simulasi;
     bukan stasiun cuaca kapal" dan catatan haluan kosong tidak dirender; label "SIMULASI NMEA" tetap. */
  const haluanTel = haluanView(navRt?.sim ?? null, navRt?.sensors ?? EMPTY_SENSOR_VIEW, navRt?.simSensors);
  const simTel = !!navRt?.sim;
  const envTel: SensorView = navRt?.sim
    ? (navRt.simSensors !== undefined ? navRt.simSensors : simulatedSensors(navRt.sim)?.view) ?? EMPTY_SENSOR_VIEW
    : navRt?.sensors ?? EMPTY_SENSOR_VIEW;
  const [drill, setDrill] = useState<Record<string, Drill>>({}), [drillDeck, setDrillDeck] = useState<Deck>("bawah");
  const [drillT0, setDrillT0] = useState<number | null>(null), [drillAcc, setDrillAcc] = useState(0);
  const [replayDate, setReplayDate] = useState(""), [replayRows, setReplayRows] = useState<TrackPoint[]>([]), [replayLogs, setReplayLogs] = useState<LogPoint[]>([]);
  const [replayDemo, setReplayDemo] = useState(false), [replayBusy, setReplayBusy] = useState(false), [replayErr, setReplayErr] = useState("");
  const [rf, setRf] = useState(0), [playing, setPlaying] = useState(false);

  const setMode = useCallback((m: Mode) => {
    setModeState(m); setRoom(null); setNotice(null); setPanelMin(false);
    if (m !== "sambut" && !modes) { try { sessionStorage.setItem("alnav-dms-3d-seen", "1"); } catch { /* storage unavailable */ } }
  }, []);
  useEffect(() => { if (modes) return; try { if (sessionStorage.getItem("alnav-dms-3d-seen")) setModeState("status"); } catch { /* storage unavailable */ } }, []);

  /* ---------- loading ---------- */
  const loadCore = useCallback(async () => {
    const [g, s, f, a, w] = await Promise.all([
      supabase.from("vessel_gps_positions").select("position_at,latitude,longitude,speed_knots,course_degrees,source,accuracy_m").eq("unit_id", unitId).order("position_at", { ascending: false }).limit(1).maybeSingle(),
      supabase.from("inventory_items").select("id,item_name,category,capacity_liters,stock_ready,unit_of_measure,updated_at").eq("unit_id", unitId).eq("is_active", true).in("category", ["BBM", "Air Tawar"]),
      supabase.from("maintenance_records").select("id,asset_id,report_date,issue_description,status,completed_at,created_at").eq("unit_id", unitId).order("created_at", { ascending: false }).limit(300),
      supabase.from("maintenance_assets").select("id,asset_code,condition_label").eq("unit_id", unitId).like("asset_code", "3D-%"),
      supabase.from("daily_watch_assignments").select("duty_role,watch_type,new_watch_name,new_watch_rank").eq("unit_id", unitId).eq("duty_date", todayWib()).maybeSingle()
    ]);
    const errs: Record<string, string> = {};
    if (g.error) errs.gps = friendlyError(g.error); else setGps(g.data ? { ...g.data, latitude: Number(g.data.latitude), longitude: Number(g.data.longitude), speed_knots: num(g.data.speed_knots), course_degrees: num(g.data.course_degrees), accuracy_m: num(g.data.accuracy_m) } : null);
    if (s.error) errs.supply = friendlyError(s.error); else setSupply((s.data || []).map((r: any) => ({ id: r.id, item_name: r.item_name, category: r.category, capacity: num(r.capacity_liters), stock: num(r.stock_ready), unit: r.unit_of_measure, updated_at: r.updated_at })));
    const assetPart: Record<string, string> = {}, partAsset: Record<string, string> = {}, partCond: Record<string, string> = {};
    if (!a.error) for (const r of a.data || []) { const pid = CODE2PART[String(r.asset_code).toUpperCase()]; if (pid) { assetPart[r.id] = pid; partAsset[pid] = r.id; partCond[pid] = r.condition_label ?? ""; } }
    setAssetByPart(partAsset); setCondByPart(partCond);
    if (f.error) errs.faults = friendlyError(f.error);
    else {
      let unlinked = 0;
      const list: Fault[] = [];
      for (const r of f.data || []) {
        const desc = String(r.issue_description || ""), m = TAG.exec(desc);
        const pid = (r.asset_id && assetPart[r.asset_id]) || (m ? CODE2PART[m[1].toUpperCase()] : undefined) || null;
        if (!pid) { if (OPEN.includes(r.status)) unlinked++; continue; }
        const body = m ? desc.slice(m[0].length) : desc;
        list.push({ id: r.id, part: pid, text: m && body.includes(" — ") ? body.slice(body.indexOf(" — ") + 3) : body, status: r.status, report_date: r.report_date, created_at: r.created_at, completed_at: r.completed_at });
      }
      setFaults(list); setUnlinkedOpen(unlinked);
    }
    if (w.error) errs.watch = friendlyError(w.error); else setWatch(w.data || null);
    setLoadErr(errs); setLoaded(true); setNow(Date.now());
  }, [supabase, unitId]);

  useEffect(() => {
    if (bare) return; // model saja: tidak ada yang menampilkan data kondisi kapal
    let alive = true;
    const run = () => { if (alive && !document.hidden) loadCore().catch(e => setLoadErr({ all: friendlyError(e) })); };
    run();
    const id = window.setInterval(run, 60_000), onVis = () => { if (!document.hidden) run(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; window.clearInterval(id); document.removeEventListener("visibilitychange", onVis); };
  }, [loadCore, bare]);
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(id); }, []);

  /* ---------- derived ---------- */
  const gpsAgeMin = gps ? (now - new Date(gps.position_at).getTime()) / 60000 : null;
  const gpsKind: GpsKind = !gps || gpsAgeMin === null ? "none"
    : gps.source === "onboard_gps" ? (gpsAgeMin <= 15 ? "live" : "stale")
    : gps.source === "admin_device_gps" ? (gpsAgeMin <= 2 ? "proxy" : "stale")
    : gps.source === "demo_fallback" ? "demo" : "stale";
  const gpsLive = gpsKind === "live" || gpsKind === "proxy";
  const openFaults = useMemo(() => faults.filter(f => OPEN.includes(f.status)), [faults]);
  const openByPart = useMemo(() => { const m: Record<string, number> = {}; for (const f of openFaults) if (f.part) m[f.part] = (m[f.part] || 0) + 1; return m; }, [openFaults]);
  const tankInfo = useMemo(() => {
    const out: Record<string, { row: Supply | null; frac: number | null }> = {};
    for (const tk of TANKS) { const row = supply.find(r => r.category === tk.category) || null; const frac = row && row.capacity && row.capacity > 0 && row.stock !== null ? Math.max(0, row.stock / row.capacity) : null; out[tk.id] = { row, frac }; }
    return out;
  }, [supply]);
  const roomLocked = (id: string) => ROOM[id]?.type === "terbatas" && !canAccessClassV;
  const roomName = (id: string) => roomLocked(id) ? "Ruang terbatas" : (ROOM[id]?.n ?? id);
  const pjName = watch && (watch.new_watch_name || "").trim() ? [watch.new_watch_rank, watch.new_watch_name].filter(Boolean).join(" ") : null;

  function sysStatus(id: SysId): SysState {
    if (id === "bbm" || id === "aw") {
      const ti = tankInfo[id]; if (loadErr.supply || !ti || ti.frac === null || !ti.row) return ["none", "Belum ada data", 0];
      return [ti.frac < 0.15 ? "bad" : ti.frac < 0.3 ? "warn" : "info", Math.round(ti.frac * 100) + "% · " + nf(ti.row.stock ?? 0) + " liter", 0];
    }
    if (loadErr.faults) return ["none", "Laporan kerusakan belum dapat dimuat", 0];
    const n = openFaults.filter(f => f.part && PART[f.part]?.sys === id).length;
    if (n) return ["bad", n + " kerusakan terbuka", n];
    if (id === "gps") {
      if (!gps) return ["none", "Belum ada data posisi", 0];
      const t = fmtT(gps.position_at);
      return gpsKind === "live" ? ["live", "Terkini · " + t, 0] : gpsKind === "proxy" ? ["info", "Proksi perangkat Admin · " + t, 0]
        : gpsKind === "demo" ? ["demo", "Posisi demo (cadangan), bukan GPS kapal · " + t, 0] : ["warn", "Data lama · " + t, 0];
    }
    return ["info", "Tidak ada laporan kerusakan", 0];
  }
  /** Warna titik sistem: merah bila ada kerusakan terbuka, tangki < 30 % (atau belum ada data tangki), GPS lama/tidak
      ada; selain itu hijau. null = data belum/gagal dimuat → titik tidak ditampilkan. */
  function sysTone(id: SysId): Dot | null {
    if (!loaded || loadErr.all) return null;
    if (id === "bbm" || id === "aw") {
      if (loadErr.supply) return null;
      const f = tankInfo[id]?.frac ?? null;
      return f !== null && f >= 0.3 ? "ok" : "bad";
    }
    if (loadErr.faults) return null;
    if (openFaults.some(f => f.part && PART[f.part]?.sys === id)) return "bad";
    if (id === "gps") { if (loadErr.gps) return null; return gpsKind === "live" || gpsKind === "proxy" ? "ok" : "bad"; }
    return "ok";
  }
  /** Titik bagian kapal (Kerusakan) dapat diwarnai hanya bila laporan kerusakan berhasil dimuat. */
  const partDots = loaded && !loadErr.all && !loadErr.faults;

  /* replay track */
  const track: TrackPoint[] = replayDemo ? DEMO_TRACK : replayRows;
  const rp = track.length >= 2 ? trackAt(track, rf) : null;

  const nav = useMemo(() => {
    if (bare) return motion && mode === "telemetri"
      ? { cog: motion.cog as number | null, sog: motion.sog, heading: motion.heading as number | null }
      : { cog: null as number | null, sog: 0, heading: null as number | null };
    if (mode === "telemetri") {
      if (sim) return { cog: sim.cog, sog: sim.sog, heading: navRt?.sim?.heading_demo ?? null };
      if (gpsLive && gps && gps.course_degrees !== null && (gps.speed_knots ?? 0) >= 0.5) return { cog: gps.course_degrees, sog: gps.speed_knots ?? 0, heading: null };
    }
    if (mode === "putar-ulang" && rp && rp.cog !== null) return { cog: rp.cog, sog: rp.sog ?? 0, heading: null };
    return { cog: null as number | null, sog: 0, heading: null as number | null };
  }, [bare, motion, mode, sim, gpsLive, gps, rp]);

  /* Dasbor (bare): berlayar (telemetri) selama ada gerak dengan haluan; selain itu tampilan samping diam (status). */
  const bareMoving = !!(bare && motion);
  useEffect(() => { if (bare) setMode(bareMoving ? "telemetri" : "status"); }, [bare, bareMoving, setMode]);

  /* ---------- engine ---------- */
  const onMarkerRef = useRef<(k: string) => void>(() => {});
  useEffect(() => {
    const cv = canvasRef.current, marks = marksRef.current;
    if (!cv || !marks) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let eng: Engine | null = null;
    try {
      eng = createEngine(cv, {
        marks, reducedMotion: reduced, onMarker: k => onMarkerRef.current(k), onLost: () => setGlFail("lost"),
        getPads: () => {
          const root = rootRef.current?.getBoundingClientRect(); if (!root) return {};
          const pads = { L: 0, R: 0, T: 0, B: 0 };
          const bar = modesRef.current?.getBoundingClientRect();
          if (bar) { if (bar.top > root.top + root.height / 2) pads.B = Math.max(pads.B, root.bottom - bar.top + 8); else pads.T = Math.max(pads.T, bar.bottom - root.top + 8); }
          const pn = panelRef.current, pr = pn && pn.offsetParent ? pn.getBoundingClientRect() : null;
          if (pr) { if (pr.left > root.left + root.width / 2) pads.R = root.right - pr.left + 8; else if (pr.top > root.top + root.height * 0.3) pads.B = Math.max(pads.B, root.bottom - pr.top + 8); }
          return pads;
        }
      });
    } catch (e) { console.error("3D module failed to start", e); eng = null; }
    if (!eng) { setGlFail("nogl"); return; }
    engineRef.current = eng;
    return () => { eng?.destroy(); engineRef.current = null; };
  }, []);

  useEffect(() => { engineRef.current?.set({ mode }); }, [mode, glFail]);
  useEffect(() => { const id = window.setTimeout(() => engineRef.current?.view(true), 60); return () => window.clearTimeout(id); }, [panelMin]);

  const roomTints = useMemo(() => {
    const t: Record<string, number[]> = {};
    for (const r of ROOMS) {
      let c: Rgb = r.type === "terbatas" && canAccessClassV ? TYPEC.senjata : TYPEC[r.type], a = 0.36;
      if (mode === "geladak") { if (deck !== "semua" && r.deck !== deck) continue; }
      else if (mode === "jaga") { const posts = POSTS.filter(p => p.room === r.id); a = posts.length ? (posts.some(p => p.id === "pj") && pjName ? 0.55 : 0.2) : 0.08; }
      else if (mode === "latihan") { if (r.deck !== drillDeck) continue; const s = drill[r.id]; if (s) { c = DRILLC[s]; a = 0.72; } else a = 0.16; }
      else continue;
      if (room === r.id) { a = Math.min(0.85, a + 0.35); c = c.map(v => Math.min(1, v * 1.15)) as Rgb; }
      t[r.id] = [c[0], c[1], c[2], a];
    }
    return t;
  }, [mode, deck, drillDeck, drill, room, pjName, canAccessClassV]);

  const markers = useMemo<EngineMarker[]>(() => {
    const L: EngineMarker[] = [];
    if (bare) {
      if (mode === "telemetri" && nav.cog !== null) L.push({ key: "n", w: [0, 0.1, -38], label: "U (utara)", col: "var(--v3d-red)", lb: true });
      return L;
    }
    if (mode === "status") for (const s of SYS) {
      const tone = sysTone(s.id);
      if (!tone) continue;
      const [k, txt, nOpen] = sysStatus(s.id);
      const short = k === "none" ? " · —" : nOpen > 0 ? " · " + nOpen + " rusak" : s.id === "gps" ? " · " + GPS_SHORT[gpsKind] : k === "info" ? "" : " · " + txt.split(" · ")[0];
      L.push({ key: "sys:" + s.id, p: s.p, label: s.n + short, col: DOT[tone], lb: !narrow || tone === "bad" || s.id === "gps", pulse: nOpen > 0 });
    }
    else if (mode === "kerusakan") { if (partDots) for (const p of PARTS) { const n = openByPart[p.id] || 0; L.push({ key: "part:" + p.id, p: p.p, label: p.n + (n ? " · " + n + " terbuka" : ""), col: n ? DOT.bad : DOT.ok, sel: part === p.id, pulse: n > 0 }); } }
    else if (mode === "tangki") for (const tk of TANKS) { const f = tankInfo[tk.id]?.frac ?? null; L.push({ key: "tank:" + tk.id, p: [(tk.x0 + tk.x1) / 2, 0, tk.z1 + 0.4], label: tk.short + " · " + (f === null ? "—" : Math.round(f * 100) + "%"), col: rgb(tk.col), lb: true }); }
    else if (mode === "geladak") for (const r of ROOMS) { if (deck !== "semua" && r.deck !== deck) continue; const lock = roomLocked(r.id); L.push({ key: "room:" + r.id, r: r.id, label: roomName(r.id), col: rgb(lock ? TYPEC.terbatas : r.type === "terbatas" ? TYPEC.senjata : TYPEC[r.type]), sel: room === r.id }); }
    else if (mode === "jaga") for (const p of POSTS) { const name = p.id === "pj" ? pjName : null; L.push({ key: "post:" + p.id, p: p.p, label: p.n + " · " + (name || "—"), col: name ? COL.live : COL.none, lb: true }); }
    else if (mode === "latihan") for (const r of ROOMS) { if (r.deck !== drillDeck) continue; const s = drill[r.id]; L.push({ key: "drill:" + r.id, r: r.id, label: (roomLocked(r.id) ? "Kompartemen terbatas" : r.n) + (s ? " · " + DRILLN[s] : ""), col: s ? rgb(DRILLC[s]) : COL.none, lb: !!s, pulse: !!s }); }
    else if ((mode === "telemetri" || mode === "putar-ulang") && nav.cog !== null) L.push({ key: "n", w: [0, 0.1, -38], label: "U (utara)", col: "var(--v3d-red)", lb: true });
    return L;
  }, [bare, mode, part, deck, room, drillDeck, drill, openByPart, tankInfo, pjName, gps, gpsKind, loadErr, loaded, partDots, nav.cog === null, canAccessClassV, narrow]);

  useEffect(() => { engineRef.current?.set({ markers }); }, [markers, glFail]);
  useEffect(() => {
    const tanks: Record<string, number> = {};
    for (const tk of TANKS) { const f = tankInfo[tk.id]?.frac; if (f !== null && f !== undefined) tanks[tk.id] = f; }
    engineRef.current?.set({ roomTints, tanks, faultParts: !bare && (mode === "kerusakan" || mode === "status") ? Object.keys(openByPart) : [], part: !bare && mode === "kerusakan" ? part : null, ringOn: bare ? mode === "telemetri" : (mode === "telemetri" || mode === "putar-ulang"), nav });
  }, [bare, roomTints, tankInfo, openByPart, part, mode, nav, glFail]);

  /* ---------- marker clicks ---------- */
  const goSys = (id: SysId) => {
    const s = SYS.find(x => x.id === id); if (!s) return;
    if (bare || (modes && !modes.includes(s.mode))) {
      const withFault = PARTS.find(p => p.sys === id && openByPart[p.id]);
      onExternalMode?.(s.mode, (withFault || PARTS.find(p => p.sys === id))?.id);
      return;
    }
    setMode(s.mode);
    if (s.mode === "kerusakan") { const withFault = PARTS.find(p => p.sys === id && openByPart[p.id]); const first = withFault || PARTS.find(p => p.sys === id); if (first) setPart(first.id); }
  };
  onMarkerRef.current = (key: string) => {
    const [k, id] = key.split(":");
    if (k === "sys") goSys(id as SysId);
    else if (k === "part") setPart(id);
    else if (k === "tank") document.getElementById("v3d-tank-" + id)?.focus();
    else if (k === "room") setRoom(r => r === id ? null : id);
    else if (k === "drill") setDrill(d => { const n = DRILL_NEXT[d[id] || "none"]; const c = { ...d }; if (n) c[id] = n; else delete c[id]; return c; });
  };

  /* ---------- writes (same tables and rules as the rest of the app) ---------- */
  async function reportFault() {
    const p = PART[part], text = faultText.trim();
    if (!canOperate || !p) { setNotice({ text: "Akun ini tidak dapat membuat laporan kerusakan.", err: true }); return; }
    if (!text) { setNotice({ text: "Uraian kerusakan wajib diisi.", err: true }); return; }
    const prio = PRIORITIES.find(x => x.id === faultPrio) ?? PRIORITIES[1];
    const code = assetCode(p);
    setBusy(true); setNotice(null);
    /* SPEC P11: RPC report_maintenance_fault inserts the record and raises the 3D asset condition (never lowers);
       it creates the 3D-<PARTID> asset on the first report. Fallback (RPC missing) = old direct insert. */
    const res = await reportMaintenanceFault({
      supabase, unitId, userId, priority: prio.id, reportDate: todayWib(),
      issue: `[${code}] ${p.n} — Prioritas ${prio.id}: ${text}`,
      assetId: assetByPart[p.id] || null,
      part: { code, name: p.n, category: p.cat, location: p.loc },
    });
    if (!res.ok) setNotice({ text: "Laporan kerusakan gagal disimpan: " + res.message, err: true });
    else {
      setFaultText("");
      setNotice({ text: "Laporan kerusakan tersimpan di Kondisi Teknis dengan status Dilaporkan. " + (res.fallback
        ? "Kondisi aset belum diperbarui otomatis (fitur database belum aktif)."
        : conditionNotice(`${p.n} (${code})`, res.condition, prio.id)) });
      await loadCore(); onDataChange?.();
    }
    setBusy(false);
  }
  async function setFaultStatus(f: Fault, status: FaultStatus) {
    setBusy(true); setNotice(null);
    const r = await updateMaintenanceStatus({ supabase, unitId, role, row: { id: f.id }, status });
    setNotice({ text: r.message, err: !r.ok });
    if (r.ok) { await loadCore(); onDataChange?.(); }
    setBusy(false);
  }
  async function saveSounding(tankId: string) {
    const tk = TANKS.find(x => x.id === tankId), row = tankInfo[tankId]?.row;
    if (!isAdmin) { setNotice({ text: "Hanya Admin yang dapat mengubah data Air Tawar dan BBM (HSD).", err: true }); return; }
    if (!tk || !row) { setNotice({ text: "Belum ada data persediaan untuk tangki ini.", err: true }); return; }
    const target = Number(sounding[tankId]), cap = row.capacity;
    if (!cap || cap <= 0) { setNotice({ text: "Kapasitas tangki belum diatur. Atur kapasitas di Dasbor.", err: true }); return; }
    if (sounding[tankId] === undefined || sounding[tankId].trim() === "" || !Number.isFinite(target) || target < 0 || target > cap) { setNotice({ text: `Masukkan angka antara 0 dan ${nf(cap)} liter.`, err: true }); return; }
    setBusy(true); setNotice(null);
    const label = tk.category === "Air Tawar" ? "Air Tawar" : "BBM (HSD)";
    try {
      /* A sounding is an absolute reading. The balance on screen can be up to a minute old (another account may have
         recorded movements since), so the adjustment is computed from the balance stored right now. */
      const cur = await supabase.from("inventory_items").select("stock_ready,capacity_liters").eq("id", row.id).eq("unit_id", unitId).single();
      if (cur.error || !cur.data) { setNotice({ text: "Saldo terkini tidak dapat dibaca, jadi tidak ada perubahan yang disimpan: " + friendlyError(cur.error, "data tangki tidak ditemukan."), err: true }); return; }
      const stored = Number(cur.data.stock_ready ?? 0), capNow = num(cur.data.capacity_liters);
      if (capNow !== null && target > capNow) { setNotice({ text: `Masukkan angka antara 0 dan ${nf(capNow)} liter (kapasitas tersimpan).`, err: true }); await loadCore(); return; }
      const delta = Math.round((target - stored) * 100) / 100;
      if (delta === 0) { setSounding(s => ({ ...s, [tankId]: "" })); setNotice({ text: `Tidak ada perubahan saldo: ${label} sudah ${nfId(stored, 2)} liter.` }); await loadCore(); return; }
      /* Main tanks: condition must be not_applicable (balance trigger); purpose code PENYESUAIAN (CHECK stock_movements_purpose_check). */
      const { error } = await supabase.from("stock_movements").insert({ unit_id: unitId, item_id: row.id, movement_type: delta > 0 ? "inbound" : "outbound", quantity: Math.abs(delta), movement_date: todayWib(), condition_status: "not_applicable", movement_purpose: "PENYESUAIAN", notes: `Hasil sounding tangki melalui Modul 3D: penyesuaian saldo ${label} menjadi ${nf(target)} liter`, recorded_by: userId });
      if (error) { setNotice({ text: "Penyesuaian stok gagal: " + friendlyError(error), err: true }); return; }
      // report the balance the database now holds, not the number typed
      const after = await supabase.from("inventory_items").select("stock_ready").eq("id", row.id).eq("unit_id", unitId).maybeSingle();
      const bal = !after.error && after.data ? Number(after.data.stock_ready ?? target) : target;
      const moved = Math.abs(stored - (row.stock ?? 0)) >= 0.005;
      setSounding(s => ({ ...s, [tankId]: "" }));
      setNotice({ text: `Saldo ${label} kini ${nfId(bal, 2)} liter.` + (moved ? ` Saldo tersimpan sudah berubah sejak data dimuat (${nfId(stored, 2)} liter), jadi penyesuaian dihitung dari saldo terbaru.` : "") + " Penyesuaian tercatat di riwayat transaksi stok." });
      await loadCore(); onDataChange?.();
    } catch (e) {
      setNotice({ text: "Penyesuaian stok gagal: " + friendlyError(e), err: true });
    } finally {
      setBusy(false);
    }
  }

  /* ---------- replay ---------- */
  useEffect(() => { if (!replayDate && gps) setReplayDate(localDate(new Date(gps.position_at))); else if (!replayDate && loaded && !gps) setReplayDate(todayWib()); }, [gps, loaded, replayDate]);
  useEffect(() => {
    if (mode !== "putar-ulang" || !replayDate) return;
    let alive = true;
    (async () => {
      setReplayBusy(true); setReplayErr("");
      const start = new Date(replayDate + "T00:00:00+07:00"), end = new Date(start.getTime() + 864e5);
      const [g, l] = await Promise.all([
        supabase.from("vessel_gps_positions").select("position_at,latitude,longitude,speed_knots,course_degrees").eq("unit_id", unitId).gte("position_at", start.toISOString()).lt("position_at", end.toISOString()).order("position_at", { ascending: true }).limit(5000),
        supabase.from("activity_logs").select("activity_time,title").eq("unit_id", unitId).eq("activity_date", replayDate).not("activity_time", "is", null).order("activity_time", { ascending: true }).limit(200)
      ]);
      if (!alive) return;
      if (g.error) { setReplayErr(friendlyError(g.error)); setReplayRows([]); }
      else setReplayRows(gpsTrack((g.data || []).map((r: any) => ({ position_at: r.position_at, latitude: Number(r.latitude), longitude: Number(r.longitude), speed_knots: num(r.speed_knots), course_degrees: num(r.course_degrees) }))));
      setReplayLogs(l.error ? [] : (l.data || []).map((r: any) => ({ t: new Date(replayDate + "T" + String(r.activity_time).slice(0, 8) + "+07:00").getTime(), title: String(r.title || "") })).filter((x: LogPoint) => Number.isFinite(x.t)));
      setRf(0); setPlaying(false); setReplayBusy(false);
    })().catch(() => { if (alive) { setReplayErr("Jejak belum dapat dimuat."); setReplayBusy(false); } });
    return () => { alive = false; };
  }, [mode, replayDate, supabase, unitId]);
  useEffect(() => {
    if (!playing || mode !== "putar-ulang") return;
    let raf = 0, last = performance.now();
    const step = (t: number) => { const dt = Math.min(0.1, (t - last) / 1000); last = t; setRf(f => { const n = f + dt / REPLAY_SECONDS; if (n >= 1) { setPlaying(false); return 1; } return n; }); raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, mode]);
  const jumpTo = (t: number) => { if (track.length < 2) return; const t0 = track[0].t, t1 = track[track.length - 1].t; setRf(Math.max(0, Math.min(1, (t - t0) / Math.max(1, t1 - t0)))); setPlaying(false); };
  const logsOnTrack: LogPoint[] = replayDemo ? DEMO_LOGS.map(([f, title]) => ({ title, t: DEMO_TRACK[0].t + f * (DEMO_TRACK[DEMO_TRACK.length - 1].t - DEMO_TRACK[0].t) })) : replayLogs;

  /* ---------- drill timer ---------- */
  useEffect(() => { if (drillT0 === null) return; const id = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(id); }, [drillT0]);
  const drillMs = drillAcc + (drillT0 !== null ? Math.max(0, now - drillT0) : 0);
  const mmss = (ms: number) => { const s = Math.floor(ms / 1000); return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0"); };

  /* ---------- fullscreen ---------- */
  const [fsOk, setFsOk] = useState(false);
  useEffect(() => { setFsOk(!!document.fullscreenEnabled); }, []);
  const toggleFs = () => { const el = rootRef.current; if (!el) return; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else el.requestFullscreen().catch(() => {}); };

  /* ---------- panels ---------- */
  /* Views in the order the placement lists them (all views when `modes` is not given). */
  const modeList = modes ? modes.map(id => MODES.find(m => m[0] === id)).filter((m): m is (typeof MODES)[number] => !!m) : MODES;
  const modeInfo = MODES.find(m => m[0] === mode) || MODES[0];
  const chev = <Svg size={16}><path d="M9 6l6 6-6 6" /></Svg>;
  const errLine = (k: string) => loadErr[k] || loadErr.all ? <p className="v3d-msg err">Data belum dapat dimuat: {loadErr[k] || loadErr.all}</p> : null;
  /* Welcome card: "Masuk" goes to the next listed view after "sambut" (wrapping), so a placement can list sambut first. */
  const afterWelcome: Mode = (() => {
    const ids = modeList.map(m => m[0]); if (!ids.length) return "status";
    const i = ids.indexOf("sambut");
    for (let k = 1; k <= ids.length; k++) { const c = ids[(i + k + ids.length) % ids.length]; if (c !== "sambut") return c; }
    return "status";
  })();
  const welcomeFeatures = (() => {
    const names = modeList.filter(m => m[0] !== "sambut").map(m => m[1].toLowerCase());
    const list = names.length > 1 ? names.slice(0, -1).join(", ") + " dan " + names[names.length - 1] : names[0] || "status";
    return cap(list) + " dalam satu model kapal.";
  })();
  const enterFromWelcome = () => { setMode(afterWelcome); if (panelCollapsed) setPanelMin(true); };

  let banner: { text: string; col: string } | null = null;
  if (mode === "latihan") banner = { text: "LATIHAN · tidak tersimpan sebagai kejadian nyata", col: "var(--v3d-bad)" };
  else if (mode === "putar-ulang" && replayDemo) banner = { text: "DEMO · jejak contoh, bukan data kapal", col: "var(--v3d-demo)" };
  // simulation is already labelled DEMO in the header chip and telemetry card; no banner over the ship (owner request)

  function panelBody() {
    switch (mode) {
      case "status": return <>
        {errLine("all")}
        <div className="v3d-list">{SYS.map(s => { const [, txt] = sysStatus(s.id), tone = sysTone(s.id); return <button type="button" key={s.id} className="v3d-row" onClick={() => goSys(s.id)}>{tone ? <span className="v3d-dot" style={{ background: DOT[tone] }} /> : <span className="v3d-dot" aria-hidden="true" />}<span className="v3d-grow"><b>{s.n}</b><small>{txt}</small></span>{chev}</button>; })}</div>
        <Legend2 />
        <p className="v3d-note">Merah: ada kerusakan terbuka, tangki di bawah 30 % (atau belum ada data tangki), atau posisi GPS lama/belum ada. Bila data belum dapat dimuat, titik tidak ditampilkan.</p>
      </>;
      case "telemetri": {
        const chip: [Tone, string] = sim ? ["demo", "DEMO"] : !gps ? ["none", "Tidak ada data"] : gpsKind === "live" ? ["live", "Terkini"]
          : gpsKind === "proxy" ? ["info", "Proksi Admin"] : gpsKind === "demo" ? ["demo", "Posisi demo"] : ["warn", "Data lama"];
        return <>
          {errLine("gps")}
          <div className="v3d-between"><span className="v3d-kicker">Sumber: {sim ? "Simulasi DEMO (tidak disimpan)" : gps ? SRC[gps.source] || gps.source : "—"}</span><span className="v3d-chip" style={{ color: COL[chip[0]] }}>{chip[1]}</span></div>
          <div className="v3d-grid2">
            <div className="v3d-cell" style={{ gridColumn: "1 / -1" }}><small>Posisi{gps && !sim ? " · " + fmtT(gps.position_at) : ""}</small><b style={{ fontSize: 15 }}>{gps && !sim ? latLonDm(gps.latitude, "U", "S") + "  " + latLonDm(gps.longitude, "T", "B") : sim && navRt?.sim ? latLonDm(navRt.sim.latitude, "U", "S") + "  " + latLonDm(navRt.sim.longitude, "T", "B") : "—"}</b>{sim && navRt?.sim && <small>Posisi simulasi (DEMO), bukan GPS kapal</small>}{gps && !sim && gps.accuracy_m !== null && <small>Akurasi ±{nf(gps.accuracy_m)} m</small>}</div>
            <div className="v3d-cell"><small>SOG · kecepatan</small><b>{sim ? nfId(sim.sog, 1) + " kn" : gps && gps.speed_knots !== null ? nfId(gps.speed_knots, 1) + " kn" : "—"}</b></div>
            <div className="v3d-cell"><small>COG · arah lintasan</small><b>{sim ? deg3(sim.cog) : gps && gps.course_degrees !== null ? deg3(gps.course_degrees) : "—"}</b><small>COG bukan haluan</small></div>
            <div className="v3d-cell" style={{ gridColumn: "1 / -1" }}><small>{haluanTel.label}</small><b>{haluanTel.value}</b>{haluanTel.note && <small>{haluanTel.note}</small>}</div>
            <div className="v3d-cell"><small>Kedalaman{simTel ? " · SIMULASI NMEA" : ""}</small><b>{envTel.depth ? nfId(envTel.depth.value, 1) + " m" : "—"}</b>{!simTel && <small>{envTel.depth ? "Echo sounder · " + fmtT(envTel.depth.at) : "Belum ada data ≤ 10 menit"}</small>}</div>
            <div className="v3d-cell"><small>Angin sejati{simTel ? " · SIMULASI NMEA" : ""}</small><b>{envTel.weather.windSpeed ? nfId(envTel.weather.windSpeed.value, 1) + " kn" : "—"}</b><small>{envTel.weather.windDir ? "dari " + deg3(envTel.weather.windDir.value) : "Arah —"}</small></div>
            <div className="v3d-cell" style={{ gridColumn: "1 / -1" }}><small>Cuaca{simTel ? " · SIMULASI NMEA" : envTel.weather.at ? " · " + fmtT(envTel.weather.at) : ""}</small><b style={{ fontSize: 15 }}>{envTel.weather.airTemp ? nfId(envTel.weather.airTemp.value, 1) + " °C" : "—"} · {envTel.weather.humidity ? nfId(envTel.weather.humidity.value) + " %" : "—"} · {envTel.weather.pressure ? nfId(envTel.weather.pressure.value, 1) + " hPa" : "—"}</b><small>{"Suhu · kelembapan · tekanan" + (simTel || envTel.weather.at ? "" : " · belum ada data ≤ 10 menit")}</small></div>
          </div>
          {navRt ? telemetrySlot : <><label className="v3d-sw"><input type="checkbox" checked={!!sim} onChange={e => setSim(e.target.checked ? { cog: gps?.course_degrees !== null && gps?.course_degrees !== undefined ? Math.round(gps.course_degrees) : 45, sog: 12 } : null)} />Simulasi telemetri (DEMO)</label>
          {sim && <>
            <label className="v3d-f">COG {deg3(sim.cog)}<input type="range" min={0} max={359} value={sim.cog} onChange={e => setSim({ ...sim, cog: Number(e.target.value) })} /></label>
            <label className="v3d-f">SOG {sim.sog} knot<input type="range" min={0} max={27} value={sim.sog} onChange={e => setSim({ ...sim, sog: Number(e.target.value) })} /></label>
          </>}</>}
          <p className="v3d-note">Model diputar menurut COG (arah lintasan di atas dasar laut), bukan haluan. Kapal hanya berputar dan menampilkan alur buih bila data terkini dan kecepatan minimal 0,5 knot; selain itu kapal diam dan cincin kompas disembunyikan.</p>
          <button type="button" className="v3d-btn s" onClick={() => loadCore()}>Muat ulang posisi</button>
        </>;
      }
      case "kerusakan": {
        const p = PART[part], here = openFaults.filter(f => f.part === part);
        const prio = PRIORITIES.find(x => x.id === faultPrio) ?? PRIORITIES[1], cond = condByPart[part];
        return <>
          {errLine("faults")}
          <label className="v3d-f">Bagian kapal<select value={part} onChange={e => setPart(e.target.value)}>{PARTS.map(x => <option key={x.id} value={x.id}>{x.n}{openByPart[x.id] ? " ●" : ""}</option>)}</select></label>
          {p && <p className="v3d-note">{p.cat} · {p.loc} · {assetCode(p)} · Kondisi aset: {cond ? conditionLabel(cond) : "—"}{here.length ? ` · ${here.length} laporan terbuka` : ""}</p>}
          {partDots && <Legend2 />}
          {canOperate ? <>
            <label className="v3d-f">Uraian kerusakan<textarea maxLength={1000} value={faultText} onChange={e => setFaultText(e.target.value)} placeholder="mis. getaran tidak normal pada RPM tinggi" /></label>
            <label className="v3d-f">Prioritas<select value={faultPrio} onChange={e => setFaultPrio(e.target.value as PriorityId)}>{PRIORITIES.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
            <p className="v3d-note">Kondisi aset setelah laporan: <b>{raisedCondition(cond, prio.id)}</b> (dinaikkan sesuai prioritas, tidak pernah diturunkan).</p>
            <button type="button" className="v3d-btn p" disabled={busy} onClick={reportFault}>Laporkan · {p?.n}</button>
          </> : <p className="v3d-note">Akun Peninjau hanya dapat melihat laporan.</p>}
          <h3 className="v3d-sub">Laporan terbuka ({openFaults.length})</h3>
          <div className="v3d-list">{openFaults.length ? openFaults.map(f => <div key={f.id} className={"v3d-row" + (f.part === part ? " sel" : "")} style={{ alignItems: "flex-start" }}>
            <span className="v3d-dot" style={{ background: COL.bad, marginTop: 6 }} />
            <span className="v3d-grow"><button type="button" onClick={() => f.part && setPart(f.part)} style={{ background: "none", border: 0, padding: 0, textAlign: "left", fontWeight: 600, fontSize: 14 }}>{f.part ? PART[f.part]?.n : "—"}</button><small>{legacyText(f.text)}</small><small>{statusLabel(f.status)} · {fmtT(f.created_at)}</small></span>
            {canManage && <span className="v3d-actions" style={{ flexDirection: "column" }}>
              {f.status !== "in_progress" && <button type="button" className="v3d-btn s" disabled={busy} onClick={() => setFaultStatus(f, "in_progress")}>Mulai dikerjakan</button>}
              <button type="button" className="v3d-btn s" disabled={busy} onClick={() => setFaultStatus(f, "completed")}>Selesai</button>
            </span>}
          </div>) : <p className="v3d-note">Tidak ada laporan kerusakan terbuka yang tertaut ke model.</p>}</div>
          {unlinkedOpen > 0 && <p className="v3d-note">{unlinkedOpen} laporan terbuka lain tidak tertaut ke bagian kapal pada model. Lihat modul Kondisi Teknis.</p>}
          <p className="v3d-note">Laporan masuk ke Kondisi Teknis dengan status Dilaporkan dan menaikkan kondisi aset bagian itu di Daftar aset. Hanya Admin atau Komandan yang dapat mengubah status; menyelesaikan laporan tidak mengubah kondisi aset.</p>
        </>;
      }
      case "tangki": return <>
        {errLine("supply")}
        {TANKS.map(tk => {
          const info = tankInfo[tk.id], row = info?.row || null, f = info?.frac ?? null;
          return <div key={tk.id} className="v3d-cell" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="v3d-between"><b style={{ fontSize: 15 }}>{tk.n}</b><small>{row && row.capacity ? "kapasitas " + nf(row.capacity) + " liter" : "kapasitas —"}</small></div>
            <div style={{ textAlign: "center" }}><Gauge p={f} col={rgb(tk.col)} /><div style={{ marginTop: -30, fontSize: 22, fontWeight: 600 }}>{f === null ? "—" : Math.round(f * 100) + "%"}</div><small>{row && row.stock !== null ? nf(row.stock) + " liter" + (row.updated_at ? " · " + fmtT(row.updated_at) : "") : "Belum ada data"}</small></div>
            {isAdmin && row && <div style={{ display: "flex", gap: 8 }}>
              <input id={"v3d-tank-" + tk.id} type="number" min={0} max={row.capacity ?? undefined} step={100} inputMode="numeric" placeholder="Sounding (liter)" aria-label={"Hasil sounding (liter) " + tk.n} value={sounding[tk.id] ?? ""} onChange={e => setSounding(s => ({ ...s, [tk.id]: e.target.value }))} style={{ flex: 1 }} />
              <button type="button" className="v3d-btn" disabled={busy} onClick={() => saveSounding(tk.id)}>Simpan</button>
            </div>}
          </div>;
        })}
        <p className="v3d-note">Isi tangki diambil dari persediaan Air Tawar dan BBM (HSD) yang sama dengan Dasbor. {isAdmin ? "Menyimpan sounding mencatat penyesuaian saldo (PENYESUAIAN) di riwayat transaksi stok." : "Hanya Admin yang dapat memperbarui isi tangki."} Posisi tangki pada model bersifat skematis karena gambar rencana tidak menampilkan tangki.</p>
      </>;
      case "geladak": {
        const rs = ROOMS.filter(r => deck === "semua" || r.deck === deck), types = [...new Set(rs.map(r => roomLocked(r.id) ? "terbatas" : r.type))];
        return <>
          <div className="v3d-seg" role="group" aria-label="Pilih geladak">{([["semua", "Semua"], ["atas", "Atas"], ["utama", "Utama"], ["bawah", "Bawah"]] as Array<["semua" | Deck, string]>).map(([v, l]) => <button type="button" key={v} aria-pressed={deck === v} onClick={() => { setDeck(v); setRoom(null); }}>{l}</button>)}</div>
          <div className="v3d-list">{rs.map(r => { const lock = roomLocked(r.id); return <button type="button" key={r.id} className={"v3d-row" + (room === r.id ? " sel" : "")} style={{ minHeight: 46 }} onClick={() => setRoom(x => x === r.id ? null : r.id)}><span className="v3d-sq" style={{ background: rgb(lock ? TYPEC.terbatas : r.type === "terbatas" ? TYPEC.senjata : TYPEC[r.type]) }} /><span className="v3d-grow"><b>{roomName(r.id)}</b><small>{DECKN[r.deck]}</small></span></button>; })}</div>
          <div className="v3d-legend">{types.map(ty => <span key={ty}><i className="v3d-sq" style={{ background: rgb(TYPEC[ty]) }} />{TYPEN[ty]}</span>)}</div>
          {onRoomPick && <button type="button" className="v3d-btn p" disabled={!room || roomLocked(room)} onClick={() => room && onRoomPick(roomName(room))}>{room ? (roomPickLabel || "Gunakan ruangan") + " · " + roomName(room) : "Pilih ruangan di daftar atau di kapal"}</button>}
          <p className="v3d-note">Ruangan dipetakan dari gambar rencana geladak navigasi, utama dan bawah. Ruangan yang labelnya tidak terbaca pada gambar tidak ditampilkan.{canAccessClassV ? "" : " Nama ruang terbatas disembunyikan untuk akun tanpa akses Amunisi."}</p>
        </>;
      }
      case "jaga": return <>
        {errLine("watch")}
        <span className="v3d-kicker">{new Date().toLocaleDateString("id-ID", { timeZone: WIB, weekday: "long", day: "numeric", month: "long", year: "numeric" })}{watch?.watch_type ? " · " + cap(String(watch.watch_type)) : ""}</span>
        <div className="v3d-list">{POSTS.map(p => { const name = p.id === "pj" ? pjName : null; return <div key={p.id} className="v3d-row"><span className="v3d-dot" style={{ background: name ? COL.live : COL.none }} /><span className="v3d-grow"><b>{p.n}</b><small>{p.id === "pj" ? name || "Belum ada penugasan hari ini" : "— · belum ada sumber data"}</small><small>{p.room ? roomName(p.room) : "Geladak buritan"}</small></span></div>; })}</div>
        <p className="v3d-note">Perwira jaga diambil dari penugasan jaga harian di Logbook dan diubah di sana. Pos lain belum tercatat di sistem, jadi ditampilkan “—”.</p>
      </>;
      case "putar-ulang": {
        let map: React.ReactNode = null;
        if (track.length >= 2) {
          const xs = track.map(p => p.e), ys = track.map(p => p.n), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
          const s = Math.min(280 / Math.max(x1 - x0, 1e-3), 150 / Math.max(y1 - y0, 1e-3)), X = (e: number) => 20 + (e - x0) * s, Y = (n: number) => 170 - (n - y0) * s;
          const pts = track.length > 800 ? track.filter((_, i) => i % Math.ceil(track.length / 800) === 0 || i === track.length - 1) : track;
          map = <svg className="v3d-svgmap" viewBox="0 0 320 190" role="img" aria-label="Peta jejak pelayaran">
            <polyline points={pts.map(p => X(p.e).toFixed(1) + "," + Y(p.n).toFixed(1)).join(" ")} fill="none" stroke={replayDemo ? "rgba(185,163,255,.75)" : "rgba(127,178,229,.85)"} strokeWidth={2} />
            {logsOnTrack.map((l, i) => { if (l.t < track[0].t || l.t > track[track.length - 1].t) return null; const q = trackAt(track, (l.t - track[0].t) / Math.max(1, track[track.length - 1].t - track[0].t)); return <circle key={i} cx={X(q.e)} cy={Y(q.n)} r={4} fill="#0b1626" stroke="#E8EEF5" strokeWidth={2} />; })}
            {rp && <g transform={`translate(${X(rp.e).toFixed(1)} ${Y(rp.n).toFixed(1)}) rotate(${rp.cog ?? 0})`}><path d={rp.cog !== null ? "M0 -9L6 7L0 3L-6 7Z" : "M0 -5A5 5 0 1 0 0.01 -5Z"} fill="#E6121C" /></g>}
            <text x={300} y={22} fill="#A3B2C4" fontSize={12} textAnchor="middle">U</text><path d="M300 28v14" stroke="#A3B2C4" strokeWidth={2} />
          </svg>;
        }
        return <>
          <label className="v3d-f">Tanggal (WIB)<input type="date" value={replayDate} max={todayWib()} onChange={e => { setReplayDemo(false); setReplayDate(e.target.value); }} /></label>
          {replayErr && <p className="v3d-msg err">Jejak belum dapat dimuat: {replayErr}</p>}
          {replayBusy && <p className="v3d-note">Memuat jejak…</p>}
          {!replayBusy && !replayDemo && replayRows.length < 2 && <div className="v3d-msg">Posisi GPS pada tanggal ini belum cukup ({replayRows.length} titik), jadi jejak tidak dapat diputar ulang.<div style={{ marginTop: 8 }}><button type="button" className="v3d-btn s" onClick={() => { setReplayDemo(true); setRf(0); }}>Lihat contoh (DEMO)</button></div></div>}
          {replayDemo && <div className="v3d-between"><span className="v3d-chip" style={{ color: COL.demo }}>DEMO · jejak contoh</span><button type="button" className="v3d-btn s" onClick={() => { setReplayDemo(false); setRf(0); setPlaying(false); }}>Data asli</button></div>}
          {map}
          {track.length >= 2 && <>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}><button type="button" className="v3d-btn" style={{ minWidth: 92 }} onClick={() => { if (rf >= 1) setRf(0); setPlaying(p => !p); }}>{playing ? "Jeda" : "Putar"}</button><input type="range" min={0} max={1000} value={Math.round(rf * 1000)} onChange={e => { setRf(Number(e.target.value) / 1000); setPlaying(false); }} aria-label="Waktu" /></div>
            <div className="v3d-grid2"><div className="v3d-cell"><small>Waktu (WIB)</small><b>{rp ? fmtHM(rp.t) : "—"}</b></div><div className="v3d-cell"><small>SOG · COG</small><b style={{ fontSize: 15 }}>{rp && rp.sog !== null ? nfId(rp.sog, 1) + " kn" : "—"} · {rp && rp.cog !== null ? deg3(rp.cog) : "—"}</b></div></div>
            {logsOnTrack.length > 0 && <><h3 className="v3d-sub">{"Catatan " + (replayDemo ? "contoh" : "Logbook")}</h3><div className="v3d-list">{logsOnTrack.map((l, i) => <button type="button" key={i} className="v3d-row" style={{ minHeight: 46 }} onClick={() => jumpTo(l.t)}><span className="v3d-dot" style={{ background: replayDemo ? COL.demo : COL.info }} /><span className="v3d-grow"><b>{fmtHM(l.t)}</b><small>{legacyText(l.title)}</small></span></button>)}</div></>}
          </>}
          <p className="v3d-note">Jejak dari posisi GPS tersimpan pada tanggal itu. Kapal diputar menurut COG (bukan haluan); bila COG tidak terekam, arah dihitung dari dua posisi berurutan.</p>
        </>;
      }
      case "latihan": {
        const marked = Object.entries(drill);
        return <>
          <div className="v3d-seg" role="group" aria-label="Pilih geladak">{([["atas", "Atas"], ["utama", "Utama"], ["bawah", "Bawah"]] as Array<[Deck, string]>).map(([v, l]) => <button type="button" key={v} aria-pressed={drillDeck === v} onClick={() => setDrillDeck(v)}>{l}</button>)}</div>
          <div className="v3d-cell v3d-between"><div><small>Waktu latihan</small><b>{mmss(drillMs)}</b></div><div className="v3d-actions">
            <button type="button" className="v3d-btn s" onClick={() => { if (drillT0 !== null) { setDrillAcc(a => a + Date.now() - drillT0); setDrillT0(null); } else { setDrillT0(Date.now()); setNow(Date.now()); } }}>{drillT0 !== null ? "Berhenti" : "Mulai"}</button>
            <button type="button" className="v3d-btn s" onClick={() => { setDrillT0(null); setDrillAcc(0); }}>Atur ulang</button>
          </div></div>
          <p className="v3d-note">Ketuk titik kompartemen di kapal untuk mengganti status: kebakaran → kebocoran → asap → normal.</p>
          <div className="v3d-list">{marked.length ? marked.map(([id, s]) => <div key={id} className="v3d-row" style={{ minHeight: 46 }}><span className="v3d-sq" style={{ background: rgb(DRILLC[s]) }} /><span className="v3d-grow"><b>{roomLocked(id) ? "Kompartemen terbatas" : ROOM[id]?.n || ""}</b><small>{DRILLN[s]} · {ROOM[id] ? DECKN[ROOM[id].deck] : ""}</small></span></div>) : <p className="v3d-note">Belum ada kompartemen ditandai.</p>}</div>
          {marked.length > 0 && <button type="button" className="v3d-btn" onClick={() => setDrill({})}>Hapus semua tanda</button>}
          <div className="v3d-legend">{(Object.keys(DRILLN) as Drill[]).map(k => <span key={k}><i className="v3d-sq" style={{ background: rgb(DRILLC[k]) }} />{DRILLN[k]}</span>)}</div>
          <p className="v3d-note">Latihan hanya ada di layar ini dan tidak disimpan ke database.</p>
        </>;
      }
      default: return null;
    }
  }

  return <div className={"v3d-root" + (modes ? " v3d-embed" : "") + (modeList.length < 2 ? " v3d-single" : "") + (bare ? " v3d-bare" : "") + (className ? " " + className : "")} ref={rootRef} data-lenis-prevent>
    <canvas ref={canvasRef} className="v3d-cv" aria-label="Model 3D KRI ALAMANG-644. Seret untuk memutar, cubit atau gulir untuk memperbesar, Shift+seret untuk menggeser." />
    <div ref={marksRef} className="v3d-marks" />
    {glFail && <div className="v3d-fallback"><p>{glFail === "lost" ? "Tampilan 3D berhenti karena GPU perangkat direset. Buka ulang halaman ini untuk memulai lagi." : "Perangkat atau browser ini tidak mendukung WebGL 2, jadi model 3D tidak bisa ditampilkan. Data tetap tersedia di menu lain."}</p></div>}
    {banner && !bare && <div className="v3d-banner" style={{ color: banner.col }} role="status">{banner.text}</div>}

    {!bare && <div ref={modesRef} role="navigation" className="v3d-modes v3d-glass" aria-label="Tampilan model 3D">
      {modeList.length > 1 && modeList.map(([id, label]) => <button type="button" key={id} aria-current={mode === id} title={label} onClick={() => setMode(id)}><Svg>{ICON[id]}</Svg><b>{label}</b></button>)}
      <span className="v3d-tools">
        <button type="button" title="Pusatkan tampilan" aria-label="Pusatkan tampilan" onClick={() => engineRef.current?.view(true)}><Svg><circle cx="12" cy="12" r="3" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></Svg></button>
        {fsOk && <button type="button" title="Layar penuh" aria-label="Layar penuh" onClick={toggleFs}><Svg><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></Svg></button>}
      </span>
    </div>}

    {bare ? null : mode === "sambut" ? <div className="v3d-welcome">
      <div className="v3d-wcard v3d-glass">
        <img className="v3d-logo" src="/branding/alnav-dms-logo.jpg" alt="Logo resmi ALNAV DMS" />
        <div><p className="v3d-greet" lang="en">{IS_WEB_DEMO ? "Welcome KABUZEN" : "Welcome aboard"}</p><h2 className="v3d-h">KRI ALAMANG-644</h2></div>
        <p>{welcomeFeatures}</p>
        <button type="button" className="v3d-btn p" style={{ minWidth: 180 }} onClick={enterFromWelcome}>Masuk</button>
      </div>
    </div> : <div ref={panelRef} role="complementary" aria-label="Panel informasi model 3D" className={"v3d-panel v3d-glass" + (panelMin ? " min" : "")} aria-live="polite">
      <div className="v3d-ph">
        <div><div className="v3d-kicker">{modeInfo[2]}</div><h2 className="v3d-pt v3d-h">{modeInfo[1]}</h2></div>
        <button type="button" className="v3d-pc" aria-expanded={!panelMin} aria-label={panelMin ? "Buka panel" : "Ciutkan panel"} onClick={() => setPanelMin(v => !v)} style={{ transform: panelMin ? "rotate(180deg)" : undefined }}><Svg><path d="M6 9l6 6 6-6" /></Svg></button>
      </div>
      <div className="v3d-pb">
        {notice && <p className={"v3d-msg" + (notice.err ? " err" : "")} role={notice.err ? "alert" : "status"}>{notice.text}</p>}
        {!loaded && <p className="v3d-note">Memuat data kapal…</p>}
        {panelBody()}
      </div>
    </div>}
  </div>;
}
