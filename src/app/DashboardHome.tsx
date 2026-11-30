"use client";
import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NavControls, fixState, useNav, useHaluan } from "./NavRuntime";
import { SensorReadout } from "./SensorReadout";
import { depLabel, latLonDm, todayWib } from "./displayId";
import { STOCK_GROUPS, groupOf, groupsForClasses, type StockGroup } from "./stockGroups";
import { IS_WEB_DEMO } from "./demo/mode";
import NavMapButton from "./NavMap";
import { requestArchiveTab } from "./ArchiveCenter";
import CrewNotices from "./CrewNotices";
import { ReadinessTile, requestOpsTab } from "./Readiness";
import "./styles/dashboard.css";
const VesselModel3D = dynamic(() => import("./VesselModel3D"), { ssr: false, loading: () => <div className="dg-3d-loading">Memuat model 3D…</div> });

/* Dasbor — dark glass. Setiap angka dibaca dari Supabase sesuai RLS akun yang masuk;
   yang tidak ada tampil "—". Tidak ada nilai yang dikarang. Hitungan harian = hari ini (WIB). */

type Row = Record<string, any>;
type Props = {
  supabase: SupabaseClient;
  unitId: string;
  userId: string;
  role: string;
  greetingName: string;
  isAdmin: boolean;
  canAccessClassV: boolean;
  supplyRows: Row[];
  onOpen: (moduleId: string, partId?: string) => void;
  onEditSupply: (item: Row) => void;
  /** Jumlah hari logbook yang siap di-Randu (hanya diisi untuk admin/komandan). Ubin tampil bila > 0. */
  komandanPending?: number;
  /** Membuka Logbook pada tampilan Komandan. */
  onOpenKomandan?: () => void;
  /** profiles.stock_classes akun ini; kelompok di luar daftar tampil terkunci (RLS tetap penentu akhir). */
  allowedClasses?: string[] | null;
  /** Pesan hasil aksi shell (mis. modal tangki) agar terlihat di Dasbor. */
  notice?: string;
  /** Mode Peninjau (2.1.5): kartu Pengumuman hanya baca, ubin Kesiapan Kapal disembunyikan. Bawaan: role === "viewer". */
  viewer?: boolean;
};

const DEPTS = ["OPS", "SIN", "EKA", "LOG"] as const;
const OPEN_FAULT = ["reported", "in_progress"];
const UNGROUPED = "_none";

function wibHour() {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", hour: "2-digit", hour12: false }).format(new Date()));
}
/* Sapaan tetap Bahasa Inggris (keputusan pemilik). */
function greeting() {
  const h = wibHour();
  return h < 11 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}
const longDate = () => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());
const timeWib = (iso: string) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso)) + " WIB";

/** Barang amunisi (kelas V) — hanya untuk akun berhak; RLS juga menyaring. */
const isAmmo = (r: Row) => String(r?.supply_class ?? "").toUpperCase().trim() === "V" || groupOf(r) === "amunisi";

/** Akses tampilan kelompok: Amunisi disembunyikan bila tidak berhak; kelompok lain di luar profiles.stock_classes terkunci. */
function groupAccess(g: StockGroup, manager: boolean, classV: boolean, allowed: string[] | null | undefined): "open" | "locked" | "hidden" {
  if (g.restricted) return classV && (manager || !allowed || allowed.includes(g.supplyClass)) ? "open" : "hidden";
  if (manager || !allowed) return "open";
  const ok = groupsForClasses(allowed).some(x => x.id === g.id) || (g.id === "suku_cadang" && allowed.includes("IV"));
  return ok ? "open" : "locked";
}

const num = (v: any) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const fmtInt = (v: number | null) => (v === null ? "—" : v.toLocaleString("id-ID"));

type Gps = { position_at: string; latitude: number; longitude: number; speed_knots: number | null; course_degrees: number | null; source: string | null; accuracy_m: number | null } | null;
function gpsState(g: Gps): { key: "live" | "proxy" | "stale" | "none" | "demo"; label: string } {
  const k = fixState(g);
  return { key: k, label: k === "live" ? "Terkini" : k === "proxy" ? "Proksi perangkat Admin" : k === "stale" ? "Data lama" : "Belum ada data" };
}
const sourceLabel = (s: string) => (s === "onboard_gps" ? "GPS kapal" : s === "admin_device_gps" ? "perangkat Admin (proksi)" : s === "demo_fallback" ? "posisi demo (cadangan), bukan GPS kapal" : s);

