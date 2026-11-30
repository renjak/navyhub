"use client";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import Portal from "./Portal";
import "./styles/stock.css";
import { ACCESS_CHIPS, STOCK_GROUPS, groupById, groupOf, isMainTank, type StockGroup, type StockGroupId } from "./stockGroups";
import { PURPOSES, depLabel, friendlyError, legacyText, nfId, qtyUnit, todayWib } from "./displayId";

/* Dialog stok sederhana (Bahasa Indonesia). Semua logika simpan ada di sini; page.tsx hanya memasang.
   - "Tambah barang" (Admin/Komandan, sesuai RLS inventory_items): nama, kelompok, satuan, jumlah awal opsional.
     Kode barang dibuat otomatis (unik per satuan kapal); supply_class dan kategori diambil dari kelompok
     (tidak pernah "BBM"/"Air Tawar", itu khusus tangki utama). Jumlah awal dicatat sebagai barang masuk
     PENERIMAAN setelah barang dibuat, sehingga saldo dihitung trigger database.
   - "Catat masuk/keluar" (Admin/Komandan/Perwira/Operator): hanya barang yang boleh dicatat akun ini
     (departemen sendiri, atau semua untuk Admin/Komandan), jumlah dengan satuan dan pratinjau sisa.
     Tanggal WIB, kondisi sesuai aturan trigger, keperluan berupa kode CHECK atau kosong.
   - "Ubah barang" (Admin/Komandan): data barang tanpa menyentuh saldo.
   Saldo (stock_ready/stock_unready) tidak pernah ditulis langsung. */

type Row = Record<string, any>;
export type StockEditorMode = "item" | "movement" | "edit";
export type StockEditorProfile = {
  unit_id: string | null; role: string; department_code?: string | null;
  can_access_class_v?: boolean | null; stock_classes?: string[] | null;
};
export type StockAccess = { canManage: boolean; canAccessClassV: boolean; allowedClasses?: string[] | null };
/** Nilai awal untuk mode "item": kelompok terpilih dan isian awal (mis. data BBM skoci). */
export type NewItemDraft = { group?: StockGroupId | null; item_name?: string; category?: string; unit_of_measure?: string; item_code?: string };

export type StockEditorsProps = {
  supabase: any;
  profile: StockEditorProfile;
  userId: string;
  items: Row[];
  canManage: boolean;
  mode: StockEditorMode;
  onSaved: (message: string) => void;
  onClose: () => void;
  /** movement: barang yang langsung dipilih; edit: barang yang diubah. */
  itemId?: string | null;
  /** item: isian awal (lihat NewItemDraft). */
  draft?: NewItemDraft | Row | null;
  /** Bawaan: canManage || profile.can_access_class_v. */
  canAccessClassV?: boolean;
};

/* ---------------- aturan bersama (juga dipakai StockWorkspace) ---------------- */
export const UNGROUPED = "_none";
export const UNGROUPED_LABEL = "Belum dikelompokkan";
const OPERATOR_ROLES = ["admin", "commander", "officer", "operator"];
const DEPTS = ["OPS", "SIN", "EKA", "LOG"];

/** Sama dengan private.can_access_stock_class: Admin/Komandan semua kelas; lainnya sesuai profiles.stock_classes. */
export function classAllowed(cls: string, a: StockAccess): boolean {
  if (a.canManage) return true;
  const list = a.allowedClasses;
  if (cls === "V") return a.canAccessClassV && (!list || list.includes("V"));
  return !list || list.includes(cls);
}
/** Kelas database yang tercakup sebuah kelompok (Suku Cadang mencakup IX dan IV lama). */
export const groupClasses = (g: StockGroup) => ACCESS_CHIPS.find(c => c.classes.includes(g.supplyClass))?.classes ?? [g.supplyClass];
export function groupAllowed(g: StockGroup | StockGroupId | string | null | undefined, a: StockAccess): boolean {
  const grp = typeof g === "string" ? groupById(g) : g;
  if (!grp) return a.canManage;
  return groupClasses(grp).some(c => classAllowed(c, a));
}
/** Barang boleh tampil untuk akun ini (RLS tetap penentu akhir). Barang tanpa kelompok hanya untuk Admin/Komandan. */
export function itemAllowed(r: Row, a: StockAccess): boolean {
  const g = groupOf(r);
  if (!g) return a.canManage;
  const cls = String(r?.supply_class ?? "").trim();
  return cls ? classAllowed(cls, a) : groupAllowed(g, a);
}
/** Cermin kebijakan RESTRICTIVE insert stock_movements: departemen sendiri, tanpa departemen, atau Admin/Komandan. */
export function canMoveItem(r: Row, a: StockAccess, departmentCode?: string | null): boolean {
  if (!r || r.is_active === false || !itemAllowed(r, a)) return false;
  return a.canManage || !r.department_code || (!!departmentCode && r.department_code === departmentCode);
}
/** Kondisi menurut trigger apply_stock_movement_balance: tangki utama not_applicable; lainnya ready/unready. */
export const conditionFor = (item: Row, wanted?: string) => (isMainTank(item) ? "not_applicable" : wanted === "unready" ? "unready" : "ready");
export const recorderName = (p: Row | null | undefined) => [p?.rank_title, p?.full_name].map(v => String(v ?? "").trim()).filter(Boolean).join(" ");

