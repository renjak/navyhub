"use client";
/* Kondisi Teknis — dialog "Laporkan kerusakan" dan "Tambah/Ubah aset" beserta logika simpannya
   (dipindahkan dari page.tsx). Juga dipakai panel 3D "Tandai kerusakan": reportMaintenanceFault().

   Laporan kerusakan selalu lewat RPC public.report_maintenance_fault (SPEC P11): RPC menyimpan
   maintenance_records DAN menaikkan kondisi aset sesuai prioritas (tidak pernah menurunkan).
   Bila RPC belum ada (PGRST202/404, mis. Preview sebelum migrasi produksi) → insert langsung seperti
   dulu + pemberitahuan "Kondisi aset belum diperbarui otomatis (fitur database belum aktif)."
   Menyelesaikan kerusakan TIDAK mengembalikan kondisi aset.

   Props <MaintenanceEditors>:
   - supabase, unitId, userId, role  : klien Supabase dan akun aktif (role dari profiles).
   - assets       : baris maintenance_assets unit ini (untuk pilihan "Aset terkait").
   - section      : "ALL" | "SEWACO" | "PLATFORM" (subsistem aktif; bawaan kategori aset baru).
   - faultDraft   : draf laporan (null = dialog tertutup); buat dengan newFaultDraft().
   - setFaultDraft: ubah/tutup draf laporan.
   - assetDraft   : draf aset (null = tertutup); buat dengan newAssetDraft() atau baris aset untuk diubah.
   - setAssetDraft: ubah/tutup draf aset.
   - onSaved(msg) : dipanggil setelah simpan berhasil (dialog sudah ditutup); host menampilkan msg dan
                    memuat ulang aset + laporan (loadModule) agar Daftar aset menampilkan kondisi baru.
   Kesalahan validasi/simpan ditampilkan di dalam dialog. */

import { useEffect, useRef, useState } from "react";
import { CONDITIONS, PRIORITIES, conditionLabel, conditionRank, friendlyError, statusLabel, todayWib } from "./displayId";
import "./styles/maint.css";

type Row = Record<string, any>;
export type MaintSection = "ALL" | "SEWACO" | "PLATFORM";
export type PriorityId = (typeof PRIORITIES)[number]["id"];
export type AssetCategory = "SEWACO" | "PLATFORM";

/* ---------- helper bersama (juga dipakai VesselModel3D) ---------- */

/** RPC belum terpasang di database ini (PostgREST PGRST202 / HTTP 404). */
export function isMissingRpc(error: any, status?: number): boolean {
  if (!error) return false;
  const code = String(error.code ?? ""), msg = String(error.message ?? "");
  return code === "PGRST202" || status === 404 || /could not find the function/i.test(msg);
}

/** Kategori aset hanya SEWACO atau PLATFORM (CHECK maintenance_assets_category_allowed_check). "ALL" → bawaan subsistem. */
export function normAssetCategory(v: unknown, section?: string): AssetCategory {
  const s = String(v ?? "").toUpperCase();
  if (s.includes("PLATFORM")) return "PLATFORM";
  if (s.includes("SEWACO")) return "SEWACO";
  return section === "SEWACO" ? "SEWACO" : "PLATFORM";
}

/** Kondisi minimal untuk sebuah prioritas. */
export const priorityCondition = (p: unknown) => (PRIORITIES.find(x => x.id === String(p ?? "").toLowerCase()) ?? PRIORITIES[1]).condition;

/** Kondisi aset setelah laporan: yang lebih berat antara kondisi sekarang dan kondisi prioritas (tidak pernah turun). */
export function raisedCondition(current: unknown, priority: unknown): string {
  const target = priorityCondition(priority);
  return conditionRank(current) >= conditionRank(target) ? conditionLabel(current) : target;
}

/** Draf laporan baru (tanggal = hari ini WIB). */
export function newFaultDraft(assetId?: string | null): Row {
  return { asset_id: assetId || "", report_date: todayWib(), priority: "sedang", issue_description: "", action_taken: "" };
}

/** Draf aset baru. Kategori tidak pernah "ALL": subsistem "ALL" → PLATFORM. */
export function newAssetDraft(section?: string, location?: string | null): Row {
  return { asset_code: "", asset_name: "", category: normAssetCategory(section, section), location_label: location || "", condition_label: "Baik", is_active: true };
}

