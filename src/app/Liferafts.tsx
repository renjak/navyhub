"use client";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import Readiness, { OpsConfirm, OpsDialog, OpsTabs, SeedChip, atWib, isDateKey, isMissingTable, takeOpsTab, who, type OpsProps } from "./Readiness";
import { useFocusAfterReload } from "./focusReturn";
import { IS_WEB_DEMO } from "./demo/mode";
import { CONDITIONS, dateId, friendlyError, nfId, todayWib } from "./displayId";
import "./styles/ops.css";

/* Kondisi Teknis · Rakit Penolong (Versi 2.1.5) — tabel public.liferafts.
   Daftar rakit penolong: kode, lokasi, kapasitas, jenis, tanggal servis dan kondisi.
   - Tambah/ubah: Admin, Komandan, Perwira. Hapus: Admin, Komandan (RLS + trigger private.prepare_liferaft).
   - Peringatan "Servis lewat" bila servis berikutnya sebelum hari ini (WIB); "Servis ≤30 hari" bila dalam 30 hari.
   - Tidak ada data bawaan; kolom kosong tampil "—". Penandaan pada model 3D belum termasuk versi ini.
   File ini juga mengekspor KondisiTeknisTabs (tab modul Kondisi Teknis). */

type Row = Record<string, any>;
/* is_seed hanya ada di database demo (rakit contoh tidak dapat dihapus); kueri produksi tidak berubah. */
const COLS = "id,unit_id,code,location,capacity_persons,raft_type,last_service_date,next_service_date,condition,notes,created_at,updated_by,updated_by_name,updated_at" + (IS_WEB_DEMO ? ",is_seed" : "");
const INACTIVE = "Data rakit penolong belum aktif di database ini.";
const COND_CLASS: Record<string, string> = { "Baik": "ok", "Perlu Perhatian": "warn", "Rusak Ringan": "warn", "Rusak Berat": "bad" };

/** Selisih hari kalender antara dua kunci tanggal (b − a). */
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5);
/** Status servis: "lewat" (sebelum hari ini), "dekat" (0–30 hari), null (lebih jauh atau tanggal kosong). */
export function serviceDue(next: unknown, today = todayWib()): "lewat" | "dekat" | null {
  const s = String(next ?? "");
  if (!isDateKey(s)) return null;
  const d = dayDiff(today, s);
  return d < 0 ? "lewat" : d <= 30 ? "dekat" : null;
}

