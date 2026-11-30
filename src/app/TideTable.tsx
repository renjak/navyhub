"use client";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { PeopleDialog } from "./PersonnelEditor";
import { SeedChip } from "./Readiness";
import { useFocusAfterReload } from "./focusReturn";
import { IS_WEB_DEMO } from "./demo/mode";
import { addDays, isMissingTable } from "./NightOrders";
import { dateId, friendlyError, nfId, todayWib } from "./displayId";
import "./styles/people.css";

/* Logbook · Jaga Laut · Pasang Surut & Arus (Versi 2.1.5). Tabel public.tide_entries.
   - Referensi yang disalin dari tabel resmi (mis. daftar pasang surut Pushidrosal); aplikasi TIDAK memiliki data pasang
     surut bawaan dan tidak menghitung/menebak nilai. Setiap baris wajib mencantumkan sumbernya (source_ref).
   - Tambah: Admin, Komandan, Perwira (isian manual atau tempel CSV dengan pratinjau sebelum disimpan).
   - Hapus: pencatat atau Admin/Komandan. Tidak ada ubah (hapus lalu catat ulang).
   - Dibaca saat bagian dibuka; bila tabel belum ada, tampil pesan dan tidak ada data karangan. */

type Kind = "pasang" | "surut" | "arus";
type Entry = {
  id: string; station: string; entry_date: string; entry_time: string | null; kind: Kind; height_m: number | null; current_speed_kn: number | null;
  current_dir_deg: number | null; source_ref: string; notes: string | null; created_by: string | null; created_by_name: string | null; created_at: string | null;
  is_seed?: boolean | null;
};
type Draft = { station: string; entry_date: string; entry_time: string; kind: Kind; height_m: string; current_speed_kn: string; current_dir_deg: string; source_ref: string; notes: string };
type Parsed = { line: number; raw: string; row?: Omit<Draft, "station" | "source_ref" | "notes">; error?: string; dup?: boolean };

const INACTIVE = "Pasang surut & arus belum aktif di database ini.";
/* is_seed hanya ada di database demo (data contoh tidak dapat dihapus); kueri produksi tidak berubah. */
const COLS = "id,station,entry_date,entry_time,kind,height_m,current_speed_kn,current_dir_deg,source_ref,notes,created_by,created_by_name,created_at" + (IS_WEB_DEMO ? ",is_seed" : "");
const KIND_LABEL: Record<Kind, string> = { pasang: "Pasang", surut: "Surut", arus: "Arus" };
const MAX_PASTE = 200;
const STATION_KEY = "alnav.tide.station";
const readStation = () => { try { return window.localStorage.getItem(STATION_KEY) || ""; } catch { return ""; } };
const keepStation = (v: string) => { try { window.localStorage.setItem(STATION_KEY, v); } catch { /* penyimpanan browser tidak tersedia */ } };

