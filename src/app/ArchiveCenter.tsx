"use client";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import Portal from "./Portal";
import DailyWatchArchive from "./DailyWatchArchive";
import { IS_WEB_DEMO } from "./demo/mode";
import { resolveDemoFileUrl } from "./demo/data";
import {
  ARCHIVE_CATEGORIES, ARCHIVE_CLASSIFICATIONS, archiveCategoryLabel, classificationLabel, dateId, depLabel,
  fileExt, fileSizeId, fileStem, friendlyError, safeFileName, todayWib,
} from "./displayId";
import "./styles/archive.css";

/* Pusat Arsip (modul NAVYDOCS) — arsip dokumen kapal ala Komandemen: surat masuk/keluar, nota dinas, laporan
   kerusakan, surat pengajuan dan file lain, ditambah tab Laporan Jaga Harian (DailyWatchArchive, perilaku tetap).
   - Daftar dibaca dari public.archive_documents; RLS database menentukan dokumen yang terlihat sesuai sifat
     (biasa / terbatas / rahasia). File tersimpan di bucket privat "arsip-kapal" dan dibuka lewat URL bertanda 60 detik.
   - Unggah: akun operasional (admin, commander, officer, operator). Peninjau hanya membaca.
   - Hapus: hanya akun DEPLOG (department_code 'LOG', bukan peninjau). Di demo web, KABUZEN dianggap DEPLOG untuk
     unggahan pengunjung; dokumen contoh (is_seed) tidak dapat dihapus.
   - Bila tabel/bucket belum ada (Preview sebelum migrasi), modul menampilkan pesan dan tidak mengarang data. */

type ArchiveTab = "dokumen" | "jaga";
let requestedTab: ArchiveTab | null = null;
/** Memilih tab awal Pusat Arsip sebelum modul NAVYDOCS dibuka (mis. dari ubin dasbor laporan jaga). */
export function requestArchiveTab(tab: ArchiveTab) { requestedTab = tab; }

type Doc = {
  id: string; unit_id: string; title: string; category: string; doc_number: string | null; doc_date: string | null;
  department_code: string | null; classification: string; description: string | null; storage_path: string;
  file_name: string; mime_type: string | null; size_bytes: number | null; uploaded_by: string; uploaded_by_name: string | null;
  created_at: string; is_seed?: boolean | null; expires_at?: string | null;
};
type Props = { supabase: any; unitId: string; userId: string; role: string; departmentCode: string | null; viewer: boolean };

const BUCKET = "arsip-kapal";
const OPERATOR_ROLES = ["admin", "commander", "officer", "operator"];
const DEPTS = ["OPS", "SIN", "EKA", "LOG"] as const;
const MAX_BYTES = IS_WEB_DEMO ? 4 * 1024 * 1024 : 50 * 1024 * 1024;
const MAX_LABEL = IS_WEB_DEMO ? "4 MB" : "50 MB";
const MAX_FILES = 20;
/* Demo: hanya lima jenis file (diperiksa lagi di server, termasuk magic bytes). */
const DEMO_MIME: Record<string, string> = {
  pdf: "application/pdf", doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
};
const DEMO_ACCEPT = Object.keys(DEMO_MIME).map(e => "." + e).join(",");
const RULE_TEXT = IS_WEB_DEMO
  ? "Demo: hanya PDF, Word (doc/docx), Excel (xls/xlsx), JPG dan PNG, maksimal 4 MB per file. Unggahan pengunjung terhapus otomatis setelah 24 jam."
  : "Semua jenis file, maksimal 50 MB per file.";
const INACTIVE_TEXT = "Arsip dokumen belum aktif di database ini.";
const STATIC_RE = /^static:\/demo-docs\/[A-Za-z0-9._-]+$/;
const SIFAT_HINT: Record<string, string> = {
  biasa: "Terlihat oleh semua akun aktif kapal.",
  terbatas: "Hanya Admin, Komandan dan Perwira.",
  rahasia: "Hanya Admin, Komandan dan pengunggah.",
};

const isMissing = (e: any) => {
  const c = String(e?.code ?? ""), m = String(e?.message ?? e?.error ?? "");
  return c === "42P01" || c === "PGRST205" || /could not find the table|relation "?[\w.]*archive_documents"? does not exist|bucket not found/i.test(m);
};
const errText = (e: any): string => {
  if (isMissing(e)) return INACTIVE_TEXT;
  const m = String(e?.message ?? ""), st = Number(e?.status ?? e?.statusCode ?? 0);
  if (st === 413 || /payload too large|entity too large|maximum allowed size|exceeded the maximum/i.test(m)) return `Ukuran file melebihi batas ${MAX_LABEL}.`;
  if (/mime type .* not supported|invalid mime|content type .* not allowed/i.test(m)) return "Jenis file tidak diizinkan.";
  if (/resource already exists|already exists/i.test(m)) return "File dengan jalur yang sama sudah ada. Coba lagi.";
  return friendlyError(e);
};
const uuid = (): string => {
  const c: Crypto | undefined = (globalThis as any).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b); else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};