export default function Liferafts({ supabase: sb, unitId, role, viewer }: OpsProps) {
  const ro = !!viewer || role === "viewer";
  const canEdit = !ro && ["admin", "commander", "officer"].includes(role);
  const canDelete = !ro && ["admin", "commander"].includes(role);
  const [rows, setRows] = useState<Row[]>([]), [loading, setLoading] = useState(true), [inactive, setInactive] = useState(false), [msg, setMsg] = useState("");
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [del, setDel] = useState<Row | null>(null), [busy, setBusy] = useState(false), [delErr, setDelErr] = useState("");
  const today = todayWib();
  const noticeRef = useRef<HTMLParagraphElement | null>(null);
  /* fokus setelah hapus: tombol Hapus ikut hilang bersama kartunya (focusReturn.ts) → catatan status */
  const keepFocus = useFocusAfterReload(rows);
  const toNotice = () => noticeRef.current;

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await sb.from("liferafts").select(COLS).eq("unit_id", unitId).order("code").limit(200);
    setLoading(false);
    if (error) { setRows([]); if (isMissingTable(error)) setInactive(true); else setMsg("Data rakit penolong gagal dimuat: " + friendlyError(error)); return; }
    setInactive(false); setRows(data || []);
  }, [sb, unitId]);
  useEffect(() => { void load(); }, [load]);

  const sorted = useMemo(() => [...rows].sort((a, b) => String(a.code ?? "").localeCompare(String(b.code ?? ""), "id", { numeric: true })), [rows]);
  const caps = rows.map(r => Number(r.capacity_persons)).filter(n => Number.isFinite(n) && n > 0);
  const totalCap = caps.length ? caps.reduce((a, b) => a + b, 0) : null;
  const overdue = rows.filter(r => serviceDue(r.next_service_date, today) === "lewat").length;
  const soon = rows.filter(r => serviceDue(r.next_service_date, today) === "dekat").length;

  const remove = async () => {
    if (!del || busy) return;
    setBusy(true); setDelErr("");
    try {
      const { data, error } = await sb.from("liferafts").delete().eq("id", del.id).eq("unit_id", unitId).select("id");
      if (error) { setDelErr("Data gagal dihapus: " + friendlyError(error)); return; }
      if (!data?.length) { setDelErr("Data tidak dihapus: sudah dihapus atau akun ini tidak berhak (hanya Admin/Komandan)."); return; }
      keepFocus(toNotice); setMsg(`Rakit ${del.code} dihapus dari daftar.`); setDel(null); await load();
    } catch (e) { setDelErr(friendlyError(e)); }
    finally { setBusy(false); }
  };

  return <div className="dg-ops dg-ops-rafts-mod">
    <section className="dg-glass dg-card">
      <div className="dg-card-head">
        <div>
          <div className="dg-eyebrow">Daftar rujukan · keselamatan</div>
          <h2 className="dg-h dg-card-title">Rakit Penolong</h2>
          <div className="dg-sub">Lokasi penempatan, kapasitas dan jadwal servis rakit penolong.{canEdit ? "" : " Hanya Admin, Komandan dan Perwira yang dapat mengubah data."}</div>
        </div>
        {canEdit && !inactive && <button type="button" className="dg-btn dg-btn-accent" onClick={() => setEditing("new")}>+ Tambah rakit</button>}
      </div>
      {!inactive && <div className="dg-ops-summary">
        <div className="dg-well"><span>Jumlah rakit</span><b>{loading ? "…" : nfId(rows.length)}</b></div>
        <div className="dg-well"><span>Kapasitas tercatat</span><b>{loading ? "…" : totalCap === null ? "—" : nfId(totalCap) + " orang"}</b></div>
        <div className="dg-well"><span>Servis lewat</span><b className={overdue ? "dg-ops-bad" : ""}>{loading ? "…" : nfId(overdue)}</b></div>
        <div className="dg-well"><span>Servis ≤30 hari</span><b className={soon ? "dg-ops-warn" : ""}>{loading ? "…" : nfId(soon)}</b></div>
      </div>}
    </section>
    {msg && <p ref={noticeRef} className="dg-note dg-notice" role="status">{msg}</p>}
    {inactive ? <div className="dg-empty"><b>{INACTIVE}</b><span>Daftar akan tampil setelah migrasi versi 2.1.5 dipasang.</span></div>
      : loading && !rows.length ? <p className="dg-note">Memuat…</p>
      : !rows.length ? <div className="dg-empty"><b>Belum ada data rakit penolong.</b><span>{canEdit ? "Tambahkan rakit sesuai penempatan di kapal." : "Data diisi oleh Admin, Komandan atau Perwira."}</span></div>
      : <ul className="dg-ops-rafts">{sorted.map(r => {
          const due = serviceDue(r.next_service_date, today);
          /* demo web: rakit contoh (is_seed) tidak dapat dihapus → tanpa tombol Hapus, ditandai "Contoh" */
          const seed = IS_WEB_DEMO && r.is_seed === true, mayDelete = canDelete && !seed;
          return <li key={r.id} className={"dg-glass dg-ops-raft" + (due === "lewat" ? " is-bad" : due === "dekat" ? " is-warn" : "")}>
            <header className="dg-ops-rhead">
              <div><b className="dg-h">{r.code}</b><small>{who(r.location)}{seed && <SeedChip />}</small></div>
              <span className={"dg-ops-cond is-" + (COND_CLASS[r.condition] ?? "none")}>{who(r.condition)}</span>
            </header>
            {due && <span className={"dg-ops-due is-" + due}>{due === "lewat" ? "Servis lewat" : "Servis ≤30 hari"}</span>}
            <dl className="dg-ops-dl">
              <div><dt>Kapasitas</dt><dd>{r.capacity_persons ? nfId(r.capacity_persons) + " orang" : "—"}</dd></div>
              <div><dt>Jenis</dt><dd>{who(r.raft_type)}</dd></div>
              <div><dt>Servis terakhir</dt><dd>{dateId(r.last_service_date)}</dd></div>
              <div><dt>Servis berikutnya</dt><dd>{dateId(r.next_service_date)}</dd></div>
            </dl>
            {r.notes && <p className="dg-ops-text">{r.notes}</p>}
            <small className="dg-ops-meta">Diperbarui {who(r.updated_by_name)} · {atWib(r.updated_at)}</small>
            {(canEdit || mayDelete) && <div className="dg-ops-actions">
              {canEdit && <button type="button" className="dg-btn" onClick={() => setEditing(r)}>Ubah</button>}
              {mayDelete && <button type="button" className="dg-btn dg-ops-danger-ghost" onClick={() => { setDelErr(""); setDel(r); }}>Hapus</button>}
            </div>}
          </li>;
        })}</ul>}

    {editing && <RaftEditor sb={sb} unitId={unitId} row={editing === "new" ? null : editing} rows={rows} onClose={() => setEditing(null)}
      onSaved={m => { setEditing(null); setMsg(m); void load(); }} />}
    {del && <OpsConfirm kicker="Rakit Penolong" title={`Hapus rakit ${del.code}?`} danger busy={busy} error={delErr}
      text="Data rakit ini dihapus dari daftar. Riwayat perubahan tetap tercatat di log audit." confirmLabel="Hapus" onCancel={() => { if (!busy) setDel(null); }} onConfirm={remove} returnFocus={toNotice} />}
  </div>;
}

