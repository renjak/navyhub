"use client";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { PeopleDialog } from "./PersonnelEditor";
import { SeedChip } from "./Readiness";
import { byFocusId, useFocusAfterReload } from "./focusReturn";
import { IS_WEB_DEMO } from "./demo/mode";
import { dateId, friendlyError, timeId, todayWib } from "./displayId";
import "./styles/people.css";

/* Logbook · Perintah Malam (Versi 2.1.5). Tabel public.night_orders + public.night_order_acks.
   - Komandan/Admin menulis draf lalu menerbitkan. Setelah terbit perintah tidak dapat diubah atau dihapus (trigger DB).
     Beberapa perintah per tanggal diperbolehkan (adendum).
   - Akun lain membaca perintah yang sudah terbit untuk tanggal terpilih dan malam berikutnya, lalu menandai "Sudah dibaca".
   - Nama penulis/penerbit/pembaca diisi server; UI tidak mengarang nama atau waktu (kosong = "—").
   - Bila tabel belum ada (Preview sebelum migrasi), modul menampilkan pesan dan tidak mengarang data. */

type Order = {
  id: string; order_date: string; body: string; status: "draf" | "terbit"; created_by: string | null; created_by_name: string | null;
  created_at: string | null; updated_at: string | null; issued_at: string | null; issued_by: string | null; issued_by_name: string | null;
  is_seed?: boolean | null;
};
type Ack = { id: string; order_id: string; user_id: string; user_name: string | null; acknowledged_at: string | null };
type Props = { supabase: any; unitId: string; userId: string; role: string; viewer: boolean };

