"use client";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import Portal from "./Portal";
import { dateId, depLabel, friendlyError, nfId, todayWib } from "./displayId";
import { canonicalDivision, divisionsFor } from "./orgDivisions";
import { byFocusId, useDialogFocus, useFocusAfterReload, type FocusTarget } from "./focusReturn";
import { IS_WEB_DEMO } from "./demo/mode";
import "./styles/ops.css";

/* Kondisi Teknis · Laporan Kesiapan (Versi 2.1.5) — tabel public.readiness_reports.
   Rantai laporan: akun departemen menyusun draf (tingkat departemen atau per divisi) → Kepala Departemen (atau Admin)
   mengajukan ke Komandan → Komandan (atau Admin) menandai "Diketahui Komandan" lalu laporan terkunci untuk semua akun.
   Selama belum Diketahui Komandan, Kepala Departemen (atau Admin) dapat "Tarik kembali" laporan menjadi draf.
   - Divisi tetap (src/app/orgDivisions.ts, keputusan pemilik): OPS → Senbah, Navkom · SIN → MPK, MB · LOG → Minlog ·
     EKA → belum ada divisi. Database menolak divisi di luar daftar ini (CHECK + trigger).
   - Hak di UI mencerminkan RLS + trigger database (private.readiness_can_draft / readiness_can_submit); database
     tetap penentu akhir. Nama dan waktu setiap langkah diisi trigger, UI tidak pernah mengarangnya ("—" bila kosong).
   - Ringkasan data (kerusakan terbuka, stok di bawah minimum) diambil trigger saat diajukan dari data yang dapat
     dibaca pengaju; amunisi (kelas V) tidak pernah disalin.
   - Bila tabel belum ada (sebelum migrasi), modul menampilkan pesan dan tidak mengarang data.
   File ini juga memuat komponen bersama modul 2.1.5 (dialog, tab, galat tabel hilang) yang dipakai
   KondisiTeknisTabs.tsx, CrewNotices.tsx, NightOrders.tsx dan TideTable.tsx (2.1.6: Rakit Penolong dan Rencana Bekal
   Ulang dihapus). */

type Row = Record<string, any>;
export type OpsProps = {
  supabase: any; unitId: string; userId: string; role: string;
  departmentCode?: string | null; isDepartmentHead?: boolean | null; viewer?: boolean;
};

/* ======================================================================= bersama */
export const OPS_DEPTS = ["OPS", "SIN", "EKA", "LOG"] as const;
export const isMissingTable = (e: any) => {
  const c = String(e?.code ?? ""), m = String(e?.message ?? e?.error ?? "");
  return c === "42P01" || c === "PGRST205" || /could not find the table|relation "?[\w.]*"? does not exist/i.test(m);
};
/** Waktu WIB singkat: "30 Nov 14.05 WIB"; kosong → "—". */
export const atWib = (v: unknown) => (v ? dateId(v, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) + " WIB" : "—");
export const longDateId = (d: string) => dateId(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const who = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : "—");
export const isDateKey = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + "T00:00:00Z").getTime());

/* Tab awal modul (mis. ubin dasbor "Kesiapan Kapal" membuka Kondisi Teknis pada tab Laporan Kesiapan).
   2.1.6: Stok & Logistik tidak lagi bertab (Rencana Bekal Ulang dihapus), jadi hanya Kondisi Teknis. */
const requestedTabs: Record<string, string> = {};
export function requestOpsTab(moduleId: "NAVYMAINT", tab: string) { requestedTabs[moduleId] = tab; }
export function takeOpsTab(moduleId: string): string | null { const t = requestedTabs[moduleId] ?? null; delete requestedTabs[moduleId]; return t; }

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';
/** Dialog bersama: Portal ke <body>, fokus terkunci (Tab berputar), Escape dan × menutup, ketukan latar hanya menutup
    selama belum ada isian, fokus kembali ke tombol pembuka — atau ke `returnFocus()` bila tombol itu hilang setelah
    aksi (kartu dirender ulang); setelah proses gagal fokus kembali ke tombol terakhir di dialog (focusReturn.ts). */
export function OpsDialog({ kicker, title, sub, onClose, busy, dirty, alert, wide, children, actions, status, returnFocus }: {
  kicker: string; title: string; sub?: string; onClose: () => void; busy: boolean; dirty?: boolean; alert?: boolean; wide?: boolean;
  children?: ReactNode; actions: ReactNode; status?: string; returnFocus?: FocusTarget;
}) {
  const titleId = useId();
  const { cardRef, setCard, onFocus } = useDialogFocus(busy, returnFocus);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { if (!busy) { e.preventDefault(); onClose(); } return; }
      if (e.key !== "Tab" || e.altKey || e.ctrlKey || e.metaKey) return;
      const card = cardRef.current;
      if (!card) return;
      const list = Array.from(card.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(el => el.getClientRects().length > 0);
      if (!list.length) { e.preventDefault(); return; }
      const first = list[0], last = list[list.length - 1], a = document.activeElement as HTMLElement | null;
      const inside = !!a && card.contains(a);
      if (e.shiftKey ? !inside || a === first : !inside || a === last) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose, cardRef]);
  return <Portal><div className="dg-modal dg-ops-modal" data-lenis-prevent role={alert ? "alertdialog" : "dialog"} aria-modal="true" aria-labelledby={titleId}
    onMouseDown={e => { if (e.target === e.currentTarget && !busy && !dirty) onClose(); }}>
    <section ref={setCard} tabIndex={-1} onFocus={onFocus} className={"dg-modal-card dg-editor dg-ops-dialog" + (wide ? " is-wide" : "")}>
      <header className="dg-ops-dhead">
        <div><small>{kicker}</small><h3 id={titleId}>{title}</h3>{sub && <p>{sub}</p>}</div>
        <button type="button" className="dg-ops-x" aria-label="Tutup" onClick={onClose} disabled={busy}>×</button>
      </header>
      {children}
      <div className="dg-ops-dactions">
        {status && <p className="dg-err dg-ops-err" role="alert">{status}</p>}
        {actions}
      </div>
    </section>
  </div></Portal>;
}

