"use client";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import Portal from "./Portal";
import { dateId, depLabel, friendlyError, todayWib } from "./displayId";
import { parseRank, parseTmt, sortPersonnel, tmtLabel } from "./rankOrder";
import { IS_WEB_DEMO } from "./demo/mode";
import "./styles/people.css";

/* Modul Personel (Versi 2.1.4).
   - Daftar personel selalu diurutkan otomatis dari pangkat tertinggi (src/app/rankOrder.ts); "No." = posisi pada
     urutan itu. Nomor urut tersimpan (sequence_no) tidak diubah.
   - Admin/Komandan (RLS personnel_*_manage) menambah dan mengubah personel lewat dialog, termasuk NRP dan Periode.
     Kolom pribadi (TMT, tempat/tanggal lahir, pendidikan, keterangan) hanya dibaca saat dialog Ubah dibuka.
   - Akun lain tetap membaca direktori personnel_directory (tanpa TMT/kolom pribadi): urutan pangkat lalu nama.
   - Demo web: baris Komandan (data asli dari pemilik) dikunci — proxy, mesin offline dan DB demo menolak perubahan;
     UI menampilkan "Data asli · terkunci di demo" sebagai ganti tombol Ubah. Produksi tidak terpengaruh. */

type Row = Record<string, any>;
const DEPTS: Array<[string, string]> = [["", "Tanpa departemen"], ["OPS", "DEPOPS"], ["SIN", "DEPSIN"], ["EKA", "DEPEKA"], ["LOG", "DEPLOG"]];
const RANK_HINTS = ["Letkol Laut (P)", "Mayor Laut (P)", "Kapten Laut (P)", "Lettu Laut (P)", "Letda Laut (P)", "Peltu", "Pelda", "Serma", "Serka", "Sertu", "Serda",
  "Kopka", "Koptu", "Kopda", "Klk", "Kls", "Kld"];

/** "2026-11-01" → "November 2026" (Periode disimpan sebagai tanggal awal bulan). */
export const periodLabel = (v: unknown) => (v ? dateId(v, { month: "long", year: "numeric" }) : "—");
const show = (v: unknown) => { const s = String(v ?? "").trim(); return s || "—"; };
/** id personel Komandan di dataset demo (src/app/demo/dataset.ts: uid(T.personnel, 1)). */
const DEMO_KOMANDAN_PERSONNEL_ID = "6440d3a0-0001-4000-8000-000000000001";
const DEMO_LOCK_TEXT = "Data Komandan (asli) dikunci di demo dan tidak dapat diubah.";
/** true hanya di demo web untuk baris Komandan asli; di produksi selalu false. */
export const isDemoLockedPersonnel = (id: unknown) => IS_WEB_DEMO && String(id ?? "") === DEMO_KOMANDAN_PERSONNEL_ID;

/* ---------------- Dialog bersama (Personel, Perintah Malam, Pasang Surut): fokus terkunci, Escape/× menutup ---------------- */
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';
export function PeopleDialog({ kicker, title, sub, onClose, busy, dirty, alert, wide, children, actions, status }: {
  kicker: string; title: string; sub?: string; onClose: () => void; busy: boolean; dirty?: boolean; alert?: boolean; wide?: boolean;
  children: ReactNode; actions: ReactNode; status?: string;
}) {
  const cardRef = useRef<HTMLElement>(null), open = useRef(false), titleId = useId();
  const [opener] = useState<HTMLElement | null>(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      window.setTimeout(() => {
        if (open.current || !opener || opener === document.body || !opener.isConnected) return;
        const a = document.activeElement;
        if (!a || a === document.body) opener.focus({ preventScroll: true });
      }, 0);
    };
  }, [opener]);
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
  }, [busy, onClose]);
  /* Portal memasang isi setelah render pertama: fokus awal diatur saat kartu terpasang. Isian dengan autoFocus
     tetap didahulukan; tanpa itu fokus ke kartu (pembaca layar langsung membaca judul dialog). */
  const setCard = useCallback((el: HTMLElement | null) => {
    cardRef.current = el;
    if (el) window.setTimeout(() => { if (el.isConnected && !el.contains(document.activeElement)) el.focus({ preventScroll: true }); }, 0);
  }, []);
  return <Portal><div className="dg-modal dg-ppl-modal" data-lenis-prevent role={alert ? "alertdialog" : "dialog"} aria-modal="true" aria-labelledby={titleId}
    onMouseDown={e => { if (e.target === e.currentTarget && !busy && !dirty) onClose(); }}>
    <section ref={setCard} tabIndex={-1} className={"dg-modal-card dg-editor dg-ppl-dialog" + (wide ? " is-wide" : "")}>
      <header className="dg-ppl-dhead">
        <div><small>{kicker}</small><h3 id={titleId}>{title}</h3>{sub && <p>{sub}</p>}</div>
        <button type="button" className="dg-ppl-x" aria-label="Tutup" onClick={onClose} disabled={busy}>×</button>
      </header>
      {children}
      <div className="dg-ppl-dactions">
        {status && <p className="dg-err dg-ppl-err" role="alert">{status}</p>}
        {actions}
      </div>
    </section>
  </div></Portal>;
}

