"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { checklistResultLabel, dateId, friendlyError, isChecklistDone, isChecklistMarked, timeId, todayWib } from "./displayId";
import "./styles/logbook.css";

/* Logbook PHST · tampilan Komandan ("Komandan Randu").
   Komandan atau Admin memeriksa ceklis Bagian C yang sudah ditandai Perwira Jaga, menulis Catatan Komandan
   (opsional) lalu menekan "Komandan Randu". Satu Randu per PHST harian, final (tidak dapat diubah/dibatalkan);
   setelah itu ceklis tanggal tersebut dikunci database untuk semua akun (trigger di phst_checklist_items).
   "Siap diperiksa" = PHST punya ≥1 butir Bagian C dan tidak ada yang masih "pending"
   (hasil lama "issue" dihitung sudah ditandai = Tidak Terlaksana), sama dengan pemeriksaan di database.
   Tidak ada Realtime pada tabel publik: daftar dimuat ulang tiap 60 detik saat halaman terlihat. */

export type QueueStatus = "menunggu" | "siap" | "randu";
export type QueueReview = {
  id: string; daily_order_id: string; duty_date: string | null; reviewed_by: string | null;
  reviewed_by_name: string | null; reviewed_at: string | null; commander_note: string | null;
};
export type QueueOrder = {
  id: string; activity_date: string; duty_officer: string | null; duty_officer_nrp: string | null; duty_division: string | null;
  duty_nco: string | null; duty_messenger: string | null; duty_attire: string | null; source_file: string | null;
};
export type QueueDay = {
  orderId: string; date: string; order: QueueOrder;
  total: number; completed: number; notDone: number; pending: number;
  status: QueueStatus; review: QueueReview | null;
};
export type KomandanQueue = {
  /** Hari yang lengkap dan belum di-Randu (dasar notifikasi). Kosong bila fitur belum aktif di database. */
  pending: QueueDay[];
  /** Semua PHST harian 14 hari terakhir (WIB), terbaru di atas. */
  days: QueueDay[];
  reload: () => void;
  /** Pesan galat (Bahasa Indonesia) atau "". Tabel belum ada TIDAK dihitung galat: lihat `missing`. */
  error: string;
  loading: boolean;
  /** true bila tabel phst_commander_reviews belum ada (mis. Preview sebelum migrasi produksi). */
  missing: boolean;
  /** Bertambah setiap kali daftar berhasil dimuat (untuk memuat ulang rincian). */
  stamp: number;
};

export const QUEUE_DAYS = 14;
export const RANDU_MISSING_TEXT = "Fitur Komandan Randu belum aktif di database ini.";
export const RANDU_NOTE_MAX = 2000;
export const RANDU_STATUS_LABEL: Record<QueueStatus, string> = { menunggu: "Menunggu ceklis", siap: "Siap diperiksa", randu: "Sudah di-Randu" };
const PILL: Record<QueueStatus, string> = { menunggu: "dg-pill-none", siap: "dg-pill-stale", randu: "dg-pill-live" };
const ORDER_COLS = "id,activity_date,duty_officer,duty_officer_nrp,duty_division,duty_nco,duty_messenger,duty_attire,source_file";
export const REVIEW_COLS = "id,daily_order_id,duty_date,reviewed_by,reviewed_by_name,reviewed_at,commander_note";
const LONG: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", year: "numeric" };

/** Tabel phst_commander_reviews belum ada (PostgREST PGRST205 / Postgres 42P01). */
export function isMissingTable(e: any): boolean {
  if (!e) return false;
  if (e.code === "PGRST205" || e.code === "42P01") return true;
  const m = String(e.message || "");
  return /phst_commander_reviews/.test(m) && /could not find the table|does not exist/i.test(m);
}

/** Pesan galat untuk pengguna (friendlyError bersama, ditambah teks khusus bila tabel Randu belum ada).
    Pesan dari trigger database sudah berbahasa Indonesia dan ditampilkan apa adanya. */
export function friendlyDbError(e: any): string {
  if (!e) return "";
  if (isMissingTable(e)) return RANDU_MISSING_TEXT;
  return friendlyError(e);
}

/** Waktu Randu, mis. "29 Nov 2026 · 08.15 WIB". */
export const randuTime = (v: unknown) => (v ? dateId(v) + " · " + timeId(v) + " WIB" : "—");