function RaftEditor({ sb, unitId, row, rows, onClose, onSaved }: { sb: any; unitId: string; row: Row | null; rows: Row[]; onClose: () => void; onSaved: (m: string) => void }) {
  const [f, setF] = useState(() => ({
    code: String(row?.code ?? ""), location: String(row?.location ?? ""), capacity: row?.capacity_persons != null ? String(row.capacity_persons) : "",
    raft_type: String(row?.raft_type ?? ""), last: String(row?.last_service_date ?? ""), next: String(row?.next_service_date ?? ""),
    condition: String(row?.condition ?? "Baik"), notes: String(row?.notes ?? ""),
  }));
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [dirty, setDirty] = useState(false);
  const set = (k: keyof typeof f, v: string) => { setF(x => ({ ...x, [k]: v })); setDirty(true); setErr(""); };
  const id = useId();

  const save = async () => {
    if (busy) return;
    const code = f.code.trim(), location = f.location.trim(), raftType = f.raft_type.trim(), notes = f.notes.trim();
    if (!code || code.length > 30) { setErr("Kode rakit wajib diisi (maks. 30 karakter)."); return; }
    if (!location || location.length > 120) { setErr("Lokasi rakit wajib diisi (maks. 120 karakter)."); return; }
    if (rows.some(r => r.id !== row?.id && String(r.code ?? "").trim().toUpperCase() === code.toUpperCase())) { setErr("Kode rakit sudah dipakai."); return; }
    let capacity: number | null = null;
    if (f.capacity.trim()) {
      capacity = Number(f.capacity);
      if (!Number.isInteger(capacity) || capacity < 1 || capacity > 200) { setErr("Kapasitas harus bilangan bulat 1–200 orang."); return; }
    }
    if (raftType.length > 60) { setErr("Jenis rakit maksimal 60 karakter."); return; }
    if (notes.length > 500) { setErr("Keterangan maksimal 500 karakter."); return; }
    if (f.last && !isDateKey(f.last)) { setErr("Tanggal servis terakhir tidak valid."); return; }
    if (f.next && !isDateKey(f.next)) { setErr("Tanggal servis berikutnya tidak valid."); return; }
    if (f.last && f.next && f.next < f.last) { setErr("Servis berikutnya tidak boleh sebelum servis terakhir."); return; }
    if (!CONDITIONS.includes(f.condition as (typeof CONDITIONS)[number])) { setErr("Pilih kondisi rakit."); return; }
    const body = { code, location, capacity_persons: capacity, raft_type: raftType || null, last_service_date: f.last || null, next_service_date: f.next || null, condition: f.condition, notes: notes || null };
    setBusy(true); setErr("");
    try {
      const q = row
        ? sb.from("liferafts").update(body).eq("id", row.id).eq("unit_id", unitId).select("id")
        : sb.from("liferafts").insert({ ...body, unit_id: unitId }).select("id");
      const { data, error } = await q;
      if (error) { setErr(isMissingTable(error) ? INACTIVE : "Data gagal disimpan: " + friendlyError(error)); return; }
      if (!data?.length) { setErr("Data tidak tersimpan: akun ini tidak berhak atau data sudah dihapus. Muat ulang daftar."); return; }
      onSaved(row ? `Rakit ${code} diperbarui.` : `Rakit ${code} ditambahkan.`);
    } catch (e) { setErr(friendlyError(e)); }
    finally { setBusy(false); }
  };

  return <OpsDialog kicker="Rakit Penolong" title={row ? `Ubah rakit ${row.code}` : "Tambah rakit penolong"} onClose={onClose} busy={busy} dirty={dirty} status={err}
    actions={<><button type="button" className="dg-btn" onClick={onClose} disabled={busy}>Batal</button>
      <button type="button" className="dg-btn dg-btn-accent" onClick={save} disabled={busy}>{busy ? "Menyimpan…" : "Simpan"}</button></>}>
    <div className="dg-ops-fgrid">
      <label className="dg-ops-field" htmlFor={id + "c"}><span className="dg-ops-label">Kode rakit <em>wajib</em></span>
        <input id={id + "c"} value={f.code} maxLength={30} placeholder="mis. RP-01" onChange={e => set("code", e.target.value)} /></label>
      <label className="dg-ops-field" htmlFor={id + "n"}><span className="dg-ops-label">Kapasitas (orang) <em className="is-opt">opsional</em></span>
        <input id={id + "n"} type="number" inputMode="numeric" min={1} max={200} step={1} value={f.capacity} onChange={e => set("capacity", e.target.value)} /></label>
      <label className="dg-ops-field is-wide" htmlFor={id + "l"}><span className="dg-ops-label">Lokasi penempatan <em>wajib</em></span>
        <input id={id + "l"} value={f.location} maxLength={120} placeholder="mis. Geladak atas lambung kiri" onChange={e => set("location", e.target.value)} /></label>
      <label className="dg-ops-field is-wide" htmlFor={id + "t"}><span className="dg-ops-label">Jenis rakit <em className="is-opt">opsional</em></span>
        <input id={id + "t"} value={f.raft_type} maxLength={60} onChange={e => set("raft_type", e.target.value)} /></label>
      <label className="dg-ops-field" htmlFor={id + "a"}><span className="dg-ops-label">Servis terakhir <em className="is-opt">opsional</em></span>
        <input id={id + "a"} type="date" value={f.last} onChange={e => set("last", e.target.value)} /></label>
      <label className="dg-ops-field" htmlFor={id + "b"}><span className="dg-ops-label">Servis berikutnya <em className="is-opt">opsional</em></span>
        <input id={id + "b"} type="date" value={f.next} min={f.last || undefined} onChange={e => set("next", e.target.value)} /></label>
    </div>
    <div className="dg-ops-field" role="group" aria-label="Kondisi rakit">
      <span className="dg-ops-label">Kondisi <em>wajib</em></span>
      <div className="dg-ops-choice">{CONDITIONS.map(c => <button type="button" key={c} aria-pressed={f.condition === c} className={"is-" + (COND_CLASS[c] ?? "none")} onClick={() => set("condition", c)}><i aria-hidden="true" />{c}</button>)}</div>
    </div>
    <label className="dg-ops-field" htmlFor={id + "k"}><span className="dg-ops-label">Keterangan <em className="is-opt">opsional</em></span>
      <textarea id={id + "k"} value={f.notes} maxLength={500} rows={3} onChange={e => set("notes", e.target.value)} /><small>{f.notes.length}/500</small></label>
  </OpsDialog>;
}