const INACTIVE = "Perintah Malam belum aktif di database ini.";
const MAX_BODY = 4000;
/* is_seed hanya ada di database demo (perintah contoh tidak dapat dihapus); kueri produksi tidak berubah. */
const ORDER_COLS = "id,order_date,body,status,created_by,created_by_name,created_at,updated_at,issued_at,issued_by,issued_by_name" + (IS_WEB_DEMO ? ",is_seed" : "");
export const isMissingTable = (e: any) => {
  const c = String(e?.code ?? ""), m = String(e?.message ?? e?.error ?? "");
  return c === "42P01" || c === "PGRST205" || /could not find the table|relation "?[\w.]*"? does not exist/i.test(m);
};
/** "2026-11-30" + n hari → kunci tanggal (kalender murni, tidak bergantung zona waktu perangkat). */
export const addDays = (d: string, n: number) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const longDate = (d: string) => dateId(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const at = (v: string | null | undefined) => (v ? dateId(v, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) + " WIB" : "—");
const who = (v: string | null | undefined) => (v && v.trim() ? v.trim() : "—");

export default function NightOrders({ supabase, unitId, userId, role, viewer }: Props) {
  const canWrite = !viewer && (role === "admin" || role === "commander");
  const canAck = !viewer && ["admin", "commander", "officer", "operator"].includes(role);
  const today = todayWib();
  const [date, setDate] = useState(today);
  const next = addDays(date, 1);
  const [orders, setOrders] = useState<Order[]>([]), [acks, setAcks] = useState<Ack[]>([]);
  const [loading, setLoading] = useState(true), [inactive, setInactive] = useState(false), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(""), [editId, setEditId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "issue" | "delete"; order: Order | null } | null>(null), [confirmErr, setConfirmErr] = useState("");
  const ids = useId();
  const noticeRef = useRef<HTMLParagraphElement | null>(null);
  /* fokus setelah aksi: tombol (Terbitkan, Hapus draf, Sudah dibaca, Simpan draf) nonaktif selama proses lalu hilang
     atau tetap nonaktif saat daftar dimuat ulang (focusReturn.ts) → kartu perintah, lalu catatan status */
  const keepFocus = useFocusAfterReload(orders);
  const cardOrNotice = (id: unknown) => () => byFocusId(id) ?? noticeRef.current;

  const load = useCallback(async () => {
    setLoading(true);
    let q = supabase.from("night_orders").select(ORDER_COLS).eq("unit_id", unitId).in("order_date", [date, next])
      .order("order_date", { ascending: true }).order("created_at", { ascending: true }).limit(100);
    if (!canWrite) q = q.eq("status", "terbit");
    const { data, error } = await q;
    if (error) {
      setOrders([]); setAcks([]); setLoading(false);
      if (isMissingTable(error)) { setInactive(true); return; }
      setMsg("Perintah Malam gagal dimuat: " + friendlyError(error)); return;
    }
    setInactive(false);
    const list = (data || []) as Order[];
    setOrders(list);
    const issued = list.filter(o => o.status === "terbit").map(o => o.id);
    if (issued.length) {
      const r = await supabase.from("night_order_acks").select("id,order_id,user_id,user_name,acknowledged_at").in("order_id", issued).order("acknowledged_at", { ascending: true }).limit(1000);
      if (r.error) { setAcks([]); setMsg("Daftar pembaca gagal dimuat: " + friendlyError(r.error)); }
      else setAcks((r.data || []) as Ack[]);
    } else setAcks([]);
    setLoading(false);
  }, [supabase, unitId, date, next, canWrite]);
  useEffect(() => { void load(); }, [load]);

  const acksOf = useMemo(() => {
    const m = new Map<string, Ack[]>();
    for (const a of acks) { const l = m.get(a.order_id) || []; l.push(a); m.set(a.order_id, l); }
    return m;
  }, [acks]);
  const editing = editId ? orders.find(o => o.id === editId) || null : null;
  const draftDate = editing ? editing.order_date : date;

  const resetComposer = () => { setDraft(""); setEditId(null); };
  /** Simpan isi penyusun sebagai draf (baru atau ubah). Mengembalikan baris tersimpan, atau teks galat. */
  const saveDraft = async (): Promise<Order | string> => {
    const body = draft.trim();
    if (!body) return "Isi Perintah Malam masih kosong.";
    if (body.length > MAX_BODY) return `Isi Perintah Malam maksimal ${MAX_BODY} karakter.`;
    if (editing) {
      if (body === editing.body) return editing;
      const { data, error } = await supabase.from("night_orders").update({ body, updated_at: new Date().toISOString() }).eq("id", editing.id).eq("unit_id", unitId).eq("status", "draf").select(ORDER_COLS);
      if (error) return "Draf gagal disimpan: " + friendlyError(error);
      if (!data?.length) return "Draf tidak tersimpan: perintah sudah terbit atau dihapus. Muat ulang daftar.";
      return data[0] as Order;
    }
    const { data, error } = await supabase.from("night_orders").insert({ unit_id: unitId, order_date: date, body, status: "draf", created_by: userId }).select(ORDER_COLS);
    if (error) return isMissingTable(error) ? INACTIVE : "Draf gagal disimpan: " + friendlyError(error);
    return (data?.[0] as Order) || "Draf tidak tersimpan: server tidak mengembalikan data. Muat ulang daftar.";
  };
  const onSaveDraft = async () => {
    if (busy) return;
    setBusy(true); setMsg("");
    try {
      const saved = await saveDraft();
      if (typeof saved === "string") { setMsg(saved); return; }
      { keepFocus(cardOrNotice(saved.id)); resetComposer(); setMsg("Draf Perintah Malam " + longDate(saved.order_date) + " tersimpan. Draf hanya terlihat oleh Komandan dan Admin."); await load(); }
    } catch (e) { setMsg(friendlyError(e, "Draf gagal disimpan.")); }
    finally { setBusy(false); }
  };
  const issue = async () => {
    if (!confirm || busy) return;
    setBusy(true); setConfirmErr("");
    try {
      /* isi penyusun (draf baru atau draf yang sedang diubah) disimpan dulu, lalu diterbitkan
         (status draf → terbit; trigger database mengunci baris) */
      const fromComposer = !confirm.order || confirm.order.id === editId;
      const saved = fromComposer ? await saveDraft() : confirm.order;
      if (!saved || typeof saved === "string") { setConfirmErr(saved || "Perintah belum tersimpan."); return; }
      const target = saved;
      const { data, error } = await supabase.from("night_orders").update({ status: "terbit", issued_by: userId, issued_at: new Date().toISOString() })
        .eq("id", target.id).eq("unit_id", unitId).eq("status", "draf").select("id,status");
      if (error) {
        setConfirmErr("Perintah gagal diterbitkan: " + friendlyError(error) + (fromComposer ? " Isinya tersimpan sebagai draf." : ""));
        if (fromComposer) { resetComposer(); await load(); }
        return;
      }
      if (!data?.length) { setConfirmErr("Perintah tidak diterbitkan: sudah terbit atau dihapus. Muat ulang daftar."); return; }
      if (fromComposer) resetComposer();
      keepFocus(cardOrNotice(target.id));
      setConfirm(null);
      setMsg("Perintah Malam " + longDate(target.order_date) + " diterbitkan dan tidak dapat diubah lagi.");
      await load();
    } catch (e) { setConfirmErr(friendlyError(e, "Perintah gagal diterbitkan.")); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    const o = confirm?.order;
    if (!o || busy) return;
    setBusy(true); setConfirmErr("");
    try {
      const { data, error } = await supabase.from("night_orders").delete().eq("id", o.id).eq("unit_id", unitId).eq("status", "draf").select("id");
      if (error) { setConfirmErr("Draf gagal dihapus: " + friendlyError(error)); return; }
      if (!data?.length) { setConfirmErr("Draf tidak dihapus: sudah terbit, sudah dihapus, atau akun ini tidak berhak."); return; }
      if (editId === o.id) resetComposer();
      keepFocus(cardOrNotice(null));
      setConfirm(null); setMsg("Draf Perintah Malam dihapus."); await load();
    } catch (e) { setConfirmErr(friendlyError(e, "Draf gagal dihapus.")); }
    finally { setBusy(false); }
  };
  const ack = async (o: Order) => {
    if (busy) return;
    setBusy(true); setMsg("");
    try {
      const { error } = await supabase.from("night_order_acks").insert({ order_id: o.id, unit_id: unitId, user_id: userId });
      if (error && String(error.code) !== "23505") { setMsg("Tanda sudah dibaca gagal disimpan: " + friendlyError(error)); return; }
      setMsg("Perintah Malam " + longDate(o.order_date) + " ditandai sudah dibaca.");
      keepFocus(cardOrNotice(o.id));
      await load();
    } catch (e) { setMsg(friendlyError(e, "Tanda sudah dibaca gagal disimpan.")); }
    finally { setBusy(false); }
  };

  const dayGroup = (d: string, label: string) => {
    const list = orders.filter(o => o.order_date === d);
    return <section key={d} className="dg-glass dg-card dg-nite-day" aria-labelledby={ids + "-" + d}>
      <div><div className="dg-eyebrow">{label}</div><h3 id={ids + "-" + d} className="dg-h dg-nite-dayt">{longDate(d)}</h3></div>
      {!list.length ? <div className="dg-empty">{canWrite ? "Belum ada Perintah Malam untuk malam ini." : "Belum ada Perintah Malam yang terbit untuk malam ini."}</div>
        : <ol className="dg-nite-list">{list.map((o, i) => {
          const readers = acksOf.get(o.id) || [], mine = readers.find(a => a.user_id === userId);
          /* demo web: perintah contoh (is_seed) tidak dapat dihapus → tanpa Hapus draf, ditandai "Contoh" */
          const seed = IS_WEB_DEMO && o.is_seed === true;
          const canDelete = canWrite && o.status === "draf" && !seed && (role === "admin" || o.created_by === userId);
          return <li key={o.id} className={"dg-nite-order is-" + o.status} data-focus-id={o.id}>
            <div className="dg-nite-ohead">
              <span className={"dg-pill " + (o.status === "terbit" ? "dg-pill-live" : "dg-pill-stale")}>{o.status === "terbit" ? "Terbit" : "Draf"}</span>{seed && <SeedChip />}
              {list.length > 1 && <span className="dg-nite-idx">{i === 0 ? "Perintah utama" : "Adendum " + i}</span>}
              <small>{o.status === "terbit" ? `Diterbitkan ${who(o.issued_by_name)} · ${at(o.issued_at)}` : `Draf oleh ${who(o.created_by_name)} · ${at(o.updated_at || o.created_at)}`}</small>
            </div>
            <p className="dg-nite-body">{o.body}</p>
            <div className="dg-nite-actions">
              {o.status === "draf" && canWrite && <>
                <button type="button" className="dg-btn" disabled={busy} onClick={() => { setEditId(o.id); setDraft(o.body); setMsg(""); window.setTimeout(() => document.getElementById(ids + "-body")?.focus(), 0); }}>Ubah draf</button>
                <button type="button" className="dg-btn dg-btn-accent" disabled={busy} onClick={() => { setConfirmErr(""); setConfirm({ kind: "issue", order: o }); }}>Terbitkan</button>
                {canDelete && <button type="button" className="dg-btn dg-nite-danger" disabled={busy} onClick={() => { setConfirmErr(""); setConfirm({ kind: "delete", order: o }); }}>Hapus draf</button>}
              </>}
              {o.status === "terbit" && (mine
                ? <span className="dg-nite-read">✓ Sudah Anda baca · {at(mine.acknowledged_at)}</span>
                : canAck ? <button type="button" className="dg-btn dg-btn-accent" disabled={busy} onClick={() => void ack(o)}>Sudah dibaca</button> : null)}
            </div>
            {o.status === "terbit" && <details className="dg-nite-readers">
              <summary>Dibaca oleh {readers.length} personel</summary>
              {readers.length ? <ul>{readers.map(a => <li key={a.id}><b>{who(a.user_name)}</b><span>{at(a.acknowledged_at)}</span></li>)}</ul>
                : <p className="dg-note">Belum ada yang menandai sudah dibaca.</p>}
            </details>}
          </li>;
        })}</ol>}
    </section>;
  };

  const bodyLeft = MAX_BODY - draft.length;
  return <div className="dg-nite">
    <section className="dg-glass dg-card">
      <div className="dg-card-head">
        <div><div className="dg-eyebrow">Logbook · Perintah Malam Komandan</div><h2 className="dg-h dg-card-title">Perintah Malam</h2>
          <div className="dg-sub">{canWrite ? "Tulis draf, lalu terbitkan. Perintah yang sudah terbit tidak dapat diubah; tambahan ditulis sebagai adendum." : "Baca Perintah Malam yang sudah diterbitkan Komandan, lalu tandai sudah dibaca."}</div></div>
        <div className="dg-head-actions"><button type="button" className="dg-btn" onClick={() => void load()} disabled={loading}>{loading ? "Memuat…" : "↻ Muat ulang"}</button></div>
      </div>
      <div className="dg-nite-tools">
        <label className="dg-field-inline" htmlFor={ids + "-date"}>Tanggal malam
          <input id={ids + "-date"} type="date" value={date} onChange={e => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) { setDate(e.target.value); setMsg(""); } }} /></label>
        <div role="group" aria-label="Pilih malam" className="dg-seg dg-seg-sm dg-nite-quick">
          <button type="button" aria-pressed={date === today} onClick={() => { setDate(today); setMsg(""); }}>Malam ini</button>
          <button type="button" aria-pressed={date === addDays(today, 1)} onClick={() => { setDate(addDays(today, 1)); setMsg(""); }}>Besok</button>
        </div>
      </div>
      {msg && <p ref={noticeRef} className="dg-note dg-notice" role="status">{msg}</p>}
    </section>

    {inactive ? <div className="dg-empty" role="status">{INACTIVE}<span>Perintah Malam aktif setelah migrasi database Versi 2.1.5 dipasang.</span></div> : <>
      {canWrite && <section className="dg-glass dg-card dg-nite-compose" aria-labelledby={ids + "-ct"}>
        <div><div className="dg-eyebrow">{editing ? "Ubah draf" : "Tulis Perintah Malam"}</div>
          <h3 id={ids + "-ct"} className="dg-h dg-nite-dayt">Untuk malam {longDate(draftDate)}</h3></div>
        <label className="dg-field" htmlFor={ids + "-body"}>Isi perintah
          <textarea id={ids + "-body"} rows={6} value={draft} maxLength={MAX_BODY} onChange={e => setDraft(e.target.value)} disabled={busy}
            placeholder="Mis. arah dan kecepatan, posisi jangkar, kondisi siaga, hal yang harus dilaporkan ke Komandan…" aria-describedby={ids + "-left"} /></label>
        <small id={ids + "-left"} className={"dg-nite-left" + (bodyLeft < 200 ? " is-low" : "")}>{bodyLeft} karakter tersisa</small>
        <div className="dg-nite-actions">
          {editing && <button type="button" className="dg-btn" onClick={resetComposer} disabled={busy}>Batal ubah</button>}
          <button type="button" className="dg-btn" onClick={() => void onSaveDraft()} disabled={busy || !draft.trim()}>{busy ? "Menyimpan…" : "Simpan draf"}</button>
          <button type="button" className="dg-btn dg-btn-accent" disabled={busy || !draft.trim()} onClick={() => { setConfirmErr(""); setConfirm({ kind: "issue", order: editing }); }}>Terbitkan…</button>
        </div>
      </section>}
      {loading && !orders.length ? <div className="dg-empty" role="status">Memuat Perintah Malam…</div> : <>
        {dayGroup(date, date === today ? "Malam ini" : "Tanggal terpilih")}
        {dayGroup(next, date === today ? "Besok malam" : "Malam berikutnya")}
      </>}
    </>}

    {confirm?.kind === "issue" && <PeopleDialog alert kicker="Perintah Malam" title="Terbitkan Perintah Malam?" onClose={() => setConfirm(null)} busy={busy} status={confirmErr}
      returnFocus={cardOrNotice(confirm.order?.id)}
      actions={<><button type="button" className="dg-btn" onClick={() => setConfirm(null)} disabled={busy}>Batal</button>
        <button type="button" className="dg-btn dg-btn-accent" onClick={() => void issue()} disabled={busy}>{busy ? "Menerbitkan…" : "Terbitkan"}</button></>}>
      <div className="dg-ppl-confirm">
        <p className="dg-ppl-note is-warn"><b>Perintah Malam yang sudah terbit tidak dapat diubah.</b> Tambahan atau koreksi ditulis sebagai adendum baru.</p>
        <p>Berlaku untuk malam <b>{longDate(confirm.order ? confirm.order.order_date : draftDate)}</b>.</p>
        <p className="dg-nite-body is-preview">{confirm.order && confirm.order.id !== editId ? confirm.order.body : draft.trim()}</p>
      </div>
    </PeopleDialog>}
    {confirm?.kind === "delete" && confirm.order && <PeopleDialog alert kicker="Perintah Malam" title="Hapus draf?" onClose={() => setConfirm(null)} busy={busy} status={confirmErr}
      returnFocus={cardOrNotice(confirm.order.id)}
      actions={<><button type="button" className="dg-btn" onClick={() => setConfirm(null)} disabled={busy}>Batal</button>
        <button type="button" className="dg-btn dg-ppl-danger" onClick={() => void remove()} disabled={busy}>{busy ? "Menghapus…" : "Hapus draf"}</button></>}>
      <div className="dg-ppl-confirm">
        <p>Draf untuk malam <b>{longDate(confirm.order.order_date)}</b> akan dihapus. Draf belum pernah terlihat oleh awak.</p>
        <p className="dg-nite-body is-preview">{confirm.order.body}</p>
      </div>
    </PeopleDialog>}
  </div>;
}