export type FaultReportInput = {
  supabase: any; unitId: string; userId: string;
  /** Teks laporan lengkap yang disimpan apa adanya (3D: "[3D-M2] Mesin utama 2 (tengah) — Prioritas sedang: …"). */
  issue: string;
  priority: PriorityId;
  /** Tanggal laporan YYYY-MM-DD (bawaan hari ini WIB). */
  reportDate?: string;
  /** Aset terpilih (form umum) atau aset 3D yang sudah dikenal. Menang atas `part` bila keduanya ada. */
  assetId?: string | null;
  /** Bagian model 3D: aset 3D-<ID> dicari atau dibuat oleh RPC. */
  part?: { code: string; name: string; category: AssetCategory; location: string } | null;
  /** Tindakan awal; RPC tidak punya kolom ini, jadi pada jalur RPC ditambahkan ke teks laporan. */
  actionTaken?: string | null;
};
/** condition = kondisi aset yang benar-benar tersimpan setelah RPC (dibaca ulang; bisa sudah dinaikkan pengguna lain).
    null = tanpa aset, jalur cadangan, atau tidak terbaca → tampilkan "minimal <kondisi prioritas>", bukan tebakan. */
export type FaultReportResult = { ok: true; recordId: string | null; fallback: boolean; condition: string | null } | { ok: false; message: string };

/** Baca condition_label aset yang ditautkan RPC (id aset, atau kode 3D seperti RPC: upper(btrim(kode))). */
async function storedCondition(i: FaultReportInput): Promise<string | null> {
  const code = String(i.part?.code ?? "").trim().toUpperCase();
  if (!i.assetId && !code) return null;
  try {
    const q = i.supabase.from("maintenance_assets").select("condition_label").eq("unit_id", i.unitId);
    const r = await (i.assetId ? q.eq("id", i.assetId) : q.eq("asset_code", code)).limit(1);
    const row = !r?.error && Array.isArray(r?.data) ? r.data[0] : null;
    return row && String(row.condition_label ?? "").trim() ? String(row.condition_label) : null;
  } catch {
    return null;
  }
}

/** Kalimat kondisi untuk pemberitahuan: nilai tersimpan bila terbaca, selain itu batas minimal prioritas. */
export function conditionNotice(subject: string, stored: string | null, priority: unknown): string {
  return stored ? `Kondisi ${subject}: ${conditionLabel(stored)}.` : `Kondisi ${subject} minimal ${priorityCondition(priority)}.`;
}

/** Simpan laporan kerusakan lewat RPC report_maintenance_fault, dengan cadangan insert langsung bila RPC belum ada. */
export async function reportMaintenanceFault(i: FaultReportInput): Promise<FaultReportResult> {
  const date = i.reportDate || todayWib();
  const action = String(i.actionTaken ?? "").trim();
  const withAction = (action ? `${i.issue} · Tindakan awal: ${action}` : i.issue).slice(0, 4000);
  try {
    const res = await i.supabase.rpc("report_maintenance_fault", {
      p_issue: withAction, p_priority: i.priority, p_asset_id: i.assetId || null,
      p_part_code: i.part?.code ?? null, p_part_name: i.part?.name ?? null, p_category: i.part?.category ?? null, p_location: i.part?.location ?? null,
      p_report_date: date,
    });
    if (!res.error) return { ok: true, recordId: typeof res.data === "string" ? res.data : null, fallback: false, condition: await storedCondition(i) };
    if (!isMissingRpc(res.error, res.status)) return { ok: false, message: friendlyError(res.error) };
  } catch (e: any) {
    return { ok: false, message: friendlyError(e) };
  }
  /* cadangan: RPC belum ada → insert langsung seperti sebelumnya (kondisi aset tidak berubah) */
  const ins = await i.supabase.from("maintenance_records").insert({
    unit_id: i.unitId, asset_id: i.assetId || null, report_date: date, issue_description: i.issue.slice(0, 4000),
    action_taken: action || null, status: "reported", reported_by: i.userId,
  });
  if (ins.error) return { ok: false, message: friendlyError(ins.error) };
  return { ok: true, recordId: null, fallback: true, condition: null };
}

/** Ubah status laporan (hanya Admin/Komandan; RLS juga menegakkan). Kondisi aset tidak diubah. */
export async function updateMaintenanceStatus(o: { supabase: any; unitId: string; role: string; row: Row; status: string }): Promise<{ ok: boolean; message: string }> {
  if (!["admin", "commander"].includes(o.role)) return { ok: false, message: "Hanya Admin atau Komandan yang dapat mengubah status kerusakan." };
  const now = new Date().toISOString();
  const payload: Row = { status: o.status, updated_at: now };
  if (o.status === "completed") payload.completed_at = now;
  let error: any = null;
  try { ({ error } = await o.supabase.from("maintenance_records").update(payload).eq("id", o.row.id).eq("unit_id", o.unitId)); } catch (e) { error = e; }
  if (error) return { ok: false, message: "Status kerusakan gagal diperbarui: " + friendlyError(error) };
  return { ok: true, message: "Status kerusakan diperbarui: " + statusLabel(o.status) + "." + (o.status === "completed" ? " Kondisi aset tidak berubah otomatis; perbarui di Daftar aset bila sudah baik." : "") };
}