/* Awalan kode otomatis per kelompok. BBM = Bahan Bakar Minyak (sama dengan kode tangki "BBM-…"), BB = Bahan Basah,
   BK = Bahan Kering; sama dengan skema dataset demo (BBM-, AT-, BB-, BK-, AMU-, MED-, SC-) agar nomor baru
   melanjutkan seri kelompok yang benar dan tidak tercampur dengan kelompok lain. */
export const GROUP_PREFIX: Record<StockGroupId, string> = { bahan_bakar: "BBM", air_tawar: "AT", bahan_basah: "BB", bahan_kering: "BK", amunisi: "AMU", medis: "MED", suku_cadang: "SC" };
/** Kode berikutnya untuk awalan kelompok, mis. ["BB-001","BB-007"] → "BB-008"; lebar angka mengikuti seri yang ada (["BB-06"] → "BB-07"). */
export function nextItemCode(prefix: string, codes: unknown[]): string {
  const re = new RegExp("^" + prefix + "-(\\d+)$", "i");
  let max = 0, width = 3;
  for (const c of codes) {
    const m = re.exec(String(c ?? "").trim());
    if (m && Number(m[1]) >= max) { width = Number(m[1]) === max ? Math.max(width, m[1].length) : m[1].length; max = Number(m[1]); }
  }
  return `${prefix}-${String(max + 1).padStart(width, "0")}`;
}
/** Jumlah stok: lebih dari 0 dan paling banyak 2 angka desimal (saldo database numeric(14,2)). "" bila sah. */
export function qtyProblem(q: number | null, unit?: string): string {
  if (q === null || !Number.isFinite(q) || q <= 0) return "Isi jumlah lebih dari 0.";
  if (Number(q.toFixed(2)) !== q) return q < 0.01 ? `Jumlah minimal 0,01${unit ? " " + unit : ""}.` : "Jumlah paling banyak 2 angka di belakang koma (mis. 2,25).";
  return "";
}
/** Pesan galat ramah. Pesan trigger database sudah berbahasa Indonesia dan diteruskan apa adanya. */
export function stockErrorText(e: any, ctx: "movement" | "item"): string {
  const msg = String(e?.message ?? e ?? "").trim(), code = String(e?.code ?? "");
  if (code === "42501" || /row-level security|permission denied/i.test(msg))
    return ctx === "movement" ? "Anda tidak berhak mencatat barang ini (departemen/kelompok)." : "Hanya Admin atau Komandan yang dapat menambah atau mengubah barang.";
  if (code === "23505") return "Kode barang sudah dipakai.";
  if (code === "23503") return "Data rujukan tidak ditemukan (barang atau departemen).";
  if (code === "23514" || /check constraint/i.test(msg)) return "Nilai ditolak database (periksa jumlah, keperluan dan kondisi).";
  if (/failed to fetch|networkerror|network request failed|load failed/i.test(msg)) return "Koneksi terputus. Periksa jaringan lalu coba lagi.";
  return friendlyError(e);
}
const round2 = (n: number) => Math.round(n * 100) / 100;
const toNum = (s: string) => { const t = s.trim(); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? n : NaN; };
const sameUnit = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();

/* ---------------- komponen kecil ---------------- */
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';
/* Dialog: fokus dikunci di dalam kartu (Tab/Shift+Tab berputar), Escape dan × menutup, ketukan latar hanya
   menutup selama belum ada isian (mencegah isian hilang karena salah ketuk di iPad), dan fokus kembali ke
   tombol pembuka setelah dialog tertutup. */
function Shell({ kicker, title, sub, onClose, saving, children, actions }: { kicker: string; title: string; sub?: string; onClose: () => void; saving: boolean; children: ReactNode; actions: ReactNode }) {
  const cardRef = useRef<HTMLElement>(null);
  const dirty = useRef(false), open = useRef(false);
  // dibaca saat render pertama, sebelum autoFocus di dalam dialog memindahkan fokus
  const [opener] = useState<HTMLElement | null>(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      // StrictMode (dev) menjalankan cleanup + effect sekali saat mount; kembalikan fokus hanya bila dialog benar-benar tertutup
      window.setTimeout(() => {
        if (open.current || !opener || opener === document.body || !opener.isConnected) return;
        const a = document.activeElement;
        if (!a || a === document.body) opener.focus({ preventScroll: true });
      }, 0);
    };
  }, [opener]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { if (!saving) onClose(); return; }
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
  }, [saving, onClose]);
  return <Portal><div className="dg-modal dg-stk-modal" data-lenis-prevent role="dialog" aria-modal="true" aria-labelledby="dg-stk-title" onMouseDown={e => { if (e.target === e.currentTarget && !saving && !dirty.current) onClose(); }}>
    <section ref={cardRef} className="dg-modal-card dg-editor dg-stk-editor" onInput={() => { dirty.current = true; }}>
      <header className="dg-stk-head">
        <div><small>{kicker}</small><h3 id="dg-stk-title">{title}</h3>{sub && <p>{sub}</p>}</div>
        <button type="button" className="dg-stk-x" aria-label="Tutup" onClick={onClose} disabled={saving}>×</button>
      </header>
      {children}
      <div className="dg-stk-actions">{actions}</div>
    </section>
  </div></Portal>;
}

function GroupPicker({ groups, value, onChange, disabled, label = "Kelompok" }: { groups: StockGroup[]; value: string | null; onChange: (id: StockGroupId) => void; disabled?: boolean; label?: string }) {
  return <div className="dg-stk-field" role="group" aria-label={label}>
    <span className="dg-stk-label">{label} <em>wajib</em></span>
    <div className="dg-stk-chips is-groups">{groups.map(g => <button type="button" key={g.id} aria-pressed={value === g.id} disabled={disabled} onClick={() => onChange(g.id)} className={g.restricted ? "is-restricted" : ""}>
      <b>{g.label}</b>{g.restricted && <small>akses terbatas</small>}
    </button>)}</div>
  </div>;
}