/** Konfirmasi singkat (hapus, ajukan, setujui). `danger` = tombol merah. */
export function OpsConfirm({ kicker, title, text, confirmLabel, busy, error, danger, onCancel, onConfirm, children, returnFocus }: {
  kicker: string; title: string; text: ReactNode; confirmLabel: string; busy: boolean; error?: string; danger?: boolean;
  onCancel: () => void; onConfirm: () => void; children?: ReactNode; returnFocus?: FocusTarget;
}) {
  return <OpsDialog kicker={kicker} title={title} onClose={onCancel} busy={busy} alert status={error} returnFocus={returnFocus}
    actions={<>
      <button type="button" className="dg-btn" onClick={onCancel} disabled={busy}>Batal</button>
      <button type="button" className={"dg-btn " + (danger ? "dg-ops-danger" : "dg-btn-accent")} onClick={onConfirm} disabled={busy}>{busy ? "Memproses…" : confirmLabel}</button>
    </>}>
    <div className="dg-ops-confirm">{typeof text === "string" ? <p>{text}</p> : text}</div>
    {children}
  </OpsDialog>;
}

/** Tab bagian modul (role tablist, panah kiri/kanan, Home/End). */
export function OpsTabs<T extends string>({ label, tabs, value, onChange, idBase }: {
  label: string; tabs: ReadonlyArray<readonly [T, string, string]>; value: T; onChange: (t: T) => void; idBase: string;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex(t => t[0] === value);
    let n = -1;
    if (e.key === "ArrowRight") n = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft") n = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") n = 0;
    else if (e.key === "End") n = tabs.length - 1;
    if (n < 0) return;
    e.preventDefault(); onChange(tabs[n][0]); refs.current[n]?.focus();
  };
  return <div className="dg-glass dg-tabs dg-ops-tabs" role="tablist" aria-label={label} onKeyDown={onKey}>
    {tabs.map(([id, title, desc], i) => <button type="button" role="tab" key={id} id={`${idBase}-tab-${id}`} aria-controls={value === id ? `${idBase}-panel` : undefined}
      aria-selected={value === id} tabIndex={value === id ? 0 : -1} ref={el => { refs.current[i] = el; }} onClick={() => onChange(id)}>
      <b>{title}</b><small>{desc}</small>
    </button>)}
  </div>;
}

/* ======================================================================= tingkat kesiapan */
export const READINESS_LEVELS = [
  { id: "siap", label: "Siap" },
  { id: "siap_terbatas", label: "Siap Terbatas" },
  { id: "tidak_siap", label: "Tidak Siap" },
] as const;
export type ReadinessLevel = (typeof READINESS_LEVELS)[number]["id"];
const LEVEL_RANK: Record<string, number> = { siap: 0, siap_terbatas: 1, tidak_siap: 2 };
export const readinessLabel = (v: unknown) => READINESS_LEVELS.find(l => l.id === v)?.label ?? "—";
/** Tingkat terburuk (Tidak Siap > Siap Terbatas > Siap); null bila tidak ada nilai sah. */
export function worstReadiness(values: unknown[]): ReadinessLevel | null {
  let best: ReadinessLevel | null = null;
  for (const v of values) {
    const s = String(v ?? "");
    if (!(s in LEVEL_RANK)) continue;
    if (best === null || LEVEL_RANK[s] > LEVEL_RANK[best]) best = s as ReadinessLevel;
  }
  return best;
}
export const reportOverall = (r: Row) => worstReadiness([r.personel_status, r.materiil_status, r.logistik_status]);
export function LevelChip({ level, prefix }: { level: string | null | undefined; prefix?: string }) {
  const known = !!level && level in LEVEL_RANK;
  return <span className={"dg-ops-lvl is-" + (known ? level : "none")}><i aria-hidden="true" />{prefix ? prefix + ": " : ""}{known ? readinessLabel(level) : "—"}</span>;
}

/** Tanda baris contoh di demo web (seperti "Contoh" di Pusat Arsip): data contoh tidak dapat dihapus. */
export function SeedChip() {
  return <span className="dg-seed-chip" title="Data contoh demo; tidak dapat dihapus">Contoh</span>;
}

const STATUS_TEXT: Record<string, string> = { draft: "Draf", diajukan: "Diajukan", diketahui: "Diketahui Komandan" };
const ASPECTS = [["personel_status", "Personel"], ["materiil_status", "Materiil"], ["logistik_status", "Logistik"]] as const;
/* is_seed hanya ada di database demo (baris contoh tidak dapat dihapus); kueri produksi tidak berubah. */
const COLS = "id,unit_id,report_date,department_code,division,personel_status,materiil_status,logistik_status,summary,snapshot,status,created_by,created_by_name,created_at,updated_at,submitted_by,submitted_by_name,submitted_at,acknowledged_by,acknowledged_by_name,acknowledged_at,commander_note" + (IS_WEB_DEMO ? ",is_seed" : "");
const INACTIVE = "Laporan kesiapan belum aktif di database ini.";
const OPERATOR = ["officer", "operator"];
const NON_VIEWER = ["commander", "officer", "operator"];

