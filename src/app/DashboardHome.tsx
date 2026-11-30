"use client";
import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NavControls, fixState, timeWibSec, useHaluan, useNav } from "./NavRuntime";
import { SimNmeaChip } from "./SensorReadout";
import { dateId, depLabel, latLonDms, nfId, timeId, todayWib } from "./displayId";
import { IS_WEB_DEMO } from "./demo/mode";
import NavMapButton from "./NavMap";
import { requestArchiveTab } from "./ArchiveCenter";
import CrewNotices from "./CrewNotices";
import { ReadinessTile, isMissingTable, readinessLabel, reportOverall, requestOpsTab, worstReadiness } from "./Readiness";
import "./styles/dashboard.css";
const VesselModel3D = dynamic(() => import("./VesselModel3D"), { ssr: false, loading: () => <div className="dg-3d-loading">Memuat model 3D…</div> });

/* Dasbor (Versi 2.1.7, tata letak menurut gambar acuan pemilik; warna & glassmorphism tetap).
   Baris 1: model 3D kapal saja (tanpa bingkai kartu) | Status Kapal + Operasi yang Sedang Dilaksanakan.
   Baris 2: Info Navigasi | Cuaca | Hidrografi. Baris 3: Informasi Umum (Berita, PHST, Perintah Malam, Perintah Khusus).
   Baris 4: notifikasi Logbook menunggu Komandan Randu + Kesiapan Kapal. Kartu lain (stok, tangki, status sistem, dll.)
   dihapus dari dasbor karena sudah ada di menu samping masing-masing.
   Setiap nilai dibaca dari Supabase sesuai RLS akun yang masuk (hanya baca); yang tidak ada tampil "—". Tidak ada nilai
   yang dikarang, tidak ada status LIVE palsu. Simulasi tetap berlabel ("Simulasi (DEMO)", "SIMULASI NMEA") dan tidak
   pernah disimpan. Haluan hanya dari gyro (≤ 120 s) atau $HEHDT simulasi; COG tidak pernah dipakai sebagai haluan.
   Tanggal = hari ini (WIB); dimuat ulang saat lewat tengah malam WIB walau Dasbor tetap terbuka. */

type Row = Record<string, any>;
type Props = {
  supabase: SupabaseClient;
  unitId: string;
  userId: string;
  role: string;
  greetingName: string;
  canAccessClassV: boolean;
  onOpen: (moduleId: string, partId?: string) => void;
  /** Jumlah hari logbook yang siap di-Randu (hanya diisi untuk admin/komandan). Ubin tampil bila > 0. */
  komandanPending?: number;
  /** Membuka Logbook pada tampilan Komandan. */
  onOpenKomandan?: () => void;
  /** Mode Peninjau: Pengumuman hanya baca, ubin Kesiapan Kapal disembunyikan. Bawaan: role === "viewer". */
  viewer?: boolean;
};
/** Hasil satu kueri dasbor: memuat / ada data / tabel belum aktif di database ini / gagal dimuat. */
type Q<T> = { s: "loading" } | { s: "ok"; v: T } | { s: "off" } | { s: "err" };
const LOADING = { s: "loading" } as const;
const qOf = <T,>(r: { error: any; data: any }, map: (d: any) => T): Q<T> => (r.error ? (isMissingTable(r.error) ? { s: "off" } : { s: "err" }) : { s: "ok", v: map(r.data) });

type Phst = { order: Row; tugas: string | null; situasi: string | null; siaga: string | null; khusus: Array<{ dep: string; acts: string[] }>; items: Row[] | null } | null;
type Dash = { ready: Q<Row[]>; phst: Q<Phst>; notices: Q<Row[]>; night: Q<Row[]>; tide: Q<Row[]> };
const EMPTY: Dash = { ready: LOADING, phst: LOADING, notices: LOADING, night: LOADING, tide: LOADING };

function wibHour() {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", hour: "2-digit", hour12: false }).format(new Date()));
}
/* Sapaan tetap Bahasa Inggris (keputusan pemilik). Tanggal di bawah sapaan dihapus (2.1.7). */
function greeting() {
  const h = wibHour();
  return h < 11 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}