function UnitPicker({ units, value, custom, onPick, onCustom }: { units: string[]; value: string; custom: boolean; onPick: (u: string) => void; onCustom: () => void }) {
  return <div className="dg-stk-field" role="group" aria-label="Satuan">
    <span className="dg-stk-label">Satuan <em>wajib</em></span>
    <div className="dg-stk-chips">
      {units.map(u => <button type="button" key={u} aria-pressed={!custom && value.toLowerCase() === u.toLowerCase()} onClick={() => onPick(u)}>{u}</button>)}
      <button type="button" aria-pressed={custom} onClick={onCustom}>Lainnya…</button>
    </div>
    {custom && <label className="dg-stk-inline">Satuan lain<input value={value} maxLength={30} autoFocus placeholder="mis. Rim, Tabung, Lembar" onChange={e => onPick(e.target.value)} /></label>}
  </div>;
}

/** Bidang dengan teks bantuan: teks bantuan di luar <label> (bukan bagian nama aksesibel), dirujuk lewat aria-describedby. */
function Hinted({ hint, children }: { hint?: ReactNode; children: (describedBy: string | undefined) => ReactNode }) {
  const id = useId();
  if (!hint) return <>{children(undefined)}</>;
  return <div className="dg-stk-cell">{children(id)}<small id={id}>{hint}</small></div>;
}

function Text({ label, value, onChange, placeholder, type = "text", max, hint }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; type?: string; max?: number; hint?: string }) {
  return <Hinted hint={hint}>{db => <label>{label}<input type={type} value={value} placeholder={placeholder} maxLength={type === "text" ? max ?? 120 : undefined} inputMode={type === "number" ? "decimal" : undefined} step={type === "number" ? "any" : undefined} min={type === "number" ? 0 : undefined} aria-describedby={db} onChange={e => onChange(e.target.value)} /></label>}</Hinted>;
}

/* ---------------- komponen utama ---------------- */
export default function StockEditors(p: StockEditorsProps) {
  const cav = p.canAccessClassV ?? (p.canManage || !!p.profile.can_access_class_v), classes = p.profile.stock_classes;
  const access = useMemo<StockAccess>(() => ({ canManage: p.canManage, canAccessClassV: cav, allowedClasses: classes ?? undefined }), [p.canManage, cav, classes]);
  if (p.mode === "movement") return <MovementForm p={p} access={access} />;
  return <ItemForm p={p} access={access} />;
}

