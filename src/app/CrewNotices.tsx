"use client";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { OpsConfirm, OpsDialog, SeedChip, atWib, isMissingTable, who } from "./Readiness";
import { useFocusAfterReload } from "./focusReturn";
import { IS_WEB_DEMO } from "./demo/mode";
import { friendlyError, nfId } from "./displayId";
import "./styles/ops.css";

/* Dasbor · Pengumuman (Versi 2.1.5) — tabel public.crew_notices.
   - Kartu menampilkan pengumuman aktif terbaru (Penting lebih dulu), maksimal 5; "Tampilkan semua" membuka sisanya.
   - Buat: Admin, Komandan, Perwira (posted_by = akun sendiri). Hapus: pembuat atau Admin/Komandan. Tidak ada ubah.
   - Pengumuman yang lewat batas tayang disembunyikan (RLS untuk akun biasa; Admin/Komandan disaring di sini).
   - Nama pembuat dan waktu diisi server. Bila tabel belum ada, kartu tetap tampil dengan pesan. */

type Notice = { id: string; title: string; body: string; priority: "biasa" | "penting"; posted_by: string; posted_by_name: string | null; created_at: string; expires_at: string | null; is_seed?: boolean | null };
type Props = { supabase: any; unitId: string; userId: string; role: string; viewer?: boolean; limit?: number };
/* is_seed hanya ada di database demo (pengumuman contoh tidak dapat dihapus); kueri produksi tidak berubah. */
const COLS = "id,title,body,priority,posted_by,posted_by_name,created_at,expires_at" + (IS_WEB_DEMO ? ",is_seed" : "");
const INACTIVE = "Pengumuman belum aktif di database ini.";

const isActive = (n: Notice, now: number) => !n.expires_at || Date.parse(n.expires_at) > now;
/** Urutan kartu: Penting dulu, lalu terbaru. */
export function sortNotices(list: Notice[]): Notice[] {
  return [...list].sort((a, b) => (a.priority === b.priority ? 0 : a.priority === "penting" ? -1 : 1) || Date.parse(b.created_at) - Date.parse(a.created_at));
}

export default function CrewNotices({ supabase: sb, unitId, userId, role, viewer, limit = 5 }: Props) {
  const ro = !!viewer || role === "viewer";
  const canPost = !ro && ["admin", "commander", "officer"].includes(role);
  const manager = !ro && (role === "admin" || role === "commander");
  const [rows, setRows] = useState<Notice[] | null>(null), [inactive, setInactive] = useState(false), [loadErr, setLoadErr] = useState("");
  const [all, setAll] = useState(false), [compose, setCompose] = useState(false), [msg, setMsg] = useState("");
  const [del, setDel] = useState<Notice | null>(null), [busy, setBusy] = useState(false), [delErr, setDelErr] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const cardRef = useRef<HTMLElement | null>(null), noticeRef = useRef<HTMLParagraphElement | null>(null);
  /* fokus setelah hapus: tombol Hapus ikut hilang bersama pengumumannya (focusReturn.ts) → catatan status, lalu kartu */
  const keepFocus = useFocusAfterReload(rows);
  const toNotice = () => noticeRef.current ?? cardRef.current;
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(t); }, []);

  const load = useCallback(async () => {
    const { data, error } = await sb.from("crew_notices").select(COLS).eq("unit_id", unitId).order("created_at", { ascending: false }).limit(100);
    if (error) { setRows([]); if (isMissingTable(error)) setInactive(true); else setLoadErr("Pengumuman gagal dimuat: " + friendlyError(error)); return; }
    setInactive(false); setLoadErr(""); setRows((data || []) as Notice[]);
  }, [sb, unitId]);
  useEffect(() => { void load(); }, [load]);

  const active = useMemo(() => sortNotices((rows || []).filter(n => isActive(n, now))), [rows, now]);
  const shown = all ? active : active.slice(0, limit);

  const remove = async () => {
    if (!del || busy) return;
    setBusy(true); setDelErr("");
    try {
      const { data, error } = await sb.from("crew_notices").delete().eq("id", del.id).eq("unit_id", unitId).select("id");
      if (error) { setDelErr("Pengumuman gagal dihapus: " + friendlyError(error)); return; }
      if (!data?.length) { setDelErr("Pengumuman tidak dihapus: sudah dihapus atau akun ini tidak berhak."); return; }
      keepFocus(toNotice); setDel(null); setMsg("Pengumuman dihapus."); await load();
    } catch (e) { setDelErr(friendlyError(e)); }
    finally { setBusy(false); }
  };

  return <article ref={cardRef} className="dg-glass dg-card dg-ops-notices-card" aria-labelledby="dg-ops-notices-h">
    <div className="dg-card-head">
      <h2 id="dg-ops-notices-h" className="dg-h dg-card-title">Pengumuman</h2>
      {canPost && !inactive && <button type="button" className="dg-btn dg-btn-accent" onClick={() => { setMsg(""); setCompose(true); }}>Buat pengumuman</button>}
    </div>
    {msg && <p ref={noticeRef} className="dg-note dg-notice" role="status">{msg}</p>}
    {inactive ? <p className="dg-note">{INACTIVE}</p>
      : rows === null ? <p className="dg-note">Memuat…</p>
      : loadErr ? <p className="dg-note dg-err" role="alert">{loadErr}</p>
      : !active.length ? <p className="dg-ops-empty">Belum ada pengumuman.</p>
      : <ul className="dg-ops-notices">{shown.map(n => <li key={n.id} className={"dg-ops-notice" + (n.priority === "penting" ? " is-penting" : "")}>
          <div className="dg-ops-nhead">
            <b>{n.priority === "penting" && <span className="dg-ops-flag">Penting</span>}{n.title}</b>
            {(n.posted_by === userId || manager) && !ro && !(IS_WEB_DEMO && n.is_seed === true) && <button type="button" className="dg-btn dg-ops-danger-ghost dg-ops-nbtn" aria-label={`Hapus pengumuman ${n.title}`} onClick={() => { setDelErr(""); setDel(n); }}>Hapus</button>}
          </div>
          <p className="dg-ops-text">{n.body}</p>
          <small className="dg-ops-meta">{who(n.posted_by_name)} · {atWib(n.created_at)}{n.expires_at ? ` · tayang s.d. ${atWib(n.expires_at)}` : ""}{IS_WEB_DEMO && n.is_seed === true && <SeedChip />}</small>
        </li>)}</ul>}
    {active.length > limit && <button type="button" className="dg-btn dg-ops-more-btn" aria-expanded={all} onClick={() => setAll(v => !v)}>{all ? "Tampilkan lebih sedikit" : `Tampilkan semua (${nfId(active.length)})`}</button>}

    {compose && <NoticeEditor sb={sb} unitId={unitId} userId={userId} onClose={() => setCompose(false)} onSaved={() => { setCompose(false); setMsg("Pengumuman diterbitkan."); void load(); }} />}
    {del && <OpsConfirm kicker="Pengumuman" title="Hapus pengumuman?" danger busy={busy} error={delErr}
      text={`“${del.title}” akan dihapus untuk semua akun.`} confirmLabel="Hapus" onCancel={() => { if (!busy) setDel(null); }} onConfirm={remove} returnFocus={toNotice} />}
  </article>;
}

