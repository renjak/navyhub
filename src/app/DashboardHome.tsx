"use client";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NavControls, fixState, timeWibSec, useHaluan, useNav } from "./NavRuntime";
import { SimNmeaChip } from "./SensorReadout";
import { dateId, friendlyError, latLonDms, nfId, timeId, todayWib } from "./displayId";
import NavMapButton from "./NavMap";
import { requestArchiveTab } from "./ArchiveCenter";
import CrewNotices from "./CrewNotices";
import { OpsDialog, ReadinessTile, isMissingTable, readinessLabel, reportOverall, requestOpsTab, worstReadiness, type ReadinessLevel } from "./Readiness";
import { SEA_STATES, seaStateFromWaveHeight, simSeaState, type SeaState } from "./nmeaSim";
import "./styles/dashboard.css";
const VesselModel3D = dynamic(() => import("./VesselModel3D"), { ssr: false, loading: () => <div className="dg-3d-loading">Memuat model 3D…</div> });

/* Dasbor (Versi 2.1.7, tata letak menurut gambar acuan pemilik; warna & glassmorphism tetap).
   Baris 1: model 3D kapal murni (tanpa bingkai, panel Telemetri, bilah tampilan, cincin arah atau titik status; sama di
   demo dan setelah login) | Status Kesiapan Kapal + papan
   dua baris "OPERASI : <nama>" / "BINPANG" (satu menyala; diatur manual Komandan/Admin, tidak dari kondisi kapal).
   Baris 2: Info Navigasi | Cuaca (prakiraan BMKG lewat /api/weather) | Hidrografi (pasang surut, arus, keadaan laut).
   Baris 3: Informasi Umum (Berita, PHST, Perintah Malam, Perintah Khusus Komandan). Baris 4: notifikasi.
   Setiap nilai dibaca dari Supabase sesuai RLS akun yang masuk; yang tidak ada tampil "—". Tidak ada nilai yang dikarang,
   tidak ada status LIVE palsu. Simulasi tetap berlabel ("Simulasi (DEMO)", "SIMULASI NMEA", "SIMULASI") dan tidak pernah
   disimpan. Haluan hanya dari gyro (≤ 120 s) atau $HEHDT simulasi; COG tidak pernah dipakai sebagai haluan. Cuaca hanya
   dari BMKG (bukan sensor kapal atau simulasi), dengan atribusi sumber. Papan Komando (public.command_board): semua akun
   unit membaca; hanya Komandan/Admin mengubah (RLS + trigger mengisi nama & waktu); tabel belum ada → "—" tanpa tombol.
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
  /** Mode Peninjau: Pengumuman hanya baca, ubin Kesiapan Kapal dan tombol Ubah disembunyikan. Bawaan: role === "viewer". */
  viewer?: boolean;
};
/** Hasil satu kueri dasbor: memuat / ada data / tabel belum aktif di database ini / gagal dimuat. */
type Q<T> = { s: "loading" } | { s: "ok"; v: T } | { s: "off" } | { s: "err" };
const LOADING = { s: "loading" } as const;
const qOf = <T,>(r: { error: any; data: any }, map: (d: any) => T): Q<T> => (r.error ? (isMissingTable(r.error) ? { s: "off" } : { s: "err" }) : { s: "ok", v: map(r.data) });