const nowHmWib = () => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
const addDay = (d: string, n: number) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const timeWib = (iso: string) => dateId(iso, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) + " WIB";
const hm = (t: unknown) => (typeof t === "string" && /^\d{2}:\d{2}/.test(t) ? t.slice(0, 2) + "." + t.slice(3, 5) : "");
const txt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const nf1 = (v: number) => v.toLocaleString("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const deg3 = (v: number) => String(((Math.round(v) % 360) + 360) % 360).padStart(3, "0") + "°";
const sourceLabel = (s: string) => (s === "onboard_gps" ? "GPS kapal" : s === "admin_device_gps" ? "perangkat Admin (proksi)" : s === "demo_fallback" ? "posisi demo (cadangan), bukan GPS kapal" : s);
/** Arah asal angin → nama mata angin (16 arah). */
const POINTS = ["utara", "utara-timur laut", "timur laut", "timur-timur laut", "timur", "timur-tenggara", "tenggara", "selatan-tenggara",
  "selatan", "selatan-barat daya", "barat daya", "barat-barat daya", "barat", "barat-barat laut", "barat laut", "utara-barat laut"];
const pointOf = (deg: number) => POINTS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];

/* ---------- pasang surut & arus (tide_entries; referensi yang dicatat awak, tidak pernah dihitung/ditebak) ---------- */
type TideRef = { row: Row; when: "next" | "last" | "day" };
/** Pasang/surut berikutnya (jam ≥ sekarang, hari ini atau besok) dan arus terakhir hari ini (jam ≤ sekarang), atau
    berikutnya bila belum ada, atau entri arus hari ini tanpa jam. Baris sudah urut tanggal lalu jam. */
function tideSummary(rows: Row[], today: string, nowHm: string): { tide: TideRef | null; arus: TideRef | null } {
  const key = (r: Row) => String(r.entry_date).slice(0, 10) + " " + hm(r.entry_time);
  const now = today + " " + nowHm.replace(":", ".");
  const timed = rows.filter(r => hm(r.entry_time));
  const next = timed.find(r => (r.kind === "pasang" || r.kind === "surut") && key(r) >= now);
  const arusT = timed.filter(r => r.kind === "arus");
  const last = [...arusT].reverse().find(r => String(r.entry_date).slice(0, 10) === today && key(r) <= now);
  const arusNext = arusT.find(r => key(r) > now);
  const arusDay = rows.find(r => r.kind === "arus" && !hm(r.entry_time) && String(r.entry_date).slice(0, 10) === today);
  return {
    tide: next ? { row: next, when: "next" } : null,
    arus: last ? { row: last, when: "last" } : arusNext ? { row: arusNext, when: "next" } : arusDay ? { row: arusDay, when: "day" } : null,
  };
}

/** Kompas kecil: jarum menunjuk haluan; tanpa haluan tidak ada jarum. */
function Compass({ deg, label }: { deg: number | null; label: string }) {
  return <svg viewBox="0 0 64 64" className="dg-compass" role="img" aria-label={label}>
    <circle cx="32" cy="32" r="29" className="dg-compass-ring" />
    <path d="M32 5v5M59 32h-5M32 59v-5M5 32h5" className="dg-compass-tick" />
    <text x="32" y="21" textAnchor="middle" className="dg-compass-n">U</text>
    {deg !== null && <g transform={`rotate(${Math.round(deg * 10) / 10} 32 32)`}>
      <path d="M32 9 L36.5 33 L32 29.5 L27.5 33 Z" className="dg-compass-tip" />
      <path d="M32 55 L27.5 33 L32 36.5 L36.5 33 Z" className="dg-compass-tail" />
    </g>}
    <circle cx="32" cy="32" r="2.6" className="dg-compass-hub" />
  </svg>;
}