/* ---------------- Catat masuk/keluar ---------------- */
function MovementForm({ p, access }: { p: StockEditorsProps; access: StockAccess }) {
  const canOperate = OPERATOR_ROLES.includes(p.profile.role);
  const movable = useMemo(() => p.items.filter(r => canMoveItem(r, access, p.profile.department_code)), [p.items, access, p.profile.department_code]);
  const buckets = useMemo(() => {
    const m = new Map<string, Row[]>();
    for (const r of movable) { const k = groupOf(r) ?? UNGROUPED; if (!m.has(k)) m.set(k, []); m.get(k)!.push(r); }
    const order = [...STOCK_GROUPS.map(g => ({ id: g.id as string, label: g.label })), { id: UNGROUPED, label: UNGROUPED_LABEL }];
    return order.filter(o => m.has(o.id)).map(o => ({ ...o, rows: m.get(o.id)!.sort((a, b) => String(a.item_name ?? "").localeCompare(String(b.item_name ?? ""), "id")) }));
  }, [movable]);

  const [saving, setSaving] = useState(false), [err, setErr] = useState("");
  const [itemId, setItemId] = useState(() => (p.itemId && movable.some(r => r.id === p.itemId) ? p.itemId : movable.length === 1 ? movable[0].id : ""));
  const [type, setType] = useState<"inbound" | "outbound">("inbound");
  const [qty, setQty] = useState("");
  const [date, setDate] = useState(() => todayWib());
  const [cond, setCond] = useState<"ready" | "unready">("ready");
  const [purpose, setPurpose] = useState<string>("PENERIMAAN"), [purposeTouched, setPurposeTouched] = useState(false);
  const [ref, setRef] = useState(""), [notes, setNotes] = useState("");
  useEffect(() => { setErr(""); }, [itemId, type, qty, cond, date]);

  const item = movable.find(r => r.id === itemId) || null;
  const tank = !!item && isMainTank(item);
  const unit = String(item?.unit_of_measure ?? "").trim();
  const useUnready = !tank && cond === "unready";
  const avail = item ? Number((useUnready ? item.stock_unready : item.stock_ready) || 0) : 0;
  const q = toNum(qty);
  // saldo database 2 desimal: jumlah dengan desimal lebih banyak ditolak di sini, tidak dibulatkan diam-diam
  const qMsg = q === null ? "" : qtyProblem(q, unit);
  const qOk = q !== null && !qMsg;
  const after = qOk && item ? round2(type === "inbound" ? avail + (q as number) : avail - (q as number)) : null;
  const ids = { item: useId(), meta: useId(), qty: useId(), preview: useId(), date: useId() };
  const cap = tank && Number(item?.capacity_liters) > 0 ? Number(item!.capacity_liters) : null;
  const overOut = after !== null && after < 0;
  const overCap = after !== null && cap !== null && type === "inbound" && after > cap;
  const today = todayWib();
  const pickType = (t: "inbound" | "outbound") => { setType(t); if (!purposeTouched) setPurpose(t === "inbound" ? "PENERIMAAN" : ""); };
  const stockWord = useUnready ? "sisa tidak siap" : "sisa";

  const save = async () => {
    setErr("");
    if (!p.profile.unit_id || !p.userId) { setErr("Data akun atau satuan kapal tidak tersedia."); return; }
    if (!item) { setErr("Pilih barang."); return; }
    if (!qOk) { setErr(qMsg || "Isi jumlah lebih dari 0."); return; }
    if (overOut) { setErr(`Jumlah keluar melebihi ${stockWord} (${qtyUnit(avail, unit)}).`); return; }
    if (overCap) { setErr(`Melebihi kapasitas tangki (${qtyUnit(cap, unit)}).`); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setErr("Tanggal tidak valid."); return; }
    if (date > today) { setErr("Tanggal tidak boleh melewati hari ini."); return; }
    const purposeCode = PURPOSES.some(x => x.code === purpose) ? purpose : null;
    setSaving(true);
    try {
      const { error } = await p.supabase.from("stock_movements").insert({
        unit_id: p.profile.unit_id, item_id: item.id, movement_type: type, quantity: q, movement_date: date,
        reference_no: ref.trim() || null, condition_status: conditionFor(item, cond), movement_purpose: purposeCode,
        notes: notes.trim() || null, recorded_by: p.userId,
      });
      if (error) { setSaving(false); setErr("Transaksi ditolak: " + stockErrorText(error, "movement")); return; }
    } catch (e) { setSaving(false); setErr("Transaksi ditolak: " + stockErrorText(e, "movement")); return; }
    let now: number | null = after;
    try {
      const { data } = await p.supabase.from("inventory_items").select("stock_ready,stock_unready").eq("id", item.id).maybeSingle();
      if (data) now = Number((useUnready ? data.stock_unready : data.stock_ready) ?? now);
    } catch { /* saldo dari pratinjau */ }
    setSaving(false);
    p.onSaved(`Tercatat: ${type === "inbound" ? "Masuk" : "Keluar"} ${qtyUnit(q, unit)} · ${legacyText(item.item_name)}. Sisa sekarang ${qtyUnit(now, unit)}${useUnready ? " (tidak siap)" : ""}.`);
  };

  if (!canOperate) return <Shell kicker="Stok & Logistik" title="Catat masuk/keluar" onClose={p.onClose} saving={false} actions={<button type="button" className="dg-btn dg-btn-accent" onClick={p.onClose}>Tutup</button>}>
    <p className="dg-stk-empty">Akun ini hanya dapat melihat data stok.</p></Shell>;
  if (!movable.length) return <Shell kicker="Stok & Logistik" title="Catat masuk/keluar" onClose={p.onClose} saving={false} actions={<button type="button" className="dg-btn dg-btn-accent" onClick={p.onClose}>Tutup</button>}>
    <p className="dg-stk-empty">Belum ada barang yang dapat Anda catat. Barang yang dapat dicatat adalah barang aktif milik departemen Anda{p.profile.department_code ? ` (${depLabel(p.profile.department_code)})` : ""} pada kelompok yang diizinkan untuk akun ini.</p></Shell>;

  return <Shell kicker="Stok & Logistik" title="Catat masuk/keluar" sub="Saldo dihitung otomatis oleh database." onClose={p.onClose} saving={saving}
    actions={<><button type="button" className="dg-btn" onClick={p.onClose} disabled={saving}>Batal</button><button type="button" className="dg-btn dg-btn-accent" onClick={save} disabled={saving || !item || !qOk || overOut || overCap}>{saving ? "Menyimpan…" : "Simpan"}</button></>}>
    <div className="dg-stk-field">
      <label htmlFor={ids.item}><span className="dg-stk-label">Barang <em>wajib</em></span></label>
      <select id={ids.item} value={itemId} autoFocus={!itemId} aria-describedby={item ? ids.meta : undefined} onChange={e => setItemId(e.target.value)}>
        <option value="">Pilih barang…</option>
        {buckets.map(b => <optgroup key={b.id} label={b.label}>{b.rows.map(r => <option key={r.id} value={r.id}>{legacyText(r.item_name) || r.item_code || "—"} — sisa {qtyUnit(r.stock_ready, r.unit_of_measure)}</option>)}</optgroup>)}
      </select>
      {item && <small id={ids.meta}>{groupById(groupOf(item))?.label ?? UNGROUPED_LABEL}{item.item_code ? ` · ${item.item_code}` : ""}{item.department_code ? ` · ${depLabel(item.department_code)}` : ""}{cap !== null ? ` · kapasitas ${qtyUnit(cap, unit)}` : ""}{!tank && Number(item.stock_unready) > 0 ? ` · tidak siap ${qtyUnit(item.stock_unready, unit)}` : ""}</small>}
    </div>

    <div className="dg-stk-field" role="group" aria-label="Jenis">
      <span className="dg-stk-label">Jenis</span>
      <div className="dg-stk-toggle">
        <button type="button" className="is-in" aria-pressed={type === "inbound"} onClick={() => pickType("inbound")}><span aria-hidden="true">↓</span>Masuk</button>
        <button type="button" className="is-out" aria-pressed={type === "outbound"} onClick={() => pickType("outbound")}><span aria-hidden="true">↑</span>Keluar</button>
      </div>
    </div>

    <div className="dg-stk-field">
      <label htmlFor={ids.qty}><span className="dg-stk-label">Jumlah <em>wajib</em></span></label>
      {/* satuan tampil di samping kotak; untuk pembaca layar satuan sudah ada di pratinjau (aria-describedby) */}
      <span className="dg-stk-qty"><input id={ids.qty} type="number" inputMode="decimal" min={0} step="0.01" value={qty} autoFocus={!!itemId} placeholder="0" aria-describedby={ids.preview} aria-invalid={qMsg || overOut || overCap ? true : undefined} onChange={e => setQty(e.target.value)} /><b aria-hidden="true">{unit || "satuan"}</b></span>
      <span id={ids.preview} className={"dg-stk-preview" + (qMsg || overOut || overCap ? " is-bad" : "")} aria-live="polite">
        {!item ? "Pilih barang untuk melihat sisa stok."
          : qMsg ? <>{qMsg} Sisa sekarang <b>{qtyUnit(avail, unit)}</b>{useUnready ? " (tidak siap)" : ""}</>
          : after === null ? <>Sisa sekarang <b>{qtyUnit(avail, unit)}</b>{useUnready ? " (tidak siap)" : ""}</>
          : <>Sisa sekarang <b>{qtyUnit(avail, unit)}</b> → setelah dicatat <b>{qtyUnit(after, unit)}</b>{overOut ? ` · melebihi ${stockWord}` : overCap ? " · melebihi kapasitas tangki" : ""}</>}
      </span>
    </div>

    <details className="dg-stk-more">
      <summary>Detail lainnya <small>tanggal, keperluan, referensi, catatan</small></summary>
      <div className="dg-stk-grid">
        <div className="dg-stk-cell"><label>Tanggal<input type="date" value={date} max={today} aria-describedby={ids.date} onChange={e => setDate(e.target.value)} /></label><small id={ids.date}>Bawaan: hari ini (WIB).</small></div>
        <label>Keperluan<select value={purpose} onChange={e => { setPurpose(e.target.value); setPurposeTouched(true); }}>
          <option value="">— Tanpa keperluan —</option>
          {PURPOSES.map(x => <option key={x.code} value={x.code}>{x.label}</option>)}
        </select></label>
        {!tank && item && <div className="dg-stk-field" role="group" aria-label="Kondisi stok"><span className="dg-stk-label">Kondisi stok</span>
          <div className="dg-stk-chips is-two"><button type="button" aria-pressed={cond === "ready"} onClick={() => setCond("ready")}>Siap</button><button type="button" aria-pressed={cond === "unready"} onClick={() => setCond("unready")}>Tidak siap</button></div></div>}
        <Text label="Nomor referensi" value={ref} onChange={setRef} placeholder="mis. nomor nota / surat" max={80} />
        <label className="dg-stk-wide">Catatan<textarea value={notes} rows={2} maxLength={500} placeholder="Opsional" onChange={e => setNotes(e.target.value)} /></label>
      </div>
    </details>
    {err && <p className="dg-note dg-err" role="alert">{err}</p>}
  </Shell>;
}