/* ---------- komponen dialog ---------- */

type Props = {
  supabase: any; unitId: string; userId: string; role: string;
  assets: Row[];
  section: MaintSection | string;
  faultDraft: Row | null; setFaultDraft: (d: Row | null) => void;
  assetDraft: Row | null; setAssetDraft: (d: Row | null) => void;
  onSaved: (message: string) => void | Promise<void>;
};

const condPill = (v: unknown) => { const r = conditionRank(v); return r >= 3 ? "dg-pill-bad" : r >= 1 ? "dg-pill-stale" : "dg-pill-live"; };

export default function MaintenanceEditors(p: Props) {
  return <>
    {p.faultDraft && <FaultDialog {...p} draft={p.faultDraft} />}
    {p.assetDraft && <AssetDialog key={p.assetDraft.id || "baru"} {...p} draft={p.assetDraft} />}
  </>;
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';
/** Dialog modal: Escape menutup, Tab/Shift+Tab berputar di dalam kartu, dan fokus kembali ke tombol pembuka
    setelah dialog tertutup (pola yang sama dengan dialog Stok). Ketukan latar tidak menutup (isian tidak hilang). */
function useDialog(cardRef: React.RefObject<HTMLElement | null>, close: () => void, busy: boolean) {
  const ref = useRef(close); ref.current = close;
  const open = useRef(false);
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
      if (e.key === "Escape") { if (!busy) ref.current(); return; }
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
  }, [busy, cardRef]);
}