/* ---------- parser isian (murni) ---------- */
/** "1,8" / "1.8" → 1.8; "" → null; tidak valid → NaN. */
const num = (v: string): number | null => { const s = v.trim().replace(",", "."); if (!s) return null; return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN; };
/** "06:12", "06.12", "0612", "6:12" → "06:12"; "" → ""; tidak valid → null. */
export function parseTime(v: string): string | null {
  const s = v.trim();
  if (!s) return "";
  const m = s.match(/^(\d{1,2})[:.]?(\d{2})(?::\d{2})?$/);
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  return m[1].padStart(2, "0") + ":" + m[2];
}
/** "2026-11-30", "30/11/2026", "30-11-2026", "30.11.2026" → "2026-11-30"; tidak valid → null. */
export function parseDate(v: string): string | null {
  const s = v.trim();
  let y: number, mo: number, d: number, m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else if ((m = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
  else return null;
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d || y < 2000 || y > 2100) return null;
  return t.toISOString().slice(0, 10);
}
export function parseKind(v: string): Kind | null {
  const s = v.trim().toLowerCase();
  if (/^(pasang( naik)?|air tinggi|hw|high( water)?|tinggi)$/.test(s)) return "pasang";
  if (/^(surut|air rendah|lw|low( water)?|rendah)$/.test(s)) return "surut";
  if (/^(arus|current)$/.test(s)) return "arus";
  return null;
}
/** Validasi satu baris (dipakai isian manual dan CSV). "" = valid. */
function rowError(r: { entry_date: string; entry_time: string; kind: string; height_m: string; current_speed_kn: string; current_dir_deg: string }): string {
  if (!parseDate(r.entry_date)) return "Tanggal tidak valid (gunakan 2026-11-30 atau 30/11/2026).";
  if (parseTime(r.entry_time) === null) return "Jam tidak valid (gunakan 06:12).";
  if (!parseKind(r.kind)) return "Jenis harus pasang, surut atau arus.";
  const h = num(r.height_m), sp = num(r.current_speed_kn), dir = num(r.current_dir_deg);
  if (Number.isNaN(h) || (h !== null && (h < -30 || h > 30))) return "Tinggi air harus angka antara −30 dan 30 m.";
  if (Number.isNaN(sp) || (sp !== null && (sp < 0 || sp > 30))) return "Kecepatan arus harus angka 0–30 knot.";
  if (Number.isNaN(dir) || (dir !== null && (dir < 0 || dir > 360))) return "Arah arus harus angka 0–360°.";
  if (!parseTime(r.entry_time) && h === null && sp === null && dir === null) return "Isi minimal jam, tinggi air, atau kecepatan/arah arus.";
  return "";
}
/** Teks CSV (tanggal,jam,jenis,tinggi,kecepatan,arah) → baris terurai. Pemisah koma, titik koma atau tab. */
export function parseCsv(text: string): Parsed[] {
  const out: Parsed[] = [];
  const lines = text.replace(/\r/g, "").split("\n");
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const sep = line.includes("\t") ? "\t" : line.includes(";") ? ";" : ",";
    const c = line.split(sep).map(x => x.trim().replace(/^"(.*)"$/, "$1"));
    if (!out.length && !parseDate(c[0] || "") && /tanggal|date|tgl/i.test(c[0] || "")) return; // baris judul
    const r = { entry_date: c[0] || "", entry_time: c[1] || "", kind: c[2] || "", height_m: c[3] || "", current_speed_kn: c[4] || "", current_dir_deg: c[5] || "" };
    /* lebih dari 6 kolom = ambigu (mis. "1,8" dengan pemisah koma): ditolak, tidak ditebak */
    if (c.length > 6) { out.push({ line: i + 1, raw: line, error: "Lebih dari 6 kolom; bila pemisah kolom koma, gunakan titik untuk desimal (1.8) atau pakai titik koma." }); return; }
    const e = rowError(r);
    out.push(e ? { line: i + 1, raw: line, error: e } : {
      line: i + 1, raw: line,
      row: { entry_date: parseDate(r.entry_date)!, entry_time: parseTime(r.entry_time)!, kind: parseKind(r.kind)!, height_m: r.height_m, current_speed_kn: r.current_speed_kn, current_dir_deg: r.current_dir_deg },
    });
  });
  return out;
}
const toPayload = (unitId: string, userId: string, station: string, source: string, notes: string, r: Omit<Draft, "station" | "source_ref" | "notes">) => ({
  unit_id: unitId, station, entry_date: parseDate(r.entry_date), entry_time: parseTime(r.entry_time) || null, kind: parseKind(r.kind),
  height_m: num(r.height_m), current_speed_kn: num(r.current_speed_kn), current_dir_deg: num(r.current_dir_deg), source_ref: source, notes: notes || null, created_by: userId,
});
const sameKey = (a: { station: string; entry_date: string; entry_time: string | null; kind: string }, b: { station: string; entry_date: string; entry_time: string | null; kind: string }) =>
  a.station.trim().toLowerCase() === b.station.trim().toLowerCase() && a.entry_date === b.entry_date && (a.entry_time || "").slice(0, 5) === (b.entry_time || "").slice(0, 5) && a.kind === b.kind;