/** Hak akun di rantai laporan (cermin private.readiness_can_draft / readiness_can_submit).
    Tarik kembali (diajukan → draf): Admin, atau akun aktif non-peninjau yang menjadi Kepala Departemen laporan itu —
    sama dengan hak mengajukan. Komandan tanpa jabatan Kepala Departemen tersebut tidak berhak. */
export function readinessRights(p: Pick<OpsProps, "role" | "departmentCode" | "isDepartmentHead" | "viewer">) {
  const viewer = !!p.viewer || p.role === "viewer";
  const dept = String(p.departmentCode ?? "").toUpperCase();
  const admin = !viewer && p.role === "admin";
  const canSubmit = (d: string) => admin || (!viewer && dept === d && !!p.isDepartmentHead && NON_VIEWER.includes(p.role));
  return {
    canDraft: (d: string) => admin || (!viewer && dept === d && (OPERATOR.includes(p.role) || (!!p.isDepartmentHead && NON_VIEWER.includes(p.role)))),
    canSubmit,
    canWithdraw: canSubmit,
    canAck: !viewer && (p.role === "admin" || p.role === "commander"),
  };
}

/** Kunci baris divisi pada kartu departemen: "" = tingkat departemen, ejaan baku untuk divisi sah,
    "?teks" untuk nilai lama di luar struktur (tetap ditampilkan, tidak disembunyikan). */
const slotKey = (dept: string, division: unknown) => {
  const raw = String(division ?? "").trim();
  if (!raw) return "";
  return canonicalDivision(dept, raw) ?? "?" + raw.toLowerCase();
};

/* ======================================================================= ubin dasbor */
/** Ubin "Kesiapan Kapal" untuk Komandan/Admin: laporan menunggu "Diketahui Komandan" + tingkat terburuk laporan
    hari ini yang sudah diajukan. "—" bila belum ada. */
export function ReadinessTile({ supabase, unitId, onOpen }: { supabase: any; unitId: string; onOpen: () => void }) {
  const [state, setState] = useState<{ pending: number | null; worst: ReadinessLevel | null; filed: number; drafts: number; inactive: boolean } | null>(null);
  const [today, setToday] = useState(() => todayWib());
  useEffect(() => { const t = window.setInterval(() => setToday(todayWib()), 60_000); return () => window.clearInterval(t); }, []);
  useEffect(() => {
    let live = true;
    (async () => {
      const [p, t] = await Promise.all([
        supabase.from("readiness_reports").select("id", { count: "exact", head: true }).eq("unit_id", unitId).eq("status", "diajukan"),
        supabase.from("readiness_reports").select("status,personel_status,materiil_status,logistik_status").eq("unit_id", unitId).eq("report_date", today).limit(200),
      ]);
      if (!live) return;
      if (isMissingTable(p.error) || isMissingTable(t.error)) { setState({ pending: null, worst: null, filed: 0, drafts: 0, inactive: true }); return; }
      const rows: Row[] = t.error ? [] : t.data || [];
      const filed = rows.filter(r => r.status !== "draft");
      setState({ pending: p.error ? null : p.count ?? 0, worst: t.error ? null : worstReadiness(filed.map(reportOverall)), filed: filed.length, drafts: rows.length - filed.length, inactive: false });
    })();
    return () => { live = false; };
  }, [supabase, unitId, today]);
  const pending = state?.pending;
  return <div className={"dg-glass dg-ops-tile" + (pending ? " is-pending" : "")}>
    <b className="dg-h dg-ops-tile-count" aria-hidden="true">{state === null ? "…" : pending == null ? "—" : nfId(pending)}</b>
    <div className="dg-ops-tile-text" role="status" aria-live="polite">
      <strong>Kesiapan Kapal</strong>
      <small>{state === null ? "Memuat…" : state.inactive ? INACTIVE : pending == null ? "Jumlah laporan menunggu tidak dapat dimuat" : pending ? `${nfId(pending)} laporan menunggu Diketahui Komandan` : "Tidak ada laporan menunggu"}</small>
      {state && !state.inactive && <span className="dg-ops-tile-lvl">Hari ini: <LevelChip level={state.worst} />{!state.filed && state.drafts ? <em> {state.drafts} draf belum diajukan</em> : null}</span>}
    </div>
    <button type="button" className="dg-btn dg-btn-accent" onClick={onOpen} aria-label="Buka Laporan Kesiapan di Kondisi Teknis">Buka</button>
  </div>;
}

/* ======================================================================= modul */
type Editor = { dept: string; report: Row | null; division?: string };
type ConfirmKind = "submit" | "ack" | "delete" | "withdraw";
type Confirm = { kind: ConfirmKind; report: Row };
const WITHDRAW_DENIED = "Laporan tidak dapat ditarik kembali (sudah diproses atau Anda tidak berwenang).";