const yearWib = (iso: string) => { const d = new Date(iso); return isNaN(d.getTime()) ? "" : new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric" }).format(d); };
const yearOf = (d: Doc) => (d.doc_date && /^\d{4}/.test(d.doc_date) ? d.doc_date.slice(0, 4) : yearWib(d.created_at));
const whenId = (v: unknown) => (v ? dateId(v, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) + " WIB" : "—");

type Kind = "pdf" | "word" | "excel" | "image" | "other";
const kindOf = (fileName: unknown, mime: unknown): Kind => {
  const e = fileExt(fileName), m = String(mime ?? "").toLowerCase();
  if (e === "pdf" || m === "application/pdf") return "pdf";
  if (["doc", "docx", "odt", "rtf"].includes(e) || m.includes("wordprocessing") || m === "application/msword") return "word";
  if (["xls", "xlsx", "ods", "csv"].includes(e) || m.includes("spreadsheet") || m === "application/vnd.ms-excel") return "excel";
  if (["jpg", "jpeg", "png", "gif", "webp"].includes(e) || /^image\/(jpeg|png|gif|webp)$/.test(m)) return "image";
  return "other";
};
/* "Lihat" hanya untuk PDF dan gambar raster; jenis lain cukup diunduh. */
const viewable = (k: Kind) => k === "pdf" || k === "image";

function FileIcon({ name, mime }: { name: string; mime?: string | null }) {
  const k = kindOf(name, mime), ext = fileExt(name).slice(0, 4).toUpperCase();
  const tag = k === "pdf" ? "PDF" : k === "word" ? (ext || "DOC") : k === "excel" ? (ext || "XLS") : k === "image" ? (ext || "IMG") : (ext || "FILE");
  return <span className={"dg-arc-icon is-" + k} aria-hidden="true">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M7 2.5h7l5 5V21.5H7z" /><path d="M14 2.5v5h5" /></svg>
    <em>{tag}</em>
  </span>;
}

/* Nomor surat (mis. "B/123/XI/2026") boleh patah setelah "/" atau "-", tidak di tengah angka. */
function breakAfterSlash(v: string): ReactNode {
  const parts = v.match(/[^/-]*[/-]|[^/-]+$/g) || [v];   // tanpa lookbehind (Safari lama)
  return parts.length < 2 ? v : parts.map((p, i) => <span key={i}>{p}{i < parts.length - 1 && <wbr />}</span>);
}

/* ---------------- Dialog: fokus terkunci, Escape/× menutup, ketukan latar hanya menutup bila belum ada isian ---------------- */
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';
function Dialog({ kicker, title, sub, onClose, busy, dirty, alert, describedBy, wide, children, actions, status }: {
  kicker: string; title: string; sub?: string; onClose: () => void; busy: boolean; dirty?: boolean; alert?: boolean;
  describedBy?: string; wide?: boolean; children: ReactNode; actions: ReactNode;
  /** pesan galat/status: ditampilkan di bilah aksi yang menempel di bawah, jadi selalu terlihat di samping tombol */
  status?: string;
}) {
  const cardRef = useRef<HTMLElement>(null), open = useRef(false), titleId = useId();
  // dibaca saat render pertama, sebelum autoFocus di dalam dialog memindahkan fokus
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
  return <Portal><div className="dg-modal dg-arc-modal" data-lenis-prevent role={alert ? "alertdialog" : "dialog"} aria-modal="true" aria-labelledby={titleId} aria-describedby={describedBy}
    onMouseDown={e => { if (e.target === e.currentTarget && !busy && !dirty) onClose(); }}>
    <section ref={cardRef} className={"dg-modal-card dg-editor dg-arc-dialog" + (wide ? " is-wide" : "")}>
      <header className="dg-arc-dhead">
        <div><small>{kicker}</small><h3 id={titleId}>{title}</h3>{sub && <p>{sub}</p>}</div>
        <button type="button" className="dg-arc-x" aria-label="Tutup" onClick={onClose} disabled={busy}>×</button>
      </header>
      {children}
      <div className="dg-arc-dactions">
        {status && <p className="dg-err dg-arc-err" role="alert">{status}</p>}
        {actions}
      </div>
    </section>
  </div></Portal>;
}

/* ---------------- Tambah dokumen ---------------- */
type Pending = { key: string; file: File; title: string; status: "siap" | "ditolak" | "mengunggah" | "tersimpan" | "gagal"; error?: string };
const preCheck = (f: File): string => {
  if (!f.size) return "File kosong tidak dapat diunggah.";
  if (f.size > MAX_BYTES) return `Ukuran ${fileSizeId(f.size)} melebihi batas ${MAX_LABEL}.`;
  if (IS_WEB_DEMO) {
    const ext = fileExt(f.name), want = DEMO_MIME[ext];
    if (!want) return "Jenis file tidak diizinkan di demo (hanya PDF, Word, Excel, JPG, PNG).";
    // jenis yang dilaporkan browser (bisa kosong) harus sejalan dengan ekstensi; server memeriksa magic bytes
    const t = (f.type || "").toLowerCase(), alias = want === "image/jpeg" ? ["image/pjpeg", "image/jpg"] : [];
    if (t && t !== want && !alias.includes(t) && t !== "application/octet-stream") return "Jenis file tidak sesuai dengan ekstensinya.";
  }
  return "";
};

function UploadDialog({ supabase, unitId, userId, onClose, onSaved }: {
  supabase: any; unitId: string; userId: string; onClose: () => void; onSaved: (count: number, firstTitle: string, done: boolean) => void;
}) {
  const [items, setItems] = useState<Pending[]>([]);
  const [category, setCategory] = useState(""), [docNumber, setDocNumber] = useState(""), [docDate, setDocDate] = useState(() => todayWib());
  const [dept, setDept] = useState(""), [sifat, setSifat] = useState<string>("biasa"), [desc, setDesc] = useState("");
  const [saving, setSaving] = useState(false), [err, setErr] = useState(""), [drag, setDrag] = useState(false), [catErr, setCatErr] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null), touched = useRef(false), catRef = useRef<HTMLSelectElement>(null);
  const catId = useId(), catErrId = useId(), numId = useId(), dateFieldId = useId(), depId = useId(), descId = useId(), ruleId = useId(), sifatHintId = useId();

  const addFiles = (list: FileList | File[] | null) => {
    const arr = list ? Array.from(list) : [];
    if (!arr.length) return;
    touched.current = true;
    const room = MAX_FILES - items.length;
    if (room <= 0) { setErr(`Maksimal ${MAX_FILES} file sekali unggah.`); return; }
    const add: Pending[] = arr.slice(0, room).map(f => { const bad = preCheck(f); return { key: uuid(), file: f, title: fileStem(f.name).slice(0, 200), status: bad ? "ditolak" : "siap", error: bad || undefined }; });
    const rejected = add.filter(i => i.status === "ditolak").length;
    setErr([arr.length > room ? `Maksimal ${MAX_FILES} file sekali unggah; ${arr.length - room} file tidak ditambahkan.` : "",
      rejected ? `${rejected} file ditolak; lihat keterangan pada file tersebut.` : ""].filter(Boolean).join(" "));
    setItems(cur => [...cur, ...add]);
  };
  const patch = (key: string, p: Partial<Pending>) => setItems(cur => cur.map(i => (i.key === key ? { ...i, ...p } : i)));
  const removeItem = (key: string) => setItems(cur => cur.filter(i => i.key !== key));

  const uploadOne = async (it: Pending): Promise<true | string> => {
    const ext = fileExt(it.file.name);
    const path = `${unitId}/${uuid()}/${safeFileName(it.file.name)}`;
    const contentType = IS_WEB_DEMO ? DEMO_MIME[ext] || it.file.type : it.file.type || "application/octet-stream";
    const bucket = supabase.storage.from(BUCKET);
    try {
      const up = await bucket.upload(path, it.file, { contentType, upsert: false, cacheControl: "3600" });
      if (up?.error) return errText(up.error);
      const row = {
        unit_id: unitId,
        title: (it.title.trim() || fileStem(it.file.name) || "Dokumen").slice(0, 200),
        category,
        doc_number: docNumber.trim().slice(0, 100) || null,
        doc_date: docDate || null,
        department_code: dept || null,
        classification: sifat,
        description: desc.trim().slice(0, 2000) || null,
        storage_path: path,
        file_name: (it.file.name || safeFileName(it.file.name)).slice(0, 255),
        mime_type: contentType || null,
        size_bytes: it.file.size,
        uploaded_by: userId,
      };
      const ins = await supabase.from("archive_documents").insert(row);
      if (ins?.error) {
        // baris gagal: hapus file yatim (diizinkan bagi pemilik selama belum ada baris arsip)
        try { await bucket.remove([path]); } catch { /* abaikan */ }
        return errText(ins.error);
      }
      return true;
    } catch (e) {
      return errText(e);
    }
  };

  const run = async () => {
    if (saving) return;
    if (!category) {
      // galat di bawah kolomnya sendiri + fokus ke kolom itu (tanpa ini pesan bisa berada di luar layar pada ponsel)
      setErr(""); setCatErr(true);
      const sel = catRef.current;
      if (sel) { sel.focus({ preventScroll: true }); (sel.closest("label") ?? sel).scrollIntoView({ block: "center" }); }
      return;
    }
    const todo = items.filter(i => i.status === "siap" || i.status === "gagal");
    if (!todo.length) { setErr(items.length ? "Tidak ada file yang dapat diunggah. Periksa pesan pada setiap file." : "Pilih minimal satu file."); return; }
    if (docDate && !/^\d{4}-\d{2}-\d{2}$/.test(docDate)) { setErr("Tanggal dokumen tidak valid."); return; }
    setSaving(true); setErr("");
    let ok = 0, fail = 0, firstTitle = "", stop = "";
    for (const it of todo) {
      if (stop) { patch(it.key, { status: "gagal", error: stop }); fail++; continue; }
      patch(it.key, { status: "mengunggah", error: undefined });
      const res = await uploadOne(it);
      if (res === true) { ok++; if (!firstTitle) firstTitle = it.title.trim() || fileStem(it.file.name); patch(it.key, { status: "tersimpan", error: undefined }); }
      else { fail++; patch(it.key, { status: "gagal", error: res }); if (res === INACTIVE_TEXT) stop = res; }
    }
    setSaving(false);
    const remaining = items.some(i => i.status === "ditolak");
    onSaved(ok, firstTitle, fail === 0 && !remaining);
    if (fail === 0 && !remaining) return; // induk menutup dialog dan menampilkan pemberitahuan
    setErr(stop || (fail === 0 ? `${ok} file tersimpan. File yang ditolak tidak diunggah; keluarkan dari daftar atau tutup dialog.`
      : ok ? `${ok} file tersimpan, ${fail} gagal. Periksa pesan pada file yang gagal lalu coba lagi.` : "File belum tersimpan. Periksa pesan pada setiap file lalu coba lagi."));
  };

  const ready = items.filter(i => i.status === "siap" || i.status === "gagal").length;
  const statusText = (i: Pending) => i.status === "siap" ? "Siap diunggah" : i.status === "mengunggah" ? "Mengunggah…" : i.status === "tersimpan" ? "Tersimpan" : i.error || "Gagal";
  const dirty = touched.current || items.length > 0;

  return <Dialog kicker="Pusat Arsip" title="Tambah dokumen" sub="Simpan surat, laporan, pengajuan atau file lain ke arsip kapal. File tersimpan langsung setelah diunggah." onClose={onClose} busy={saving} dirty={dirty} wide
    status={err} actions={<>
      <button type="button" className="dg-btn" onClick={onClose} disabled={saving}>{items.some(i => i.status === "tersimpan") ? "Tutup" : "Batal"}</button>
      <button type="button" className="dg-btn dg-btn-accent" onClick={run} disabled={saving || !ready}>{saving ? "Mengunggah…" : ready > 1 ? `Unggah ${ready} file` : "Unggah"}</button>
    </>}>
    <div className={"dg-arc-drop" + (drag ? " is-drag" : "")} onDragOver={e => { e.preventDefault(); if (!saving) setDrag(true); }} onDragLeave={() => setDrag(false)}
      onDrop={e => { e.preventDefault(); setDrag(false); if (!saving) addFiles(e.dataTransfer?.files ?? null); }}>
      <input ref={fileRef} type="file" multiple hidden accept={IS_WEB_DEMO ? DEMO_ACCEPT : undefined} onChange={e => { addFiles(e.target.files); e.target.value = ""; }} />
      <button type="button" className="dg-btn dg-arc-pick" autoFocus disabled={saving} aria-describedby={ruleId} onClick={() => fileRef.current?.click()}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M5 20h14" /></svg>
        {items.length ? "Tambah file lain…" : "Pilih file…"}
      </button>
      <span className="dg-arc-drop-hint">atau tarik file ke sini</span>
      <small id={ruleId}>{RULE_TEXT}</small>
    </div>

    {items.length > 0 && <ul className="dg-arc-uplist" aria-label="File yang akan diunggah">
      {items.map(i => <li key={i.key} className={"dg-arc-up is-" + i.status}>
        <FileIcon name={i.file.name} mime={i.file.type} />
        <div className="dg-arc-up-main">
          <input value={i.title} maxLength={200} aria-label={`Judul untuk ${i.file.name}`} placeholder="Judul dokumen" disabled={saving || i.status === "tersimpan" || i.status === "ditolak"}
            onChange={e => { touched.current = true; patch(i.key, { title: e.target.value }); }} />
          <small className="dg-arc-up-file">{i.file.name} · {fileSizeId(i.file.size)}</small>
          <small className={"dg-arc-up-status is-" + i.status}>{statusText(i)}</small>
        </div>
        {i.status !== "tersimpan" && <button type="button" className="dg-arc-x is-sm" aria-label={`Keluarkan ${i.file.name} dari daftar unggah`} disabled={saving} onClick={() => removeItem(i.key)}>×</button>}
      </li>)}
    </ul>}

    <div className="dg-arc-grid" onInput={() => { touched.current = true; }}>
      <label htmlFor={catId}>
        <span className="dg-arc-label">Kategori <em>wajib</em></span>
        <select id={catId} ref={catRef} value={category} required aria-required="true" disabled={saving}
          aria-invalid={catErr && !category ? true : undefined} aria-describedby={catErr && !category ? catErrId : undefined}
          onChange={e => { touched.current = true; setCategory(e.target.value); setCatErr(false); setErr(""); }}>
          <option value="">Pilih kategori…</option>
          {ARCHIVE_CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        {catErr && !category && <small id={catErrId} className="dg-arc-ferr" role="alert">Pilih kategori dokumen.</small>}
      </label>
      <label htmlFor={numId}>
        <span className="dg-arc-label">Nomor surat <em className="is-opt">opsional</em></span>
        <input id={numId} value={docNumber} maxLength={100} disabled={saving} placeholder="mis. B/123/XI/2026" onChange={e => setDocNumber(e.target.value)} />
      </label>
      <label htmlFor={dateFieldId}>
        <span className="dg-arc-label">Tanggal dokumen</span>
        <input id={dateFieldId} type="date" value={docDate} disabled={saving} onChange={e => setDocDate(e.target.value)} />
      </label>
      <label htmlFor={depId}>
        <span className="dg-arc-label">Departemen <em className="is-opt">opsional</em></span>
        <select id={depId} value={dept} disabled={saving} onChange={e => setDept(e.target.value)}>
          <option value="">Tidak ditentukan</option>
          {DEPTS.map(d => <option key={d} value={d}>{depLabel(d)}</option>)}
        </select>
      </label>
      <div className="dg-arc-field is-wide" role="group" aria-label="Sifat dokumen" aria-describedby={sifatHintId}>
        <span className="dg-arc-label">Sifat</span>
        <div className="dg-arc-seg">
          {ARCHIVE_CLASSIFICATIONS.map(c => <button type="button" key={c.id} aria-pressed={sifat === c.id} className={"is-" + c.id} disabled={saving}
            onClick={() => { touched.current = true; setSifat(c.id); }}>{c.label}</button>)}
        </div>
        <small id={sifatHintId}>{SIFAT_HINT[sifat]}</small>
      </div>
      <label htmlFor={descId} className="is-wide">
        <span className="dg-arc-label">Keterangan <em className="is-opt">opsional</em></span>
        <textarea id={descId} value={desc} maxLength={2000} disabled={saving} placeholder="Perihal, asal/tujuan surat, atau catatan singkat" onChange={e => setDesc(e.target.value)} />
      </label>
    </div>
  </Dialog>;
}

/* ---------------- Hapus dokumen ---------------- */
function DeleteDialog({ doc, busy, err, onCancel, onConfirm }: { doc: Doc; busy: boolean; err: string; onCancel: () => void; onConfirm: () => void }) {
  const descId = useId();
  return <Dialog alert kicker="Hapus dokumen" title={`Hapus “${doc.title}”?`} onClose={onCancel} busy={busy} describedBy={descId}
    status={err} actions={<>
      <button type="button" className="dg-btn" autoFocus onClick={onCancel} disabled={busy}>Batal</button>
      <button type="button" className="dg-btn dg-arc-danger" onClick={onConfirm} disabled={busy}>{busy ? "Menghapus…" : "Hapus permanen"}</button>
    </>}>
    <div id={descId} className="dg-arc-confirm">
      <p>File <b>{doc.file_name || "—"}</b> ({fileSizeId(doc.size_bytes)}) · {archiveCategoryLabel(doc.category)} akan dihapus dari Pusat Arsip.</p>
      <p className="dg-arc-note is-warn">File dihapus permanen; jejak audit tetap tersimpan.</p>
    </div>
  </Dialog>;
}

/* ---------------- Tab Dokumen ---------------- */
function DocumentsPanel({ supabase, unitId, userId, role, departmentCode, viewer }: Props) {
  const [docs, setDocs] = useState<Doc[]>([]), [state, setState] = useState<"loading" | "ready" | "inactive" | "error">("loading");
  const [loadErr, setLoadErr] = useState(""), [notice, setNotice] = useState(""), [busyId, setBusyId] = useState<string | null>(null);
  const [query, setQuery] = useState(""), [cat, setCat] = useState(""), [cls, setCls] = useState(""), [year, setYear] = useState("");
  const [uploading, setUploading] = useState(false), [toDelete, setToDelete] = useState<Doc | null>(null), [deleting, setDeleting] = useState(false), [delErr, setDelErr] = useState("");
  const seq = useRef(0), headRef = useRef<HTMLHeadingElement>(null);

  const canUpload = !viewer && OPERATOR_ROLES.includes(role);
  const isCustodian = !viewer && OPERATOR_ROLES.includes(role) && String(departmentCode ?? "").trim().toUpperCase() === "LOG";
  const canDelete = (d: Doc) => (IS_WEB_DEMO ? !viewer && !d.is_seed : isCustodian);

  const load = useCallback(async () => {
    if (!unitId) return;
    const my = ++seq.current;
    const { data, error } = await supabase.from("archive_documents").select("*").eq("unit_id", unitId).order("created_at", { ascending: false }).limit(1000);
    if (my !== seq.current) return;
    if (error) {
      if (isMissing(error)) { setState("inactive"); setDocs([]); }
      else { setState(s => (s === "ready" ? s : "error")); setLoadErr("Arsip dokumen belum dapat dimuat: " + friendlyError(error)); }
      return;
    }
    setLoadErr("");
    setDocs(Array.isArray(data) ? (data as Doc[]) : []);
    setState("ready");
  }, [supabase, unitId]);
  useEffect(() => {
    void load();
    const onVis = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { document.removeEventListener("visibilitychange", onVis); seq.current++; };
  }, [load]);

  const years = useMemo(() => [...new Set(docs.map(yearOf).filter(Boolean))].sort((a, b) => b.localeCompare(a)), [docs]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return docs
      .filter(d => (!cat || d.category === cat) && (!cls || d.classification === cls) && (!year || yearOf(d) === year))
      .filter(d => !q || [d.title, d.doc_number, d.file_name, d.description].some(v => String(v ?? "").toLowerCase().includes(q)))
      .sort((a, b) => {
        const da = a.doc_date || "", db = b.doc_date || "";
        if (da !== db) { if (!da) return 1; if (!db) return -1; return db.localeCompare(da); }
        return String(b.created_at || "").localeCompare(String(a.created_at || ""));
      });
  }, [docs, query, cat, cls, year]);
  const filtered = !!(query.trim() || cat || cls || year);

  const signedUrl = async (d: Doc, download: boolean): Promise<string> => {
    if (IS_WEB_DEMO && STATIC_RE.test(d.storage_path)) return new URL(d.storage_path.slice("static:".length), window.location.href).href;
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(d.storage_path, 60, download ? { download: d.file_name || true } : undefined);
    if (error || !data?.signedUrl) throw error || new Error("Tautan dokumen tidak tersedia.");
    /* Demo: storage-js menempelkan URL bertanda ke host palsu demo; petakan ke /api/demo/file/… (online),
       blob: (offline) atau /demo-docs/… (contoh). */
    const raw = IS_WEB_DEMO ? resolveDemoFileUrl(data.signedUrl) : data.signedUrl;
    return new URL(raw, window.location.href).href;
  };
  const view = async (d: Doc) => {
    if (busyId) return;
    // jendela dibuka langsung pada klik (tidak diblokir browser), lalu diarahkan ke URL bertanda
    const w = window.open("", "_blank");
    if (w) { try { w.opener = null; w.document.title = "Membuka dokumen…"; } catch { /* abaikan */ } }
    setBusyId(d.id); setNotice("");
    try {
      const url = await signedUrl(d, false);
      if (w && !w.closed) w.location.replace(url); else window.open(url, "_blank", "noopener");
    } catch (e) {
      try { w?.close(); } catch { /* abaikan */ }
      setNotice("Dokumen belum dapat dibuka: " + errText(e));
    } finally { setBusyId(null); }
  };
  const download = async (d: Doc) => {
    if (busyId) return;
    setBusyId(d.id); setNotice("");
    try {
      const url = await signedUrl(d, true);
      const a = document.createElement("a");
      a.href = url; a.rel = "noopener"; a.download = d.file_name || "";
      document.body.appendChild(a); a.click(); a.remove();
    } catch (e) {
      setNotice("Dokumen belum dapat diunduh: " + errText(e));
    } finally { setBusyId(null); }
  };
  const confirmDelete = async () => {
    const d = toDelete;
    if (!d || deleting) return;
    setDeleting(true); setDelErr("");
    try {
      // baris dulu (RLS + jejak audit), lalu objek penyimpanan
      const r = await supabase.from("archive_documents").delete().eq("id", d.id).select("id");
      if (r.error) { setDelErr(errText(r.error)); return; }
      if (Array.isArray(r.data) && r.data.length === 0) { setDelErr("Dokumen tidak dapat dihapus. Hapus dokumen hanya oleh akun DEPLOG, atau dokumen sudah tidak ada."); return; }
      let storageOk = true;
      if (!d.storage_path.startsWith("static:")) {
        /* Produksi: larik kosong = file tetap ada (kebijakan penyimpanan menolak). Demo: proxy sudah menghapus file
           bersama barisnya, jadi larik kosong di sini wajar. */
        try {
          const rm = await supabase.storage.from(BUCKET).remove([d.storage_path]);
          if (rm?.error || (!IS_WEB_DEMO && Array.isArray(rm?.data) && rm.data.length === 0)) storageOk = false;
        } catch { storageOk = false; }
      }
      setDocs(cur => cur.filter(x => x.id !== d.id));
      setToDelete(null);
      setNotice(storageOk ? `Dokumen “${d.title}” dihapus. Jejak audit tetap tersimpan.` : `Dokumen “${d.title}” dihapus dari arsip, tetapi file penyimpanan belum terhapus. Laporkan ke Admin.`);
      window.setTimeout(() => headRef.current?.focus({ preventScroll: true }), 30);
      void load();
    } catch (e) {
      setDelErr(errText(e));
    } finally { setDeleting(false); }
  };
  const onSaved = (count: number, firstTitle: string, done: boolean) => {
    if (count) { setNotice(count === 1 ? `Dokumen “${firstTitle}” tersimpan.` : `${count} dokumen tersimpan.`); void load(); }
    if (done) setUploading(false);
  };

  const inactive = state === "inactive";
  return <section className="dg-glass dg-card dg-arc-docs" aria-labelledby="dg-arc-docs-title">
    <div className="dg-card-head">
      <div>
        <div className="dg-eyebrow">Arsip dokumen kapal</div>
        <h2 id="dg-arc-docs-title" ref={headRef} tabIndex={-1} className="dg-h dg-card-title">Dokumen</h2>
        <div className="dg-sub">Surat masuk/keluar, nota dinas, laporan kerusakan, surat pengajuan dan file lain. Sifat dokumen menentukan siapa yang dapat melihatnya.</div>
      </div>
      {!inactive && <div className="dg-head-actions">
        {canUpload && <button type="button" className="dg-btn dg-btn-accent" onClick={() => { setNotice(""); setUploading(true); }}>+ Tambah dokumen</button>}
        <button type="button" className="dg-btn" onClick={() => void load()} disabled={state === "loading"}>Muat ulang</button>
      </div>}
    </div>

    {inactive ? <div className="dg-empty"><b>{INACTIVE_TEXT}</b><span>Daftar dan unggah dokumen tersedia setelah tabel dan penyimpanan arsip dipasang oleh Admin.</span></div> : <>
      <div className="dg-archive-tools dg-arc-tools">
        <label className="dg-search"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Cari judul, nomor, nama file, keterangan…" aria-label="Cari dokumen" /></label>
        <select aria-label="Kategori" value={cat} onChange={e => setCat(e.target.value)}>
          <option value="">Semua kategori</option>
          {ARCHIVE_CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <select aria-label="Sifat" value={cls} onChange={e => setCls(e.target.value)}>
          <option value="">Semua sifat</option>
          {ARCHIVE_CLASSIFICATIONS.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <select aria-label="Tahun" value={year} onChange={e => setYear(e.target.value)}>
          <option value="">Semua tahun</option>
          {years.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
        <span className="dg-arc-count" aria-live="polite">{state === "loading" ? "Memuat…" : filtered ? `${shown.length} dari ${docs.length} dokumen` : `${docs.length} dokumen`}</span>
      </div>

      {IS_WEB_DEMO
        ? <p className="dg-note dg-arc-info">{RULE_TEXT} Dokumen bertanda “Contoh” tidak dapat dihapus.</p>
        : !isCustodian && <p className="dg-note dg-arc-info">Hapus dokumen hanya oleh akun DEPLOG.</p>}
      {notice && <p className="dg-note dg-notice" role="status" aria-live="polite">{notice}</p>}
      {loadErr && <p className="dg-note dg-notice dg-arc-warn" role="alert">{loadErr}</p>}

      {state === "loading" && !docs.length ? <p className="dg-note">Memuat dokumen…</p>
        : !docs.length ? (state === "error" ? null : <div className="dg-empty"><b>Belum ada dokumen.</b><span>Tambahkan surat, laporan, atau file lain dengan tombol Tambah dokumen.</span></div>)
        : !shown.length ? <div className="dg-empty"><b>Tidak ada dokumen yang cocok dengan pencarian atau filter.</b><span>Ubah kata kunci atau pilih “Semua” pada filter.</span></div>
        : <div className="dg-arc-list">
          <table className="dg-arc-table">
            <caption className="dg-sr">Daftar dokumen arsip, terbaru di atas</caption>
            <thead><tr><th scope="col">Dokumen</th><th scope="col">Nomor</th><th scope="col">Tanggal</th><th scope="col">Departemen</th><th scope="col">Ukuran</th><th scope="col">Diunggah</th><th scope="col"><span className="dg-sr">Tindakan</span></th></tr></thead>
            <tbody>{shown.map(d => {
              const k = kindOf(d.file_name, d.mime_type), busy = busyId === d.id, label = d.title || d.file_name || "dokumen";
              return <tr key={d.id} className={"is-" + (d.classification || "biasa")}>
                <td className="dg-arc-doc" data-label="Dokumen">
                  <FileIcon name={d.file_name} mime={d.mime_type} />
                  <div className="dg-arc-docmain">
                    <b className="dg-arc-title">{d.title || "—"}</b>
                    <small className="dg-arc-fname">{d.file_name || "—"}</small>
                    <span className="dg-arc-chips">
                      <span className="dg-arc-chip">{archiveCategoryLabel(d.category)}</span>
                      <span className={"dg-arc-chip is-" + (d.classification || "biasa")}>{classificationLabel(d.classification)}</span>
                      {IS_WEB_DEMO && d.is_seed && <span className="dg-arc-chip is-seed">Contoh</span>}
                    </span>
                    {d.description && <p className="dg-arc-desc">{d.description}</p>}
                  </div>
                </td>
                <td data-label="Nomor" className="dg-arc-meta">{d.doc_number ? breakAfterSlash(d.doc_number) : "—"}</td>
                <td data-label="Tanggal" className="dg-arc-meta">{dateId(d.doc_date)}</td>
                <td data-label="Departemen" className="dg-arc-meta">{depLabel(d.department_code) || "—"}</td>
                <td data-label="Ukuran" className="dg-arc-meta is-num">{fileSizeId(d.size_bytes)}</td>
                <td data-label="Diunggah" className="dg-arc-meta dg-arc-by"><span>{d.uploaded_by_name || "—"}</span><small>{whenId(d.created_at)}</small>
                  {IS_WEB_DEMO && d.expires_at && <small>Terhapus otomatis {whenId(d.expires_at)}</small>}</td>
                <td className="dg-arc-actions">
                  {viewable(k) && <button type="button" className="dg-btn" disabled={busy} onClick={() => void view(d)} aria-label={`Lihat ${label}`}>Lihat</button>}
                  <button type="button" className="dg-btn" disabled={busy} onClick={() => void download(d)} aria-label={`Unduh ${label}`}>Unduh</button>
                  {canDelete(d) && <button type="button" className="dg-btn dg-arc-danger-ghost" disabled={busy} onClick={() => { setDelErr(""); setNotice(""); setToDelete(d); }} aria-label={`Hapus ${label}`}>Hapus</button>}
                </td>
              </tr>;
            })}</tbody>
          </table>
        </div>}
    </>}

    {uploading && canUpload && <UploadDialog supabase={supabase} unitId={unitId} userId={userId} onClose={() => setUploading(false)} onSaved={onSaved} />}
    {toDelete && <DeleteDialog doc={toDelete} busy={deleting} err={delErr} onCancel={() => { if (!deleting) setToDelete(null); }} onConfirm={() => void confirmDelete()} />}
  </section>;
}

/* ---------------- Pusat Arsip ---------------- */
const TABS: Array<[ArchiveTab, string, string]> = [
  ["dokumen", "Dokumen", "Surat, laporan & file kapal"],
  ["jaga", "Laporan Jaga Harian", "Rekap logbook & serah terima"],
];
export default function ArchiveCenter(p: Props) {
  const [tab, setTab] = useState<ArchiveTab>(() => requestedTab ?? "dokumen");
  useEffect(() => { requestedTab = null; }, []);
  const baseId = useId(), tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const i = TABS.findIndex(t => t[0] === tab);
    let n = -1;
    if (e.key === "ArrowRight") n = (i + 1) % TABS.length;
    else if (e.key === "ArrowLeft") n = (i - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") n = 0;
    else if (e.key === "End") n = TABS.length - 1;
    if (n < 0) return;
    e.preventDefault();
    setTab(TABS[n][0]);
    tabRefs.current[n]?.focus();
  };
  return <div className="dg-arc">
    <section className="dg-titlebar">
      <div><div className="dg-eyebrow">Komandemen · KRI ALAMANG-644</div><h1 className="dg-h">Pusat Arsip</h1>
        <p>Arsip surat menyurat, laporan, pengajuan dan dokumen kapal lainnya, beserta rekap laporan jaga harian.</p></div>
    </section>
    <div className="dg-glass dg-tabs dg-arc-tabs" role="tablist" aria-label="Bagian Pusat Arsip" onKeyDown={onKey}>
      {TABS.map(([id, label, desc], i) => <button type="button" role="tab" key={id} id={`${baseId}-tab-${id}`} aria-controls={tab === id ? `${baseId}-panel` : undefined}
        aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} ref={el => { tabRefs.current[i] = el; }} onClick={() => setTab(id)}>
        <b>{label}</b><small>{desc}</small>
      </button>)}
    </div>
    <div role="tabpanel" id={`${baseId}-panel`} aria-labelledby={`${baseId}-tab-${tab}`} className="dg-arc-panel">
      {tab === "dokumen"
        ? <DocumentsPanel {...p} />
        : <DailyWatchArchive supabase={p.supabase} unitId={p.unitId} userId={p.userId} role={p.role} viewer={p.viewer} title="Laporan Jaga Harian" />}
    </div>
  </div>;
}