/** Ringkasan untuk tampilan Komandan di Logbook: status Perintah Malam terakhir. */
export function NightOrderStatus({ supabase, unitId, onOpen }: { supabase: any; unitId: string; onOpen: () => void }) {
  const [state, setState] = useState<{ order: Order | null; reads: number | null; inactive: boolean; err: string } | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const { data, error } = await supabase.from("night_orders").select(ORDER_COLS).eq("unit_id", unitId)
        .order("order_date", { ascending: false }).order("created_at", { ascending: false }).limit(1);
      if (!alive) return;
      if (error) { setState({ order: null, reads: null, inactive: isMissingTable(error), err: isMissingTable(error) ? "" : friendlyError(error) }); return; }
      const o = ((data || [])[0] as Order) || null;
      let reads: number | null = null;
      if (o?.status === "terbit") {
        const r = await supabase.from("night_order_acks").select("id", { count: "exact", head: true }).eq("order_id", o.id);
        if (!r.error) reads = r.count ?? null;
      }
      if (alive) setState({ order: o, reads, inactive: false, err: "" });
    })().catch(e => { if (alive) setState({ order: null, reads: null, inactive: false, err: friendlyError(e) }); });
    return () => { alive = false; };
  }, [supabase, unitId]);
  const o = state?.order;
  const text = !state ? "Memuat status Perintah Malam…"
    : state.inactive ? INACTIVE
      : state.err ? "Status Perintah Malam tidak dapat dimuat: " + state.err
        : !o ? "Belum ada Perintah Malam."
          : o.status === "terbit" ? `${longDate(o.order_date)} · terbit ${at(o.issued_at)} · dibaca ${state.reads ?? "—"} personel`
            : `${longDate(o.order_date)} · masih draf, belum terbit`;
  return <div className={"dg-nite-status" + (o?.status === "draf" ? " is-draf" : o ? " is-terbit" : "")}>
    <div><span className="dg-eyebrow">Perintah Malam terakhir</span><b aria-live="polite">{text}</b></div>
    {!state?.inactive && <button type="button" className="dg-btn" onClick={onOpen}>Buka Perintah Malam</button>}
  </div>;
}