export default function Readiness(p: OpsProps) {
  const { supabase: sb, unitId, userId } = p;
  const rights = useMemo(() => readinessRights(p), [p.role, p.departmentCode, p.isDepartmentHead, p.viewer]); // eslint-disable-line react-hooks/exhaustive-deps
  const today = todayWib();
  const [date, setDate] = useState(today);
  const [rows, setRows] = useState<Row[]>([]), [pending, setPending] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true), [inactive, setInactive] = useState(false), [msg, setMsg] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null), [busy, setBusy] = useState(false), [confirmErr, setConfirmErr] = useState(""), [note, setNote] = useState("");
  const dateId0 = useId();
  const noticeRef = useRef<HTMLParagraphElement | null>(null);
  /* fokus setelah aksi: tombol pembuka dapat hilang saat daftar dimuat ulang (focusReturn.ts) */
  const keepFocus = useFocusAfterReload(rows);
  const cardOrNotice = (...ids: unknown[]) => () => byFocusId(...ids) ?? noticeRef.current;

  const load = useCallback(async () => {
    if (!isDateKey(date)) return;
    setLoading(true);
    const [r, q] = await Promise.all([
      sb.from("readiness_reports").select(COLS).eq("unit_id", unitId).eq("report_date", date).order("department_code").order("created_at").limit(200),
      rights.canAck ? sb.from("readiness_reports").select("id,report_date,department_code,division,submitted_by_name,submitted_at").eq("unit_id", unitId).eq("status", "diajukan").order("report_date", { ascending: false }).order("submitted_at").limit(50) : Promise.resolve({ data: [], error: null }),
    ]);
    setLoading(false);
    if (r.error) {
      setRows([]); setPending([]);
      if (isMissingTable(r.error)) { setInactive(true); return; }
      setMsg("Laporan kesiapan gagal dimuat: " + friendlyError(r.error)); return;
    }
    setInactive(false);
    setRows(r.data || []);
    setPending(q.error ? [] : q.data || []);
  }, [sb, unitId, date, rights.canAck]);
  useEffect(() => { void load(); }, [load]);

  const byDept = useMemo(() => {
    const m: Record<string, Row[]> = {};
    for (const d of OPS_DEPTS) m[d] = [];
    for (const r of rows) (m[String(r.department_code)] ||= []).push(r);
    /* urutan: tingkat departemen, divisi menurut struktur, lalu nilai lama di luar struktur */
    for (const d of Object.keys(m)) {
      const order = (r: Row) => { const k = slotKey(d, r.division); return k === "" ? -1 : k.startsWith("?") ? 99 : divisionsFor(d).indexOf(k); };
      m[d].sort((a, b) => order(a) - order(b) || String(a.division ?? "").localeCompare(String(b.division ?? ""), "id"));
    }
    return m;
  }, [rows]);
  const filed = rows.filter(r => r.status !== "draft");
  const shipWorst = worstReadiness(filed.map(reportOverall));
  const count = (s: string) => rows.filter(r => r.status === s).length;

  const closeConfirm = () => { if (!busy) { setConfirm(null); setConfirmErr(""); setNote(""); } };
  const runConfirm = async () => {
    if (!confirm || busy) return;
    const r = confirm.report;
    setBusy(true); setConfirmErr("");
    try {
      if (confirm.kind === "delete") {
        const { data, error } = await sb.from("readiness_reports").delete().eq("id", r.id).eq("unit_id", unitId).eq("status", "draft").select("id");
        if (error) { setConfirmErr("Draf gagal dihapus: " + friendlyError(error)); return; }
        if (!data?.length) { setConfirmErr("Draf tidak dihapus: sudah diajukan, sudah dihapus, atau akun ini tidak berhak."); return; }
        setMsg(`Draf laporan ${depLabel(r.department_code)} dihapus.`);
      } else if (confirm.kind === "submit") {
        const { data, error } = await sb.from("readiness_reports").update({ status: "diajukan" }).eq("id", r.id).eq("unit_id", unitId).eq("status", "draft").select("id");
        if (error) { setConfirmErr("Laporan gagal diajukan: " + friendlyError(error)); return; }
        if (!data?.length) { setConfirmErr("Laporan tidak diajukan: sudah diajukan, dihapus, atau akun ini tidak berhak."); return; }
        setMsg(`Laporan ${depLabel(r.department_code)} diajukan ke Komandan. Selama belum Diketahui Komandan, Kepala Departemen dapat menariknya kembali.`);
      } else if (confirm.kind === "withdraw") {
        const { data, error } = await sb.from("readiness_reports").update({ status: "draft" }).eq("id", r.id).eq("unit_id", unitId).eq("status", "diajukan").select("id");
        if (error) { setConfirmErr("Laporan gagal ditarik kembali: " + friendlyError(error)); return; }
        if (!data?.length) { setConfirmErr(WITHDRAW_DENIED); void load(); return; }
        setMsg(`Laporan ${depLabel(r.department_code)}${r.division ? " divisi " + r.division : ""} ditarik kembali menjadi draf dan dapat diubah lagi.`);
      } else {
        const text = note.trim();
        if (text.length > 2000) { setConfirmErr("Catatan Komandan maksimal 2000 karakter."); return; }
        const { data, error } = await sb.from("readiness_reports").update({ status: "diketahui", commander_note: text || null }).eq("id", r.id).eq("unit_id", unitId).eq("status", "diajukan").select("id");
        if (error) { setConfirmErr("Laporan gagal ditandai: " + friendlyError(error)); return; }
        if (!data?.length) { setConfirmErr("Laporan tidak ditandai: sudah diketahui atau akun ini tidak berhak."); return; }
        setMsg(`Laporan ${depLabel(r.department_code)} ditandai Diketahui Komandan dan kini final.`);
      }
      /* kartu laporan yang sama (status baru), atau kartu departemen bila draf dihapus, lalu catatan status */
      keepFocus(cardOrNotice(confirm.kind === "delete" ? null : r.id, "ready-dept-" + r.department_code));
      setConfirm(null); setNote("");
      await load();
    } catch (e) { setConfirmErr(friendlyError(e)); }
    finally { setBusy(false); }
  };

  const anyDraft = OPS_DEPTS.some(d => rights.canDraft(d));

  return <div className="dg-ops dg-ops-ready">
    <section className="dg-glass dg-card">
      <div className="dg-card-head">
        <div>
          <div className="dg-eyebrow">Rantai laporan · Departemen → Kepala Departemen → Komandan</div>
          <h2 className="dg-h dg-card-title">Laporan Kesiapan</h2>
          <div className="dg-sub">Kondisi personel, materiil dan logistik per departemen. Setelah Diketahui Komandan, laporan terkunci.</div>
        </div>
        <div className="dg-ops-tools">
          <label className="dg-ops-date" htmlFor={dateId0}>Tanggal laporan
            <input id={dateId0} type="date" value={date} max={today} onChange={e => { if (isDateKey(e.target.value)) { setDate(e.target.value); setMsg(""); } }} />
          </label>
          {date !== today && <button type="button" className="dg-btn" onClick={() => setDate(today)}>Hari ini</button>}
        </div>
      </div>
      {!inactive && <div className="dg-ops-summary">
        <div className="dg-well"><span>Kesiapan kapal (laporan diajukan)</span><LevelChip level={shipWorst} /></div>
        <div className="dg-well"><span>Draf</span><b>{loading ? "…" : nfId(count("draft"))}</b></div>
        <div className="dg-well"><span>Diajukan</span><b>{loading ? "…" : nfId(count("diajukan"))}</b></div>
        <div className="dg-well"><span>Diketahui Komandan</span><b>{loading ? "…" : nfId(count("diketahui"))}</b></div>
      </div>}
      <p className="dg-note">{longDateId(date)} · tingkat keseluruhan = aspek terburuk (Tidak Siap &gt; Siap Terbatas &gt; Siap).{!p.viewer && !anyDraft && !rights.canAck ? " Akun ini hanya dapat membaca laporan." : ""}</p>
    </section>

    {msg && <p ref={noticeRef} className="dg-note dg-notice" role="status">{msg}</p>}
    {inactive ? <div className="dg-empty"><b>{INACTIVE}</b><span>Data kesiapan akan tampil setelah migrasi versi 2.1.5 dipasang.</span></div> : <>
      {rights.canAck && pending.length > 0 && <section className="dg-glass dg-card dg-ops-pending" aria-label="Laporan menunggu Diketahui Komandan">
        <h3 className="dg-h dg-ops-h3">Menunggu Diketahui Komandan · {nfId(pending.length)}</h3>
        <ul className="dg-ops-pendlist">{pending.map(r => <li key={r.id}>
          <span><b>{depLabel(r.department_code)}</b>{r.division ? " · " + r.division : ""} · {dateId(r.report_date)}<small>Diajukan {who(r.submitted_by_name)} · {atWib(r.submitted_at)}</small></span>
          {r.report_date !== date && <button type="button" className="dg-btn" onClick={() => setDate(r.report_date)}>Lihat</button>}
        </li>)}</ul>
      </section>}

      <div className="dg-ops-grid">
        {OPS_DEPTS.map(d => {
          const list = byDept[d] || [];
          const worst = worstReadiness(list.filter(r => r.status !== "draft").map(reportOverall));
          const divs = divisionsFor(d);
          /* satu baris per divisi + baris tingkat departemen; nilai lama di luar struktur ikut ditampilkan */
          const slots: Array<{ key: string; label: string; division: string; report: Row | null; legacy?: boolean }> = [
            { key: "", label: "Tingkat departemen", division: "", report: list.find(r => slotKey(d, r.division) === "") ?? null },
            ...divs.map(v => ({ key: v, label: "Divisi " + v, division: v, report: list.find(r => slotKey(d, r.division) === v) ?? null })),
          ];
          for (const r of list) {
            const k = slotKey(d, r.division);
            if (k.startsWith("?") && !slots.some(s => s.key === k)) slots.push({ key: k, label: "Divisi " + String(r.division).trim(), division: String(r.division).trim(), report: r, legacy: true });
          }
          const reported = slots.filter(s => s.report).length;
          return <section key={d} className="dg-glass dg-card dg-ops-dept" aria-label={`Laporan kesiapan ${depLabel(d)}`} data-focus-id={"ready-dept-" + d}>
            <div className="dg-card-head">
              <div className="dg-ops-dtitle">
                <h3 className="dg-h dg-ops-h3">{depLabel(d)}</h3>
                <small>{loading && !list.length ? "Memuat…" : `${nfId(reported)} dari ${nfId(slots.length)} sudah menyusun laporan`}</small>
              </div>
              <LevelChip level={worst} />
            </div>
            <ul className="dg-ops-slots" aria-label={`Status laporan per divisi ${depLabel(d)}`}>
              {slots.map(s => <li key={s.key || "dept"} className={s.report ? "is-" + s.report.status : "is-missing"}>
                <span className="dg-ops-slot-name"><b>{s.label}</b>
                  <small>{loading && !s.report ? "Memuat…" : s.report ? STATUS_TEXT[s.report.status] ?? "—" : "Belum melapor"}{s.legacy ? " · di luar struktur organisasi" : ""}</small></span>
                <LevelChip level={s.report ? reportOverall(s.report) : null} />
                {!s.report && !loading && rights.canDraft(d) && <button type="button" className="dg-btn dg-ops-slot-add" aria-label={`Buat laporan ${depLabel(d)} ${s.division ? "divisi " + s.division : "tingkat departemen"}`}
                  onClick={() => setEditor({ dept: d, report: null, division: s.division })}>+ Buat</button>}
              </li>)}
            </ul>
            {!divs.length && <p className="dg-note">{depLabel(d)} belum memiliki divisi; laporan tingkat departemen.</p>}
            {list.map(r => <ReportCard key={r.id} r={r} userId={userId} rights={rights}
              onEdit={() => setEditor({ dept: d, report: r })}
              onAsk={kind => { setConfirmErr(""); setNote(""); setConfirm({ kind, report: r }); }} />)}
            {!loading && !list.length && <p className="dg-note">{rights.canDraft(d) ? "Belum ada laporan untuk tanggal ini. Pilih “+ Buat” pada baris divisi atau tingkat departemen." : "Belum ada laporan untuk tanggal ini. Laporan disusun oleh akun departemen ini."}</p>}
          </section>;
        })}
      </div>
      <p className="dg-foot">Nama dan waktu setiap langkah dicatat server. “—” berarti belum ada data; tidak ada nilai yang dikarang.</p>
    </>}

    {editor && <ReportEditor {...p} editor={editor} date={date} today={today} rows={rows} onClose={() => setEditor(null)}
      onSaved={(m, savedDate, savedId) => {
        keepFocus(cardOrNotice(savedId, "ready-dept-" + editor.dept));
        setEditor(null); setMsg(m); if (savedDate !== date) setDate(savedDate); else void load();
      }} />}
    {confirm && (confirm.kind === "delete"
      ? <OpsConfirm kicker={`Laporan Kesiapan · ${depLabel(confirm.report.department_code)}`} title="Hapus draf laporan?" danger busy={busy} error={confirmErr}
          text="Draf laporan ini akan dihapus. Laporan yang sudah diajukan tidak dapat dihapus." confirmLabel="Hapus draf" onCancel={closeConfirm} onConfirm={runConfirm}
          returnFocus={cardOrNotice(confirm.report.id, "ready-dept-" + confirm.report.department_code)} />
      : confirm.kind === "submit"
      ? <OpsConfirm kicker={`Laporan Kesiapan · ${depLabel(confirm.report.department_code)}`} title="Ajukan ke Komandan?" busy={busy} error={confirmErr}
          text={<><p>Laporan diajukan ke Komandan dan <b>tidak dapat diubah</b>. Selama belum Diketahui Komandan, Kepala Departemen dapat menariknya kembali menjadi draf.</p><p>Sistem mencatat jumlah kerusakan terbuka dan stok di bawah minimum departemen dari data yang dapat dibaca akun Anda (amunisi tidak disalin).</p></>}
          confirmLabel="Ajukan ke Komandan" onCancel={closeConfirm} onConfirm={runConfirm} returnFocus={cardOrNotice(confirm.report.id, "ready-dept-" + confirm.report.department_code)} />
      : confirm.kind === "withdraw"
      ? <OpsConfirm kicker={`Laporan Kesiapan · ${depLabel(confirm.report.department_code)}${confirm.report.division ? " · " + confirm.report.division : ""}`} title="Tarik kembali laporan?" busy={busy} error={confirmErr}
          text={<><p>Laporan kembali menjadi <b>draf</b> dan dapat diubah lagi. Komandan tidak lagi melihatnya sebagai laporan yang menunggu Diketahui Komandan.</p><p>Catatan pengajuan dan ringkasan data saat diajukan dihapus; keduanya dicatat ulang saat laporan diajukan kembali.</p></>}
          confirmLabel="Tarik kembali" onCancel={closeConfirm} onConfirm={runConfirm} returnFocus={cardOrNotice(confirm.report.id, "ready-dept-" + confirm.report.department_code)} />
      : <OpsConfirm kicker={`Laporan Kesiapan · ${depLabel(confirm.report.department_code)}`} title="Diketahui Komandan" busy={busy} error={confirmErr}
          text={<p>Setelah ditandai, laporan <b>bersifat final dan terkunci</b> untuk semua akun.</p>} confirmLabel="Diketahui Komandan" onCancel={closeConfirm} onConfirm={runConfirm}
          returnFocus={cardOrNotice(confirm.report.id, "ready-dept-" + confirm.report.department_code)}>
          <label className="dg-ops-field">
            <span className="dg-ops-label">Catatan Komandan <em className="is-opt">opsional</em></span>
            <textarea value={note} maxLength={2000} rows={3} onChange={e => setNote(e.target.value)} placeholder="mis. arahan tindak lanjut" />
            <small>{note.length}/2000</small>
          </label>
        </OpsConfirm>)}
  </div>;
}

