"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { checklistResultLabel, dateId, dateTimeId, depLabel, isChecklistDone, isChecklistMarked, todayWib } from "./displayId";
import { RanduBanner, REVIEW_COLS, friendlyDbError, isMissingTable, type QueueReview } from "./KomandanRandu";
import "./styles/logbook.css";

/* Logbook · Jaga Darat (default). Flow: unggah PHST (PDF/Word) → sistem membaca petugas jaga,
   posisi sandar dan Bagian C → ceklis harian Perwira Jaga. Bagian A, B dan D diringkas di atas,
   F (Lain-lain) di bawah. Semua isi berasal dari dokumen PHST; yang tidak tertulis tampil "—".
   Bagian C hanya dua pilihan: Terlaksana (completed) dan Tidak Terlaksana (not_done); hasil lama "issue"
   ditampilkan sebagai Tidak Terlaksana. Setelah Komandan Randu, ceklis terkunci (trigger database) dan
   banner Randu ditampilkan. */

type DailyOrder = { id: string; activity_date: string; duty_officer: string; duty_officer_nrp: string | null; duty_division: string | null; duty_nco: string | null; duty_messenger: string | null; duty_attire: string | null; situation: string | null; readiness_level: string | null; main_task: string | null; source_file: string | null; uploaded_by_name?: string | null; uploaded_at?: string | null };
type CheckItem = { id: string; sequence_no: number; scheduled_time: string | null; activity_text: string; result: string; execution_notes: string | null; checked_by?: string | null; checked_at: string | null };
type LogRow = { category: string; title: string; description: string | null; created_at: string };
export type PhstPreview = { file: string; busy: boolean; saving: boolean; plans: Array<{ activity_date: string; activity_time: string | null; title: string; description: string; category: string }>; days: Array<{ activity_date: string; meta: Record<string, string> }> };