/* ======================================================================= tab modul Kondisi Teknis */
type MaintTab = "aset" | "kesiapan" | "rakit";
const MAINT_TABS = [
  ["aset", "Kerusakan & Aset", "Daftar aset, laporan kerusakan, model 3D"],
  ["kesiapan", "Laporan Kesiapan", "Departemen → Komandan"],
  ["rakit", "Rakit Penolong", "Lokasi & jadwal servis"],
] as const;
/** Kondisi Teknis dengan tiga tab. `maint` = elemen MaintenanceWorkspace yang sudah ada (tidak diubah). */
export function KondisiTeknisTabs({ maint, ...p }: OpsProps & { maint: ReactNode }) {
  const [tab, setTab] = useState<MaintTab>(() => { const t = takeOpsTab("NAVYMAINT"); return t === "kesiapan" || t === "rakit" ? t : "aset"; });
  const base = useId().replace(/:/g, "");
  return <div className="dg-ops-module">
    <OpsTabs label="Bagian Kondisi Teknis" tabs={MAINT_TABS} value={tab} onChange={setTab} idBase={base} />
    <div role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-tab-${tab}`} className="dg-ops-panel">
      {tab === "aset" ? maint : tab === "kesiapan" ? <Readiness {...p} /> : <Liferafts {...p} />}
    </div>
  </div>;
}