function ReportCard({ r, userId, rights, onEdit, onAsk }: { r: Row; userId: string; rights: ReturnType<typeof readinessRights>; onEdit: () => void; onAsk: (k: ConfirmKind) => void }) {
  const d = String(r.department_code);
  const draft = r.status === "draft";
  const snap = r.snapshot && typeof r.snapshot === "object" ? r.snapshot as Row : null;
  const low: Row[] = Array.isArray(snap?.low_stock) ? snap!.low_stock : [];
  const steps = [
    { key: "draft", label: "Draf", by: r.created_by_name, at: r.created_at, done: true },
    { key: "diajukan", label: "Diajukan", by: r.submitted_by_name, at: r.submitted_at, done: !!r.submitted_at },
    { key: "diketahui", label: "Diketahui Komandan", by: r.acknowledged_by_name, at: r.acknowledged_at, done: !!r.acknowledged_at },
  ];
  /* demo web: baris contoh (is_seed) tidak dapat dihapus, jadi tombol Hapus disembunyikan dan diberi tanda "Contoh" */
  const seed = IS_WEB_DEMO && r.is_seed === true;
  const canDelete = draft && !seed && (r.created_by === userId || rights.canSubmit(d));
  return <article className={"dg-ops-report is-" + r.status} data-focus-id={r.id}>
    <header className="dg-ops-rhead">
      <div><b>{r.division ? "Divisi " + r.division : "Tingkat departemen"}</b><small>Status: {STATUS_TEXT[r.status] ?? "—"}{seed && <SeedChip />}</small></div>
      <LevelChip level={reportOverall(r)} prefix="Keseluruhan" />
    </header>
    <div className="dg-ops-aspects">
      {ASPECTS.map(([k, label]) => <div key={k} className="dg-well"><span>{label}</span><LevelChip level={r[k]} /></div>)}
    </div>
    {r.summary ? <p className="dg-ops-text">{r.summary}</p> : <p className="dg-ops-text is-dim">Ringkasan: —</p>}
    {snap ? <div className="dg-ops-facts">
      <span>Data saat diajukan · {atWib(snap.taken_at)}</span>
      <ul>
        <li>Kerusakan terbuka: <b>{snap.open_faults == null ? "—" : nfId(snap.open_faults)}</b></li>
        <li>Stok di bawah minimum: <b>{snap.low_stock_total == null ? "—" : nfId(snap.low_stock_total)}</b></li>
      </ul>
      {low.length > 0 && <details className="dg-ops-more"><summary>Barang di bawah minimum ({nfId(low.length)}{Number(snap.low_stock_total) > low.length ? ` dari ${nfId(snap.low_stock_total)}` : ""})</summary>
        <ul className="dg-ops-lowlist">{low.map((s, i) => <li key={String(s.item_code ?? i)}><span>{who(s.item_name)}{s.item_code ? <small> · {s.item_code}</small> : null}</span><b>{nfId(s.stock, 2)} / {nfId(s.min, 2)} {String(s.uom ?? "")}</b></li>)}</ul>
      </details>}
    </div> : draft ? <p className="dg-note">Jumlah kerusakan terbuka dan stok di bawah minimum dicatat otomatis saat diajukan.</p> : null}
    <ol className="dg-ops-chain" aria-label="Rantai laporan">
      {steps.map(s => <li key={s.key} className={s.done ? "is-done" : ""}><b>{s.label}</b><small>{s.done ? `${who(s.by)} · ${atWib(s.at)}` : "—"}</small></li>)}
    </ol>
    {r.commander_note && <p className="dg-ops-cnote"><span>Catatan Komandan</span>{r.commander_note}</p>}
    {(draft && (rights.canDraft(d) || rights.canSubmit(d) || canDelete)) || (r.status === "diajukan" && (rights.canAck || rights.canWithdraw(d))) ? <div className="dg-ops-actions">
      {draft && rights.canDraft(d) && <button type="button" className="dg-btn" onClick={onEdit}>Ubah</button>}
      {draft && rights.canSubmit(d) && <button type="button" className="dg-btn dg-btn-accent" onClick={() => onAsk("submit")}>Ajukan ke Komandan</button>}
      {canDelete && <button type="button" className="dg-btn dg-ops-danger-ghost" onClick={() => onAsk("delete")}>Hapus draf</button>}
      {r.status === "diajukan" && rights.canAck && <button type="button" className="dg-btn dg-btn-accent" onClick={() => onAsk("ack")}>Diketahui Komandan</button>}
      {r.status === "diajukan" && rights.canWithdraw(d) && <button type="button" className="dg-btn" onClick={() => onAsk("withdraw")}>Tarik kembali</button>}
    </div> : null}
    {draft && rights.canDraft(d) && !rights.canSubmit(d) && <p className="dg-note">Draf diajukan ke Komandan oleh Kepala Departemen {depLabel(d)}.</p>}
  </article>;
}