const WIB = "Asia/Jakarta";
const fmtDate = (v: string) => dateId(v, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
/** " · Diunggah oleh <pangkat nama> · <tgl jam> WIB" — diisi server (trigger stamp_phst_daily_order_upload); PHST lama tanpa data → "". */
const uploadedBy = (o: { uploaded_by_name?: string | null; uploaded_at?: string | null }) => {
  if (!o.uploaded_by_name) return "";
  const t = o.uploaded_at ? new Date(o.uploaded_at) : null;
  const when = t && !isNaN(t.getTime()) ? " · " + t.toLocaleString("id-ID", { timeZone: WIB, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + "\u00a0WIB" : "";
  return " · Diunggah oleh " + o.uploaded_by_name + when;
};
const LOCKED = /sudah di-Randu/i;
const dash = (v?: string | null) => (v && v.trim() ? v.trim() : "—");

export default function JagaDarat({ supabase, unitId, userId, canUpload, canOperate, viewer, refreshKey, preview, onFile, onImport, onCancelPreview, onChange, onOpenKomandan, date: shownDate, onDateChange }: {
  supabase: any; unitId: string; userId: string;
  /** 2.2.0: Admin, Komandan dan setiap perwira aktif boleh mengunggah PHST (RLS v220_phst_officer_upload). */
  canUpload: boolean; canOperate: boolean; viewer: boolean; refreshKey: number;
  preview: PhstPreview; onFile: (e: React.ChangeEvent<HTMLInputElement>) => void; onImport: () => void; onCancelPreview: () => void;
  /** Opsional: dipanggil setelah butir ceklis berhasil ditandai (page.tsx memuat ulang antrean Komandan Randu). */
  onChange?: () => void;
  /** Opsional: membuka tampilan Komandan pada PHST harian yang sedang ditampilkan (hanya untuk akun Komandan/Admin). */
  onOpenKomandan?: (orderId: string) => void;
  /** Opsional: tanggal tampil dikendalikan page.tsx, agar tetap sama setelah pindah ke tampilan Komandan / tab lain. */
  date?: string;
  onDateChange?: (date: string) => void;
}) {
  const [ownDate, setOwnDate] = useState(() => shownDate || todayWib());
  const date = shownDate || ownDate;
  const changeRef = useRef(onDateChange);
  changeRef.current = onDateChange;
  const setDate = useCallback((d: string) => { setOwnDate(d); changeRef.current?.(d); }, []);
  const [order, setOrder] = useState<DailyOrder | null>(null), [items, setItems] = useState<CheckItem[]>([]), [rows, setRows] = useState<LogRow[]>([]);
  const [loading, setLoading] = useState(true), [notice, setNotice] = useState(""), [notes, setNotes] = useState<Record<string, string>>({});
  const [review, setReview] = useState<QueueReview | null>(null);
  // saves in flight, per item: a tap on another item is never dropped while one save is still running
  const [saving, setSaving] = useState<Record<string, true>>({});
  const savingRef = useRef(new Set<string>());
  // only the newest load may write state, and only for the date on screen (a late reply for another date is dropped)
  const seq = useRef(0), dateRef = useRef(date);
  dateRef.current = date;

  // quiet = reload after a mark / Randu check without hiding the list (keeps the scroll position on iPad)
  const load = useCallback(async (quiet = false) => {
    if (!unitId || date !== dateRef.current) return;
    const my = ++seq.current;
    const stale = () => my !== seq.current || date !== dateRef.current;
    if (!quiet) { setLoading(true); setNotice(""); }
    try {
      const [o, r] = await Promise.all([
        supabase.from("phst_daily_orders").select("*").eq("unit_id", unitId).eq("activity_date", date).maybeSingle(),
        supabase.from("activity_logs").select("category,title,description,created_at").eq("unit_id", unitId).eq("activity_date", date).in("category", ["A. SITUASI", "B. TUGAS POKOK", "D. KHUSUS", "F. LAIN-LAIN"]).order("created_at", { ascending: false }),
      ]);
      if (stale()) return;
      const ord = (o.data && String(o.data.activity_date).slice(0, 10) === date ? o.data : null) as DailyOrder | null;
      if (ord) {
        const [c, rv] = await Promise.all([
          supabase.from("phst_checklist_items").select("*").eq("unit_id", unitId).eq("daily_order_id", ord.id).order("sequence_no"),
          supabase.from("phst_commander_reviews").select(REVIEW_COLS).eq("unit_id", unitId).eq("daily_order_id", ord.id).maybeSingle(),
        ]);
        if (stale()) return;
        // order, items and Randu lock are set together, all from the same date
        setOrder(ord); setRows((r.data || []) as LogRow[]);
        setItems((c.data || []) as CheckItem[]);
        setReview(rv.error ? null : ((rv.data || null) as QueueReview | null));
        if (o.error) setNotice("PHST gagal dimuat: " + friendlyDbError(o.error));
        else if (c.error) setNotice("Ceklis gagal dimuat: " + friendlyDbError(c.error));
        // table not created yet (Preview before the migration) = no Randu feature, not an error
        else if (rv.error && !isMissingTable(rv.error)) setNotice("Status Komandan Randu gagal dimuat: " + friendlyDbError(rv.error));
      } else {
        setOrder(null); setRows((r.data || []) as LogRow[]); setItems([]); setReview(null);
        if (o.error) setNotice("PHST gagal dimuat: " + friendlyDbError(o.error));
      }
    } catch (e) {
      if (!stale()) setNotice("PHST gagal dimuat: " + friendlyDbError(e));
    } finally {
      if (!stale()) setLoading(false);
    }
  }, [supabase, unitId, date]);
  useEffect(() => { void load(); }, [load, refreshKey]);
  // a Randu made on another device locks this day: check quietly every 60 s while the page is visible
  const orderId = order?.id || null;
  useEffect(() => {
    if (!orderId || review) return;
    let alive = true;
    const t = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      const rv = await supabase.from("phst_commander_reviews").select(REVIEW_COLS).eq("unit_id", unitId).eq("daily_order_id", orderId).maybeSingle();
      if (alive && !rv.error && rv.data) void load(true);
    }, 60_000);
    return () => { alive = false; window.clearInterval(t); };
  }, [supabase, unitId, orderId, review, load]);
  // a freshly read PHST opens on its own date, so the saved checklist is shown right after "Simpan"
  const firstDay = preview.days[0]?.activity_date;
  useEffect(() => { if (firstDay) setDate(firstDay); }, [firstDay, setDate]);

  // newest row per (category, title): a later import of the same day wins, older history stays in the database
  const latest = useMemo(() => { const m = new Map<string, LogRow>(); for (const r of rows) { const k = r.category + "|" + r.title.trim(); if (!m.has(k)) m.set(k, r); } return [...m.values()]; }, [rows]);
  const sec = (c: string) => latest.filter(r => r.category === c);
  const fromA = (title: RegExp) => sec("A. SITUASI").find(r => title.test(r.title))?.description || null;
  const posisi = order?.situation || fromA(/posisi/i);
  const siaga = order?.readiness_level || fromA(/siaga/i);
  const tugas = order?.main_task || sec("B. TUGAS POKOK")[0]?.description || null;
  const khusus = sec("D. KHUSUS").map(r => ({ dep: r.title, acts: (r.description || "").split("\n").map(s => s.replace(/^•\s*/, "").trim()).filter(s => s && !/^Kegiatan:?$/i.test(s)) })).filter(x => x.acts.length);
  const lain = sec("F. LAIN-LAIN").slice().reverse();

  const locked = !!review;
  const canEdit = canOperate && !viewer && !locked;
  const mark = async (item: CheckItem, result: "completed" | "not_done") => {
    if (!canEdit || savingRef.current.has(item.id)) return; // re-entry for the same item only
    savingRef.current.add(item.id);
    setSaving(v => ({ ...v, [item.id]: true }));
    setNotice("");
    let error: any = null;
    try {
      const res = await supabase.from("phst_checklist_items").update({ result, checked_by: userId, checked_at: new Date().toISOString(), execution_notes: (notes[item.id] ?? item.execution_notes ?? "").trim() }).eq("id", item.id).eq("unit_id", unitId);
      error = res.error;
    } catch (e) { error = e; }
    savingRef.current.delete(item.id);
    setSaving(v => { const n = { ...v }; delete n[item.id]; return n; });
    if (error) {
      const m = String(error.message || "");
      const what = [item.scheduled_time?.slice(0, 5), item.activity_text].filter(Boolean).join(" ");
      // the database refuses changes once the Komandan has done Randu: reload to show the banner, keep its message
      if (LOCKED.test(m)) { await load(true); setNotice(m); } else setNotice("Ceklis gagal disimpan" + (what ? " (" + what + ")" : "") + ": " + friendlyDbError(error));
      return;
    }
    await load(true);
    onChange?.();
  };
  // legacy "issue" counts as marked = Tidak Terlaksana
  const done = items.filter(x => isChecklistDone(x.result)).length, notDone = items.filter(x => isChecklistMarked(x.result) && !isChecklistDone(x.result)).length;
  const pending = items.length - done - notDone;
  const pct = items.length ? Math.round(done / items.length * 100) : 0;
  const tone = (r: string) => isChecklistDone(r) ? "ok" : isChecklistMarked(r) ? "bad" : "none";
  const nowHm = new Date().toLocaleTimeString("en-GB", { timeZone: WIB, hour: "2-digit", minute: "2-digit" });
  const isToday = date === todayWib();

  const uploadBtn = canUpload && !viewer ? <label className={"dg-btn dg-btn-accent dg-upload" + (preview.busy ? " is-busy" : "")}>
    {preview.busy ? "Membaca dokumen…" : "Unggah PHST (PDF / Word)"}
    <input type="file" accept=".docx,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf" onChange={onFile} disabled={preview.busy} />
  </label> : null;

  return <div className="dg-darat">
    <section className="dg-glass dg-card dg-darat-head">
      <div className="dg-card-head">
        <div><div className="dg-eyebrow">Jaga Darat · PHST</div><h2 className="dg-h dg-card-title">{fmtDate(date)}</h2>
          <div className="dg-sub">{order ? "Sumber: " + dash(order.source_file) + uploadedBy(order) : canUpload && !viewer ? "Mulai dengan mengunggah PHST hari ini." : "PHST tanggal ini belum diunggah."}</div></div>
        <div className="dg-head-actions">
          <label className="dg-field-inline"><span>Tanggal</span><input type="date" value={date} onChange={e => setDate(e.target.value || todayWib())} /></label>
          {order && uploadBtn}
        </div>
      </div>
      {notice && <p className="dg-note dg-notice" role="status">{notice}</p>}

      {preview.plans.length > 0 && <PreviewPanel preview={preview} onImport={onImport} onCancel={onCancelPreview} />}

      {loading ? <p className="dg-note">Memuat PHST…</p> : !order ? (preview.plans.length ? null : <div className="dg-empty dg-darat-empty">
        <b>Belum ada PHST untuk tanggal ini.</b>
        <span>{canUpload && !viewer ? "Unggah dokumen PHST (PDF atau Word). PHST harian diunggah oleh Perwira Jaga Darat yang bertugas sebelumnya. Sistem membaca petugas jaga, posisi sandar dan Bagian C sebagai ceklis harian." : "PHST harian diunggah oleh Perwira Jaga Darat yang bertugas sebelumnya. Ceklis muncul setelah PHST tersimpan."}</span>
        {uploadBtn}
      </div>) : <>
        <div className="dg-darat-crew">
          <div className="dg-well dg-span2-md"><span>Perwira Jaga</span><b>{dash(order.duty_officer)}</b><small>{order.duty_officer_nrp ? "NRP " + order.duty_officer_nrp : "NRP —"}</small></div>
          <div className="dg-well"><span>Bintara Jaga</span><b>{dash(order.duty_nco)}</b></div>
          <div className="dg-well"><span>Caraka</span><b>{dash(order.duty_messenger)}</b></div>
          <div className="dg-well"><span>Tenue</span><b>{dash(order.duty_attire)}</b><small>{dash(order.duty_division)}</small></div>
        </div>
        <div className="dg-darat-brief">
          <div className="dg-well dg-darat-pos"><span>A · Posisi kapal</span><b>{dash(posisi)}</b><small>Kesiagaan: {dash(siaga)}</small></div>
          <div className="dg-well"><span>B · Tugas pokok</span><b>{dash(tugas)}</b></div>
          <details className="dg-well dg-darat-d">
            <summary><span>D · Khusus</span><b>{khusus.length ? khusus.length + " departemen" : "—"}</b></summary>
            {khusus.length ? <ul>{khusus.map(k => <li key={k.dep}><em>{depLabel(k.dep)}</em>{k.acts.join(" · ")}</li>)}</ul> : <small>Tidak ada kegiatan khusus tertulis.</small>}
          </details>
        </div>
      </>}
    </section>

    {order && !loading && <section className="dg-glass dg-card dg-darat-check">
      <div className="dg-phst-checkhead">
        <div><div className="dg-eyebrow">Bagian C · Umum</div><h3 className="dg-h">Ceklis harian Perwira Jaga</h3></div>
        <div className="dg-phst-progress"><b className="dg-h">{done}/{items.length}</b><span>terlaksana · {notDone} tidak terlaksana{pending ? " · " + pending + " belum ditandai" : ""}</span><i><em style={{ width: pct + "%" }} /></i></div>
      </div>
      {review && <RanduBanner review={review} compact />}
      {!review && items.length > 0 && pending === 0 && <div className="dg-darat-ready" role="status">
        <span>Semua butir Bagian C sudah ditandai. Menunggu Komandan Randu.</span>
        {onOpenKomandan && <button type="button" className="dg-btn" onClick={() => onOpenKomandan(order.id)}>Buka tampilan Komandan</button>}
      </div>}
      {items.length ? <ol className="dg-checklist">{items.map(item => {
        const t = item.scheduled_time?.slice(0, 5) || "";
        const due = isToday && t && t <= nowHm && !isChecklistMarked(item.result) && !locked;
        return <li key={item.id} className={"dg-check is-" + tone(item.result) + (due ? " is-due" : "")} aria-busy={saving[item.id] ? true : undefined}>
          <time>{t || "—"}</time>
          <div className="dg-check-body">
            <b>{item.activity_text}</b>
            <small><i className={"dg-dot dg-dot-" + tone(item.result)} />{due ? "Sudah waktunya · belum ditandai" : checklistResultLabel(item.result)}{item.checked_at && isChecklistMarked(item.result) ? " · " + dateTimeId(item.checked_at) + " WIB" : ""}</small>
            {(canEdit || item.execution_notes) && <textarea rows={1} disabled={!canEdit} aria-label={"Catatan untuk " + item.activity_text} value={notes[item.id] ?? item.execution_notes ?? ""} onChange={e => setNotes(v => ({ ...v, [item.id]: e.target.value }))} placeholder="Catatan (opsional)" />}
          </div>
          {canEdit && <div className="dg-check-actions" role="group" aria-label={"Status pelaksanaan " + item.activity_text}>
            <button type="button" aria-pressed={isChecklistDone(item.result)} className="is-ok" disabled={!!saving[item.id]} onClick={() => mark(item, "completed")}>Terlaksana</button>
            <button type="button" aria-pressed={isChecklistMarked(item.result) && !isChecklistDone(item.result)} className="is-bad" disabled={!!saving[item.id]} onClick={() => mark(item, "not_done")}>Tidak Terlaksana</button>
          </div>}
        </li>;
      })}</ol> : <p className="dg-note">PHST tanggal ini tidak memiliki jadwal Bagian C.</p>}
    </section>}

    {order && !loading && <section className="dg-glass dg-card dg-darat-f">
      <div className="dg-eyebrow">Bagian F · Lain-lain</div>
      {lain.length ? <ol>{lain.map(r => <li key={r.title}>{r.title}</li>)}</ol> : <p className="dg-note">—</p>}
    </section>}
  </div>;
}

function PreviewPanel({ preview, onImport, onCancel }: { preview: PhstPreview; onImport: () => void; onCancel: () => void }) {
  return <div className="dg-darat-preview">
    <div className="dg-eyebrow">Hasil baca · {preview.file}</div>
    {preview.days.map(d => {
      const p = preview.plans.filter(x => x.activity_date === d.activity_date);
      const pos = p.find(x => x.category === "A. SITUASI" && /posisi/i.test(x.title))?.description;
      const c = p.filter(x => x.category === "C. UMUM" && x.activity_time).length;
      return <div className="dg-darat-preview-day" key={d.activity_date}>
        <b>{fmtDate(d.activity_date)}</b>
        <span>Perwira Jaga: {dash(d.meta["Perwira Jaga"])}</span>
        <span>Divisi: {dash(d.meta["Divisi Jaga"])} · Bintara: {dash(d.meta["Bintara Jaga"])} · Caraka: {dash(d.meta["Caraka"])}</span>
        <span>Posisi: {dash(pos)}</span>
        <span>{c} butir ceklis Bagian C</span>
      </div>;
    })}
    <div className="dg-head-actions">
      <button type="button" className="dg-btn dg-btn-accent" onClick={onImport} disabled={preview.saving}>{preview.saving ? "Menyimpan…" : "Simpan PHST"}</button>
      <button type="button" className="dg-btn" onClick={onCancel} disabled={preview.saving}>Batal</button>
    </div>
    <small className="dg-note">Data lama tidak dihapus; isi yang sama tidak disimpan dua kali.</small>
  </div>;
}