export default function DashboardHome({ supabase: sb, unitId, userId, role, greetingName, canAccessClassV, onOpen, komandanPending = 0, onOpenKomandan, viewer }: Props) {
  const navRt = useNav();
  const haluan = useHaluan();
  const sim = navRt.sim;
  const gps = sim || navRt.gps;
  const simOn = !!sim && !!navRt.simSensors;
  const view = simOn && navRt.simSensors ? navRt.simSensors : navRt.sensors;
  const manager = role === "admin" || role === "commander";
  const isViewer = viewer ?? role === "viewer";
  const showReadiness = manager && !isViewer;
  const randu = Math.max(0, Math.floor(Number(komandanPending) || 0));

  /* Tanggal WIB berjalan + jam (untuk pasang surut berikutnya), diperbarui tiap menit. */
  const [today, setToday] = useState(() => todayWib());
  const [nowHm, setNowHm] = useState(() => nowHmWib());
  useEffect(() => {
    const t = window.setInterval(() => { setToday(todayWib()); setNowHm(nowHmWib()); }, 60_000);
    return () => window.clearInterval(t);
  }, []);
  const [data, setData] = useState<Dash>(EMPTY);
  const [tick, setTick] = useState(0);
  const [showNotices, setShowNotices] = useState(false);

  useEffect(() => {
    let live = true;
    setData(EMPTY);
    (async () => {
      const [rr, ord, logs, nt, no, td] = await Promise.all([
        sb.from("readiness_reports").select("personel_status,materiil_status,logistik_status,acknowledged_at").eq("unit_id", unitId).eq("report_date", today).eq("status", "diketahui").limit(200),
        sb.from("phst_daily_orders").select("id,activity_date,duty_officer,readiness_level,situation,main_task").eq("unit_id", unitId).eq("activity_date", today).maybeSingle(),
        sb.from("activity_logs").select("category,title,description,created_at").eq("unit_id", unitId).eq("activity_date", today).in("category", ["A. SITUASI", "B. TUGAS POKOK", "D. KHUSUS"]).order("created_at", { ascending: false }).limit(200),
        sb.from("crew_notices").select("id,title,priority,posted_by_name,created_at,expires_at").eq("unit_id", unitId).order("created_at", { ascending: false }).limit(20),
        sb.from("night_orders").select("id,body,issued_at,issued_by_name").eq("unit_id", unitId).eq("order_date", today).eq("status", "terbit").order("issued_at", { ascending: false }).limit(10),
        sb.from("tide_entries").select("station,entry_date,entry_time,kind,height_m,current_speed_kn,current_dir_deg,source_ref").eq("unit_id", unitId).gte("entry_date", today).lte("entry_date", addDay(today, 1))
          .order("entry_date", { ascending: true }).order("entry_time", { ascending: true, nullsFirst: false }).limit(200),
      ]);
      /* PHST hari ini (sama dengan Jaga Darat): baris terbaru per (bagian, judul); ringkasan dari phst_daily_orders, cadangan dari A/B. */
      const order = !ord.error && ord.data && String(ord.data.activity_date).slice(0, 10) === today ? (ord.data as Row) : null;
      let items: Row[] | null = null;
      if (order) {
        const c = await sb.from("phst_checklist_items").select("sequence_no,scheduled_time,activity_text").eq("unit_id", unitId).eq("daily_order_id", order.id).order("sequence_no", { ascending: true }).limit(100);
        items = c.error ? null : ((c.data || []) as Row[]);
      }
      if (!live) return;
      const latest = new Map<string, Row>();
      for (const r of (logs.error ? [] : logs.data || []) as Row[]) { const k = r.category + "|" + String(r.title || "").trim(); if (!latest.has(k)) latest.set(k, r); }
      const sec = (c: string) => [...latest.values()].filter(r => r.category === c);
      const fromA = (re: RegExp) => txt(sec("A. SITUASI").find(r => re.test(String(r.title || "")))?.description);
      const phst: Q<Phst> = ord.error ? (isMissingTable(ord.error) ? { s: "off" } : { s: "err" }) : {
        s: "ok", v: order ? {
          order, items,
          tugas: txt(order.main_task) ?? txt(sec("B. TUGAS POKOK")[0]?.description),
          situasi: txt(order.situation) ?? fromA(/posisi/i),
          siaga: txt(order.readiness_level) ?? fromA(/siaga/i),
          khusus: sec("D. KHUSUS").map(r => ({ dep: String(r.title || ""), acts: String(r.description || "").split("\n").map(s => s.replace(/^•\s*/, "").trim()).filter(s => s && !/^Kegiatan:?$/i.test(s) && !/^Manajemen risiko:/i.test(s)) })).filter(x => x.acts.length),
        } : null,
      };
      setData({
        ready: qOf(rr, d => (d || []) as Row[]),
        phst,
        notices: qOf(nt, d => (d || []) as Row[]),
        night: qOf(no, d => (d || []) as Row[]),
        tide: qOf(td, d => (d || []) as Row[]),
      });
    })().catch(() => { if (live) setData({ ready: { s: "err" }, phst: { s: "err" }, notices: { s: "err" }, night: { s: "err" }, tide: { s: "err" } }); });
    return () => { live = false; };
  }, [sb, unitId, today, tick]);

  /* ---------- Status Kapal: tingkat terburuk dari laporan kesiapan hari ini yang sudah "Diketahui Komandan" ---------- */
  const ready = data.ready;
  const acked = ready.s === "ok" ? ready.v : [];
  const level = worstReadiness(acked.map(reportOverall));
  const lastAck = acked.map(r => r.acknowledged_at).filter(Boolean).sort().pop() as string | undefined;
  const readyLine = ready.s === "loading" ? "Memuat…" : ready.s === "off" ? "Laporan kesiapan belum aktif di database ini." : ready.s === "err" ? "Status kesiapan tidak dapat dimuat."
    : !acked.length ? "Belum ada laporan kesiapan yang diketahui Komandan hari ini."
      : `Tingkat terburuk dari ${nfId(acked.length)} laporan kesiapan hari ini yang sudah diketahui Komandan.`;

  /* ---------- PHST hari ini ---------- */
  const phst = data.phst.s === "ok" ? data.phst.v : null;
  const phstLoading = data.phst.s === "loading";
  const noPhstText = phstLoading ? "Memuat…" : data.phst.s === "err" ? "PHST hari ini tidak dapat dimuat." : "Belum ada PHST untuk hari ini.";
  const items = phst?.items ?? [];
  const shownItems = items.slice(0, 4);

  /* ---------- Info Navigasi ---------- */
  const gs = sim ? { key: "demo", label: "Simulasi (DEMO)" } : (() => {
    const k = fixState(navRt.gps);
    return { key: k, label: k === "live" ? "Terkini" : k === "proxy" ? "Proksi perangkat Admin" : k === "stale" ? "Data lama" : "Belum ada data" };
  })();
  const depth = view.depth, w = view.weather;
  const hasWeather = !!(w.airTemp || w.humidity || w.pressure || w.windSpeed || w.windDir);

  /* ---------- Hidrografi ---------- */
  const tideRows = data.tide.s === "ok" ? data.tide.v : [];
  const { tide, arus } = useMemo(() => tideSummary(tideRows, today, nowHm), [tideRows, today, nowHm]);
  const tideMsg = data.tide.s === "loading" ? "Memuat…" : data.tide.s === "off" ? "Pasang surut & arus belum aktif di database ini." : data.tide.s === "err" ? "Data pasang surut tidak dapat dimuat." : "";
  const tideSource = txt((tide?.row ?? arus?.row)?.source_ref);
  const tideStation = txt((tide?.row ?? arus?.row)?.station);
  const tideDay = (r: Row) => (String(r.entry_date).slice(0, 10) === today ? "" : " · besok");

  /* ---------- Informasi Umum ---------- */
  const nowMs = Date.now();
  const notices = data.notices.s === "ok" ? data.notices.v.filter(n => !n.expires_at || Date.parse(n.expires_at) > nowMs).slice(0, 2) : [];
  const nights = data.night.s === "ok" ? data.night.v : [];
  const night = nights[0];
  const msg = (q: Q<unknown>, off: string, err: string) => (q.s === "loading" ? "Memuat…" : q.s === "off" ? off : q.s === "err" ? err : "");

  /* Demo web: langsung tampilan Telemetri pada model 3D (keputusan pemilik); kunci tetap agar simulasi otomatis tidak memasang ulang model. */
  const realKey = fixState(navRt.gps);
  const initial3d = IS_WEB_DEMO || sim || realKey === "live" || realKey === "proxy" ? "telemetri" as const : "status" as const;
  const key3d = IS_WEB_DEMO ? "3d-demo" : sim ? "3d-sim" : "3d-real";

  return (
    <div className="dg-dash">
      <section className="dg-titlebar">
        <h1 className="dg-h"><span lang="en">{greeting()}</span>, {greetingName}</h1>
      </section>

      {/* Baris 1: model 3D kapal saja | Status Kapal + Operasi */}
      <section className="dg-dash-top">
        <div className="dg-dash-ship">
          <VesselModel3D supabase={sb} unitId={unitId} userId={userId} role={role} canAccessClassV={canAccessClassV}
            key={key3d} modes={["status", "telemetri"]} initialMode={initial3d} panelCollapsed
            nav={{ gps: navRt.gps, sim: navRt.sim, sensors: navRt.sensors, simSensors: navRt.simSensors }} telemetrySlot={<p className="v3d-note">Kontrol Master GPS dan simulasi ada di kartu Info Navigasi.</p>}
            onExternalMode={(m, partId) => onOpen(m === "tangki" ? "NAVYSTOCK" : m === "jaga" || m === "putar-ulang" || m === "latihan" ? "NAVYLOG" : "NAVYMAINT", partId)}
            className="dg-3d" />
        </div>
        <div className="dg-dash-side">
          <article className="dg-glass dg-card dg-dash-status" aria-labelledby="dg-dash-status-h">
            <div className="dg-card-head">
              <h2 id="dg-dash-status-h" className="dg-h dg-card-title">Status Kapal</h2>
              {lastAck && <span className="dg-dash-meta">Diketahui Komandan · {timeId(lastAck)} WIB</span>}
            </div>
            <div className={"dg-dash-verdict is-" + (level ?? "none")} role="status" aria-live="polite">
              <b className="dg-h">{ready.s === "loading" ? "…" : level ? readinessLabel(level).toUpperCase() : "—"}</b>
              <span>{readyLine}</span>
            </div>
          </article>

          <article className="dg-glass dg-card dg-dash-op" aria-labelledby="dg-dash-op-h">
            <div className="dg-card-head">
              <h2 id="dg-dash-op-h" className="dg-h dg-card-title">Operasi yang Sedang Dilaksanakan</h2>
              {phst && <span className="dg-dash-meta">PHST · {dateId(today)}</span>}
            </div>
            <div className="dg-dash-op-main">
              <span className="dg-eyebrow">Tugas pokok</span>
              <p className="dg-h dg-dash-op-title">{phst?.tugas ?? "—"}</p>
              <p className="dg-dash-op-sub">{phst ? <><span className="dg-dim">Situasi · </span>{phst.situasi ?? "—"}</> : noPhstText}</p>
            </div>
            <div className="dg-grid2 dg-dash-op-grid">
              <div className="dg-well"><span>Tingkat kesiagaan</span><b>{phst?.siaga ?? "—"}</b></div>
              <div className="dg-well"><span>Perwira Jaga</span><b>{txt(phst?.order.duty_officer) ?? "—"}</b></div>
            </div>
          </article>
        </div>
      </section>

      {/* Baris 2: Info Navigasi | Cuaca | Hidrografi */}
      <section className="dg-dash-env">
        <article className="dg-glass dg-card dg-dash-nav" aria-labelledby="dg-dash-nav-h">
          <div className="dg-card-head">
            <div><h2 id="dg-dash-nav-h" className="dg-h dg-card-title">Info Navigasi</h2><div className="dg-sub">GPS · gyro · echo sounder</div></div>
            <span className={"dg-pill dg-pill-" + gs.key}><i />{navRt.gpsError && !sim ? "Tidak dapat dimuat" : gs.label}</span>
          </div>
          <div className="dg-dash-wells">
            <div className="dg-well">
              <span>{sim ? "Posisi simulasi (DEMO)" : "Posisi"}</span>
              <b className="dg-dash-pos">{gps ? <><span>{latLonDms(gps.latitude, "LU", "LS")}</span><span>{latLonDms(gps.longitude, "BT", "BB")}</span></> : "—"}</b>
              {!sim && <small>{navRt.gps ? timeWib(navRt.gps.position_at) + (navRt.gps.source ? " · " + sourceLabel(navRt.gps.source) : "") : "Belum ada data posisi"}</small>}
            </div>
            <div className="dg-well dg-dash-hdg">
              <span>Haluan{haluan.kind === "demo" && <SimNmeaChip />}</span>
              <div className="dg-dash-hdg-row">
                <b>{haluan.value}</b>
                <Compass deg={haluan.deg} label={haluan.deg === null ? "Kompas: belum ada data haluan" : "Kompas haluan " + haluan.value} />
              </div>
              {haluan.note && <small>{haluan.note}</small>}
            </div>
            <div className="dg-well">
              <span>Cepat · SOG</span>
              <b>{gps?.speed_knots != null ? <>{nf1(gps.speed_knots)}<em className="dg-unit">knot</em></> : "—"}</b>
            </div>
            <div className="dg-well">
              <span>Kedalaman{simOn && <SimNmeaChip />}</span>
              <b>{depth ? <>{nf1(depth.value)}<em className="dg-unit">meter</em></> : "—"}</b>
              {!simOn && <small>{depth ? "Echo sounder · " + timeWibSec(depth.at) : "Belum ada data ≤ 10 menit"}</small>}
            </div>
          </div>
          <div className="dg-dash-navfoot">
            <NavControls />
            <NavMapButton className="dg-btn dg-dash-mapbtn" label="Buka peta" />
          </div>
        </article>

        <article className="dg-glass dg-card dg-dash-wx" aria-labelledby="dg-dash-wx-h">
          <div className="dg-card-head">
            <div><h2 id="dg-dash-wx-h" className="dg-h dg-card-title">Cuaca</h2><div className="dg-sub">Angin · barometer · suhu &amp; kelembapan</div></div>
            {simOn && <SimNmeaChip />}
          </div>
          <div className="dg-well dg-dash-cond"><span>Kondisi cuaca</span><b>—</b><small>Belum ada sumber data kondisi cuaca.</small></div>
          <div className="dg-dash-wells">
            <div className="dg-well">
              <span>Angin (arah · cepat)</span>
              <b>{w.windDir || w.windSpeed ? <><span className="dg-nw">{w.windDir ? deg3(w.windDir.value) : "—"} ·</span> <span className="dg-nw">{w.windSpeed ? <>{nf1(w.windSpeed.value)}<em className="dg-unit">kn</em></> : "—"}</span></> : "—"}</b>
              {w.windDir && <small>Dari {pointOf(w.windDir.value)}</small>}
            </div>
            <div className="dg-well"><span>Tekanan udara</span><b>{w.pressure ? <>{nf1(w.pressure.value)}<em className="dg-unit">hPa</em></> : "—"}</b></div>
            <div className="dg-well"><span>Suhu udara luar</span><b>{w.airTemp ? <>{nf1(w.airTemp.value)}<em className="dg-unit">°C</em></> : "—"}</b></div>
            <div className="dg-well"><span>Kelembapan udara</span><b>{w.humidity ? <>{nfId(w.humidity.value)}<em className="dg-unit">%</em></> : "—"}</b></div>
          </div>
          {!simOn && <p className="dg-note">{hasWeather ? "Stasiun cuaca" + (w.at ? " · " + timeWibSec(w.at) : "") : navRt.sensorsState === "error" ? "Data sensor tidak dapat dimuat saat ini." : "Belum ada data stasiun cuaca ≤ 10 menit."}</p>}
        </article>

        <article className="dg-glass dg-card dg-dash-hydro" aria-labelledby="dg-dash-hydro-h">
          <div className="dg-card-head">
            <div><h2 id="dg-dash-hydro-h" className="dg-h dg-card-title">Hidrografi</h2><div className="dg-sub">Pasang surut &amp; arus</div></div>
          </div>
          <div className="dg-dash-wells is-stack">
          <div className="dg-well">
            <span>{tide ? (tide.row.kind === "pasang" ? "Pasang" : "Surut") + " berikutnya" : "Pasang / surut berikutnya"}</span>
            <b>{tide ? <>{num(tide.row.height_m) !== null ? <>{nfId(num(tide.row.height_m), 2)}<em className="dg-unit">meter</em></> : "—"}</> : "—"}</b>
            <small>{tide ? "Pukul " + hm(tide.row.entry_time) + " WIB" + tideDay(tide.row) : tideMsg || "Belum ada data pasang surut berikutnya."}</small>
          </div>
          <div className="dg-well">
            <span>{arus ? (arus.when === "last" ? "Arus terakhir" : arus.when === "next" ? "Arus berikutnya" : "Arus hari ini") : "Arus"}</span>
            <b>{arus ? <><span className="dg-nw">{num(arus.row.current_speed_kn) !== null ? <>{nfId(num(arus.row.current_speed_kn), 1)}<em className="dg-unit">kn</em></> : "—"} ·</span> <span className="dg-nw">{num(arus.row.current_dir_deg) !== null ? deg3(num(arus.row.current_dir_deg)!) : "—"}</span></> : "—"}</b>
            <small>{arus ? (hm(arus.row.entry_time) ? "Pukul " + hm(arus.row.entry_time) + " WIB" + tideDay(arus.row) : "Tanpa jam") : tideMsg || "Belum ada data arus."}</small>
          </div>
          </div>
          {(tideStation || tideSource) && <p className="dg-note">{[tideStation, tideSource ? "Sumber: " + tideSource : null].filter(Boolean).join(" · ")}</p>}
        </article>
      </section>

      {/* Baris 3: Informasi Umum */}
      <section className="dg-glass dg-card dg-dash-info" aria-labelledby="dg-dash-info-h">
        <div className="dg-card-head">
          <h2 id="dg-dash-info-h" className="dg-h dg-card-title">Informasi Umum</h2>
          <button type="button" className="dg-dash-link" onClick={() => { requestArchiveTab("dokumen"); onOpen("NAVYDOCS"); }}>Lihat arsip</button>
        </div>
        <div className="dg-dash-info-grid">
          <article className="dg-dash-item" aria-labelledby="dg-dash-news-h">
            <h3 id="dg-dash-news-h" className="dg-h">Informasi / Berita</h3>
            {notices.length ? <ul className="dg-dash-news">{notices.map(n => <li key={n.id}>
              <b>{n.priority === "penting" && <span className="dg-ops-flag">Penting</span>}{n.title}</b>
              <small>{txt(n.posted_by_name) ?? "—"} · {timeWib(n.created_at)}</small>
            </li>)}</ul> : <><p className="dg-dash-none">—</p><p className="dg-note">{msg(data.notices, "Pengumuman belum aktif di database ini.", "Pengumuman tidak dapat dimuat.") || "Belum ada pengumuman."}</p></>}
            {data.notices.s !== "off" && <button type="button" className="dg-dash-link" aria-expanded={showNotices} aria-controls="dg-dash-notices"
              onClick={() => { if (showNotices) setTick(t => t + 1); setShowNotices(v => !v); }}>{showNotices ? "Tutup daftar pengumuman" : "Semua pengumuman"}</button>}
          </article>

          <article className="dg-dash-item" aria-labelledby="dg-dash-phst-h">
            <h3 id="dg-dash-phst-h" className="dg-h">PHST</h3>
            {phst && shownItems.length ? <ol className="dg-dash-sched">{shownItems.map((it, i) => <li key={i}><time>{hm(it.scheduled_time) || "—"}</time><span>{it.activity_text}</span></li>)}</ol>
              : <><p className="dg-dash-none">—</p><p className="dg-note">{!phst ? noPhstText : phst.items === null ? "Jadwal PHST tidak dapat dimuat." : "PHST hari ini tidak memiliki jadwal Bagian C."}</p></>}
            {items.length > shownItems.length && <button type="button" className="dg-dash-link" onClick={() => onOpen("NAVYLOG")}>+{nfId(items.length - shownItems.length)} kegiatan lain di Logbook</button>}
            {phst && <small className="dg-dash-item-foot">Perwira Jaga {txt(phst.order.duty_officer) ?? "—"} · berlaku {dateId(today)}</small>}
          </article>

          <article className="dg-dash-item" aria-labelledby="dg-dash-night-h">
            <h3 id="dg-dash-night-h" className="dg-h">Perintah Malam</h3>
            {night ? <p className="dg-dash-body">{String(night.body || "").trim() || "—"}</p>
              : <><p className="dg-dash-none">—</p><p className="dg-note">{msg(data.night, "Perintah Malam belum aktif di database ini.", "Perintah Malam tidak dapat dimuat.") || "Belum ada Perintah Malam terbit untuk hari ini."}</p></>}
            {night && <small className="dg-dash-item-foot">{txt(night.issued_by_name) ?? "—"} · terbit {night.issued_at ? timeId(night.issued_at) + " WIB" : "—"}{nights.length > 1 ? ` · +${nights.length - 1} adendum` : ""}</small>}
          </article>

          <article className="dg-dash-item is-khusus" aria-labelledby="dg-dash-khusus-h">
            <h3 id="dg-dash-khusus-h" className="dg-h">Perintah Khusus</h3>
            {phst && phst.khusus.length ? <ul className="dg-dash-khusus">{phst.khusus.map(k => <li key={k.dep}><em>{depLabel(k.dep) || k.dep}</em> {k.acts.join(" · ")}</li>)}</ul>
              : <><p className="dg-dash-none">—</p><p className="dg-note">{!phst ? noPhstText : "Tidak ada kegiatan khusus tertulis di PHST hari ini."}</p></>}
            {phst && phst.khusus.length > 0 && <small className="dg-dash-item-foot">PHST Bagian D · {dateId(today)}</small>}
          </article>
        </div>
      </section>

      {showNotices && <section id="dg-dash-notices" className="dg-dash-notices">
        <CrewNotices supabase={sb} unitId={unitId} userId={userId} role={role} viewer={isViewer} />
      </section>}

      {/* Baris 4 (bawah): notifikasi */}
      {(randu > 0 || showReadiness) && <section className="dg-dash-alerts" aria-label="Notifikasi">
        {randu > 0 && (
          <div className="dg-glass dg-randu-tile">
            <b className="dg-h dg-randu-count" aria-hidden="true">{nfId(randu)}</b>
            <div className="dg-randu-text" role="status" aria-live="polite">
              <strong>Logbook menunggu Komandan Randu</strong>
              <small>{randu} hari siap diperiksa Komandan</small>
            </div>
            {onOpenKomandan && <button type="button" className="dg-btn dg-btn-accent" onClick={onOpenKomandan} aria-label="Buka tampilan Komandan di Logbook">Buka</button>}
          </div>
        )}
        {showReadiness && <ReadinessTile supabase={sb} unitId={unitId} onOpen={() => { requestOpsTab("NAVYMAINT", "kesiapan"); onOpen("NAVYMAINT"); }} />}
      </section>}

      <p className="dg-foot">Semua angka dibaca langsung dari database sesuai hak akses akun ini. “—” berarti belum ada data; tidak ada nilai yang dikarang.</p>
    </div>
  );
}