/* ---------------- Dialog Tambah / Ubah personel ---------------- */
type FieldKey = "full_name" | "rank_title" | "nrp" | "position" | "department_code" | "roster_period" | "tmt_entry" | "tmt_last_promotion"
  | "birth_place" | "birth_date" | "education_general" | "education_military" | "education_professional" | "remarks";
type Form = Record<FieldKey, string>;
const KEYS: FieldKey[] = ["full_name", "rank_title", "nrp", "position", "department_code", "roster_period", "tmt_entry", "tmt_last_promotion",
  "birth_place", "birth_date", "education_general", "education_military", "education_professional", "remarks"];
const MAX: Partial<Record<FieldKey, number>> = { full_name: 200, rank_title: 60, nrp: 40, position: 200, tmt_entry: 30, tmt_last_promotion: 30, birth_place: 120,
  education_general: 300, education_military: 300, education_professional: 300, remarks: 1000 };
const currentMonth = () => todayWib().slice(0, 7);
/** Isian bulan ("2026-11", atau "11/2026" di browser tanpa pemilih bulan) → "2026-11"; "" bila tidak valid. */
export function monthKey(v: string): string {
  const s = v.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/);
  if (m && +m[2] >= 1 && +m[2] <= 12) return m[1] + "-" + m[2].padStart(2, "0");
  m = s.match(/^(\d{1,2})[/.\- ](\d{4})$/);
  if (m && +m[1] >= 1 && +m[1] <= 12) return m[2] + "-" + m[1].padStart(2, "0");
  return "";
}
const toForm = (r: Row | null): Form => {
  const f = {} as Form;
  for (const k of KEYS) f[k] = r && r[k] != null ? String(r[k]) : "";
  f.roster_period = r?.roster_period ? String(r.roster_period).slice(0, 7) : currentMonth();
  f.birth_date = r?.birth_date ? String(r.birth_date).slice(0, 10) : "";
  return f;
};
const SELECT = "id,full_name,rank_title,nrp,position,department_code,roster_period,tmt_entry,tmt_last_promotion,birth_place,birth_date,education_general,education_military,education_professional,remarks,sequence_no";