/** Nilai datetime-local (waktu WIB) → ISO; "" bila kosong. */
function wibLocalToIso(v: string): string | null {
  if (!v) return "";
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(v);
  if (!m) return null;
  const d = new Date(`${m[1]}T${m[2]}:${m[3]}:00+07:00`);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function NoticeEditor({ sb, unitId, userId, onClose, onSaved }: { sb: any; unitId: string; userId: string; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(""), [body, setBody] = useState(""), [priority, setPriority] = useState<"biasa" | "penting">("biasa"), [until, setUntil] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const dirty = !!(title || body || until);
  const id = useId();
  const save = async () => {
    if (busy) return;
    const t = title.trim(), b = body.trim();
    if (!t || t.length > 150) { setErr("Judul wajib diisi (maks. 150 karakter)."); return; }
    if (!b || b.length > 2000) { setErr("Isi pengumuman wajib diisi (maks. 2000 karakter)."); return; }
    const exp = wibLocalToIso(until);
    if (exp === null) { setErr("Batas tayang tidak valid."); return; }
    if (exp && Date.parse(exp) <= Date.now() + 60_000) { setErr("Batas tayang harus setelah waktu sekarang."); return; }
    setBusy(true); setErr("");
    try {
      const { data, error } = await sb.from("crew_notices").insert({ unit_id: unitId, title: t, body: b, priority, expires_at: exp || null, posted_by: userId }).select("id");
      if (error) { setErr(isMissingTable(error) ? INACTIVE : "Pengumuman gagal disimpan: " + friendlyError(error)); return; }
      if (!data?.length) { setErr("Pengumuman tidak tersimpan: server tidak mengembalikan data."); return; }
      onSaved();
    } catch (e) { setErr(friendlyError(e)); }
    finally { setBusy(false); }
  };
  return <OpsDialog kicker="Pengumuman · untuk semua akun kapal" title="Buat pengumuman" sub="Pengumuman tidak dapat diubah; hapus lalu buat ulang bila perlu." onClose={onClose} busy={busy} dirty={dirty} status={err}
    actions={<><button type="button" className="dg-btn" onClick={onClose} disabled={busy}>Batal</button>
      <button type="button" className="dg-btn dg-btn-accent" onClick={save} disabled={busy}>{busy ? "Menyimpan…" : "Terbitkan"}</button></>}>
    <label className="dg-ops-field" htmlFor={id + "t"}><span className="dg-ops-label">Judul <em>wajib</em></span>
      <input id={id + "t"} value={title} maxLength={150} autoFocus onChange={e => { setTitle(e.target.value); setErr(""); }} /></label>
    <label className="dg-ops-field" htmlFor={id + "b"}><span className="dg-ops-label">Isi <em>wajib</em></span>
      <textarea id={id + "b"} value={body} maxLength={2000} rows={5} onChange={e => { setBody(e.target.value); setErr(""); }} /><small>{body.length}/2000</small></label>
    <div className="dg-ops-field" role="group" aria-label="Prioritas">
      <span className="dg-ops-label">Prioritas</span>
      <div className="dg-ops-choice">
        <button type="button" aria-pressed={priority === "biasa"} className="is-none" onClick={() => setPriority("biasa")}><i aria-hidden="true" />Biasa</button>
        <button type="button" aria-pressed={priority === "penting"} className="is-bad" onClick={() => setPriority("penting")}><i aria-hidden="true" />Penting</button>
      </div>
    </div>
    <label className="dg-ops-field" htmlFor={id + "u"}><span className="dg-ops-label">Tayang sampai (WIB) <em className="is-opt">opsional</em></span>
      <input id={id + "u"} type="datetime-local" value={until} onChange={e => { setUntil(e.target.value); setErr(""); }} />
      <small>Kosongkan bila pengumuman tidak memiliki batas tayang.</small></label>
  </OpsDialog>;
}