function FaultDialog(p: Props & { draft: Row }) {
  const d = p.draft, set = (patch: Row) => p.setFaultDraft({ ...d, ...patch });
  const [saving, setSaving] = useState(false), [err, setErr] = useState("");
  const canOperate = ["admin", "commander", "officer", "operator"].includes(p.role);
  const close = () => { if (!saving) p.setFaultDraft(null); };
  const cardRef = useRef<HTMLElement>(null);
  useDialog(cardRef, close, saving);
  const prio: PriorityId = (PRIORITIES.find(x => x.id === d.priority)?.id ?? "sedang") as PriorityId;
  const asset = d.asset_id ? p.assets.find(a => a.id === d.asset_id) : undefined;
  const today = todayWib();
  /* Pratinjau memakai kondisi terbaru dari database (baris halaman bisa sudah lama; pengguna lain bisa menaikkannya). */
  const [fresh, setFresh] = useState<{ id: string; cond: string } | null>(null);
  useEffect(() => {
    const id = String(d.asset_id || "");
    if (!id || !p.unitId) return;
    let alive = true;
    Promise.resolve(p.supabase.from("maintenance_assets").select("condition_label").eq("id", id).eq("unit_id", p.unitId).limit(1))
      .then((r: any) => { const row = !r?.error && Array.isArray(r?.data) ? r.data[0] : null; if (alive && row) setFresh({ id, cond: String(row.condition_label ?? "") }); })
      .catch(() => { /* tetap pakai baris halaman */ });
    return () => { alive = false; };
  }, [d.asset_id, p.supabase, p.unitId]);
  const assetCond = asset ? (fresh && fresh.id === asset.id ? fresh.cond : asset.condition_label) : undefined;

  async function save() {
    setErr("");
    if (!canOperate) { setErr("Akun ini tidak dapat membuat laporan kerusakan."); return; }
    if (!p.unitId || !p.userId) { setErr("Data akun atau unit belum tersedia."); return; }
    const text = String(d.issue_description || "").trim();
    if (!text) { setErr("Uraian kerusakan wajib diisi."); return; }
    const date = String(d.report_date || today);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setErr("Tanggal laporan tidak valid."); return; }
    if (date > today) { setErr("Tanggal laporan tidak boleh melewati hari ini (WIB)."); return; }
    setSaving(true);
    const res = await reportMaintenanceFault({
      supabase: p.supabase, unitId: p.unitId, userId: p.userId,
      issue: `Prioritas ${prio}: ${text}`, priority: prio, reportDate: date,
      assetId: asset?.id ?? null, actionTaken: d.action_taken,
    });
    setSaving(false);
    if (!res.ok) { setErr("Laporan kerusakan gagal disimpan: " + res.message); return; }
    const msg = "Laporan kerusakan tersimpan dengan status Dilaporkan. " + (res.fallback
      ? "Kondisi aset belum diperbarui otomatis (fitur database belum aktif)."
      : asset ? conditionNotice(`aset ${asset.asset_code || asset.asset_name || "terkait"}`, res.condition, prio)
        : "Tidak ada aset terkait, jadi kondisi aset tidak berubah.");
    p.setFaultDraft(null);
    await p.onSaved(msg);
  }

  return <div className="dg-modal" role="dialog" aria-modal="true" aria-labelledby="mt-fault-title">
    <section ref={cardRef} className="dg-modal-card dg-editor mt-editor">
      <header className="mt-head"><h3 id="mt-fault-title">Laporkan kerusakan</h3><button type="button" className="mt-x" aria-label="Tutup" onClick={close} disabled={saving}>×</button></header>
      <p>Laporan masuk ke Kondisi Teknis dengan status Dilaporkan. Bila aset dipilih, kondisinya dinaikkan sesuai prioritas dan tidak pernah diturunkan.</p>
      <div className="editor-grid">
        <label className="wide">Aset terkait
          <select value={d.asset_id || ""} onChange={e => set({ asset_id: e.target.value })}>
            <option value="">Tanpa aset (opsional)</option>
            {p.assets.filter(a => a.is_active !== false || a.id === d.asset_id).map(a => <option key={a.id} value={a.id}>{[a.asset_code, a.asset_name].filter(Boolean).join(" · ")} — {conditionLabel(a.condition_label)}</option>)}
          </select>
        </label>
        <div className="wide mt-field">
          <span className="mt-label" id="mt-prio-label">Prioritas</span>
          <div className="dg-seg mt-prio" role="group" aria-labelledby="mt-prio-label">
            {PRIORITIES.map(x => <button type="button" key={x.id} aria-pressed={prio === x.id} className={"is-" + x.id} onClick={() => set({ priority: x.id })}>{x.label}</button>)}
          </div>
          <small>{asset
            ? <>Kondisi {asset.asset_code || "aset"}: <span className={"dg-pill " + condPill(assetCond)}><i />{conditionLabel(assetCond)}</span> → setelah laporan: <span className={"dg-pill " + condPill(raisedCondition(assetCond, prio))}><i />{raisedCondition(assetCond, prio)}</span></>
            : <>Kondisi aset minimal setelah laporan: <b>{priorityCondition(prio)}</b> (bila aset dipilih).</>}</small>
        </div>
        <label>Tanggal laporan<input type="date" value={d.report_date || ""} max={today} onChange={e => set({ report_date: e.target.value })} /></label>
        <label className="wide">Uraian kerusakan / temuan<textarea autoFocus required maxLength={2000} rows={3} value={d.issue_description || ""} onChange={e => set({ issue_description: e.target.value })} placeholder="mis. getaran tidak normal pada RPM tinggi" /></label>
        <label className="wide">Tindakan awal (bila ada)<textarea maxLength={1000} rows={2} value={d.action_taken || ""} onChange={e => set({ action_taken: e.target.value })} /></label>
      </div>
      {err && <p className="mt-err" role="alert">{err}</p>}
      <div className="editor-actions">
        <button type="button" className="outline" onClick={close} disabled={saving}>Batal</button>
        <button type="button" disabled={saving || !canOperate} onClick={save}>{saving ? "Menyimpan…" : "Simpan laporan"}</button>
      </div>
    </section>
  </div>;
}