export default function PersonnelEditor({ supabase, unitId, id, rows, onClose, onSaved }: {
  supabase: any; unitId: string; id: string | null; rows: Row[]; onClose: () => void; onSaved: (message: string) => void;
}) {
  const editing = !!id;
  const locked = isDemoLockedPersonnel(id);
  const [orig, setOrig] = useState<Form | null>(editing ? null : toForm(null));
  const [form, setForm] = useState<Form>(() => toForm(null));
  const [loadErr, setLoadErr] = useState(""), [err, setErr] = useState(""), [saving, setSaving] = useState(false);
  const [fieldErr, setFieldErr] = useState<Partial<Record<FieldKey, string>>>({}), [moreOpen, setMoreOpen] = useState(false);
  const uid = useId(), fid = (k: string) => uid + "-" + k;

  useEffect(() => {
    if (!id) return;
    let alive = true;
    (async () => {
      const { data, error } = await supabase.from("personnel").select(SELECT).eq("id", id).eq("unit_id", unitId).maybeSingle();
      if (!alive) return;
      if (error || !data) { setLoadErr(error ? "Data personel tidak dapat dibaca: " + friendlyError(error) : "Data personel tidak ditemukan atau akun ini tidak berhak mengubahnya."); return; }
      const f = toForm(data as Row);
      setOrig(f); setForm(f);
    })();
    return () => { alive = false; };
  }, [supabase, id, unitId]);

  const set = (k: FieldKey, v: string) => { setForm(f => ({ ...f, [k]: v })); setFieldErr(e => (e[k] ? { ...e, [k]: undefined } : e)); setErr(""); };
  const dirty = !!orig && KEYS.some(k => form[k].trim() !== orig[k].trim());

  const rank = parseRank(form.rank_title);
  const rankHint = !form.rank_title.trim() ? "Tanpa pangkat: tampil di bawah daftar." : rank ? `Diurutkan sebagai ${rank}.` : "Pangkat tidak dikenali: tampil di bawah daftar.";
  const tmtHint = (v: string) => (!v.trim() ? "Format tersimpan DDMMYY, mis. 010420." : parseTmt(v) !== null ? "Terbaca: " + tmtLabel(v) + "." : "Format tidak dikenali; tetap disimpan apa adanya.");
  const nrpDup = useMemo(() => {
    const n = form.nrp.trim().replace(/\s+/g, "");
    if (!n) return null;
    return rows.find(r => r.id !== id && String(r.nrp ?? "").trim().replace(/\s+/g, "") === n) || null;
  }, [form.nrp, rows, id]);

  const save = async () => {
    if (!orig || saving) return;
    if (locked) { setErr(DEMO_LOCK_TEXT); return; }
    const fe: Partial<Record<FieldKey, string>> = {};
    if (!form.full_name.trim()) fe.full_name = "Nama lengkap wajib diisi.";
    const month = monthKey(form.roster_period);
    if (!month) fe.roster_period = "Isi periode dengan bulan dan tahun, mis. 2026-11.";
    if (form.nrp.trim() && !/^[0-9A-Za-z/.\- ]+$/.test(form.nrp.trim())) fe.nrp = "NRP hanya boleh berisi angka, huruf, spasi, garis miring, titik atau tanda hubung.";
    if (form.birth_date && !/^\d{4}-\d{2}-\d{2}$/.test(form.birth_date)) fe.birth_date = "Tanggal lahir tidak valid.";
    for (const k of KEYS) { const max = MAX[k]; if (max && form[k].trim().length > max) fe[k] = `Maksimal ${max} karakter.`; }
    if (Object.keys(fe).length) {
      setFieldErr(fe); setErr("Periksa isian yang ditandai.");
      if (KEYS.slice(8).some(k => fe[k])) setMoreOpen(true);
      const first = KEYS.find(k => fe[k]);
      if (first) window.setTimeout(() => document.getElementById(fid(first))?.focus(), 0);
      return;
    }
    const value = (k: FieldKey): string | null => (k === "roster_period" ? month + "-01" : form[k].trim() || null);
    const name = [form.rank_title.trim(), form.full_name.trim()].filter(Boolean).join(" ");
    setSaving(true); setErr("");
    try {
      if (editing) {
        /* hanya kolom yang berubah; Periode bulan yang sama tidak ditulis ulang */
        const changed = KEYS.filter(k => (k === "roster_period" ? month !== monthKey(orig.roster_period) : form[k].trim() !== orig[k].trim()));
        if (!changed.length) { onSaved("Tidak ada perubahan pada data " + name + "."); return; }
        const payload: Row = { updated_at: new Date().toISOString() };
        for (const k of changed) payload[k] = value(k);
        const { data, error } = await supabase.from("personnel").update(payload).eq("id", id).eq("unit_id", unitId).select("id");
        if (error) { setErr("Data personel gagal disimpan: " + friendlyError(error)); return; }
        if (!data || !data.length) { setErr("Data personel tidak tersimpan: akun ini tidak berhak mengubahnya atau data sudah dihapus."); return; }
        onSaved("Data personel " + name + " tersimpan. Urutan daftar diperbarui otomatis.");
      } else {
        const payload: Row = { unit_id: unitId, source_label: "Input manual ALNAV DMS" };
        for (const k of KEYS) { const v = value(k); if (v !== null) payload[k] = v; }
        /* nomor urut sumber: lanjutkan nomor terakhir; nomor yang ada tidak diubah */
        const maxSeq = rows.reduce((m, r) => (Number.isInteger(Number(r.sequence_no)) && r.sequence_no != null ? Math.max(m, Number(r.sequence_no)) : m), 0);
        payload.sequence_no = maxSeq + 1;
        const { error } = await supabase.from("personnel").insert(payload);
        if (error) { setErr("Personel gagal ditambahkan: " + friendlyError(error)); return; }
        onSaved("Personel " + name + " ditambahkan. Posisi di daftar mengikuti pangkat.");
      }
    } catch (e) { setErr(friendlyError(e, "Data personel gagal disimpan.")); }
    finally { setSaving(false); }
  };

  const input = (k: FieldKey, label: string, opts: { type?: string; placeholder?: string; hint?: string; required?: boolean; list?: string; inputMode?: "text" | "numeric"; autoComplete?: string; wide?: boolean } = {}) => {
    const e = fieldErr[k], hintId = fid(k) + "-h";
    return <div className={"dg-ppl-field" + (opts.wide ? " is-wide" : "")} key={k}>
      <label htmlFor={fid(k)} className="dg-ppl-label">{label}{opts.required ? <em>wajib</em> : null}</label>
      <input id={fid(k)} autoFocus={k === "full_name"} type={opts.type || "text"} value={form[k]} onChange={ev => set(k, ev.target.value)}
        placeholder={opts.placeholder} list={opts.list} inputMode={opts.inputMode} autoComplete={opts.autoComplete || "off"} maxLength={MAX[k]}
        aria-invalid={e ? true : undefined} aria-describedby={opts.hint || e ? hintId : undefined} disabled={saving} required={opts.required} />
      {(e || opts.hint) && <small id={hintId} className={e ? "is-err" : undefined}>{e || opts.hint}</small>}
    </div>;
  };

  return <PeopleDialog kicker="Personel · KRI ALAMANG-644" title={editing ? "Ubah personel" : "Tambah personel"} wide
    sub={editing ? "NRP, Periode dan data lain dapat diubah. Hanya kolom yang berubah yang disimpan." : "Posisi di daftar ditentukan otomatis oleh pangkat, TMT pangkat dan TMT masuk."}
    onClose={onClose} busy={saving} dirty={dirty} status={loadErr || err}
    actions={<>
      <button type="button" className="dg-btn" onClick={onClose} disabled={saving}>Batal</button>
      <button type="button" className="dg-btn dg-btn-accent" onClick={save} disabled={saving || !orig}>{saving ? "Menyimpan…" : editing ? "Simpan perubahan" : "Tambah personel"}</button>
    </>}>
    {!orig ? <p className="dg-note" role="status">{loadErr ? "—" : "Memuat data personel…"}</p> : <>
      <div className="dg-ppl-grid">
        {input("full_name", "Nama lengkap", { required: true, autoComplete: "off", wide: true })}
        {input("rank_title", "Pangkat", { placeholder: "mis. Letda Laut (P)", list: fid("ranks"), hint: rankHint })}
        {input("nrp", "NRP", { placeholder: "mis. 123456", hint: fieldErr.nrp ? undefined : nrpDup ? "Perhatian: NRP ini juga tercatat untuk " + show(nrpDup.full_name) + "." : "Nomor Registrasi Pokok." })}
        {input("position", "Jabatan", { placeholder: "mis. Kadep Operasi" })}
        <div className="dg-ppl-field">
          <label htmlFor={fid("department_code")} className="dg-ppl-label">Departemen</label>
          <select id={fid("department_code")} value={form.department_code} onChange={e => set("department_code", e.target.value)} disabled={saving}>
            {DEPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        {input("roster_period", "Periode", { type: "month", required: true, placeholder: "YYYY-MM", hint: fieldErr.roster_period ? undefined : "Bulan daftar personel; disimpan sebagai tanggal 1 bulan itu." })}
        {input("tmt_last_promotion", "TMT pangkat", { placeholder: "DDMMYY", inputMode: "numeric", hint: tmtHint(form.tmt_last_promotion) })}
        {input("tmt_entry", "TMT masuk", { placeholder: "DDMMYY", inputMode: "numeric", hint: tmtHint(form.tmt_entry) })}
      </div>
      <datalist id={fid("ranks")}>{RANK_HINTS.map(r => <option key={r} value={r} />)}</datalist>
      <details className="dg-ppl-more" open={moreOpen} onToggle={e => setMoreOpen((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>Data pribadi &amp; pendidikan <span>opsional · hanya terlihat oleh Admin dan Komandan</span></summary>
        <div className="dg-ppl-grid">
          {input("birth_place", "Tempat lahir")}
          {input("birth_date", "Tanggal lahir", { type: "date" })}
          {input("education_general", "Pendidikan umum")}
          {input("education_military", "Pendidikan militer")}
          {input("education_professional", "Pendidikan kejuruan")}
          <div className="dg-ppl-field is-wide">
            <label htmlFor={fid("remarks")} className="dg-ppl-label">Keterangan</label>
            <textarea id={fid("remarks")} value={form.remarks} onChange={e => set("remarks", e.target.value)} maxLength={MAX.remarks} rows={3} disabled={saving}
              aria-invalid={fieldErr.remarks ? true : undefined} />
            {fieldErr.remarks && <small className="is-err">{fieldErr.remarks}</small>}
          </div>
        </div>
      </details>
    </>}
  </PeopleDialog>;
}

/* ---------------- Daftar personel (modul NAVYCREW) ---------------- */
/* loaded: rows were read from the personnel table (page.tsx keeps one shared `rows` list for every module). Until then the
   list shows "Memuat data personel…", and Tambah/Ubah stay unavailable so nothing (sequence_no included) is computed
   from another module's rows. Tambah also waits for a running reload, so the next number includes the latest row. */
export function PersonnelPanel({ supabase, unitId, rows, loaded, busy, canManage, search, setSearch, notice, sourceNote, onReload }: {
  supabase: any; unitId: string; rows: Row[]; loaded: boolean; busy: boolean; canManage: boolean; search: string; setSearch: (v: string) => void;
  notice: string; sourceNote: string; onReload: (message?: string) => void | Promise<void>;
}) {
  const [edit, setEdit] = useState<{ id: string | null } | null>(null);
  const ordered = useMemo(() => sortPersonnel(rows as Array<Row & { rank_title?: string | null }>).map((r, i) => ({ r, no: i + 1 })), [rows]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ordered;
    return ordered.filter(({ r }) => [r.full_name, r.rank_title, r.nrp, r.position, depLabel(r.department_code), periodLabel(r.roster_period)]
      .some(v => String(v ?? "").toLowerCase().includes(q)));
  }, [ordered, search]);
  const searchId = useId();

  return <section className="dg-glass dg-card dg-ppl" aria-labelledby={searchId + "-t"}>
    <div className="dg-card-head">
      <div><div className="dg-eyebrow">Urut otomatis · pangkat tertinggi di atas</div>
        <h2 id={searchId + "-t"} className="dg-h dg-card-title">Daftar Personel</h2>
        <div className="dg-sub">{sourceNote}</div></div>
      <div className="dg-head-actions">
        {canManage && <button type="button" className="dg-btn dg-btn-accent" onClick={() => setEdit({ id: null })} disabled={!loaded || busy}>+ Tambah personel</button>}
        <button type="button" className="dg-btn" onClick={() => void onReload()} disabled={busy}>{busy ? "Memuat…" : "↻ Muat ulang"}</button>
      </div>
    </div>
    <div className="dg-ppl-tools">
      <label className="dg-search dg-ppl-search" htmlFor={searchId}><span aria-hidden="true">⌕</span>
        <input id={searchId} type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Cari nama, pangkat, NRP, jabatan…" aria-label="Cari personel" /></label>
      <span className="dg-ppl-count" aria-live="polite">{loaded ? `${shown.length} / ${rows.length} personel` : "— personel"}</span>
    </div>
    <p className="dg-note">{canManage
      ? "Pangkat yang sama diurutkan menurut TMT pangkat terlama, lalu TMT masuk terlama, lalu nama. Kolom No. mengikuti urutan ini."
      : "Pangkat yang sama diurutkan menurut nama. Kolom No. mengikuti urutan ini."}</p>
    {notice && <p className="dg-note dg-notice" role="status">{notice}</p>}
    {!loaded || (busy && !rows.length) ? <div className="dg-empty" role="status">Memuat data personel…</div>
      : !rows.length ? <div className="dg-empty">Tidak ada data personel, atau akun ini tidak memiliki akses baca.</div>
        : !shown.length ? <div className="dg-empty">Tidak ada personel yang cocok dengan pencarian.<span>Ubah kata kunci atau kosongkan kotak pencarian.</span></div>
          : <div className="dg-ppl-list"><table className="dg-ppl-table">
            <thead><tr><th scope="col">No.</th><th scope="col">Nama</th><th scope="col">Pangkat</th><th scope="col">NRP</th><th scope="col">Jabatan</th>
              <th scope="col">Departemen</th><th scope="col">Periode</th>{canManage && <th scope="col"><span className="dg-sr">Aksi</span></th>}</tr></thead>
            <tbody>{shown.map(({ r, no }) => {
              const unknown = !!String(r.rank_title ?? "").trim() && !parseRank(r.rank_title);
              const tmt = canManage && r.tmt_last_promotion ? tmtLabel(r.tmt_last_promotion) || String(r.tmt_last_promotion) : "";
              return <tr key={r.id || no}>
                <td className="dg-ppl-no"><span className="dg-ppl-badge">{no}</span></td>
                <td className="dg-ppl-name"><b>{show(r.full_name)}</b></td>
                <td className="dg-ppl-meta" data-label="Pangkat">{show(r.rank_title)}{tmt && <small>TMT pangkat {tmt}</small>}{canManage && unknown && <small className="is-warn">Pangkat tidak dikenali</small>}</td>
                <td className="dg-ppl-meta is-num" data-label="NRP">{show(r.nrp)}</td>
                <td className="dg-ppl-meta" data-label="Jabatan">{show(r.position)}</td>
                <td className="dg-ppl-meta" data-label="Departemen">{depLabel(r.department_code) || "—"}</td>
                <td className="dg-ppl-meta dg-ppl-period" data-label="Periode">{periodLabel(r.roster_period)}</td>
                {canManage && <td className="dg-ppl-actions">{isDemoLockedPersonnel(r.id)
                  ? <span className="dg-ppl-lock" title={DEMO_LOCK_TEXT}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></svg>
                      <span><span className="dg-sr">{show(r.full_name)}: </span><span className="dg-ppl-lock-part">Data asli ·</span> <span className="dg-ppl-lock-part">terkunci di demo</span></span></span>
                  : <button type="button" className="dg-btn" onClick={() => setEdit({ id: r.id })} aria-label={"Ubah data " + show(r.full_name)}>Ubah</button>}</td>}
              </tr>;
            })}</tbody>
          </table></div>}
    {edit && canManage && loaded && !isDemoLockedPersonnel(edit.id) && <PersonnelEditor supabase={supabase} unitId={unitId} id={edit.id} rows={rows} onClose={() => setEdit(null)}
      onSaved={msg => { setEdit(null); void onReload(msg); }} />}
  </section>;
}