function ReportEditor({ supabase: sb, unitId, userId, editor, date, today, rows, onClose, onSaved }: OpsProps & {
  editor: Editor; date: string; today: string; rows: Row[]; onClose: () => void; onSaved: (msg: string, date: string, id: string | null) => void;
}) {
  const r = editor.report, dept = editor.dept;
  const divs = divisionsFor(dept);
  /* nilai lama di luar struktur (sebelum aturan divisi tetap) tidak dipertahankan diam-diam: pengguna memilih ulang */
  const legacyDivision = r?.division && !canonicalDivision(dept, r.division) ? String(r.division).trim() : "";
  const [f, setF] = useState(() => ({
    report_date: r?.report_date ?? date, division: (r ? canonicalDivision(dept, r.division) : canonicalDivision(dept, editor.division)) ?? "", summary: String(r?.summary ?? ""),
    personel_status: String(r?.personel_status ?? ""), materiil_status: String(r?.materiil_status ?? ""), logistik_status: String(r?.logistik_status ?? ""),
  }));
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [dirty, setDirty] = useState(false);
  const set = (k: keyof typeof f, v: string) => { setF(x => ({ ...x, [k]: v })); setDirty(true); setErr(""); };
  const ids = { date: useId(), div: useId(), sum: useId() };
  const missing = ASPECTS.filter(([k]) => !f[k]).map(([, l]) => l);

  const save = async () => {
    if (busy) return;
    if (!isDateKey(f.report_date)) { setErr("Tanggal laporan tidak valid."); return; }
    if (f.report_date > today) { setErr("Tanggal laporan tidak boleh melewati hari ini."); return; }
    if (missing.length) { setErr("Pilih tingkat kesiapan untuk " + missing.join(", ") + "."); return; }
    const rawDivision = f.division.trim(), summary = f.summary.trim();
    const division = rawDivision ? canonicalDivision(dept, rawDivision) : "";
    if (division === null) { setErr("Divisi tidak sesuai struktur organisasi departemen."); return; }
    if (summary.length > 4000) { setErr("Ringkasan laporan maksimal 4000 karakter."); return; }
    if (f.report_date === date && rows.some(x => x.id !== r?.id && x.department_code === dept && slotKey(dept, x.division) === division)) {
      setErr(`Laporan ${depLabel(dept)} ${division ? "divisi " + division : "tingkat departemen"} untuk tanggal ini sudah ada.`); return;
    }
    const body = { report_date: f.report_date, division: division || null, summary: summary || null, personel_status: f.personel_status, materiil_status: f.materiil_status, logistik_status: f.logistik_status };
    setBusy(true); setErr("");
    try {
      if (r) {
        const { data, error } = await sb.from("readiness_reports").update(body).eq("id", r.id).eq("unit_id", unitId).eq("status", "draft").select("id");
        if (error) { setErr("Draf gagal disimpan: " + friendlyError(error)); return; }
        if (!data?.length) { setErr("Draf tidak tersimpan: laporan sudah diajukan, dihapus, atau akun ini tidak berhak. Muat ulang daftar."); return; }
        onSaved(`Draf laporan ${depLabel(dept)} diperbarui.`, f.report_date, String(r.id));
      } else {
        const { data, error } = await sb.from("readiness_reports").insert({ ...body, unit_id: unitId, department_code: dept, created_by: userId }).select("id");
        if (error) { setErr(isMissingTable(error) ? INACTIVE : "Laporan gagal disimpan: " + friendlyError(error)); return; }
        if (!data?.length) { setErr("Laporan tidak tersimpan: server tidak mengembalikan data. Muat ulang daftar."); return; }
        onSaved(`Draf laporan ${depLabel(dept)} tersimpan. Kepala Departemen dapat mengajukannya ke Komandan.`, f.report_date, data[0]?.id != null ? String(data[0].id) : null);
      }
    } catch (e) { setErr(friendlyError(e)); }
    finally { setBusy(false); }
  };

  return <OpsDialog kicker={`Laporan Kesiapan · ${depLabel(dept)}`} title={r ? "Ubah draf laporan" : "Buat laporan kesiapan"} sub="Disimpan sebagai draf. Setelah diajukan, laporan tidak dapat diubah kecuali ditarik kembali sebelum Diketahui Komandan."
    onClose={onClose} busy={busy} dirty={dirty} status={err}
    actions={<><button type="button" className="dg-btn" onClick={onClose} disabled={busy}>Batal</button>
      <button type="button" className="dg-btn dg-btn-accent" onClick={save} disabled={busy}>{busy ? "Menyimpan…" : "Simpan draf"}</button></>}>
    <div className="dg-ops-fgrid">
      <label className="dg-ops-field" htmlFor={ids.date}><span className="dg-ops-label">Tanggal laporan <em>wajib</em></span>
        <input id={ids.date} type="date" value={f.report_date} max={today} onChange={e => set("report_date", e.target.value)} /></label>
      {divs.length > 0
        ? <label className="dg-ops-field" htmlFor={ids.div}><span className="dg-ops-label">Divisi</span>
            <select id={ids.div} value={f.division} onChange={e => set("division", e.target.value)} aria-describedby={legacyDivision ? ids.div + "-h" : undefined}>
              <option value="">Tingkat departemen</option>
              {divs.map(v => <option key={v} value={v}>{v}</option>)}
            </select>
            {legacyDivision && <small id={ids.div + "-h"}>Divisi tersimpan “{legacyDivision}” tidak sesuai struktur organisasi; pilih divisi yang sah.</small>}</label>
        : <div className="dg-ops-field"><span className="dg-ops-label">Divisi</span>
            <p className="dg-ops-divnote">{depLabel(dept)} belum memiliki divisi; laporan tingkat departemen.</p></div>}
    </div>
    {ASPECTS.map(([k, label]) => <div key={k} className="dg-ops-field" role="group" aria-label={`Kesiapan ${label}`}>
      <span className="dg-ops-label">{label} <em>wajib</em></span>
      <div className="dg-ops-choice">{READINESS_LEVELS.map(l => <button type="button" key={l.id} aria-pressed={f[k] === l.id} className={"is-" + l.id} onClick={() => set(k, l.id)}>
        <i aria-hidden="true" />{l.label}</button>)}</div>
    </div>)}
    <label className="dg-ops-field" htmlFor={ids.sum}><span className="dg-ops-label">Ringkasan <em className="is-opt">opsional</em></span>
      <textarea id={ids.sum} value={f.summary} maxLength={4000} rows={4} placeholder="Kendala, kekurangan personel/materiil/logistik dan rencana tindak lanjut" onChange={e => set("summary", e.target.value)} />
      <small>{f.summary.length}/4000</small></label>
  </OpsDialog>;
}