function Gauge({ pct, tone, label }: { pct: number | null; tone: string; label: string }) {
  return (
    <svg viewBox="0 0 120 70" className="dg-gauge" role="img" aria-label={label}>
      <path d="M12 62 A48 48 0 0 1 108 62" pathLength={100} className="dg-gauge-track" />
      {pct !== null && pct > 0 && <path d="M12 62 A48 48 0 0 1 108 62" pathLength={100} className="dg-gauge-fill" style={{ stroke: tone, strokeDasharray: `${Math.min(100, pct)} 100` }} />}
    </svg>
  );
}

export default function DashboardHome({ supabase: sb, unitId, userId, role, greetingName, isAdmin, canAccessClassV, supplyRows, onOpen, onEditSupply, komandanPending = 0, onOpenKomandan, allowedClasses, notice, viewer }: Props) {
  const navRt = useNav();
  /* 2.1.5: haluan dari gyro kapal (≤ 120 s) atau, saat simulasi, dari kalimat NMEA simulasi $HEHDT (berlabel); selain itu "—".
     COG tidak pernah dipakai. Kedalaman/cuaca (SensorReadout) mengikuti simulasi dengan label "SIMULASI NMEA". */
  const haluan = useHaluan();
  const gpsErr = !!navRt.gpsError;
  const sim = navRt.sim;
  const gps: Gps = sim || navRt.gps;
  const [gpsCount, setGpsCount] = useState<number | null>(null);
  const [items, setItems] = useState<Row[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number | null>>({});
  const [phst, setPhst] = useState<Row | null | undefined>(undefined);
  const manager = role === "admin" || role === "commander";
  /* Tanggal WIB berjalan: hitungan "Hari ini" dan PHST dimuat ulang saat lewat tengah malam WIB walau Dasbor tetap terbuka. */
  const [today, setToday] = useState(() => todayWib());
  useEffect(() => {
    const t = window.setInterval(() => setToday(todayWib()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    let live = true;
    const head = (t: string) => sb.from(t).select("*", { count: "exact", head: true }).eq("unit_id", unitId);
    (async () => {
      const [gc, inv, per, prof, mov, chk, faults, watch, order, logs, runs, docs] = await Promise.all([
        head("vessel_gps_positions"),
        sb.from("inventory_items").select("id,category,supply_class,department_code").eq("unit_id", unitId).eq("is_active", true).limit(2000),
        sb.rpc("personnel_directory", {}, { count: "exact", head: true }),
        head("profiles"),
        head("stock_movements"),
        head("checklists").eq("is_active", true),
        head("maintenance_records").in("status", OPEN_FAULT),
        head("daily_watch_reports").neq("status", "draft").is("approved_at", null),
        sb.from("phst_daily_orders").select("duty_officer,readiness_level").eq("unit_id", unitId).eq("activity_date", today).maybeSingle(),
        head("activity_logs").eq("activity_date", today).neq("category", "PHST META"),
        head("checklist_runs").eq("duty_date", today),
        head("archive_documents") // dokumen Pusat Arsip yang terlihat oleh akun ini (RLS sifat); "—" bila tabel belum ada
      ]);
      if (!live) return;
      setGpsCount(gc.error ? null : gc.count ?? 0);
      setItems(inv.error ? null : (inv.data || []).filter((r: Row) => canAccessClassV || !isAmmo(r)));
      const c = (r: { error: any; count: number | null }) => (r.error ? null : r.count ?? 0);
      setCounts({ personnel: c(per), accounts: c(prof), movements: c(mov), checklists: c(chk), faults: c(faults), watch: c(watch), logs: c(logs), runs: c(runs), docs: c(docs) });
      setPhst(order.error ? undefined : order.data || null);
    })();
    return () => { live = false; };
  }, [sb, unitId, canAccessClassV, today]);

  /* stok per kelompok (bukan per kelas) */
  const byGroup = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of items || []) { const k = groupOf(r) ?? UNGROUPED; m[k] = (m[k] || 0) + 1; }
    return m;
  }, [items]);
  const groupRows = useMemo(() => {
    const rows = STOCK_GROUPS.map(g => ({ g, access: groupAccess(g, manager, canAccessClassV, allowedClasses) }))
      .filter(x => x.access !== "hidden")
      .map(x => ({ id: x.g.id as string, label: x.g.label, n: byGroup[x.g.id] || 0, locked: x.access === "locked" }));
    /* Sama dengan StockWorkspace: barang tanpa kelompok hanya terlihat oleh Admin/Komandan. */
    if (manager && byGroup[UNGROUPED]) rows.push({ id: UNGROUPED, label: "Belum dikelompokkan", n: byGroup[UNGROUPED], locked: false });
    return rows;
  }, [byGroup, manager, canAccessClassV, allowedClasses]);
  const ammoShown = groupRows.some(r => r.id === "amunisi");
  const maxGroup = Math.max(1, ...groupRows.filter(r => !r.locked).map(r => r.n));
  const filledGroups = groupRows.filter(r => r.id !== UNGROUPED && !r.locked && r.n > 0).length;
  const byDept = useMemo(() => {
    const m: Record<string, { n: number; groups: Set<string> }> = {};
    for (const d of DEPTS) m[d] = { n: 0, groups: new Set() };
    for (const r of items || []) { const d = String(r.department_code || "").toUpperCase(); if (m[d]) { m[d].n++; const k = groupOf(r); if (k) m[d].groups.add(k); } }
    return m;
  }, [items]);

  const tanks = (["BBM", "Air Tawar"] as const).map(cat => {
    const it = supplyRows.find(r => r.category === cat);
    const cap = num(it?.capacity_liters), stock = num(it?.stock_ready);
    const pct = it && cap && cap > 0 && stock !== null ? Math.max(0, Math.min(100, Math.round((stock / cap) * 100))) : null;
    const tone = pct === null ? "" : pct < 15 ? "var(--dg-bad)" : pct < 30 ? "var(--dg-warn)" : cat === "BBM" ? "var(--dg-ok)" : "var(--dg-info)";
    return { cat, label: cat === "BBM" ? "Bahan Bakar (HSD)" : "Air Tawar", it, cap, stock, pct, tone };
  });
  const lowTank = tanks.filter(t => t.pct !== null).sort((a, b) => (a.pct! - b.pct!))[0];

  const gsReal = gpsState(navRt.gps);
  const gs = sim ? { key: "demo" as const, label: "Simulasi (DEMO)" } : gpsState(navRt.gps);
  const env = process.env.NEXT_PUBLIC_VERCEL_ENV;
  const envLabel = IS_WEB_DEMO ? "Demo web (data fiktif)" : env === "production" ? "Produksi" : env === "preview" ? "Pratinjau (Preview)" : env === "development" || process.env.NODE_ENV === "development" ? "Lokal (dev)" : "—";
  const v = (k: string) => (counts[k] === undefined ? "…" : counts[k] === null ? "—" : fmtInt(counts[k] as number));
  const randu = Math.max(0, Math.floor(Number(komandanPending) || 0));
  /* 2.1.5: ubin "Kesiapan Kapal" untuk Komandan/Admin (bukan peninjau). */
  const isViewer = viewer ?? role === "viewer";
  const showReadiness = manager && !isViewer;

  /* Demo web: langsung tampilan Telemetri, tanpa kartu sambutan (keputusan pemilik, 30 Nov 2026);
     kunci tetap agar simulasi otomatis tidak memasang ulang model. */
  const modes3d = ["status", "telemetri"] as const;
  const initial3d = IS_WEB_DEMO || sim || gsReal.key === "live" || gsReal.key === "proxy" ? "telemetri" as const : "status" as const;
  const key3d = IS_WEB_DEMO ? "3d-demo" : sim ? "3d-sim" : "3d-real";

  return (
    <div className="dg-dash">
      <section className="dg-titlebar">
        <div>
          <h1 className="dg-h"><span lang="en">{greeting()}</span>, {greetingName}</h1>
          <p>Ringkasan KRI ALAMANG-644 · {longDate()}</p>
        </div>
        {(randu > 0 || showReadiness) && <div className="dg-ops-tiles">
        {randu > 0 && (
          <div className="dg-glass dg-randu-tile">
            <b className="dg-h dg-randu-count" aria-hidden="true">{fmtInt(randu)}</b>
            <div className="dg-randu-text" role="status" aria-live="polite">
              <strong>Logbook menunggu Komandan Randu</strong>
              <small>{randu} hari siap diperiksa Komandan</small>
            </div>
            {onOpenKomandan && <button type="button" className="dg-btn dg-btn-accent" onClick={onOpenKomandan} aria-label="Buka tampilan Komandan di Logbook">Buka</button>}
          </div>
        )}
        {showReadiness && <ReadinessTile supabase={sb} unitId={unitId} onOpen={() => { requestOpsTab("NAVYMAINT", "kesiapan"); onOpen("NAVYMAINT"); }} />}
        </div>}
      </section>

      {notice ? <p className="dg-note dg-notice" role="status">{notice}</p> : null}

      <section className="dg-row">
        <article className="dg-glass dg-card dg-identity">
          <div className="dg-card-head">
            <div>
              <div className="dg-eyebrow">Identitas kapal</div>
              <h2 className="dg-h dg-ship-name">KRI ALAMANG-644</h2>
              <div className="dg-sub">Lambung baja kekuatan tinggi · bangunan atas aluminium</div>
            </div>
            <span className="dg-sub dg-hint">Klik bagian kapal untuk detail · seret untuk memutar</span>
          </div>
          <VesselModel3D supabase={sb} unitId={unitId} userId={userId} role={role} canAccessClassV={canAccessClassV}
            key={key3d} modes={[...modes3d]} initialMode={initial3d} panelCollapsed
            nav={{ gps: navRt.gps, sim: navRt.sim, sensors: navRt.sensors, simSensors: navRt.simSensors }} telemetrySlot={<p className="v3d-note">Kontrol Master GPS dan simulasi ada di kartu Telemetri.</p>}
            onExternalMode={(m, partId) => onOpen(m === "tangki" ? "NAVYSTOCK" : m === "jaga" || m === "putar-ulang" || m === "latihan" ? "NAVYLOG" : "NAVYMAINT", partId)}
            className="dg-3d" />
          <div className="dg-specs">
            <div className="dg-well"><span>Panjang (LOA)</span><b>44,00 m</b></div>
            <div className="dg-well"><span>Lebar · sarat</span><b>7,40 · 1,80 m</b></div>
            <div className="dg-well"><span>Kecepatan</span><b>27 / 24 kn</b></div>
            <div className="dg-well"><span>Mesin</span><b>3 × MAN V12</b></div>
          </div>
        </article>

        <article className="dg-glass dg-card dg-telemetry">
          <div className="dg-card-head">
            <h2 className="dg-h dg-card-title">Telemetri</h2>
            <span className={"dg-pill dg-pill-" + gs.key}><i />{gpsErr ? "Tidak dapat dimuat" : gs.label}</span>
          </div>
          <div className="dg-grid2">
            <div className="dg-well dg-span2"><span>{sim ? "Posisi simulasi (DEMO)" : "Posisi"}{gps && !sim ? " · " + timeWib(gps.position_at) : ""}</span><b className="dg-mono">{gps ? `${latLonDm(gps.latitude, "U", "S")}  ${latLonDm(gps.longitude, "T", "B")}` : "—"}</b></div>
            <div className="dg-well"><span>SOG</span><b>{gps?.speed_knots != null ? gps.speed_knots.toLocaleString("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " kn" : "—"}</b></div>
            <div className="dg-well"><span>COG</span><b>{gps?.course_degrees != null ? String(Math.round(gps.course_degrees)).padStart(3, "0") + "°" : "—"}</b></div>
            <div className="dg-well dg-span2"><span>{haluan.label}</span><b>{haluan.value}</b>{sim && <small>{haluan.note}</small>}</div>
          </div>
          <SensorReadout showHeading={false} />
          <p className="dg-note">{sim ? "Haluan, kedalaman dan cuaca dari kalimat NMEA simulasi ($HEHDT, $SDDPT/$SDDBT, $WIMDA); haluan nyata memerlukan gyro/AHRS. " : haluan.kind === "gyro" ? "Haluan dari gyro kapal (≤ 2 menit); COG terpisah. " : "Haluan memerlukan gyro/AHRS; COG bukan haluan. "}{gpsCount === null ? "" : `${fmtInt(gpsCount)} posisi tersimpan`}{!sim && navRt.gps?.source ? `, sumber terakhir: ${sourceLabel(navRt.gps.source)}.` : "."}{sim ? " Nilai di atas berasal dari simulasi, bukan GPS kapal, dan tidak disimpan." : ""}</p>
          <NavControls />
          <div className="dg-btn-row">
            <NavMapButton className="dg-btn dg-btn-block" label="Buka peta" />
            <button type="button" className="dg-btn dg-btn-block" onClick={() => onOpen("NAVYLOG")}>Jejak di Logbook</button>
          </div>
        </article>
      </section>

      <section className="dg-row dg-kpis">
        <button type="button" className="dg-glass dg-card dg-kpi" onClick={() => onOpen("NAVYCREW")}><span>Personel</span><b className="dg-h">{v("personnel")}</b><small>terdaftar{counts.accounts != null ? ` · ${fmtInt(counts.accounts as number)} akun aplikasi` : ""}</small></button>
        <button type="button" className="dg-glass dg-card dg-kpi" onClick={() => onOpen("NAVYSTOCK")}><span>Item stok</span><b className="dg-h">{items ? fmtInt(items.length) : "—"}</b><small>{items ? `${filledGroups} kelompok terisi` : "—"}{counts.movements != null ? ` · ${fmtInt(counts.movements as number)} transaksi` : ""}</small></button>
        <button type="button" className="dg-glass dg-card dg-kpi" onClick={() => onOpen("NAVYLOG")}><span>Log aktivitas</span><b className="dg-h">{v("logs")}</b><small>Hari ini</small></button>
        <button type="button" className="dg-glass dg-card dg-kpi" onClick={() => onOpen("NAVYLOG")}><span>Ceklis</span><b className="dg-h">{v("checklists")}</b><small>templat · {v("runs")} dijalankan hari ini</small></button>
        <button type="button" className="dg-glass dg-card dg-kpi" onClick={() => { requestArchiveTab("dokumen"); onOpen("NAVYDOCS"); }}><span>Arsip dokumen</span><b className="dg-h">{v("docs")}</b><small>surat, laporan &amp; file kapal</small></button>
      </section>

      {/* 2.1.5: Pengumuman untuk seluruh awak (tabel crew_notices; "—"/pesan bila belum aktif). */}
      <section className="dg-row">
        <CrewNotices supabase={sb} unitId={unitId} userId={userId} role={role} viewer={isViewer} />
      </section>

      <section className="dg-row">
        <article className="dg-glass dg-card dg-third">
          <h2 className="dg-h dg-card-title">Tangki</h2>
          <div className="dg-tanks">
            {tanks.map(t => {
              const editable = isAdmin && !!t.it;
              const body = <>
                <div className="dg-gauge-wrap"><Gauge pct={t.pct} tone={t.tone} label={`${t.label}, ${t.pct === null ? "belum ada pembacaan" : t.pct + " persen"}`} /><b>{t.pct === null ? "—" : t.pct + "%"}</b></div>
                <div className="dg-tank-name">{t.label}</div>
                <small>{t.stock !== null && t.it ? fmtInt(t.stock) + "\u00a0L · " : ""}kapasitas {t.cap ? fmtInt(t.cap) + "\u00a0L" : "—"}</small>
              </>;
              return editable
                ? <button type="button" key={t.cat} className="dg-tank dg-tank-edit" onClick={() => onEditSupply(t.it!)} title="Perbarui hasil sounding" aria-label={`Perbarui hasil sounding ${t.label}`}>{body}</button>
                : <div key={t.cat} className="dg-tank">{body}</div>;
            })}
          </div>
          <p className="dg-note">{tanks.every(t => t.pct === null) ? "Belum ada pembacaan level tangki." : "Kuning di bawah 30%, merah di bawah 15%."}{isAdmin && tanks.some(t => t.it) ? " Ketuk tangki untuk memperbarui hasil sounding." : ""}</p>
        </article>

        <article className="dg-glass dg-card dg-third">
          <h2 className="dg-h dg-card-title">Stok per kelompok</h2>
          <div className="dg-bars dg-groups">
            {groupRows.map(r => (
              <div key={r.id} className="dg-bar-row">
                <span>{r.label}</span>
                <span className="dg-bar">{!r.locked && r.n > 0 && <i style={{ width: Math.max(4, Math.round((r.n / maxGroup) * 100)) + "%" }} />}</span>
                <b className={r.locked || !r.n ? "dg-dim" : ""} aria-label={r.locked ? "Tidak ada akses" : undefined}>{r.locked ? "🔒" : items ? fmtInt(r.n) : "—"}</b>
              </div>
            ))}
          </div>
          <p className="dg-note">{ammoShown ? "Amunisi berakses terbatas: hanya Admin, Komandan atau akun berhak." : "Amunisi tidak ditampilkan: akses terbatas untuk Admin, Komandan atau akun berhak."}</p>
        </article>

        <article className="dg-glass dg-card dg-third">
          <h2 className="dg-h dg-card-title">Status sistem</h2>
          <div className="dg-status">
            <div className="dg-well"><i className={"dg-dot dg-dot-" + (gsReal.key === "live" ? "ok" : gsReal.key === "proxy" ? "info" : gsReal.key === "stale" ? "warn" : "none")} /><span>GPS</span><em>{gpsErr ? "—" : gsReal.key === "live" ? "terkini" : gsReal.key === "proxy" ? "proksi Admin" : gsReal.key === "stale" ? "data lama" : "belum ada data"}</em></div>
            <div className="dg-well"><i className={"dg-dot dg-dot-" + (!lowTank ? "none" : lowTank.pct! < 15 ? "bad" : lowTank.pct! < 30 ? "warn" : "ok")} /><span>Tangki terendah</span><em>{lowTank ? `${lowTank.label} ${lowTank.pct}%` : "—"}</em></div>
            <div className="dg-well"><i className={"dg-dot dg-dot-" + (counts.faults == null ? "none" : counts.faults > 0 ? "bad" : "info")} /><span>Kerusakan terbuka</span><em>{counts.faults == null ? "—" : counts.faults === 0 ? "tidak ada laporan" : fmtInt(counts.faults)}</em></div>
            <div className="dg-well"><i className="dg-dot dg-dot-info" /><span>Lingkungan</span><em>{envLabel}</em></div>
          </div>
        </article>
      </section>

      <section className="dg-row">
        <article className="dg-glass dg-card dg-wide">
          <h2 className="dg-h dg-card-title">Perlu tindakan</h2>
          <div className="dg-grid2">
            <button type="button" className="dg-well dg-action" onClick={() => { requestArchiveTab("jaga"); onOpen("NAVYDOCS"); }}><b className="dg-h">{v("watch")}</b><span>laporan jaga menunggu verifikasi</span></button>
            <button type="button" className="dg-well dg-action" onClick={() => onOpen("NAVYMAINT")}><b className="dg-h">{v("faults")}</b><span>kerusakan terbuka</span></button>
            <button type="button" className="dg-well dg-action" onClick={() => onOpen("NAVYLOG")}><b className="dg-h">{v("runs")}</b><span>ceklis dijalankan hari ini</span></button>
            <button type="button" className="dg-well dg-action" onClick={() => onOpen("NAVYLOG")}><b className="dg-h">{phst === undefined ? "—" : phst ? "Ada" : "—"}</b><span>PHST hari ini{phst?.duty_officer ? ` · Pa Jaga ${phst.duty_officer}` : ""}</span></button>
          </div>
        </article>
        <article className="dg-glass dg-card dg-third">
          <h2 className="dg-h dg-card-title">Departemen</h2>
          <div className="dg-grid2">
            {DEPTS.map(d => {
              const x = byDept[d];
              const groups = STOCK_GROUPS.filter(g => x.groups.has(g.id)).map(g => g.label).join(", ");
              return <div key={d} className="dg-well"><div className="dg-h dg-dept">{depLabel(d)}</div><div className={x.n ? "dg-sub" : "dg-dim"}>{x.n ? `${fmtInt(x.n)} item${groups ? " · " + groups : ""}` : "—"}</div></div>;
            })}
          </div>
        </article>
      </section>

      <p className="dg-foot">Semua angka dibaca langsung dari database sesuai hak akses akun ini. “—” berarti belum ada data; tidak ada nilai yang dikarang.</p>
    </div>
  );
}