type Counts = { total: number; completed: number; notDone: number; pending: number };
const tally = (results: unknown[]): Counts => {
  const c: Counts = { total: 0, completed: 0, notDone: 0, pending: 0 };
  for (const r of results) { c.total++; if (isChecklistDone(r)) c.completed++; else if (isChecklistMarked(r)) c.notDone++; else c.pending++; }
  return c;
};
const statusOf = (c: Counts, review: QueueReview | null): QueueStatus => (review ? "randu" : c.total > 0 && c.pending === 0 ? "siap" : "menunggu");

/** Antrean Komandan Randu: PHST harian 14 hari terakhir (WIB) + hasil ceklis + Randu. Polling 60 detik.
 *  Dipakai page.tsx (chip notifikasi, lencana menu, kartu Dasbor) dan oleh tampilan Komandan. */
export function useKomandanQueue(sb: any, unitId: string | null | undefined, enabled: boolean): KomandanQueue {
  const [state, setState] = useState<{ days: QueueDay[]; error: string; missing: boolean; stamp: number }>({ days: [], error: "", missing: false, stamp: 0 });
  const [loading, setLoading] = useState(false);
  const seq = useRef(0), lastAt = useRef(0);

  const load = useCallback(async () => {
    const my = ++seq.current;
    if (!enabled || !sb || !unitId) return;
    lastAt.current = Date.now();
    setLoading(true);
    try {
      const from = todayWib(-(QUEUE_DAYS - 1)), to = todayWib();
      const o = await sb.from("phst_daily_orders").select(ORDER_COLS).eq("unit_id", unitId).gte("activity_date", from).lte("activity_date", to).order("activity_date", { ascending: false });
      if (my !== seq.current) return;
      if (o.error) { setState(s => ({ ...s, error: "Daftar logbook gagal dimuat: " + friendlyDbError(o.error) })); return; }
      const orders = ((o.data || []) as QueueOrder[]).filter(x => x && x.id);
      const ids = orders.map(x => x.id);
      let results: Array<{ daily_order_id: string; result: string }> = [], reviews: QueueReview[] = [], missing = false;
      if (ids.length) {
        const [c, r] = await Promise.all([
          sb.from("phst_checklist_items").select("daily_order_id,result").eq("unit_id", unitId).in("daily_order_id", ids),
          sb.from("phst_commander_reviews").select(REVIEW_COLS).eq("unit_id", unitId).in("daily_order_id", ids),
        ]);
        if (my !== seq.current) return;
        // a failed read keeps the last good list: never guess a Randu status (no false notifications)
        if (c.error) { setState(s => ({ ...s, error: "Ceklis gagal dimuat: " + friendlyDbError(c.error) })); return; }
        if (r.error && !isMissingTable(r.error)) { setState(s => ({ ...s, error: "Status Komandan Randu gagal dimuat: " + friendlyDbError(r.error) })); return; }
        missing = !!r.error;
        results = (c.data || []) as Array<{ daily_order_id: string; result: string }>;
        reviews = (r.data || []) as QueueReview[];
      } else {
        // no orders: still learn whether the review table exists, so the Komandan view can say so
        const r = await sb.from("phst_commander_reviews").select("id").eq("unit_id", unitId).limit(1);
        if (my !== seq.current) return;
        missing = isMissingTable(r.error);
      }
      const byOrder = new Map<string, unknown[]>();
      for (const it of results) { const a = byOrder.get(it.daily_order_id) || []; a.push(it.result); byOrder.set(it.daily_order_id, a); }
      const revByOrder = new Map(reviews.map(r => [r.daily_order_id, r] as const));
      const days: QueueDay[] = orders.map(ord => {
        const c = tally(byOrder.get(ord.id) || []), review = revByOrder.get(ord.id) || null;
        return { orderId: ord.id, date: String(ord.activity_date).slice(0, 10), order: ord, ...c, status: statusOf(c, review), review };
      }).sort((a, b) => b.date.localeCompare(a.date));
      setState(s => ({ days, error: "", missing, stamp: s.stamp + 1 }));
    } catch (e: any) {
      if (my === seq.current) setState(s => ({ ...s, error: "Daftar logbook gagal dimuat: " + friendlyDbError(e) }));
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, [sb, unitId, enabled]);

  useEffect(() => {
    if (!enabled || !unitId) { seq.current++; setLoading(false); setState(s => (s.days.length || s.error || s.missing ? { days: [], error: "", missing: false, stamp: s.stamp } : s)); return; }
    void load();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 60_000);
    const onVis = () => { if (document.visibilityState === "visible" && Date.now() - lastAt.current > 15_000) void load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", onVis); seq.current++; };
  }, [load, enabled, unitId]);

  const reload = useCallback(() => { void load(); }, [load]);
  return useMemo(() => ({
    pending: state.missing ? [] : state.days.filter(d => d.status === "siap"),
    days: state.days, reload, error: state.error, loading, missing: state.missing, stamp: state.stamp,
  }), [state, reload, loading]);
}

/** Hasil Randu (tidak dapat diubah). Dipakai tampilan Komandan dan banner di Jaga Darat. */
export function RanduBanner({ review, reviewerName, compact = false }: { review: Pick<QueueReview, "reviewed_by_name" | "reviewed_at" | "commander_note">; reviewerName?: string; compact?: boolean }) {
  const name = (review.reviewed_by_name || reviewerName || "").trim() || "—";
  const note = (review.commander_note || "").trim();
  return <div className={"dg-randu" + (compact ? " is-compact" : "")} role="status">
    <span className="dg-randu-seal" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.2 4.2L19 7" /></svg></span>
    <div className="dg-randu-body">
      <b>Sudah di-Randu Komandan · {name} · {randuTime(review.reviewed_at)}</b>
      <p><span>Catatan Komandan:</span> {note || "Tanpa catatan."}</p>
      <small>Keputusan ini final. Ceklis Bagian C tanggal ini terkunci dan tidak dapat diubah.</small>
    </div>
  </div>;
}

type Item = { id: string; sequence_no: number; scheduled_time: string | null; activity_text: string; result: string; execution_notes: string | null; checked_by: string | null; checked_at: string | null };
const tone = (r: string) => (isChecklistDone(r) ? "ok" : isChecklistMarked(r) ? "bad" : "none");
const dash = (v?: string | null) => (v && String(v).trim() ? String(v).trim() : "—");
const dayTitle = (date: string) => {
  const t = todayWib();
  const rel = date === t ? "Hari ini · " : date === todayWib(-1) ? "Kemarin · " : "";
  return rel + dateId(date, { weekday: "short", day: "numeric", month: "short" });
};
const countText = (d: Pick<QueueDay, "total" | "completed" | "notDone" | "pending">) =>
  !d.total ? "Belum ada butir Bagian C" : d.pending ? `${d.total - d.pending}/${d.total} ditandai · ${d.pending} belum` : `${d.completed} terlaksana · ${d.notDone} tidak terlaksana`;

/** Tampilan Komandan di Logbook PHST. */
export default function KomandanRandu({ supabase, unitId, userId, role, canRandu, viewer = false, queue: shared, onReviewed, initialOrderId }: {
  supabase: any; unitId: string; userId: string; role: string;
  /** Hitung di page.tsx: role admin/commander dan bukan viewer. */
  canRandu: boolean;
  viewer?: boolean;
  /** Antrean dari page.tsx (hasil useKomandanQueue) agar tidak ada dua polling. Tanpa ini komponen memuat sendiri. */
  queue?: KomandanQueue;
  /** Dipanggil setelah Randu tersimpan (mis. untuk memuat ulang Jaga Darat / notifikasi). */
  onReviewed?: (day: QueueDay) => void;
  /** Opsional: PHST harian yang dibuka pertama (mis. dari tombol "Buka tampilan Komandan" di Jaga Darat). */
  initialOrderId?: string | null;
}) {
  const own = useKomandanQueue(supabase, unitId, !shared);
  const q = shared ?? own;
  const allowed = canRandu && !viewer && (role === "admin" || role === "commander");

  const [sel, setSel] = useState<string | null>(null);
  const [items, setItems] = useState<Item[]>([]), [itemsFor, setItemsFor] = useState<string | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const namesRef = useRef<Record<string, string>>({});
  const [detailErr, setDetailErr] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [confirmFor, setConfirmFor] = useState<string | null>(null), [busy, setBusy] = useState(false);
  // kind: ok = tersimpan, info = sudah di-Randu sebelumnya (mis. perangkat/akun lain), bad = gagal
  const [msg, setMsg] = useState<{ kind: "ok" | "info" | "bad"; text: string; orderId: string } | null>(null);
  // Randu yang baru tersimpan dari perangkat ini, sampai antrean dimuat ulang (form tidak muncul kembali)
  const [saved, setSaved] = useState<Record<string, QueueReview>>({});
  // the database answered "sudah di-Randu" (23505) but the stored review is not loaded yet: no form for that order
  const [dup, setDup] = useState<Record<string, true>>({});
  const [focusTo, setFocusTo] = useState<"btn" | "msg" | null>(null);
  const detailRef = useRef<HTMLDivElement>(null), headRef = useRef<HTMLHeadingElement>(null);
  const randuBtnRef = useRef<HTMLButtonElement>(null), msgRef = useRef<HTMLParagraphElement>(null);
  const dseq = useRef(0);

  // keep keyboard / screen-reader focus after the confirmation closes (the focused button unmounts)
  useEffect(() => {
    if (!focusTo) return;
    const el = focusTo === "btn" ? randuBtnRef.current || msgRef.current : msgRef.current || randuBtnRef.current;
    el?.focus();
    setFocusTo(null);
  }, [focusTo]);

  // the day the caller asked for (e.g. the day shown in Jaga Darat) wins once it is in the list
  const wanted = useRef<string | null>(initialOrderId ?? null);
  useEffect(() => { wanted.current = initialOrderId ?? null; }, [initialOrderId]);
  // default selection: first day ready for review, else today, else newest; keep the user's choice across reloads
  useEffect(() => {
    if (!q.days.length) { if (sel) setSel(null); return; }
    const w = wanted.current;
    if (w && q.days.some(d => d.orderId === w)) { wanted.current = null; if (sel !== w) setSel(w); return; }
    if (sel && q.days.some(d => d.orderId === sel)) return;
    const pick = q.days.find(d => d.status === "siap") || q.days.find(d => d.date === todayWib()) || q.days[0];
    setSel(pick.orderId);
  }, [q.days, sel, initialOrderId]);
  const day = q.days.find(d => d.orderId === sel) || null;
  const orderId = day?.orderId || null;

  // read-only checklist of the selected day; refreshed with every successful queue load
  useEffect(() => {
    const my = ++dseq.current;
    if (!orderId || !unitId) { setItems([]); setItemsFor(null); return; }
    setDetailErr("");
    void (async () => {
      try {
        const c = await supabase.from("phst_checklist_items").select("id,sequence_no,scheduled_time,activity_text,result,execution_notes,checked_by,checked_at").eq("unit_id", unitId).eq("daily_order_id", orderId).order("sequence_no");
        if (my !== dseq.current) return;
        if (c.error) { setDetailErr("Ceklis gagal dimuat: " + friendlyDbError(c.error)); return; }
        const list = (c.data || []) as Item[];
        setItems(list); setItemsFor(orderId);
        const ids = [...new Set(list.map(x => x.checked_by).filter((x): x is string => !!x))].filter(id => !(id in namesRef.current));
        if (ids.length) {
          const p = await supabase.from("profiles").select("id,full_name,rank_title").in("id", ids);
          if (my !== dseq.current || p.error) return;
          const next = { ...namesRef.current };
          for (const id of ids) next[id] = "";
          for (const r of (p.data || []) as Array<{ id: string; full_name: string | null; rank_title: string | null }>) next[r.id] = [r.rank_title, r.full_name].filter(Boolean).join(" ");
          namesRef.current = next; setNames(next);
        }
      } catch (e) { if (my === dseq.current) setDetailErr("Ceklis gagal dimuat: " + friendlyDbError(e)); }
    })();
  }, [supabase, unitId, orderId, q.stamp]);

  const choose = (id: string) => {
    if (id === sel) return;
    setSel(id); setConfirmFor(null); setMsg(null);
    window.setTimeout(() => {
      const el = detailRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.top > window.innerHeight - 80) {
        const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        el.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
      }
      headRef.current?.focus({ preventScroll: true });
    }, 0);
  };

  const loaded = !!day && itemsFor === day.orderId;
  const c = loaded ? tally(items.map(x => x.result)) : day ? { total: day.total, completed: day.completed, notDone: day.notDone, pending: day.pending } : null;
  // the irreversible step needs the freshly loaded checklist (Tidak Terlaksana items + notes visible), never the queue counts alone
  const ready = loaded && !!day && day.status === "siap" && !!c && c.total > 0 && c.pending === 0;
  const notDoneItems = loaded ? items.filter(x => tone(x.result) === "bad") : [];
  const who = (id: string | null) => (id ? names[id] || "" : "");
  const note = day ? notes[day.orderId] ?? "" : "";
  const review = day ? day.review ?? saved[day.orderId] ?? null : null;
  const statusOfDay = (d: QueueDay): QueueStatus => (d.review || saved[d.orderId] ? "randu" : d.status);

  const cancelConfirm = () => { if (busy) return; setConfirmFor(null); setFocusTo("btn"); };

  const randu = async () => {
    if (!day || !allowed || q.missing || !ready || busy || review || dup[day.orderId]) return;
    const text = note.trim();
    if (text.length > RANDU_NOTE_MAX) { setMsg({ kind: "bad", text: `Catatan Komandan maksimal ${RANDU_NOTE_MAX} karakter.`, orderId: day.orderId }); return; }
    setBusy(true); setMsg(null);
    let error: any = null, row: QueueReview | null = null;
    try {
      const res = await supabase.from("phst_commander_reviews")
        .insert({ unit_id: unitId, daily_order_id: day.orderId, reviewed_by: userId, commander_note: text || null })
        .select(REVIEW_COLS).single();
      error = res.error;
      row = (res.data || null) as QueueReview | null;
    } catch (e) { error = e; }
    setBusy(false); setConfirmFor(null);
    if (error) {
      if (String(error.code || "") === "23505") {
        // the database already holds a Randu for this order (another device/account): not a failure of this screen
        setDup(v => ({ ...v, [day.orderId]: true }));
        setMsg({ kind: "info", text: "Logbook ini sudah di-Randu (mungkin dari perangkat atau akun lain).", orderId: day.orderId });
        setFocusTo("msg");
      } else {
        setMsg({ kind: "bad", text: friendlyDbError(error), orderId: day.orderId });
        setFocusTo("btn");
      }
      q.reload(); // "sudah di-Randu" / "Ceklis belum lengkap": show the real state
      return;
    }
    if (row && row.daily_order_id === day.orderId) { const r = row; setSaved(v => ({ ...v, [day.orderId]: r })); }
    setNotes(v => { const n = { ...v }; delete n[day.orderId]; return n; });
    setMsg({ kind: "ok", text: `Logbook ${dateId(day.date, LONG)} sudah di-Randu Komandan. Ceklis tanggal ini kini terkunci.`, orderId: day.orderId });
    setFocusTo("msg");
    q.reload();
    onReviewed?.(day);
  };

  const pendingCount = q.pending.filter(d => !saved[d.orderId]).length;
  const firstLoad = q.stamp === 0 && !q.error;

  return <section className="dg-glass dg-card dg-kr" aria-labelledby="kr-title">
    <div className="dg-card-head">
      <div>
        <div className="dg-eyebrow">Logbook PHST · Tampilan Komandan</div>
        <h2 id="kr-title" className="dg-h dg-card-title">Pemeriksaan Komandan</h2>
        <div className="dg-sub">Ceklis Bagian C {QUEUE_DAYS} hari terakhir (WIB). Setelah Komandan Randu, ceklis tanggal itu terkunci untuk semua akun.</div>
      </div>
      <div className="dg-head-actions">
        {!q.missing && <span className={"dg-pill " + (pendingCount ? "dg-pill-stale" : "dg-pill-none")} aria-live="polite"><i />{pendingCount ? `${pendingCount} menunggu Komandan Randu` : "Tidak ada yang menunggu"}</span>}
        <button type="button" className="dg-btn" onClick={q.reload} disabled={q.loading}>{q.loading ? "Memuat…" : "Muat ulang"}</button>
      </div>
    </div>

    {q.missing && <div className="dg-kr-alert" role="status"><b>{RANDU_MISSING_TEXT}</b><span>Ceklis tetap dapat dilihat. Tombol Komandan Randu aktif setelah pembaruan database diterapkan.</span></div>}
    {q.error && <p className="dg-note dg-notice" role="alert">{q.error}</p>}

    {!q.days.length ? (firstLoad ? <p className="dg-note">Memuat logbook…</p> : !q.error && <div className="dg-empty">
      <b>Belum ada PHST dalam {QUEUE_DAYS} hari terakhir.</b>
      <span>Logbook muncul di sini setelah PHST diunggah dan ceklis Bagian C ditandai pada tampilan Paga.</span>
    </div>) : <div className="dg-kr-layout">
      <nav className="dg-kr-days" aria-label="Daftar tanggal logbook">
        <ul data-lenis-prevent>{q.days.map(d => <li key={d.orderId}>
          <button type="button" className={"dg-kr-day is-" + statusOfDay(d)} aria-current={d.orderId === sel ? "true" : undefined} onClick={() => choose(d.orderId)}>
            <span className="dg-kr-day-text"><b>{dayTitle(d.date)}</b><small>{countText(d)}</small></span>
            <span className={"dg-pill " + PILL[statusOfDay(d)]}><i />{RANDU_STATUS_LABEL[statusOfDay(d)]}</span>
          </button>
        </li>)}</ul>
      </nav>

      <div className="dg-kr-detail" ref={detailRef}>
        {day && c && <>
          <div className="dg-kr-detail-head">
            <div><div className="dg-eyebrow">PHST harian</div><h3 className="dg-h" tabIndex={-1} ref={headRef}>{dateId(day.date, LONG)}</h3></div>
            <span className={"dg-pill " + PILL[statusOfDay(day)]}><i />{RANDU_STATUS_LABEL[statusOfDay(day)]}</span>
          </div>

          <div className="dg-kr-crew">
            <div className="dg-well"><span>Perwira Jaga</span><b>{dash(day.order.duty_officer)}</b><small>{day.order.duty_officer_nrp ? "NRP " + day.order.duty_officer_nrp : "NRP —"}</small></div>
            <div className="dg-well"><span>Bintara Jaga</span><b>{dash(day.order.duty_nco)}</b></div>
            <div className="dg-well"><span>Caraka</span><b>{dash(day.order.duty_messenger)}</b></div>
            <div className="dg-well"><span>Sumber PHST</span><b className="dg-kr-file">{dash(day.order.source_file)}</b></div>
          </div>

          <dl className="dg-kr-counts">
            <div><dt>Butir Bagian C</dt><dd>{c.total}</dd></div>
            <div className="is-ok"><dt>Terlaksana</dt><dd>{c.completed}</dd></div>
            <div className="is-bad"><dt>Tidak Terlaksana</dt><dd>{c.notDone}</dd></div>
            <div className="is-none"><dt>Belum ditandai</dt><dd>{c.pending}</dd></div>
          </dl>

          {detailErr && <p className="dg-note dg-notice" role="alert">{detailErr}</p>}

          {loaded && notDoneItems.length > 0 && <div className="dg-kr-block">
            <h4 className="dg-h">Tidak Terlaksana · {notDoneItems.length} butir</h4>
            <ul className="dg-kr-issues">{notDoneItems.map(it => <li key={it.id}>
              <time>{it.scheduled_time?.slice(0, 5) || "—"}</time>
              <div>
                <b>{it.activity_text}</b>
                <p>{(it.execution_notes || "").trim() ? it.execution_notes : "Tanpa catatan Perwira Jaga."}</p>
                <small>{checkedText(it, who(it.checked_by))}</small>
              </div>
            </li>)}</ul>
          </div>}

          {loaded ? (items.length ? <details className="dg-kr-block dg-kr-all" open>
            <summary><h4 className="dg-h">Seluruh ceklis Bagian C · {items.length} butir <span className="dg-kr-caret" aria-hidden="true" /></h4><span className="dg-note">Hanya baca</span></summary>
            <ol className="dg-checklist">{items.map(it => <li key={it.id} className={"dg-check is-" + tone(it.result)}>
              <time>{it.scheduled_time?.slice(0, 5) || "—"}</time>
              <div className="dg-check-body">
                <b>{it.activity_text}</b>
                <small><i className={"dg-dot dg-dot-" + tone(it.result)} />{checklistResultLabel(it.result)}{isChecklistMarked(it.result) ? " · " + checkedText(it, who(it.checked_by)) : ""}</small>
                {(it.execution_notes || "").trim() && <p className="dg-kr-itemnote">{it.execution_notes}</p>}
              </div>
            </li>)}</ol>
          </details> : <p className="dg-note">PHST tanggal ini tidak memiliki butir Bagian C, sehingga tidak dapat di-Randu.</p>) : !detailErr && <p className="dg-note">Memuat ceklis…</p>}

          <div className="dg-kr-action">
            {review ? <RanduBanner review={review} reviewerName={who(review.reviewed_by)} />
              : q.missing ? <p className="dg-kr-wait">{RANDU_MISSING_TEXT}</p>
              : dup[day.orderId] ? <p className="dg-kr-wait">Memuat hasil Komandan Randu yang tersimpan… Tekan Muat ulang bila belum tampil.</p>
              : !loaded ? <p className="dg-kr-wait">{detailErr ? "Komandan Randu tersedia setelah ceklis tanggal ini berhasil dimuat." : "Memuat ceklis… Komandan Randu tersedia setelah seluruh ceklis tampil."}</p>
              : !ready ? <p className="dg-kr-wait">{!c.total ? "Tidak ada butir Bagian C untuk diperiksa." : c.pending ? `Menunggu Perwira Jaga: ${c.pending} butir belum ditandai. Komandan Randu tersedia setelah semua butir ditandai.` : "Status logbook sedang diperbarui. Tekan Muat ulang bila tombol Komandan Randu belum muncul."}</p>
              : !allowed ? <p className="dg-kr-wait">Semua butir sudah ditandai. Menunggu Komandan Randu oleh akun Komandan atau Admin.</p>
              : <div className="dg-kr-form">
                <label className="dg-field">Catatan Komandan (opsional)
                  <textarea className="dg-kr-note" rows={3} maxLength={RANDU_NOTE_MAX} value={note} disabled={busy}
                    onChange={e => { const v = e.target.value; setNotes(n => ({ ...n, [day.orderId]: v })); }}
                    placeholder="Arahan atau catatan untuk Perwira Jaga (tidak wajib)" aria-describedby={"kr-note-count-" + day.orderId} />
                </label>
                <small id={"kr-note-count-" + day.orderId} className="dg-kr-count">{note.length}/{RANDU_NOTE_MAX} karakter</small>
                {confirmFor === day.orderId ? <div className="dg-kr-confirm" role="group" aria-label="Konfirmasi Komandan Randu"
                  onKeyDown={e => { if (e.key === "Escape" && !busy) { e.preventDefault(); e.stopPropagation(); cancelConfirm(); } }}>
                  <p id={"kr-confirm-" + day.orderId}>Komandan Randu bersifat final. Setelah disimpan, ceklis {dateId(day.date, LONG)} terkunci untuk semua akun dan tidak dapat dibatalkan.</p>
                  <div className="dg-kr-confirm-actions">
                    <button type="button" className="dg-kr-btn" onClick={randu} disabled={busy} autoFocus aria-describedby={"kr-confirm-" + day.orderId}>{busy ? "Menyimpan…" : "Ya, Komandan Randu"}</button>
                    <button type="button" className="dg-btn" onClick={cancelConfirm} disabled={busy}>Batal</button>
                  </div>
                </div> : <button type="button" className="dg-kr-btn" ref={randuBtnRef} onClick={() => { setMsg(null); setConfirmFor(day.orderId); }}>Komandan Randu</button>}
              </div>}
            {/* a failure text is moot once the banner shows the stored Randu (e.g. saved but the reply was lost) */}
            {msg && msg.orderId === day.orderId && !(msg.kind === "bad" && review) && <p ref={msgRef} tabIndex={-1} className={"dg-kr-msg " + (msg.kind === "bad" ? "is-bad" : msg.kind === "info" ? "is-info" : "is-ok")} role={msg.kind === "bad" ? "alert" : "status"}>
              {msg.kind === "bad" && <b>Komandan Randu belum tersimpan. </b>}{msg.text}
            </p>}
          </div>
        </>}
      </div>
    </div>}
  </section>;
}

function checkedText(it: Pick<Item, "checked_at" | "checked_by">, name: string) {
  const at = it.checked_at ? dateId(it.checked_at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) + " WIB" : "";
  const by = name || (it.checked_by ? "akun lain" : "");
  if (!by && !at) return "Penanda tidak tercatat";
  return "Ditandai" + (by ? " oleh " + by : "") + (at ? " · " + at : "");
}