const hhmm = (t: string | null) => (t ? t.slice(0, 5).replace(":", ".") : "—");
const m2 = (v: number | null, unit: string) => (v === null || v === undefined ? "—" : nfId(v, 2) + " " + unit);
const longDate = (d: string) => dateId(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const blankDraft = (date: string): Draft => ({ station: readStation(), entry_date: date, entry_time: "", kind: "pasang", height_m: "", current_speed_kn: "", current_dir_deg: "", source_ref: "", notes: "" });

export default function TideTable({ supabase, unitId, userId, role, viewer }: { supabase: any; unitId: string; userId: string; role: string; viewer: boolean }) {
  const canWrite = !viewer && ["admin", "commander", "officer"].includes(role);
  const canManage = !viewer && (role === "admin" || role === "commander");
  const today = todayWib();
  const [open, setOpen] = useState(false), [date, setDate] = useState(today);
  const [rows, setRows] = useState<Entry[]>([]), [loading, setLoading] = useState(false), [loaded, setLoaded] = useState(false), [inactive, setInactive] = useState(false);
  const [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  const [manual, setManual] = useState<Draft | null>(null), [paste, setPaste] = useState<{ station: string; source: string; text: string; parsed: Parsed[] | null } | null>(null);
  const [del, setDel] = useState<Entry | null>(null), [dlgErr, setDlgErr] = useState("");
  const ids = useId();
  const noticeRef = useRef<HTMLParagraphElement | null>(null);
  /* fokus setelah hapus: tombol Hapus ikut hilang bersama barisnya (focusReturn.ts) → catatan status */
  const keepFocus = useFocusAfterReload(rows);
  const toNotice = () => noticeRef.current;

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.from("tide_entries").select(COLS).eq("unit_id", unitId).eq("entry_date", date)
      .order("entry_time", { ascending: true, nullsFirst: false }).order("created_at", { ascending: true }).limit(300);
    setLoading(false); setLoaded(true);
    if (error) { setRows([]); if (isMissingTable(error)) { setInactive(true); return; } setMsg("Data pasang surut gagal dimuat: " + friendlyError(error)); return; }
    setInactive(false); setRows((data || []) as Entry[]);
  }, [supabase, unitId, date]);
  useEffect(() => { if (open) void load(); }, [open, load]);

  const saveManual = async () => {
    if (!manual || busy) return;
    const station = manual.station.trim(), source = manual.source_ref.trim(), notes = manual.notes.trim();
    if (!station || station.length > 120) { setDlgErr("Nama stasiun wajib diisi (maksimal 120 karakter)."); return; }
    if (!source || source.length > 200) { setDlgErr("Sumber data wajib diisi (maksimal 200 karakter), mis. judul tabel pasang surut dan halamannya."); return; }
    if (notes.length > 300) { setDlgErr("Catatan maksimal 300 karakter."); return; }
    const e = rowError(manual);
    if (e) { setDlgErr(e); return; }
    setBusy(true); setDlgErr("");
    try {
      const { error } = await supabase.from("tide_entries").insert(toPayload(unitId, userId, station, source, notes, manual));
      if (error) { setDlgErr(isMissingTable(error) ? INACTIVE : "Data gagal disimpan: " + friendlyError(error)); return; }
      keepStation(station);
      const d = parseDate(manual.entry_date)!;
      setManual(null); setMsg(`Data ${KIND_LABEL[parseKind(manual.kind)!].toLowerCase()} ${longDate(d)} tersimpan.`);
      if (d !== date) setDate(d); else await load();
    } catch (err) { setDlgErr(friendlyError(err, "Data gagal disimpan.")); }
    finally { setBusy(false); }
  };

  const preview = async () => {
    if (!paste || busy) return;
    const station = paste.station.trim();
    if (!station) { setDlgErr("Isi nama stasiun terlebih dahulu."); return; }
    const parsed = parseCsv(paste.text);
    if (!parsed.length) { setDlgErr("Tidak ada baris data. Tempel baris dengan format tanggal,jam,jenis,tinggi,kecepatan,arah."); return; }
    if (parsed.length > MAX_PASTE) { setDlgErr(`Maksimal ${MAX_PASTE} baris sekali simpan; tempel sebagian dulu.`); return; }
    setBusy(true); setDlgErr("");
    try {
      /* tandai baris yang sudah tercatat (stasiun, tanggal, jam, jenis sama) dan baris kembar di tempelan */
      const dates = Array.from(new Set(parsed.filter(p => p.row).map(p => p.row!.entry_date)));
      let existing: Entry[] = [];
      if (dates.length) {
        const r = await supabase.from("tide_entries").select("station,entry_date,entry_time,kind").eq("unit_id", unitId).in("entry_date", dates).limit(2000);
        if (r.error) { setDlgErr(isMissingTable(r.error) ? INACTIVE : "Data yang sudah ada tidak dapat diperiksa: " + friendlyError(r.error)); return; }
        existing = (r.data || []) as Entry[];
      }
      const seen: Array<{ station: string; entry_date: string; entry_time: string | null; kind: string }> = [];
      for (const p of parsed) {
        if (!p.row) continue;
        const k = { station, entry_date: p.row.entry_date, entry_time: p.row.entry_time || null, kind: p.row.kind };
        p.dup = existing.some(x => sameKey(x, k)) || seen.some(x => sameKey(x, k));
        seen.push(k);
      }
      setPaste(v => v && { ...v, parsed });
    } catch (err) { setDlgErr(friendlyError(err, "Pratinjau gagal dibuat.")); }
    finally { setBusy(false); }
  };
  const savePaste = async () => {
    if (!paste?.parsed || busy) return;
    const station = paste.station.trim(), source = paste.source.trim();
    if (!station || station.length > 120) { setDlgErr("Nama stasiun wajib diisi (maksimal 120 karakter)."); return; }
    if (!source || source.length > 200) { setDlgErr("Sumber data wajib diisi (maksimal 200 karakter)."); return; }
    const good = paste.parsed.filter(p => p.row && !p.dup);
    if (!good.length) { setDlgErr("Tidak ada baris baru yang valid untuk disimpan."); return; }
    setBusy(true); setDlgErr("");
    try {
      const { error } = await supabase.from("tide_entries").insert(good.map(p => toPayload(unitId, userId, station, source, "", p.row!)));
      if (error) { setDlgErr(isMissingTable(error) ? INACTIVE : "Data gagal disimpan (tidak ada baris yang tersimpan): " + friendlyError(error)); return; }
      keepStation(station);
      const skipped = paste.parsed.length - good.length;
      const first = good[0].row!.entry_date;
      setPaste(null);
      setMsg(`${good.length} baris pasang surut/arus tersimpan.` + (skipped ? ` ${skipped} baris dilewati (tidak valid atau sudah tercatat).` : ""));
      if (!good.some(p => p.row!.entry_date === date)) setDate(first); else await load();
    } catch (err) { setDlgErr(friendlyError(err, "Data gagal disimpan.")); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!del || busy) return;
    setBusy(true); setDlgErr("");
    try {
      const { data, error } = await supabase.from("tide_entries").delete().eq("id", del.id).eq("unit_id", unitId).select("id");
      if (error) { setDlgErr("Data gagal dihapus: " + friendlyError(error)); return; }
      if (!data?.length) { setDlgErr("Data tidak dihapus: akun ini tidak berhak atau data sudah dihapus."); return; }
      keepFocus(toNotice); setDel(null); setMsg("Data pasang surut dihapus."); await load();
    } catch (err) { setDlgErr(friendlyError(err, "Data gagal dihapus.")); }
    finally { setBusy(false); }
  };

  const counts = useMemo(() => {
    if (!paste?.parsed) return null;
    const ok = paste.parsed.filter(p => p.row && !p.dup).length, dup = paste.parsed.filter(p => p.dup).length, bad = paste.parsed.filter(p => p.error).length;
    return { ok, dup, bad };
  }, [paste?.parsed]);
  const setM = (k: keyof Draft, v: string) => { setManual(d => d && { ...d, [k]: v }); setDlgErr(""); };

  return <details className="dg-glass dg-card dg-tide" onToggle={e => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
    <summary><div><div className="dg-eyebrow">Referensi navigasi</div><b className="dg-h">Pasang Surut &amp; Arus</b></div>
      <span className="dg-note">Disalin dari tabel resmi; tanpa data bawaan.</span></summary>
    {open && <div className="dg-tide-body">
      <div className="dg-tide-tools">
        <label className="dg-field-inline" htmlFor={ids + "-date"}>Tanggal
          <input id={ids + "-date"} type="date" value={date} onChange={e => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) { setDate(e.target.value); setMsg(""); } }} /></label>
        <div role="group" aria-label="Pilih tanggal" className="dg-seg dg-seg-sm dg-tide-quick">
          <button type="button" aria-pressed={date === today} onClick={() => setDate(today)}>Hari ini</button>
          <button type="button" aria-pressed={date === addDays(today, 1)} onClick={() => setDate(addDays(today, 1))}>Besok</button>
        </div>
        <div className="dg-head-actions dg-tide-actions">
          <button type="button" className="dg-btn" onClick={() => void load()} disabled={loading}>{loading ? "Memuat…" : "↻ Muat ulang"}</button>
          {canWrite && !inactive && <>
            <button type="button" className="dg-btn" onClick={() => { setDlgErr(""); setPaste({ station: readStation(), source: "", text: "", parsed: null }); }}>Tempel CSV</button>
            <button type="button" className="dg-btn dg-btn-accent" onClick={() => { setDlgErr(""); setManual(blankDraft(date)); }}>+ Tambah data</button>
          </>}
        </div>
      </div>
      {msg && <p ref={noticeRef} className="dg-note dg-notice" role="status">{msg}</p>}
      {inactive ? <div className="dg-empty" role="status">{INACTIVE}<span>Bagian ini aktif setelah migrasi database Versi 2.1.5 dipasang.</span></div>
        : loading && !loaded ? <div className="dg-empty" role="status">Memuat data pasang surut…</div>
          : !rows.length ? <div className="dg-empty">Belum ada data pasang surut atau arus untuk {longDate(date)}.<span>{canWrite ? "Tambahkan dari tabel pasang surut resmi; aplikasi tidak mengisi nilai sendiri." : "Data diisi Perwira dari tabel pasang surut resmi."}</span></div>
            : <div className="dg-tide-list"><table className="dg-tide-table">
              <caption className="dg-sr">Pasang surut dan arus {longDate(date)}</caption>
              <thead><tr><th scope="col">Jam</th><th scope="col">Jenis</th><th scope="col">Tinggi air</th><th scope="col">Arus</th><th scope="col">Stasiun</th><th scope="col">Sumber</th>
                <th scope="col">Dicatat</th>{canWrite && <th scope="col"><span className="dg-sr">Aksi</span></th>}</tr></thead>
              <tbody>{rows.map(r => {
                /* demo web: data contoh (is_seed) tidak dapat dihapus → tanpa tombol Hapus, ditandai "Contoh" */
                const seed = IS_WEB_DEMO && r.is_seed === true;
                const mayDelete = !seed && (canManage || (canWrite && r.created_by === userId));
                return <tr key={r.id} className={"is-" + r.kind}>
                  <td className="dg-tide-time" data-label="Jam"><b>{hhmm(r.entry_time)}</b></td>
                  <td data-label="Jenis"><span className={"dg-tide-kind is-" + r.kind}>{KIND_LABEL[r.kind] || r.kind}</span></td>
                  <td className="is-num" data-label="Tinggi air">{m2(r.height_m, "m")}</td>
                  <td className="is-num" data-label="Arus">{r.current_speed_kn === null && r.current_dir_deg === null ? "—" : `${m2(r.current_speed_kn, "kn")} · ${r.current_dir_deg === null ? "—" : nfId(r.current_dir_deg, 0) + "°"}`}</td>
                  <td data-label="Stasiun">{r.station}</td>
                  <td data-label="Sumber"><span className="dg-tide-src">{r.source_ref}</span>{seed && <SeedChip />}{r.notes && <small>{r.notes}</small>}</td>
                  <td data-label="Dicatat">{r.created_by_name?.trim() || "—"}</td>
                  {canWrite && <td className="dg-tide-row-actions">{mayDelete && <button type="button" className="dg-btn dg-ppl-danger-ghost" disabled={busy}
                    onClick={() => { setDlgErr(""); setDel(r); }} aria-label={`Hapus data ${KIND_LABEL[r.kind] || r.kind} jam ${hhmm(r.entry_time)}`}>Hapus</button>}</td>}
                </tr>;
              })}</tbody>
            </table></div>}
    </div>}

    {manual && <PeopleDialog kicker="Pasang Surut & Arus" title="Tambah data" sub="Salin dari tabel pasang surut resmi. Kosongkan nilai yang tidak tercantum."
      onClose={() => setManual(null)} busy={busy} dirty status={dlgErr}
      actions={<><button type="button" className="dg-btn" onClick={() => setManual(null)} disabled={busy}>Batal</button>
        <button type="button" className="dg-btn dg-btn-accent" onClick={() => void saveManual()} disabled={busy}>{busy ? "Menyimpan…" : "Simpan"}</button></>}>
      <div className="dg-ppl-grid">
        <div className="dg-ppl-field is-wide"><label className="dg-ppl-label" htmlFor={ids + "-st"}>Stasiun<em>wajib</em></label>
          <input id={ids + "-st"} autoFocus value={manual.station} maxLength={120} onChange={e => setM("station", e.target.value)} placeholder="mis. Tanjung Priok" disabled={busy} /></div>
        <div className="dg-ppl-field"><label className="dg-ppl-label" htmlFor={ids + "-d"}>Tanggal<em>wajib</em></label>
          <input id={ids + "-d"} type="date" value={manual.entry_date} onChange={e => setM("entry_date", e.target.value)} disabled={busy} /></div>
        <div className="dg-ppl-field"><label className="dg-ppl-label" htmlFor={ids + "-t"}>Jam (WIB)<em className="is-opt">opsional</em></label>
          <input id={ids + "-t"} type="time" value={manual.entry_time} onChange={e => setM("entry_time", e.target.value)} disabled={busy} /></div>
        <div className="dg-ppl-field is-wide"><span className="dg-ppl-label" id={ids + "-k"}>Jenis</span>
          <div role="group" aria-labelledby={ids + "-k"} className="dg-ppl-seg">{(["pasang", "surut", "arus"] as Kind[]).map(k =>
            <button type="button" key={k} aria-pressed={manual.kind === k} onClick={() => setM("kind", k)} disabled={busy}>{KIND_LABEL[k]}</button>)}</div></div>
        <div className="dg-ppl-field"><label className="dg-ppl-label" htmlFor={ids + "-h"}>Tinggi air (m)</label>
          <input id={ids + "-h"} inputMode="decimal" value={manual.height_m} onChange={e => setM("height_m", e.target.value)} placeholder="mis. 1,8" disabled={busy} /></div>
        <div className="dg-ppl-field"><label className="dg-ppl-label" htmlFor={ids + "-s"}>Kecepatan arus (knot)</label>
          <input id={ids + "-s"} inputMode="decimal" value={manual.current_speed_kn} onChange={e => setM("current_speed_kn", e.target.value)} placeholder="mis. 1,2" disabled={busy} /></div>
        <div className="dg-ppl-field"><label className="dg-ppl-label" htmlFor={ids + "-dir"}>Arah arus (°)</label>
          <input id={ids + "-dir"} inputMode="numeric" value={manual.current_dir_deg} onChange={e => setM("current_dir_deg", e.target.value)} placeholder="0–360" disabled={busy} /></div>
        <div className="dg-ppl-field is-wide"><label className="dg-ppl-label" htmlFor={ids + "-src"}>Sumber<em>wajib</em></label>
          <input id={ids + "-src"} value={manual.source_ref} maxLength={200} onChange={e => setM("source_ref", e.target.value)} placeholder="mis. Daftar Pasang Surut Pushidrosal 2026, hlm. 45" disabled={busy} /></div>
        <div className="dg-ppl-field is-wide"><label className="dg-ppl-label" htmlFor={ids + "-n"}>Catatan<em className="is-opt">opsional</em></label>
          <input id={ids + "-n"} value={manual.notes} maxLength={300} onChange={e => setM("notes", e.target.value)} disabled={busy} /></div>
      </div>
    </PeopleDialog>}

    {paste && <PeopleDialog kicker="Pasang Surut & Arus" title="Tempel CSV" wide onClose={() => setPaste(null)} busy={busy} dirty={!!paste.text.trim()} status={dlgErr}
      sub="Satu baris per data: tanggal,jam,jenis,tinggi,kecepatan,arah. Kolom kosong boleh. Periksa pratinjau sebelum menyimpan."
      actions={<><button type="button" className="dg-btn" onClick={() => setPaste(null)} disabled={busy}>Batal</button>
        {!paste.parsed ? <button type="button" className="dg-btn dg-btn-accent" onClick={() => void preview()} disabled={busy || !paste.text.trim()}>{busy ? "Memeriksa…" : "Pratinjau"}</button>
          : <><button type="button" className="dg-btn" onClick={() => setPaste(v => v && { ...v, parsed: null })} disabled={busy}>Ubah teks</button>
            <button type="button" className="dg-btn dg-btn-accent" onClick={() => void savePaste()} disabled={busy || !counts?.ok}>{busy ? "Menyimpan…" : `Simpan ${counts?.ok ?? 0} baris`}</button></>}</>}>
      <div className="dg-ppl-grid">
        <div className="dg-ppl-field"><label className="dg-ppl-label" htmlFor={ids + "-pst"}>Stasiun<em>wajib</em></label>
          <input id={ids + "-pst"} autoFocus value={paste.station} maxLength={120} onChange={e => { const v = e.target.value; setPaste(p => p && { ...p, station: v, parsed: null }); setDlgErr(""); }} placeholder="mis. Tanjung Priok" disabled={busy} /></div>
        <div className="dg-ppl-field"><label className="dg-ppl-label" htmlFor={ids + "-psrc"}>Sumber<em>wajib</em></label>
          <input id={ids + "-psrc"} value={paste.source} maxLength={200} onChange={e => { const v = e.target.value; setPaste(p => p && { ...p, source: v }); setDlgErr(""); }} placeholder="mis. Daftar Pasang Surut Pushidrosal 2026" disabled={busy} /></div>
        {!paste.parsed && <div className="dg-ppl-field is-wide"><label className="dg-ppl-label" htmlFor={ids + "-csv"}>Data CSV</label>
          <textarea id={ids + "-csv"} rows={8} value={paste.text} onChange={e => { const v = e.target.value; setPaste(p => p && { ...p, text: v }); setDlgErr(""); }} disabled={busy} spellCheck={false}
            className="dg-tide-csv" placeholder={"2026-11-30,06:12,pasang,1.8,,\n2026-11-30,12:40,surut,0.3,,\n2026-11-30,09:00,arus,,1.2,45"} />
          <small>Pemisah koma, titik koma atau tab. Bila pemisah kolom koma, gunakan titik untuk desimal. Maksimal {MAX_PASTE} baris.</small></div>}
      </div>
      {paste.parsed && counts && <div className="dg-tide-preview">
        <p className="dg-note" role="status"><b>{counts.ok}</b> baris siap disimpan · <b>{counts.dup}</b> sudah tercatat (dilewati) · <b>{counts.bad}</b> tidak valid (dilewati)</p>
        <ol className="dg-tide-plist">{paste.parsed.map(p => <li key={p.line} className={p.error ? "is-bad" : p.dup ? "is-dup" : "is-ok"}>
          <span className="dg-tide-pline">Baris {p.line}</span>
          {p.row ? <span>{dateId(p.row.entry_date)} · {p.row.entry_time ? p.row.entry_time.replace(":", ".") : "—"} · {KIND_LABEL[p.row.kind as Kind]} · tinggi {p.row.height_m.trim() || "—"} m · arus {p.row.current_speed_kn.trim() || "—"} kn / {p.row.current_dir_deg.trim() || "—"}°</span>
            : <code>{p.raw}</code>}
          <small>{p.error || (p.dup ? "Sudah tercatat — dilewati." : "Siap disimpan.")}</small>
        </li>)}</ol>
      </div>}
    </PeopleDialog>}

    {del && <PeopleDialog alert kicker="Pasang Surut & Arus" title="Hapus data?" onClose={() => setDel(null)} busy={busy} status={dlgErr} returnFocus={toNotice}
      actions={<><button type="button" className="dg-btn" onClick={() => setDel(null)} disabled={busy}>Batal</button>
        <button type="button" className="dg-btn dg-ppl-danger" onClick={() => void remove()} disabled={busy}>{busy ? "Menghapus…" : "Hapus"}</button></>}>
      <div className="dg-ppl-confirm"><p><b>{KIND_LABEL[del.kind] || del.kind}</b> {longDate(del.entry_date)} jam <b>{hhmm(del.entry_time)}</b> di {del.station} akan dihapus. Data tidak dapat diubah; catat ulang bila perlu koreksi.</p></div>
    </PeopleDialog>}
  </details>;
}