function AssetDialog(p: Props & { draft: Row }) {
  const d = p.draft, set = (patch: Row) => p.setAssetDraft({ ...d, ...patch });
  const [saving, setSaving] = useState(false), [err, setErr] = useState("");
  const canManage = ["admin", "commander"].includes(p.role);
  const close = () => { if (!saving) p.setAssetDraft(null); };
  const cardRef = useRef<HTMLElement>(null);
  useDialog(cardRef, close, saving);
  const category = normAssetCategory(d.category, String(p.section));
  const known = (CONDITIONS as readonly string[]).includes(conditionLabel(d.condition_label));
  const condition = known ? conditionLabel(d.condition_label) : "Baik";
  /* Kondisi saat dialog dibuka (dialog di-mount ulang per aset lewat key). Saat mengubah aset, condition_label hanya
     dikirim bila pengguna mengubahnya, dan hanya bila nilai tersimpan masih sama (cek optimistis) — agar kondisi
     yang baru dinaikkan laporan kerusakan dari perangkat lain tidak tertimpa/turun. */
  const [origCond] = useState<string | null>(() => (d.condition_label == null ? null : String(d.condition_label)));

  async function save() {
    setErr("");
    if (!canManage) { setErr("Hanya Admin atau Komandan yang dapat mengubah daftar aset."); return; }
    if (!p.unitId) { setErr("Data unit belum tersedia."); return; }
    let code = String(d.asset_code || "").trim();
    const name = String(d.asset_name || "").trim();
    if (!code || !name) { setErr("Kode dan nama aset wajib diisi."); return; }
    if (/^3d-/i.test(code)) code = code.toUpperCase();
    setSaving(true);
    const payload: Row = {
      asset_code: code, asset_name: name, category,
      location_label: String(d.location_label || "").trim() || null,
      condition_label: condition, is_active: d.is_active !== false, unit_id: p.unitId,
    };
    const condChanged = condition !== conditionLabel(origCond);
    let res: any;
    if (d.id) {
      if (!condChanged) delete payload.condition_label;
      let q = p.supabase.from("maintenance_assets").update({ ...payload, updated_at: new Date().toISOString() }).eq("id", d.id).eq("unit_id", p.unitId);
      if (condChanged) q = origCond === null ? q.is("condition_label", null) : q.eq("condition_label", origCond);
      res = await q.select("id");
    } else res = await p.supabase.from("maintenance_assets").insert(payload);
    setSaving(false);
    if (res.error) { setErr(res.error.code === "23505" ? "Kode aset sudah dipakai di unit ini." : "Aset gagal disimpan: " + friendlyError(res.error)); return; }
    if (d.id && Array.isArray(res.data) && res.data.length === 0) {
      setErr(condChanged
        ? "Kondisi aset berubah sejak data dimuat (mis. karena laporan kerusakan baru), jadi perubahan tidak disimpan. Tutup dialog, tekan Muat ulang, lalu ubah lagi."
        : "Aset tidak ditemukan atau tidak dapat diubah oleh akun ini. Tekan Muat ulang lalu coba lagi.");
      return;
    }
    p.setAssetDraft(null);
    await p.onSaved(`Aset ${code} tersimpan.`);
  }

  return <div className="dg-modal" role="dialog" aria-modal="true" aria-labelledby="mt-asset-title">
    <section ref={cardRef} className="dg-modal-card dg-editor mt-editor">
      <header className="mt-head"><h3 id="mt-asset-title">{d.id ? "Ubah aset" : "Tambah aset"}</h3><button type="button" className="mt-x" aria-label="Tutup" onClick={close} disabled={saving}>×</button></header>
      <p>Kode <b>3D-&lt;BAGIAN&gt;</b> (mis. 3D-M2, 3D-GUN) menautkan aset ke bagian model 3D. Subsistem hanya SEWACO atau PLATFORM.</p>
      <div className="editor-grid">
        <label>Kode aset<input value={d.asset_code ?? ""} maxLength={60} autoFocus={!d.id} onChange={e => set({ asset_code: e.target.value })} /></label>
        <label>Nama aset<input value={d.asset_name ?? ""} maxLength={160} onChange={e => set({ asset_name: e.target.value })} /></label>
        <label>Lokasi<input value={d.location_label ?? ""} maxLength={160} onChange={e => set({ location_label: e.target.value })} placeholder="mis. Ruang mesin" /></label>
        <label>Subsistem<select value={category} onChange={e => set({ category: e.target.value })}><option value="SEWACO">SEWACO</option><option value="PLATFORM">PLATFORM</option></select></label>
        <label>Kondisi<select value={condition} onChange={e => set({ condition_label: e.target.value })}>{CONDITIONS.map(c => <option key={c} value={c}>{c}</option>)}</select></label>
        {d.id && <label className="mt-check"><input type="checkbox" checked={d.is_active !== false} onChange={e => set({ is_active: e.target.checked })} />Aset aktif</label>}
      </div>
      {!known && d.condition_label && <p className="mt-hint">Kondisi tersimpan “{String(d.condition_label)}” tidak dikenal; akan disimpan sebagai {condition}.</p>}
      {err && <p className="mt-err" role="alert">{err}</p>}
      <div className="editor-actions">
        <button type="button" className="outline" onClick={close} disabled={saving}>Batal</button>
        <button type="button" disabled={saving || !canManage} onClick={save}>{saving ? "Menyimpan…" : "Simpan aset"}</button>
      </div>
    </section>
  </div>;
}