type Phst = { order: Row; items: Row[] | null } | null;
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
const num = (v: unknown) => (v === null || v === undefined || v === "" || typeof v === "boolean" || !Number.isFinite(Number(v)) ? null : Number(v));
const nf1 = (v: number) => v.toLocaleString("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const deg3 = (v: number) => String(((Math.round(v) % 360) + 360) % 360).padStart(3, "0") + "°";
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const sourceLabel = (s: string) => (s === "onboard_gps" ? "GPS kapal" : s === "admin_device_gps" ? "perangkat Admin (proksi)" : s === "demo_fallback" ? "posisi demo (cadangan), bukan GPS kapal" : s);
/** Arah asal angin → nama mata angin (16 arah). */
const POINTS = ["utara", "utara-timur laut", "timur laut", "timur-timur laut", "timur", "timur-tenggara", "tenggara", "selatan-tenggara",
  "selatan", "selatan-barat daya", "barat daya", "barat-barat daya", "barat", "barat-barat laut", "barat laut", "utara-barat laut"];
const pointOf = (deg: number) => POINTS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
/** Singkatan mata angin BMKG (N, NNE, …; "U", "TL", … juga diterima) → nama Indonesia. */
const ABBR = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const ABBR_ID = ["U", "UTL", "TL", "TTL", "T", "TG", "TG", "STG", "S", "SBD", "BD", "BBD", "B", "BBL", "BL", "UBL"];
function pointOfText(v: string): string {
  const k = v.trim().toUpperCase();
  const i = ABBR.indexOf(k);
  if (i >= 0) return POINTS[i];
  const j = ABBR_ID.indexOf(k);
  return j >= 0 ? POINTS[j] : v.trim().toLowerCase();
}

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

/* ---------- cuaca BMKG (/api/weather; parsing defensif — bentuk respons dapat berubah) ---------- */
type SeaBmkg = { state: SeaState | null; cat: string | null; lo: number | null; hi: number | null; area: string | null };
type WxData = { desc: string | null; icon: string | null; isDay: boolean | null; t: number | null; hu: number | null; ws: number | null; wdDeg: number | null; wd: string | null; wdId: string | null;
  vs: string | null; place: string | null; at: string | null; tz: string | null; stale: boolean; sea: SeaBmkg | null };
/** err.at = waktu server terakhir benar-benar menghubungi BMKG (checked_at), bila dikirim. */
type Wx = { s: "loading" } | { s: "err"; at: string | null } | { s: "ok"; v: WxData };
/** Kategori gelombang BMKG Maritim → kode WMO (Tenang 0,1–0,5 m … Sangat Ekstrem > 9 m). */
const BMKG_WAVE: Record<string, number> = { "tenang": 2, "rendah": 3, "sedang": 4, "tinggi": 5, "sangat tinggi": 6, "ekstrem": 7, "sangat ekstrem": 8 };
function parseSea(m: unknown): SeaBmkg | null {
  if (!m || typeof m !== "object") return null;
  const o = m as Row;
  if (o.ok === false) return null;
  const cat = txt(o.wave_cat) ?? txt(o.wave_category);
  let lo = num(o.wave_min_m), hi = num(o.wave_max_m) ?? num(o.wave_height_m);
  const desc = txt(o.wave_desc);
  if (hi === null && desc) {
    const ns = (desc.replace(/(\d),(\d)/g, "$1.$2").match(/\d+(?:\.\d+)?/g) || []).map(Number).filter(Number.isFinite);
    if (ns.length) { hi = Math.max(...ns); if (lo === null && ns.length > 1) lo = Math.min(...ns); }
  }
  const code = cat ? BMKG_WAVE[cat.toLowerCase().replace(/\s+/g, " ").trim()] : undefined;
  const given = num(o.sea_state);
  const state = (given !== null && Number.isInteger(given) && given >= 0 && given <= 9 ? SEA_STATES[given] : null)
    ?? seaStateFromWaveHeight(hi) ?? (code !== undefined ? SEA_STATES[code] : null);
  if (!state && !cat) return null;
  return { state, cat, lo, hi, area: txt(o.area) ?? txt(o.name) };
}
function parseWeather(j: unknown): WxData | null {
  if (!j || typeof j !== "object") return null;
  const o = j as Row;
  if (o.ok === false) return null;
  const loc = o.location;
  const place = typeof loc === "string" ? txt(loc)
    : loc && typeof loc === "object" ? ([...new Set([txt(loc.desa), txt(loc.kecamatan)].filter(Boolean))].join(", ") || txt(loc.kotkab)) : null;
  const d: WxData = { desc: txt(o.weather_desc), icon: txt(o.icon), isDay: typeof o.is_day === "boolean" ? o.is_day : null, t: num(o.t), hu: num(o.hu), ws: num(o.ws),
    wdDeg: num(o.wd_deg), wd: txt(o.wd), wdId: txt(o.wd_id), vs: txt(o.vs_text), place, at: txt(o.local_datetime), tz: txt(o.tz), stale: o.stale === true, sea: parseSea(o.marine ?? o.maritime) };
  return d.desc || d.t !== null || d.hu !== null || d.ws !== null ? d : null;
}
/** "2026-11-30 15:00:00" (waktu lokal BMKG; zona dari respons, WIB untuk pangkalan Jakarta) → "15.00 WIB"
    (atau "1 Des 15.00 WIB" bila bukan hari ini). */
function bmkgTime(v: string | null, today: string, tz: string | null): string | null {
  const m = v ? /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/.exec(v) : null;
  if (!m) return null;
  return (m[1] === today ? "" : dateId(m[1], { day: "numeric", month: "short" }) + " ") + m[2] + "." + m[3] + " " + (tz ?? "WIB");
}
type WxKind = "storm" | "rain" | "fog" | "partly" | "cloud" | "sun" | "moon";
/** Ikon dari kode ikon server (bmkg.ts) bila ada, selain itu dari uraian BMKG. Cerah pada malam hari → bulan. */
function wxKind(icon: string | null, desc: string, isDay: boolean | null): WxKind {
  const k: WxKind = icon === "petir" ? "storm" : icon && icon.startsWith("hujan") ? "rain" : icon === "kabut" ? "fog" : icon === "cerah-berawan" ? "partly"
    : icon === "berawan" || icon === "berawan-tebal" ? "cloud" : icon === "cerah" ? "sun"
      : /petir|badai/i.test(desc) ? "storm" : /hujan|gerimis/i.test(desc) ? "rain" : /kabut|kabur|asap/i.test(desc) ? "fog"
        : /cerah\s*berawan/i.test(desc) ? "partly" : /berawan|mendung/i.test(desc) ? "cloud" : /cerah/i.test(desc) ? "sun" : "cloud";
  return isDay === false ? (k === "sun" ? "moon" : k === "partly" ? "cloud" : k) : k;
}
function WxIcon({ kind }: { kind: WxKind }) {
  const cloud = <path d="M17.5 19H8a5 5 0 1 1 1.1-9.88A6 6 0 0 1 20.5 12.5 3.5 3.5 0 0 1 17.5 19Z" />;
  return <svg viewBox="0 0 24 24" className="dg-dash-wxicon" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
    {kind === "moon" && <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />}
    {kind === "sun" && <><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" /></>}
    {kind === "partly" && <><path d="M8.5 3.2v1.6M3.6 8.2h1.6M5 4.7l1.1 1.1M12 4.7l-1.1 1.1" /><path d="M5.6 11.2a3.6 3.6 0 0 1 6.3-3.3" /><path d="M18 20H9.5a4.2 4.2 0 1 1 .9-8.3A5 5 0 0 1 20.6 14 3 3 0 0 1 18 20Z" /></>}
    {kind === "cloud" && cloud}
    {kind === "rain" && <><path d="M17.5 15H8a5 5 0 1 1 1.1-9.88A6 6 0 0 1 20.5 8.5 3.5 3.5 0 0 1 17.5 15Z" /><path d="M8 18l-1 2.5M12 18l-1 2.5M16 18l-1 2.5" /></>}
    {kind === "storm" && <><path d="M17.5 14H8a5 5 0 1 1 1.1-9.88A6 6 0 0 1 20.5 7.5 3.5 3.5 0 0 1 17.5 14Z" /><path d="M12.5 14l-2 4h3l-2 4" /></>}
    {kind === "fog" && <><path d="M4 9h16M3 13h18M5 17h14" /></>}
  </svg>;
}

/* ---------- keadaan laut: batang 0–9 bergradasi hijau → merah (token status yang ada: ok → warn → bad) ---------- */
const mixRgb = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const SEA_COL = SEA_STATES.map(s => {
  const ok = [52, 211, 153], warn = [245, 181, 68], bad = [255, 90, 95], u = s.code / 9;
  return "rgb(" + (u <= 0.5 ? mixRgb(ok, warn, u / 0.5) : mixRgb(warn, bad, (u - 0.5) / 0.5)).join(",") + ")";
});
const nfm = (v: number) => nfId(v, 2);
const waveRange = (lo: number | null, hi: number | null) => (hi === null ? (lo === null ? null : "> " + nfm(lo) + " m") : lo === null || lo === hi ? nfm(hi) + " m" : nfm(lo) + "–" + nfm(hi) + " m");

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

/** Ikon tingkat kesiapan (bentuk berbeda per tingkat, bukan hanya warna). */
function LevelIcon({ level }: { level: ReadinessLevel }) {
  return <svg viewBox="0 0 48 48" className="dg-dash-verdict-icon" aria-hidden="true">
    <circle cx="24" cy="24" r="22" />
    {level === "siap" && <path d="M14 24.5l6.5 6.5L34 17.5" />}
    {level === "siap_terbatas" && <path d="M24 13v14M24 33.5v1.5" />}
    {level === "tidak_siap" && <path d="M16.5 16.5l15 15M31.5 16.5l-15 15" />}
  </svg>;
}

/** Isi perintah panjang (Perintah Malam, Perintah Khusus): ringkas 7 baris; bila terpotong muncul tombol
    "Tampilkan semua" / "Tutup" (aria-expanded) agar seluruh isi dapat dibaca setiap akun, tanpa dialog. */
function ClampText({ text, label }: { text: string; label: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false), [over, setOver] = useState(false);
  const id = useId();
  useEffect(() => { setOpen(false); }, [text]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => { if (!el.classList.contains("is-open")) setOver(el.scrollHeight - el.clientHeight > 1); };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text]);
  return <>
    <p ref={ref} id={id} className={"dg-dash-body" + (open ? " is-open" : "")}>{text}</p>
    {(over || open) && <button type="button" className="dg-dash-link dg-dash-more" aria-expanded={open} aria-controls={id} onClick={() => setOpen(v => !v)}>
      {open ? "Tutup" : "Tampilkan semua"}<span className="dg-sr"> {label}</span></button>}
  </>;
}

/* ---------- Papan Komando (public.command_board): dialog ubah ---------- */
type SaveBoard = (patch: Row) => Promise<string | null>;
const BOARD_OFF = "Papan Komando belum aktif di database ini.";
function ModeDialog({ row, onClose, onSave }: { row: Row | null; onClose: () => void; onSave: SaveBoard }) {
  const startMode: "operasi" | "binpang" = row?.operation_mode === "binpang" ? "binpang" : "operasi";
  const startName = txt(row?.operation_name) ?? "";
  const [mode, setMode] = useState(startMode), [name, setName] = useState(startName);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const id = useId();
  const dirty = mode !== (row?.operation_mode ?? null) || name.trim() !== startName;
  const save = async () => {
    if (busy) return;
    const n = name.trim();
    if (mode === "operasi" && (!n || n.length > 120)) { setErr("Nama operasi wajib diisi (1–120 karakter)."); return; }
    setBusy(true); setErr("");
    const e = await onSave(mode === "operasi" ? { operation_mode: "operasi", operation_name: n } : { operation_mode: "binpang" });
    setBusy(false);
    if (e) setErr(e); else onClose();
  };
  return <OpsDialog kicker="Dasbor · diatur Komandan atau Admin" title="Ubah Operasi / Binpang" sub="Pilih satu baris yang menyala di Dasbor. Pengaturan manual ini tidak mengikuti kondisi kapal."
    onClose={onClose} busy={busy} dirty={dirty} status={err}
    actions={<><button type="button" className="dg-btn" onClick={onClose} disabled={busy}>Batal</button>
      <button type="button" className="dg-btn dg-btn-accent" onClick={save} disabled={busy}>{busy ? "Menyimpan…" : "Simpan"}</button></>}>
    <div className="dg-ops-field" role="group" aria-label="Baris yang menyala">
      <span className="dg-ops-label">Baris yang menyala</span>
      <div className="dg-ops-choice">
        <button type="button" aria-pressed={mode === "operasi"} onClick={() => { setMode("operasi"); setErr(""); }}><i aria-hidden="true" />Operasi</button>
        <button type="button" aria-pressed={mode === "binpang"} onClick={() => { setMode("binpang"); setErr(""); }}><i aria-hidden="true" />Binpang</button>
      </div>
    </div>
    {mode === "operasi" && <label className="dg-ops-field" htmlFor={id + "n"}><span className="dg-ops-label">Nama operasi <em>wajib</em></span>
      <input id={id + "n"} value={name} maxLength={120} autoComplete="off" onChange={e => { setName(e.target.value); setErr(""); }} />
      <small>{name.length}/120 · tampil sebagai “OPERASI : {name.trim() || "…"}”</small></label>}
  </OpsDialog>;
}
function OrderDialog({ row, onClose, onSave }: { row: Row | null; onClose: () => void; onSave: SaveBoard }) {
  const start = typeof row?.special_order === "string" ? row.special_order : "";
  const [body, setBody] = useState(start), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const id = useId();
  const save = async () => {
    if (busy) return;
    const b = body.trim();
    if (b.length > 4000) { setErr("Perintah khusus maksimal 4000 karakter."); return; }
    setBusy(true); setErr("");
    const e = await onSave({ special_order: b || null });
    setBusy(false);
    if (e) setErr(e); else onClose();
  };
  return <OpsDialog kicker="Perintah tambahan Komandan · berlaku sampai diubah" title="Ubah Perintah Khusus" sub="Satu perintah untuk seluruh kapal (bukan per departemen). Kosongkan lalu simpan untuk menghapusnya."
    onClose={onClose} busy={busy} dirty={body !== start} status={err}
    actions={<><button type="button" className="dg-btn" onClick={onClose} disabled={busy}>Batal</button>
      <button type="button" className="dg-btn dg-btn-accent" onClick={save} disabled={busy}>{busy ? "Menyimpan…" : "Simpan"}</button></>}>
    <label className="dg-ops-field" htmlFor={id + "b"}><span className="dg-ops-label">Isi perintah <em className="is-opt">opsional</em></span>
      <textarea id={id + "b"} value={body} maxLength={4000} rows={7} onChange={e => { setBody(e.target.value); setErr(""); }} /><small>{body.length}/4000</small></label>
  </OpsDialog>;
}

export default function DashboardHome({ supabase: sb, unitId, userId, role, greetingName, canAccessClassV, onOpen, komandanPending = 0, onOpenKomandan, viewer }: Props) {
  const navRt = useNav();
  const haluan = useHaluan();
  const sim = navRt.sim;
  const gps = sim || navRt.gps;
  const simOn = !!sim && !!navRt.simSensors;
  const view = simOn && navRt.simSensors ? navRt.simSensors : navRt.sensors;
  /* 2.1.8 (pemilik: "Kembalikan simulasi 3D berjalan"): model 3D berlayar — menghadap haluan, laut dan buih mengikuti
     kecepatan. Haluan hanya dari $HEHDT simulasi atau gyro ≤ 120 s (haluan.deg; tidak pernah COG). Simulasi: selalu
     berlayar selama haluan simulasi ada. Data nyata: hanya bila posisi terkini (GPS kapal/proksi Admin) bergerak
     ≥ 0,5 kn DAN ada haluan gyro; tanpa haluan model tetap diam. */
  const motion3d = useMemo(() => {
    if (haluan.deg === null) return null;
    if (sim) return { cog: sim.course_degrees ?? haluan.deg, sog: Math.max(0, sim.speed_knots ?? 0), heading: haluan.deg };
    const g = navRt.gps, k = fixState(g);
    if (g && (k === "live" || k === "proxy") && g.course_degrees !== null && (g.speed_knots ?? 0) >= 0.5)
      return { cog: g.course_degrees, sog: g.speed_knots ?? 0, heading: haluan.deg };
    return null;
  }, [haluan.deg, sim, navRt.gps]);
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
      const [rr, ord, nt, no, td] = await Promise.all([
        sb.from("readiness_reports").select("personel_status,materiil_status,logistik_status,acknowledged_at").eq("unit_id", unitId).eq("report_date", today).eq("status", "diketahui").limit(200),
        sb.from("phst_daily_orders").select("id,activity_date,duty_officer").eq("unit_id", unitId).eq("activity_date", today).maybeSingle(),
        sb.from("crew_notices").select("id,title,priority,posted_by_name,created_at,expires_at").eq("unit_id", unitId).order("created_at", { ascending: false }).limit(20),
        sb.from("night_orders").select("id,order_date,body,issued_at,issued_by_name").eq("unit_id", unitId).eq("order_date", today).eq("status", "terbit").order("issued_at", { ascending: false }).limit(10),
        sb.from("tide_entries").select("station,entry_date,entry_time,kind,height_m,current_speed_kn,current_dir_deg,source_ref").eq("unit_id", unitId).gte("entry_date", today).lte("entry_date", addDay(today, 1))
          .order("entry_date", { ascending: true }).order("entry_time", { ascending: true, nullsFirst: false }).limit(200),
      ]);
      /* PHST hari ini: jadwal Bagian C (phst_checklist_items) + Perwira Jaga. */
      const order = !ord.error && ord.data && String(ord.data.activity_date).slice(0, 10) === today ? (ord.data as Row) : null;
      let items: Row[] | null = null;
      if (order) {
        const c = await sb.from("phst_checklist_items").select("sequence_no,scheduled_time,activity_text").eq("unit_id", unitId).eq("daily_order_id", order.id).order("sequence_no", { ascending: true }).limit(100);
        items = c.error ? null : ((c.data || []) as Row[]);
      }
      if (!live) return;
      setData({
        ready: qOf(rr, d => (d || []) as Row[]),
        phst: ord.error ? (isMissingTable(ord.error) ? { s: "off" } : { s: "err" }) : { s: "ok", v: order ? { order, items } : null },
        notices: qOf(nt, d => (d || []) as Row[]),
        night: qOf(no, d => (d || []) as Row[]),
        tide: qOf(td, d => (d || []) as Row[]),
      });
    })().catch(() => { if (live) setData({ ready: { s: "err" }, phst: { s: "err" }, notices: { s: "err" }, night: { s: "err" }, tide: { s: "err" } }); });
    return () => { live = false; };
  }, [sb, unitId, today, tick]);

  /* ---------- Papan Komando: Operasi/Binpang + Perintah Khusus (public.command_board, satu baris per unit) ---------- */
  const [board, setBoard] = useState<Q<Row | null>>(LOADING);
  const [boardTick, setBoardTick] = useState(0);
  const [edit, setEdit] = useState<null | "mode" | "order">(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const r = await sb.from("command_board").select("*").eq("unit_id", unitId).maybeSingle();
      if (live) setBoard(qOf(r, d => (d ?? null) as Row | null));
    })().catch(() => { if (live) setBoard({ s: "err" }); });
    return () => { live = false; };
  }, [sb, unitId, today, boardTick]);
  /* Komandan dapat mengubah papan dari perangkat lain: dimuat ulang tiap 5 menit selama halaman terlihat. */
  useEffect(() => {
    const t = window.setInterval(() => { if (document.visibilityState !== "hidden") setBoardTick(n => n + 1); }, 5 * 60_000);
    return () => window.clearInterval(t);
  }, []);
  const boardRow = board.s === "ok" ? board.v : null;
  const canEditBoard = manager && !isViewer && board.s === "ok";
  /** Simpan perubahan papan. Nama & waktu pengubah diisi trigger database dari akun yang masuk (nilai klien diabaikan).
      Baris unit biasanya sudah ada (seed migrasi); bila belum, dibuat (hanya bila status Operasi/Binpang ikut diisi). */
  const saveBoard = useCallback<SaveBoard>(async patch => {
    try {
      let q = sb.from("command_board").update(patch).eq("unit_id", unitId);
      if (boardRow?.id) q = q.eq("id", boardRow.id);
      const u = await q.select("*");
      if (u.error) return isMissingTable(u.error) ? BOARD_OFF : "Perubahan gagal disimpan: " + friendlyError(u.error);
      let row = (u.data || [])[0] as Row | undefined;
      if (!row && !boardRow) {
        if (!patch.operation_mode) return "Atur dulu baris Operasi/Binpang di Dasbor, lalu ulangi.";
        const ins = await sb.from("command_board").insert({ unit_id: unitId, ...patch }).select("*");
        if (ins.error) return isMissingTable(ins.error) ? BOARD_OFF : "Perubahan gagal disimpan: " + friendlyError(ins.error);
        row = (ins.data || [])[0] as Row | undefined;
      }
      if (!row) return "Perubahan tidak tersimpan: akun ini tidak berhak mengubah, atau data papan tidak ditemukan.";
      setBoard({ s: "ok", v: row });
      return null;
    } catch (e) { return "Perubahan gagal disimpan: " + friendlyError(e); }
  }, [sb, unitId, boardRow]);
  const opMode = boardRow?.operation_mode === "operasi" || boardRow?.operation_mode === "binpang" ? boardRow.operation_mode as "operasi" | "binpang" : null;
  /* Dua baris tetap; hanya nyala yang berpindah. Saat BINPANG, baris OPERASI redup tetap menyebut operasi terakhir (bila ada). */
  const opName = board.s === "loading" ? "…" : txt(boardRow?.operation_name) ?? "—";
  const boardNote = board.s === "off" ? BOARD_OFF : board.s === "err" ? "Papan Komando tidak dapat dimuat." : board.s === "ok" && !boardRow ? "Belum diatur Komandan." : "";
  const specialOrder = txt(boardRow?.special_order);
  const specialAt = txt(boardRow?.special_order_updated_at);

  /* ---------- Status Kesiapan Kapal: tingkat terburuk dari laporan kesiapan hari ini yang sudah "Diketahui Komandan" ---------- */
  const ready = data.ready;
  const acked = ready.s === "ok" ? ready.v : [];
  const level = worstReadiness(acked.map(reportOverall));
  const lastAck = acked.map(r => r.acknowledged_at).filter(Boolean).sort().pop() as string | undefined;
  const readyLine = ready.s === "loading" ? "Memuat…" : ready.s === "off" ? "Laporan kesiapan belum aktif di database ini." : ready.s === "err" ? "Status kesiapan tidak dapat dimuat."
    : !acked.length ? "Belum ada laporan kesiapan yang diketahui Komandan hari ini."
      : `Tingkat terburuk dari ${nfId(acked.length)} laporan kesiapan hari ini yang sudah diketahui Komandan.`;

  /* ---------- PHST hari ini ---------- */
  const phst = data.phst.s === "ok" ? data.phst.v : null;
  const noPhstText = data.phst.s === "loading" ? "Memuat…" : data.phst.s === "err" ? "PHST hari ini tidak dapat dimuat." : data.phst.s === "off" ? "PHST belum aktif di database ini." : "Belum ada PHST untuk hari ini.";
  const items = phst?.items ?? [];
  const shownItems = items.slice(0, 4);

  /* ---------- Info Navigasi ---------- */
  const gs = sim ? { key: "demo", label: "Simulasi (DEMO)" } : (() => {
    const k = fixState(navRt.gps);
    return { key: k, label: k === "live" ? "Terkini" : k === "proxy" ? "Proksi perangkat Admin" : k === "stale" ? "Data lama" : "Belum ada data" };
  })();
  const depth = view.depth;

  /* ---------- Cuaca: prakiraan BMKG terkini (/api/weather; tanpa rahasia, cache server ±15 menit) ---------- */
  const [wx, setWx] = useState<Wx>({ s: "loading" });
  const [wxTick, setWxTick] = useState(0);
  /* "Coba lagi" harus benar-benar sampai ke server: permintaan itu melewati cache browser (cache: "no-store"). */
  const wxNoStore = useRef(false);
  useEffect(() => {
    let live = true;
    const ac = new AbortController();
    const to = window.setTimeout(() => ac.abort(), 12_000);
    const noStore = wxNoStore.current;
    wxNoStore.current = false;
    (async () => {
      try {
        const r = await fetch("/api/weather", { signal: ac.signal, cache: noStore ? "no-store" : "default", headers: { accept: "application/json" } });
        const j: unknown = await r.json().catch(() => null);
        const d = parseWeather(j);
        const at = j && typeof j === "object" && typeof (j as Row).checked_at === "string" && Number.isFinite(Date.parse((j as Row).checked_at)) ? (j as Row).checked_at as string : null;
        if (live) setWx(d ? { s: "ok", v: d } : { s: "err", at });
      } catch { if (live) setWx({ s: "err", at: null }); }
      finally { window.clearTimeout(to); }
    })();
    return () => { live = false; ac.abort(); window.clearTimeout(to); };
  }, [wxTick]);
  useEffect(() => {
    const t = window.setInterval(() => { if (document.visibilityState !== "hidden") setWxTick(n => n + 1); }, 15 * 60_000);
    return () => window.clearInterval(t);
  }, []);
  const wxd = wx.s === "ok" ? wx.v : null;
  const wxFrom = wxd ? wxd.wdId ?? (wxd.wdDeg !== null ? pointOf(wxd.wdDeg) : wxd.wd ? pointOfText(wxd.wd) : null) : null;
  const wxAt = wxd ? bmkgTime(wxd.at, today, wxd.tz) : null;

  /* ---------- Hidrografi ---------- */
  const tideRows = data.tide.s === "ok" ? data.tide.v : [];
  const { tide, arus } = useMemo(() => tideSummary(tideRows, today, nowHm), [tideRows, today, nowHm]);
  const tideMsg = data.tide.s === "loading" ? "Memuat…" : data.tide.s === "off" ? "Pasang surut & arus belum aktif di database ini." : data.tide.s === "err" ? "Data pasang surut tidak dapat dimuat." : "";
  const tideSource = txt((tide?.row ?? arus?.row)?.source_ref);
  const tideStation = txt((tide?.row ?? arus?.row)?.station);
  const tideDay = (r: Row) => (String(r.entry_date).slice(0, 10) === today ? "" : " · besok");
  /* Keadaan laut: BMKG Maritim bila ada; selain itu dari angin simulasi (berlabel SIMULASI, tidak disimpan); selain itu "—". */
  const seaB = wxd?.sea?.state ? wxd.sea : null;
  const simWind = simOn ? navRt.simSensors?.weather.windSpeed?.value ?? null : null;
  const seaSim = simOn ? simSeaState(simWind) : null;
  const sea: { kind: "bmkg" | "sim"; st: SeaState } | null = seaB?.state ? { kind: "bmkg", st: seaB.state } : seaSim ? { kind: "sim", st: seaSim } : null;
  const seaNote = sea?.kind === "bmkg" && seaB
    ? ["Sumber: BMKG Maritim", seaB.area, seaB.cat ? "kategori " + seaB.cat : null, waveRange(seaB.lo, seaB.hi)].filter(Boolean).join(" · ")
    : sea?.kind === "sim" ? `Dari angin simulasi ${simWind !== null ? nf1(simWind) + " kn" : "—"} · gelombang indikatif ${waveRange(sea.st.waveM[0], sea.st.waveM[1]) ?? "—"}`
      : wx.s === "loading" ? "Memuat data BMKG…" : "Belum ada data keadaan laut.";

  /* ---------- Informasi Umum ---------- */
  const nowMs = Date.now();
  const notices = data.notices.s === "ok" ? data.notices.v.filter(n => !n.expires_at || Date.parse(n.expires_at) > nowMs).slice(0, 2) : [];
  const nights = data.night.s === "ok" ? data.night.v : [];
  const night = nights[0];
  const msg = (q: Q<unknown>, off: string, err: string) => (q.s === "loading" ? "Memuat…" : q.s === "off" ? off : q.s === "err" ? err : "");

  return (
    <div className="dg-dash">
      <section className="dg-titlebar">
        <h1 className="dg-h"><span lang="en">{greeting()}</span>, {greetingName}</h1>
      </section>

      {/* Baris 1: model 3D kapal murni | Status Kesiapan Kapal + Operasi/Binpang */}
      <section className="dg-dash-top">
        <div className="dg-dash-ship">
          {/* Model 3D saja (keputusan pemilik): bare = tanpa panel/bilah/spanduk dan tanpa titik status. Selama ada gerak
              dengan haluan (simulasi navigasi, atau GPS + gyro nyata) kapal berlayar dengan cincin arah dan penanda
              utara (2.1.8); selain itu tampilan samping diam. Seret untuk memutar tetap berfungsi. */}
          <VesselModel3D supabase={sb} unitId={unitId} userId={userId} role={role} canAccessClassV={canAccessClassV}
            modes={["status", "telemetri"]} initialMode={motion3d ? "telemetri" : "status"} bare motion={motion3d}
            nav={{ gps: navRt.gps, sim: navRt.sim, sensors: navRt.sensors, simSensors: navRt.simSensors }}
            className="dg-3d" />
        </div>
        <div className="dg-dash-side">
          <article className="dg-glass dg-card dg-dash-status" aria-labelledby="dg-dash-status-h">
            <div className="dg-card-head">
              <h2 id="dg-dash-status-h" className="dg-h dg-card-title">Status Kesiapan Kapal</h2>
              {lastAck && <span className="dg-dash-meta">Diketahui Komandan · {timeId(lastAck)} WIB</span>}
            </div>
            <div className={"dg-dash-verdict is-" + (level ?? "none")} role="status" aria-live="polite">
              {level && <LevelIcon level={level} />}
              <div className="dg-dash-verdict-text">
                <b className="dg-h">{ready.s === "loading" ? "…" : level ? readinessLabel(level).toUpperCase() : "—"}</b>
                <span>{readyLine}</span>
              </div>
            </div>
          </article>

          <section className="dg-glass dg-card dg-dash-cmd" aria-label="Operasi atau Binpang (diatur Komandan)">
            <ul className="dg-dash-cmd-lines">
              <li className={"dg-dash-cmd-line" + (opMode === "operasi" ? " is-lit" : "")}><i aria-hidden="true" /><span>OPERASI : <span className="dg-dash-cmd-name">{opName}</span></span>{opMode === "operasi" && <span className="dg-sr"> (aktif)</span>}</li>
              <li className={"dg-dash-cmd-line" + (opMode === "binpang" ? " is-lit" : "")}><i aria-hidden="true" /><span>BINPANG</span>{opMode === "binpang" && <span className="dg-sr"> (aktif)</span>}</li>
            </ul>
            {canEditBoard && <button type="button" className="dg-btn dg-dash-edit" onClick={() => setEdit("mode")} aria-label="Ubah Operasi atau Binpang">Ubah</button>}
            {boardNote && <p className="dg-note dg-dash-cmd-note" role="status">{boardNote}</p>}
          </section>
        </div>
      </section>

      {/* Baris 2: Info Navigasi | Cuaca | Hidrografi */}
      <section className="dg-dash-env">
        <article id="dg-dash-nav" className="dg-glass dg-card dg-dash-nav" aria-labelledby="dg-dash-nav-h">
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
            <div><h2 id="dg-dash-wx-h" className="dg-h dg-card-title">Cuaca</h2><div className="dg-sub">Prakiraan cuaca BMKG</div></div>
          </div>
          {wxd ? <>
            <div className="dg-well dg-dash-cond" role="status" aria-live="polite">
              <WxIcon kind={wxKind(wxd.icon, wxd.desc ?? "", wxd.isDay)} />
              <div><span>Kondisi cuaca</span><b>{wxd.desc ?? "—"}</b></div>
            </div>
            <div className="dg-dash-wells">
              <div className="dg-well">
                <span>Angin (arah · cepat)</span>
                <b><span className="dg-nw">{wxd.wdDeg !== null ? deg3(wxd.wdDeg) : "—"} ·</span> <span className="dg-nw">{wxd.ws !== null ? <>{nf1(wxd.ws)}<em className="dg-unit">kn</em></> : "—"}</span></b>
                {wxFrom && <small>Dari {wxFrom}</small>}
              </div>
              <div className="dg-well"><span>Suhu udara</span><b>{wxd.t !== null ? <>{nf1(wxd.t)}<em className="dg-unit">°C</em></> : "—"}</b></div>
              <div className="dg-well"><span>Kelembapan</span><b>{wxd.hu !== null ? <>{nfId(wxd.hu)}<em className="dg-unit">%</em></> : "—"}</b></div>
              <div className="dg-well"><span>Jarak pandang</span><b className="dg-dash-vs">{wxd.vs ?? "—"}</b></div>
            </div>
            <p className="dg-note">Sumber: BMKG{wxd.place ? " · " + wxd.place : ""}{wxAt ? " · prakiraan " + wxAt : ""}{wxd.stale ? " · data terakhir yang berhasil diambil (BMKG sedang tidak dapat dihubungi)" : ""}</p>
          </> : <div className={"dg-well dg-dash-cond" + (wx.s === "err" ? " is-err" : "")} role="status" aria-live="polite">
            <div>
              <span>Kondisi cuaca</span>
              <b>{wx.s === "loading" ? "Memuat data BMKG…" : "Data BMKG tidak dapat dimuat"}</b>
              {wx.s === "err" && <small>Prakiraan cuaca BMKG belum dapat diambil saat ini{wx.at ? " (dicoba " + timeWibSec(wx.at) + ")" : ""}.</small>}
              {wx.s === "err" && <button type="button" className="dg-dash-link" onClick={() => { wxNoStore.current = true; setWx({ s: "loading" }); setWxTick(n => n + 1); }}>Coba lagi</button>}
            </div>
          </div>}
        </article>

        <article className="dg-glass dg-card dg-dash-hydro" aria-labelledby="dg-dash-hydro-h">
          <div className="dg-card-head">
            <div><h2 id="dg-dash-hydro-h" className="dg-h dg-card-title">Hidrografi</h2><div className="dg-sub">Pasang surut, arus &amp; keadaan laut</div></div>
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
          <div className="dg-well dg-dash-sea">
            <div className="dg-dash-sea-head">
              <b className={"dg-dash-sea-code" + (sea ? "" : " is-none")} style={sea ? { background: SEA_COL[sea.st.code] } : undefined}>{sea ? sea.st.code : "—"}</b>
              <div>
                <span className="dg-dash-sea-lbl">Keadaan laut{sea?.kind === "sim" && <span className="dg-pill dg-pill-demo dg-dash-chip">SIMULASI</span>}</span>
                <b className="dg-dash-sea-name">{sea ? cap(sea.st.name) : "—"}</b>
              </div>
            </div>
            <div className="dg-dash-sea-bar" role="img" aria-label={sea ? `Skala keadaan laut 0 sampai 9: ${sea.st.code}, ${sea.st.name}` + (sea.kind === "sim" ? " (simulasi)" : "") : "Skala keadaan laut 0 sampai 9: belum ada data"}>
              {SEA_STATES.map(s => <i key={s.code} className={sea ? (s.code === sea.st.code ? "is-on" : s.code < sea.st.code ? "is-below" : "") : ""} style={{ background: SEA_COL[s.code] }} />)}
            </div>
            <div className="dg-dash-sea-scale" aria-hidden="true"><span>0 · tenang</span><span>Skala WMO/BMKG</span><span>9 · ekstrem</span></div>
            <small>{seaNote}</small>
          </div>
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
            <div className="dg-dash-item-head">
              <h3 id="dg-dash-night-h" className="dg-h">Perintah Malam</h3>
              {night && <small className="dg-dash-item-meta">{dateId(night.order_date || today, { weekday: "long", day: "numeric", month: "short", year: "numeric" })}{night.issued_at ? " · terbit " + timeId(night.issued_at) + " WIB" : ""}</small>}
            </div>
            {night ? <ClampText text={String(night.body || "").trim() || "—"} label="Perintah Malam" />
              : <><p className="dg-dash-none">—</p><p className="dg-note">{msg(data.night, "Perintah Malam belum aktif di database ini.", "Perintah Malam tidak dapat dimuat.") || "Belum ada Perintah Malam terbit untuk hari ini."}</p></>}
            {night && <small className="dg-dash-item-foot">{txt(night.issued_by_name) ?? "—"}{nights.length > 1 ? ` · +${nights.length - 1} adendum` : ""}</small>}
          </article>

          <article className="dg-dash-item is-khusus" aria-labelledby="dg-dash-khusus-h">
            <div className="dg-dash-item-head is-row">
              <h3 id="dg-dash-khusus-h" className="dg-h">Perintah Khusus</h3>
              {canEditBoard && <button type="button" className="dg-btn dg-dash-edit" onClick={() => setEdit("order")} aria-label="Ubah Perintah Khusus Komandan">Ubah</button>}
            </div>
            {board.s === "ok" ? (specialOrder ? <ClampText text={specialOrder} label="Perintah Khusus" /> : <p className="dg-note">Belum ada perintah khusus.</p>)
              : <><p className="dg-dash-none">{board.s === "loading" ? "…" : "—"}</p><p className="dg-note">{board.s === "loading" ? "Memuat…" : board.s === "off" ? "Perintah Khusus belum aktif di database ini." : "Perintah Khusus tidak dapat dimuat."}</p></>}
            {specialOrder && <small className="dg-dash-item-foot">Komandan KRI{specialAt ? " · diubah " + dateId(specialAt) + " " + timeId(specialAt) + " WIB" : ""}</small>}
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

      <p className="dg-foot">Semua angka dibaca langsung dari database sesuai hak akses akun ini; cuaca dari prakiraan BMKG. “—” berarti belum ada data; tidak ada nilai yang dikarang.</p>

      {edit === "mode" && <ModeDialog row={boardRow} onClose={() => setEdit(null)} onSave={saveBoard} />}
      {edit === "order" && <OrderDialog row={boardRow} onClose={() => setEdit(null)} onSave={saveBoard} />}
    </div>
  );
}