/* ---------------- Tambah barang / Ubah barang ---------------- */
function ItemForm({ p, access }: { p: StockEditorsProps; access: StockAccess }) {
  const editing = p.mode === "edit";
  const src: Row | null = editing ? p.items.find(r => r.id === p.itemId) ?? null : null;
  const d: Row = (editing ? src : p.draft) || {};
  const groups = STOCK_GROUPS.filter(g => groupAllowed(g, access));
  const tank = !!src && isMainTank(src);
  const startGroup = editing ? (src ? groupOf(src) : null) : (groupById(d.group ?? d.stock_group)?.id ?? (d.category ? groupOf({ category: d.category }) : null));
  const s = (k: string) => (d[k] === null || d[k] === undefined ? "" : String(d[k]));

  // Ubah barang: satuan tersimpan tetap menjadi pilihan dan tidak pernah diganti otomatis saat kelompok berubah,
  // karena saldo dan seluruh riwayat masuk/keluar tercatat (dan ditampilkan) dalam satuan barang.
  const storedUnit = editing ? s("unit_of_measure").trim() : "";
  const unitChoices = (grp: StockGroup | null, current: string, custom: boolean) => {
    const base = grp?.units ?? [];
    if (!editing) return base;
    const extra: string[] = [];
    for (const u of [storedUnit, custom ? "" : current.trim()]) if (u && !base.some(b => sameUnit(b, u)) && !extra.some(x => sameUnit(x, u))) extra.push(u);
    return [...extra, ...base];
  };

  const [saving, setSaving] = useState(false), [err, setErr] = useState("");
  const [group, setGroup] = useState<StockGroupId | null>(startGroup && groups.some(g => g.id === startGroup) ? startGroup : null);
  const g = groupById(group);
  const [name, setName] = useState(s("item_name"));
  const [unit, setUnit] = useState(() => s("unit_of_measure") || (g?.units[0] ?? ""));
  const [customUnit, setCustomUnit] = useState(() => !!s("unit_of_measure") && !unitChoices(g, s("unit_of_measure"), false).some(u => sameUnit(u, s("unit_of_measure"))));
  const [unitOk, setUnitOk] = useState(false);
  const unitKey = unit.trim().toLowerCase();
  useEffect(() => { setUnitOk(false); }, [unitKey]); // setiap satuan baru perlu dikonfirmasi ulang
  const unitChanged = editing && !!storedUnit && !!unit.trim() && !sameUnit(storedUnit, unit);
  const fid = { opening: useId(), openingUnit: useId(), openingHint: useId(), dept: useId() };
  const [opening, setOpening] = useState("");
  const [code, setCode] = useState(s("item_code"));
  const [minimum, setMinimum] = useState(editing ? s("minimum_stock") : "");
  const [dept, setDept] = useState(editing ? s("department_code") : "");
  const [brand, setBrand] = useState(s("brand")), [lot, setLot] = useState(s("lot_no"));
  const [caliber, setCaliber] = useState(s("caliber")), [caliberUnit, setCaliberUnit] = useState(s("caliber_unit")), [caliber2, setCaliber2] = useState(s("secondary_caliber"));
  const [ammoType, setAmmoType] = useState(s("ammo_type")), [year, setYear] = useState(s("manufacture_year")), [country, setCountry] = useState(s("country_of_origin"));
  const [price, setPrice] = useState(s("unit_price")), [capacity, setCapacity] = useState(s("capacity_liters"));
  const [active, setActive] = useState(d.is_active !== false);
  useEffect(() => { setErr(""); }, [name, group, unit, opening, code]);

  const autoDept = group === "amunisi" ? "OPS" : "LOG";
  const showAmmo = group === "amunisi" || [caliber, caliberUnit, caliber2, ammoType].some(Boolean);
  const pickGroup = (id: StockGroupId) => {
    setGroup(id);
    const ng = groupById(id);
    // barang baru: satuan ikut kelompok; Ubah barang: satuan hanya diisi otomatis bila belum ada
    if (ng && !customUnit && !(editing && unit.trim()) && !ng.units.some(u => sameUnit(u, unit))) setUnit(ng.units[0]);
  };
  const title = editing ? "Ubah barang" : "Tambah barang";
  const close = <button type="button" className="dg-btn dg-btn-accent" onClick={p.onClose}>Tutup</button>;
  if (!p.canManage) return <Shell kicker="Stok & Logistik" title={title} onClose={p.onClose} saving={false} actions={close}><p className="dg-stk-empty">Hanya Admin atau Komandan yang dapat menambah atau mengubah barang.</p></Shell>;
  if (editing && !src) return <Shell kicker="Stok & Logistik" title={title} onClose={p.onClose} saving={false} actions={close}><p className="dg-stk-empty">Barang tidak ditemukan. Muat ulang daftar stok lalu coba lagi.</p></Shell>;

  const optional = (): Row | string => {
    const out: Row = {};
    const txt: Array<[string, string]> = [["brand", brand], ["lot_no", lot], ["caliber", caliber], ["caliber_unit", caliberUnit], ["secondary_caliber", caliber2], ["ammo_type", ammoType], ["country_of_origin", country]];
    for (const [k, v] of txt) { const t = v.trim(); if (t || editing) out[k] = t || null; }
    const min = toNum(minimum);
    if (Number.isNaN(min) || (min !== null && min < 0)) return "Stok minimum harus angka 0 atau lebih.";
    out.minimum_stock = min ?? 0;
    const pr = toNum(price);
    if (Number.isNaN(pr) || (pr !== null && pr < 0)) return "Harga satuan harus angka 0 atau lebih.";
    if (pr !== null || editing) out.unit_price = pr;
    const yr = toNum(year);
    if (Number.isNaN(yr) || (yr !== null && (!Number.isInteger(yr) || yr < 1900 || yr > 2200))) return "Tahun pembuatan harus angka 1900–2200.";
    if (yr !== null || editing) out.manufacture_year = yr;
    return out;
  };

  const saveNew = async () => {
    setErr("");
    if (!p.profile.unit_id || !p.userId) { setErr("Data akun atau satuan kapal tidak tersedia."); return; }
    const nm = name.trim(), un = unit.trim();
    if (nm.length < 2) { setErr("Isi nama barang."); return; }
    if (!g) { setErr("Pilih kelompok."); return; }
    if (!un) { setErr("Pilih satuan."); return; }
    const op = toNum(opening);
    if (Number.isNaN(op) || (op !== null && op < 0)) { setErr("Jumlah awal harus angka 0 atau lebih."); return; }
    if (op !== null && op > 0 && qtyProblem(op, un)) { setErr("Jumlah awal: " + qtyProblem(op, un)); return; }
    const extra = optional();
    if (typeof extra === "string") { setErr(extra); return; }
    // kategori dari kelompok; kategori isian awal (mis. "Bahan Bakar Skoci") dipakai bila tetap di kelompok yang sama
    const dc = s("category").trim();
    const category = dc && !isMainTank({ category: dc }) && groupOf({ category: dc, supply_class: g.supplyClass }) === g.id ? dc : g.defaultCategory;
    const department_code = p.canManage ? dept || autoDept : p.profile.department_code || null;
    const base = { unit_id: p.profile.unit_id, item_name: nm, category, supply_class: g.supplyClass, department_code, unit_of_measure: un, is_active: true, ...extra };
    const prefix = GROUP_PREFIX[g.id];
    let wanted = code.trim(), auto = !wanted;
    const presetCode = !!wanted && wanted === s("item_code");
    let known: unknown[] = p.items.map(r => r.item_code);
    setSaving(true);
    if (auto) {
      try {
        const { data } = await p.supabase.from("inventory_items").select("item_code").eq("unit_id", p.profile.unit_id).like("item_code", prefix + "-%").limit(2000);
        if (Array.isArray(data)) known = known.concat(data.map((r: Row) => r.item_code));
      } catch { /* pakai daftar yang sudah dimuat */ }
    }
    let row: Row | null = null, lastErr: any = null;
    for (let attempt = 0; attempt < 6 && !row; attempt++) {
      const itemCode = auto ? nextItemCode(prefix, known) : wanted;
      try {
        const { data, error } = await p.supabase.from("inventory_items").insert({ ...base, item_code: itemCode }).select("*").single();
        if (!error && data) { row = data; break; }
        lastErr = error;
        if (String(error?.code) !== "23505") break;
        if (auto) known.push(itemCode);
        else if (presetCode) { auto = true; wanted = ""; } // kode bawaan sudah dipakai → buat otomatis
        else break;
      } catch (e) { lastErr = e; break; }
    }
    if (!row) {
      setSaving(false);
      setErr(String(lastErr?.code) === "23505" && !auto ? "Kode barang sudah dipakai. Ganti kodenya atau kosongkan agar dibuat otomatis." : "Barang tidak tersimpan: " + stockErrorText(lastErr, "item"));
      return;
    }
    const label = `"${nm}" (kode ${row.item_code})`;
    if (op && op > 0) {
      let mvErr: any = null;
      try {
        const { error } = await p.supabase.from("stock_movements").insert({
          unit_id: p.profile.unit_id, item_id: row.id, movement_type: "inbound", quantity: op, movement_date: todayWib(),
          reference_no: null, condition_status: conditionFor(row), movement_purpose: "PENERIMAAN",
          notes: "Jumlah awal saat barang ditambahkan", recorded_by: p.userId,
        });
        mvErr = error;
      } catch (e) { mvErr = e; }
      setSaving(false);
      p.onSaved(mvErr
        ? `Barang ${label} ditambahkan, tetapi jumlah awal belum tercatat: ${stockErrorText(mvErr, "movement")} Catat lewat "Catat masuk/keluar".`
        : `Barang ${label} ditambahkan dengan jumlah awal ${qtyUnit(op, un)}.`);
      return;
    }
    setSaving(false);
    p.onSaved(`Barang ${label} ditambahkan.`);
  };

  const saveEdit = async () => {
    setErr("");
    if (!src || !p.profile.unit_id) { setErr("Data barang atau satuan kapal tidak tersedia."); return; }
    const nm = name.trim(), un = unit.trim(), cd = code.trim();
    if (nm.length < 2) { setErr("Isi nama barang."); return; }
    if (!cd) { setErr("Isi kode barang."); return; }
    if (!un) { setErr("Pilih satuan."); return; }
    if (!g && !tank) { setErr("Pilih kelompok barang terlebih dahulu."); return; }
    if (unitChanged && !unitOk) { setErr(`Centang konfirmasi perubahan satuan, atau kembalikan satuan ke ${storedUnit}.`); return; }
    const extra = optional();
    if (typeof extra === "string") { setErr(extra); return; }
    const payload: Row = { ...extra, item_code: cd, item_name: nm, unit_of_measure: un, department_code: dept || null, is_active: active, updated_at: new Date().toISOString() };
    if (tank) {
      const c = toNum(capacity);
      if (Number.isNaN(c) || (c !== null && c <= 0)) { setErr("Kapasitas tangki harus angka lebih dari 0."); return; }
      if (c !== null && c < Number(src.stock_ready || 0)) { setErr(`Kapasitas tidak boleh di bawah isi sekarang (${qtyUnit(src.stock_ready, un)}).`); return; }
      if (c !== null) payload.capacity_liters = c;
    } else if (g) {
      // kelompok berubah (atau kelas belum terisi): kategori + kelas mengikuti kelompok; tangki utama tidak pernah diubah
      if (groupOf(src) !== g.id) { payload.category = g.defaultCategory; payload.supply_class = g.supplyClass; }
      else if (!String(src.supply_class ?? "").trim()) payload.supply_class = g.supplyClass;
    }
    setSaving(true);
    try {
      const { data, error } = await p.supabase.from("inventory_items").update(payload).eq("id", src.id).eq("unit_id", p.profile.unit_id).select("id").maybeSingle();
      setSaving(false);
      if (error) { setErr(String(error.code) === "23505" ? "Kode barang sudah dipakai barang lain." : "Perubahan tidak tersimpan: " + stockErrorText(error, "item")); return; }
      if (!data) { setErr("Tidak ada perubahan tersimpan: barang tidak ditemukan di satuan ini atau akun tidak berhak mengubahnya."); return; }
    } catch (e) { setSaving(false); setErr("Perubahan tidak tersimpan: " + stockErrorText(e, "item")); return; }
    p.onSaved(`Perubahan "${nm}" tersimpan.`);
  };

  return <Shell kicker="Stok & Logistik" title={title}
    sub={editing ? "Saldo tidak diubah di sini; gunakan Catat masuk/keluar." : "Cukup isi nama, kelompok dan satuan. Jumlah awal dicatat sebagai barang masuk."}
    onClose={p.onClose} saving={saving}
    actions={<><button type="button" className="dg-btn" onClick={p.onClose} disabled={saving}>Batal</button><button type="button" className="dg-btn dg-btn-accent" onClick={editing ? saveEdit : saveNew} disabled={saving}>{saving ? "Menyimpan…" : "Simpan"}</button></>}>
    <label className="dg-stk-field"><span className="dg-stk-label">Nama barang <em>wajib</em></span>
      <input value={name} maxLength={120} autoFocus={!editing} placeholder="mis. Beras, Oli mesin SAE 40, Kasa steril" onChange={e => setName(e.target.value)} /></label>

    {tank
      ? <p className="dg-stk-note">Tangki utama ({legacyText(src?.category)}): kelompok dan kategori tidak dapat diubah karena dipakai perhitungan saldo tangki.</p>
      : <GroupPicker groups={groups} value={group} onChange={pickGroup} />}
    {editing && !tank && g && src && groupOf(src) !== g.id && <p className="dg-stk-note">Mengubah kelompok juga mengubah hak akses barang ini (mis. Amunisi hanya untuk akun berizin).</p>}

    {g || tank
      ? <UnitPicker units={unitChoices(g, unit, customUnit)} value={unit} custom={customUnit} onPick={u => setUnit(u)} onCustom={() => { setCustomUnit(true); setUnit(""); }} />
      : <p className="dg-stk-note">Pilih kelompok untuk melihat pilihan satuan.</p>}
    {customUnit && !!(g?.units.length) && <button type="button" className="dg-stk-link" onClick={() => { setCustomUnit(false); setUnit(storedUnit || g!.units[0]); }}>Kembali ke pilihan satuan</button>}
    {unitChanged && src && <div className="dg-stk-note is-warn" role="group" aria-label="Perubahan satuan">
      <p>Satuan akan diubah dari <b>{storedUnit}</b> menjadi <b>{unit.trim()}</b>. Angka saldo ({nfId(src.stock_ready, 2)}{!tank && Number(src.stock_unready) > 0 ? ` siap, ${nfId(src.stock_unready, 2)} tidak siap` : ""}) dan semua catatan masuk/keluar lama tidak dikonversi; semuanya akan dibaca dalam satuan baru.</p>
      <label className="dg-stk-check"><input type="checkbox" checked={unitOk} onChange={e => setUnitOk(e.target.checked)} />Ya, ubah satuan barang ini menjadi {unit.trim()}</label>
    </div>}

    {!editing && <div className="dg-stk-field"><label htmlFor={fid.opening}><span className="dg-stk-label">Jumlah awal <em className="is-opt">opsional</em></span></label>
      <span className="dg-stk-qty"><input id={fid.opening} type="number" inputMode="decimal" min={0} step="0.01" value={opening} placeholder="0" aria-describedby={`${fid.openingUnit} ${fid.openingHint}`} onChange={e => setOpening(e.target.value)} /><b id={fid.openingUnit}>{unit || "satuan"}</b></span>
      <small id={fid.openingHint}>Dicatat sebagai barang masuk (Penerimaan) hari ini, sehingga saldo dihitung otomatis. Paling banyak 2 angka di belakang koma.</small></div>}

    <details className="dg-stk-more" open={editing}>
      <summary>{editing ? "Detail barang" : "Detail lainnya"} <small>kode, stok minimum, departemen{showAmmo ? ", kaliber" : ""}</small></summary>
      <div className="dg-stk-grid">
        <Text label="Kode barang" value={code} onChange={setCode} max={40} placeholder={editing ? "" : `Otomatis, mis. ${nextItemCode(g ? GROUP_PREFIX[g.id] : "BK", p.items.map(r => r.item_code))}`} hint={editing ? undefined : "Kosongkan agar dibuat otomatis."} />
        <Text label="Stok minimum" type="number" value={minimum} onChange={setMinimum} placeholder="0" hint={unit ? `dalam ${unit}` : undefined} />
        <div className="dg-stk-cell"><label>Departemen<select value={dept} aria-describedby={fid.dept} onChange={e => setDept(e.target.value)}>
          {editing ? <option value="">Tanpa departemen</option> : <option value="">Otomatis ({depLabel(autoDept)})</option>}
          {DEPTS.map(c => <option key={c} value={c}>{depLabel(c)}</option>)}
        </select></label><small id={fid.dept}>Barang hanya dapat dicatat oleh departemen pemiliknya (dan Admin/Komandan).</small></div>
        <Text label="Merek" value={brand} onChange={setBrand} />
        <Text label="Nomor lot" value={lot} onChange={setLot} max={60} />
        <Text label="Harga satuan (Rp)" type="number" value={price} onChange={setPrice} />
        {showAmmo && <>
          <Text label="Kaliber" value={caliber} onChange={setCaliber} max={40} placeholder="mis. 30" />
          <Text label="Satuan kaliber" value={caliberUnit} onChange={setCaliberUnit} max={20} placeholder="mis. MM" />
          <Text label="Kaliber sekunder" value={caliber2} onChange={setCaliber2} max={40} />
          <Text label="Jenis amunisi" value={ammoType} onChange={setAmmoType} max={60} placeholder="mis. latihan, tajam" />
          <Text label="Tahun pembuatan" type="number" value={year} onChange={setYear} placeholder="mis. 2024" />
          <Text label="Negara asal" value={country} onChange={setCountry} max={60} />
        </>}
        {tank && <Text label="Kapasitas tangki (liter)" type="number" value={capacity} onChange={setCapacity} />}
        {editing && <div className="dg-stk-field" role="group" aria-label="Status"><span className="dg-stk-label">Status</span>
          <div className="dg-stk-chips is-two"><button type="button" aria-pressed={active} onClick={() => setActive(true)}>Aktif</button><button type="button" aria-pressed={!active} onClick={() => setActive(false)}>Nonaktif</button></div></div>}
      </div>
    </details>
    {err && <p className="dg-note dg-err" role="alert">{err}</p>}
  </Shell>;
}
