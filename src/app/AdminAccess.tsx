"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Portal from "./Portal";
import "./styles/stock.css";
import { depLabel, friendlyError } from "./displayId";
import { ACCESS_CHIPS, STOCK_GROUPS } from "./stockGroups";
import { IDENTITY_MISSING_TEXT, NAME_MAX, RANK_MAX, identityProblem, saveAccountIdentity, tidyText } from "./AccountIdentity";

/* Administrasi · akun dan akses (hanya Admin).
   Per akun: peran, departemen, Kepala Departemen, akses kelompok stok, aktif/nonaktif.
   Akses stok tersimpan per kelas di database (profiles.stock_classes: I, III, IV, V, VIII, IX) karena RLS
   (private.can_access_stock_class) bekerja per kelas; layar ini menampilkannya sebagai kelompok (ACCESS_CHIPS).
   Penegakan tetap di database; layar ini hanya mengubah profil lewat RPC admin_update_account.
   2.1.8 (pemilik): nama akun dan pangkat diubah lewat RPC admin_update_account_identity (AccountIdentity.tsx), juga
   untuk akun Admin sendiri; akun Admin hanya dapat diubah nama/pangkatnya (peran dan akses tidak, admin_update_account
   menolaknya), jadi editornya hanya menampilkan dua isian itu.
   Akun baru diundang lewat email (edge function admin-invite-user). */

type Account = { id: string; full_name: string; rank_title: string | null; role: string; is_active: boolean; department_code: string | null; is_department_head: boolean; stock_classes: string[] | null };
type Draft = { full_name: string; rank_title: string; role: string; department_code: string; is_department_head: boolean; stock_classes: string[]; is_active: boolean };
type NewDraft = { full_name: string; email: string; rank_title: string; role: string; department_code: string; stock_classes: string[] };

const ALL = ["I", "III", "IV", "V", "VIII", "IX"]; // kode kelas tersimpan (CHECK profiles.stock_classes)
const DEFAULT_CLASSES = ALL.filter(c => c !== "V");
const DEPTS: Array<[string, string]> = [["", "Tanpa"], ["OPS", "DEPOPS"], ["SIN", "DEPSIN"], ["EKA", "DEPEKA"], ["LOG", "DEPLOG"]];
const ROLE_LABEL: Record<string, string> = { admin: "Admin", commander: "Komandan", officer: "Perwira", operator: "Operator", viewer: "Peninjau" };
// keterangan isi kelompok akses, mis. "Air Tawar · Bahan Basah · Bahan Kering"
const CHIP_GROUPS: Record<string, string> = Object.fromEntries(ACCESS_CHIPS.map(c => [c.id, STOCK_GROUPS.filter(g => c.classes.includes(g.supplyClass)).map(g => g.label).join(" · ")]));
const chipOn = (classes: string[], value: string[]) => classes.some(c => value.includes(c));
const seeAll = (role: string) => role === "admin" || role === "commander";
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?";
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every(x => b.includes(x));

function Seg({ label, value, options, onChange, disabled }: { label: string; value: string; options: Array<[string, string]>; onChange: (v: string) => void; disabled?: boolean }) {
  return <div className="adm-field"><span className="adm-label">{label}</span>
    <div role="group" aria-label={label} className="adm-seg">{options.map(([v, l]) => <button type="button" key={v || "none"} aria-pressed={value === v} disabled={disabled} onClick={() => onChange(v)}>{l}</button>)}</div></div>;
}

function ClassPicker({ value, onChange, note }: { value: string[]; onChange: (v: string[]) => void; note?: string }) {
  // satu kelompok bisa mencakup lebih dari satu kelas (Suku Cadang = IX + IV lama); nilai tersimpan tetap kode kelas
  const toggle = (classes: string[]) => onChange(chipOn(classes, value) ? value.filter(x => !classes.includes(x)) : ALL.filter(x => classes.includes(x) || value.includes(x)));
  return <div className="adm-field"><span className="adm-label">Akses stok <button type="button" className="adm-mini" onClick={() => onChange([...ALL])}>Semua</button><button type="button" className="adm-mini" onClick={() => onChange([])}>Kosongkan</button></span>
    <div className="adm-classes adm-groups">{ACCESS_CHIPS.map(c => <button type="button" key={c.id} aria-pressed={chipOn(c.classes, value)} onClick={() => toggle(c.classes)} className={c.classes.includes("V") ? "is-v" : ""}>
      <i aria-hidden="true" />
      <span className="adm-group-text"><b>{c.label}</b>{(CHIP_GROUPS[c.id] && CHIP_GROUPS[c.id] !== c.label) ? <small>{CHIP_GROUPS[c.id]}</small> : c.classes.includes("V") ? <small>akses terbatas</small> : null}</span>
    </button>)}</div>
    {note && <small className="adm-hint">{note}</small>}</div>;
}

function Switch({ label, checked, onChange, disabled, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; hint?: string }) {
  return <button type="button" role="switch" aria-checked={checked} className="adm-switch" disabled={disabled} onClick={() => onChange(!checked)}>
    <span><b>{label}</b>{hint && <small>{hint}</small>}</span><i aria-hidden="true" /></button>;
}

/* Edge Function admin-invite-user / admin-manage-user: teks galatnya (sebagian berbahasa Inggris) ada di badan respons
   non-2xx (error.context), bukan di data. Teks yang dikenal diterjemahkan; selebihnya lewat friendlyError. */
const FN_ERR: Array<[RegExp, string]> = [
  [/already (been )?registered|already exists|email_exists/i, "Email ini sudah terdaftar."],
  [/only an active (unit )?admin/i, "Hanya Admin aktif satuan ini yang dapat melakukan tindakan ini."],
  [/authentication required|invalid session/i, "Sesi berakhir. Silakan masuk kembali."],
  [/cannot remove your own admin/i, "Akun Admin Anda sendiri tidak dapat dihapus."],
  [/account not found in this unit/i, "Akun tidak ditemukan di satuan ini."],
  [/admin account cannot be removed/i, "Akun Admin tidak dapat dihapus di sini."],
  [/server auth is not configured/i, "Layanan akun di server belum dikonfigurasi."],
  [/could not restore sign-in/i, "Akses masuk belum dapat dipulihkan."],
  [/could not reactivate/i, "Profil belum dapat diaktifkan kembali."],
  [/could not check account history/i, "Riwayat akun belum dapat diperiksa."],
  [/could not block sign-in/i, "Akses masuk belum dapat diblokir."],
  [/could not delete the account/i, "Akun belum dapat dihapus."],
  [/rate limit|too many/i, "Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi."],
  [/invalid request|method not allowed/i, "Permintaan tidak valid."],
];
async function fnError(data: any, error: any): Promise<string> {
  let text = typeof data?.error === "string" ? data.error : "";
  const ctx = error?.context;
  if (!text && ctx && typeof ctx.clone === "function") {
    try { const b = await ctx.clone().json(); text = typeof b?.error === "string" ? b.error : typeof b?.message === "string" ? b.message : ""; } catch { /* badan bukan JSON */ }
  }
  if (text) { for (const [re, t] of FN_ERR) if (re.test(text)) return t; return friendlyError(text); }
  return error ? friendlyError(error) : "Terjadi kesalahan yang tidak dikenal.";
}

/* refreshKey: naik ketika nama/pangkat akun yang sedang dipakai diubah dari kartu akun di menu samping (daftar dimuat ulang).
   onIdentityChange: dipanggil setelah nama/pangkat satu akun tersimpan (page.tsx memuat ulang profil bila itu akun sendiri). */
export default function AdminAccess({ sb, meId, unitId, refreshKey = 0, onIdentityChange }: {
  sb: any; meId: string; unitId: string; refreshKey?: number; onIdentityChange?: (profileId: string, fullName: string, rankTitle: string | null) => void | Promise<void>;
}) {
  const [rows, setRows] = useState<Account[]>([]), [busy, setBusy] = useState(true), [err, setErr] = useState(""), [msg, setMsg] = useState("");
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Account | null>(null), [draft, setDraft] = useState<Draft | null>(null), [saving, setSaving] = useState(false), [formErr, setFormErr] = useState("");
  const [invite, setInvite] = useState<NewDraft | null>(null);
  useEffect(() => { setFormErr(""); }, [invite?.full_name, invite?.email, draft?.full_name, draft?.rank_title]);
  // Escape menutup dialog yang terbuka (kecuali saat menyimpan)
  useEffect(() => {
    if (!edit && !invite) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !saving) { e.preventDefault(); setEdit(null); setDraft(null); setInvite(null); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [edit, invite, saving]);

  const load = useCallback(async () => {
    setBusy(true); setErr("");
    const { data, error } = await sb.from("profiles").select("id,full_name,rank_title,role,is_active,department_code,is_department_head,stock_classes").eq("unit_id", unitId).order("full_name");
    if (error) setErr("Daftar akun tidak dapat dimuat: " + friendlyError(error)); else setRows((data || []) as Account[]);
    setBusy(false);
  }, [sb, unitId]);
  useEffect(() => { void load(); }, [load, refreshKey]);

  const shown = useMemo(() => { const k = q.trim().toLowerCase(); return k ? rows.filter(r => (r.full_name + " " + (r.rank_title || "") + " " + r.role + " " + (ROLE_LABEL[r.role] || "") + " " + depLabel(r.department_code)).toLowerCase().includes(k)) : rows; }, [rows, q]);

  /* Akun Admin (termasuk akun sendiri): hanya nama dan pangkat; peran/akses/hapus tidak tersedia. */
  const identityOnly = (a: Account) => a.id === meId || a.role === "admin";
  const openEdit = (a: Account) => { setEdit(a); setFormErr(""); setDraft({ full_name: a.full_name || "", rank_title: a.rank_title || "", role: a.role, department_code: a.department_code || "", is_department_head: a.is_department_head, stock_classes: a.stock_classes || DEFAULT_CLASSES, is_active: a.is_active }); };
  const closeEdit = () => { setEdit(null); setDraft(null); };
  const saveEdit = async () => {
    if (!edit || !draft) return;
    const only = identityOnly(edit);
    const name = tidyText(draft.full_name), rank = tidyText(draft.rank_title);
    const idChanged = name !== tidyText(edit.full_name) || rank !== tidyText(edit.rank_title);
    /* Aturan nama/pangkat hanya bila nama/pangkat diubah — akun lama dengan nama kosong tetap dapat diatur aksesnya. */
    const bad = idChanged ? identityProblem(name, rank) : "";
    if (bad) { setFormErr(bad); return; }
    if (!only && draft.is_department_head && !draft.department_code) { setFormErr("Kepala Departemen harus memiliki departemen."); return; }
    // akun lama tanpa stock_classes: simpan seperti sebelumnya agar nilai bawaan tertulis
    const accessChanged = !only && (draft.role !== edit.role || draft.department_code !== (edit.department_code || "") || draft.is_department_head !== edit.is_department_head
      || draft.is_active !== edit.is_active || !edit.stock_classes || !sameSet(draft.stock_classes, edit.stock_classes));
    if (!idChanged && !accessChanged) { closeEdit(); setMsg("Tidak ada perubahan: " + (edit.full_name || "akun")); return; }
    setSaving(true); setFormErr("");
    if (idChanged) {
      // nama/pangkat lebih dulu: RPC terpisah yang juga berlaku untuk akun Admin, dengan log audit sendiri
      const r = await saveAccountIdentity(sb, edit.id, name, rank);
      if (!r.ok) { setSaving(false); setFormErr(r.missing ? IDENTITY_MISSING_TEXT : "Tidak tersimpan: " + r.message); return; }
      setEdit(e => e && ({ ...e, full_name: r.fullName, rank_title: r.rankTitle })); // coba ulang tidak mengirim nama lagi
      try { await onIdentityChange?.(edit.id, r.fullName, r.rankTitle); } catch { /* tampilan profil diperbarui saat dimuat ulang */ }
    }
    if (accessChanged) {
      // satu panggilan database: memeriksa pemanggil adalah Admin satuan, memvalidasi dan menulis log audit
      const { error } = await sb.rpc("admin_update_account", { p_profile_id: edit.id, p_role: draft.role, p_department_code: draft.department_code || null, p_is_department_head: draft.is_department_head, p_stock_classes: draft.stock_classes, p_is_active: draft.is_active });
      if (error) { setSaving(false); setFormErr((idChanged ? "Nama dan pangkat tersimpan, tetapi peran dan akses tidak tersimpan: " : "Tidak tersimpan: ") + friendlyError(error)); if (idChanged) await load(); return; }
      if (!edit.is_active && draft.is_active) {
        // akun yang dihapus juga diblokir akses masuknya; buka blokir itu juga
        const r = await sb.functions.invoke("admin-manage-user", { body: { action: "restore", profile_id: edit.id } });
        if (r.error || !r.data?.success) { setSaving(false); setFormErr("Tersimpan, tetapi akses masuk belum dapat dipulihkan: " + await fnError(r.data, r.error)); await load(); return; }
      }
    }
    setSaving(false); closeEdit(); setMsg("Tersimpan: " + name); await load();
  };

  const removeAccount = async () => {
    if (!edit) return;
    if (!window.confirm("Hapus akun " + edit.full_name + "?\n\nJika orang ini sudah memiliki catatan (logbook, stok, ceklis…), riwayatnya tetap disimpan dan hanya akses masuknya yang dihapus.")) return;
    setSaving(true); setFormErr("");
    const { data, error } = await sb.functions.invoke("admin-manage-user", { body: { action: "delete", profile_id: edit.id } });
    setSaving(false);
    if (error || !data?.success) { setFormErr("Tidak terhapus: " + await fnError(data, error)); return; }
    setEdit(null); setDraft(null);
    setMsg(data.result === "deleted" ? "Akun dihapus: " + edit.full_name : "Akses masuk " + edit.full_name + " dihapus. Catatannya tetap disimpan; akun menjadi nonaktif dan dapat dipulihkan.");
    await load();
  };

  const sendInvite = async () => {
    if (!invite) return;
    if (invite.full_name.trim().length < 3) { setFormErr("Masukkan nama lengkap."); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invite.email.trim())) { setFormErr("Masukkan alamat email yang valid."); return; }
    setSaving(true); setFormErr("");
    const { data, error } = await sb.functions.invoke("admin-invite-user", { body: { email: invite.email.trim(), full_name: invite.full_name.trim(), rank_title: invite.rank_title.trim(), role: invite.role, department_code: invite.department_code, is_department_head: false, stock_classes: invite.stock_classes, can_access_class_v: invite.stock_classes.includes("V") } });
    setSaving(false);
    if (error || !data?.success) { setFormErr("Undangan gagal: " + await fnError(data, error)); return; }
    setInvite(null); setMsg("Undangan dikirim ke " + invite.email.trim()); await load();
  };

  const active = rows.filter(r => r.is_active).length;
  return <section className="adm">
    <div className="dg-glass dg-card adm-head">
      <div><div className="dg-eyebrow">Administrasi</div><h2 className="dg-h dg-card-title">Akun &amp; akses</h2><div className="dg-sub">{rows.length} akun · {active} aktif</div></div>
      <div className="adm-head-actions">
        <input className="adm-search" type="search" placeholder="Cari nama, pangkat, peran…" value={q} onChange={e => setQ(e.target.value)} aria-label="Cari akun" />
        <button type="button" className="dg-btn dg-btn-accent" onClick={() => { setFormErr(""); setInvite({ full_name: "", email: "", rank_title: "", role: "viewer", department_code: "", stock_classes: [...DEFAULT_CLASSES] }); }}>+ Akun baru</button>
      </div>
    </div>
    {err && <p className="dg-note dg-err">{err}</p>}
    {msg && <p className="dg-note" role="status">{msg}</p>}
    {busy ? <p className="dg-note">Memuat akun…</p> : <div className="adm-grid">{shown.map(a => {
      const me = a.id === meId, cls = a.stock_classes || DEFAULT_CLASSES;
      return <article key={a.id} className={"dg-glass dg-card adm-card" + (a.is_active ? "" : " is-off")}>
        <div className="adm-who"><i aria-hidden="true">{initials(a.full_name)}</i><div><b>{a.full_name || "—"}</b><small>{a.rank_title || "—"}</small></div></div>
        <div className="adm-chips">
          <span className={"adm-chip role-" + a.role}>{ROLE_LABEL[a.role] || a.role}</span>
          <span className="adm-chip">{a.department_code ? depLabel(a.department_code) : "Tanpa departemen"}</span>
          {a.is_department_head && <span className="adm-chip">Kepala Departemen</span>}
          {!a.is_active && <span className="adm-chip is-bad">Nonaktif</span>}
          {me && <span className="adm-chip">Akun Anda</span>}
        </div>
        <div className="adm-cls adm-cls-groups" aria-label="Akses stok">{seeAll(a.role) ? <span className="adm-all">Semua kelompok stok</span> : ACCESS_CHIPS.map(c => { const on = chipOn(c.classes, cls); return <span key={c.id} className={on ? "on" : ""} title={c.label + (on ? " diizinkan" : " tidak diizinkan")}><em className="dg-sr">{on ? "Diizinkan: " : "Tidak diizinkan: "}</em>{c.label}</span>; })}</div>
        <button type="button" className="dg-btn adm-manage" aria-haspopup="dialog" aria-label={(identityOnly(a) ? "Ubah nama & pangkat " : "Atur akses ") + (a.full_name || "akun")} onClick={() => openEdit(a)}>{identityOnly(a) ? "Ubah nama & pangkat" : "Atur akses"}</button>
      </article>;
    })}{!shown.length && <p className="dg-note">Akun tidak ditemukan.</p>}</div>}

    {edit && draft && (() => {
      const only = identityOnly(edit), self = edit.id === meId;
      return <Portal><div className="dg-modal" data-lenis-prevent role="dialog" aria-modal="true" aria-label={(only ? "Ubah nama & pangkat " : "Atur akses ") + edit.full_name} onMouseDown={e => { if (e.target === e.currentTarget && !saving) closeEdit(); }}>
      <div className="dg-modal-card dg-editor adm-editor">
        <div className="adm-editor-head"><div className="adm-who"><i aria-hidden="true">{initials(edit.full_name)}</i><div><b>{edit.full_name}</b><small>{edit.rank_title || "—"}</small></div></div></div>
        <div className="adm-inputs">
          <label><span className="adm-label">Nama akun</span><input value={draft.full_name} maxLength={NAME_MAX} autoComplete="off" autoFocus={only} onChange={e => setDraft(d => d && ({ ...d, full_name: e.target.value }))} /></label>
          <label><span className="adm-label">Pangkat</span><input value={draft.rank_title} maxLength={RANK_MAX} autoComplete="off" aria-describedby="adm-rank-hint" onChange={e => setDraft(d => d && ({ ...d, rank_title: e.target.value }))} /><small id="adm-rank-hint" className="adm-hint">Opsional, mis. Letda · kosongkan bila tidak ada</small></label>
        </div>
        {only ? <p className="adm-hint">{self ? "Ini akun Anda sendiri. " : ""}Peran dan hak akses akun Admin tidak diubah di sini; hanya nama dan pangkat.</p> : <>
          <Seg label="Peran" value={draft.role} onChange={v => setDraft(d => d && ({ ...d, role: v }))} options={[["viewer", ROLE_LABEL.viewer], ["operator", ROLE_LABEL.operator], ["officer", ROLE_LABEL.officer], ["commander", ROLE_LABEL.commander]]} />
          <Seg label="Departemen" value={draft.department_code} onChange={v => setDraft(d => d && ({ ...d, department_code: v, is_department_head: v ? d.is_department_head : false }))} options={DEPTS} />
          <Switch label="Kepala Departemen" checked={draft.is_department_head} disabled={!draft.department_code} hint={draft.department_code ? undefined : "Pilih departemen terlebih dahulu"} onChange={v => setDraft(d => d && ({ ...d, is_department_head: v }))} />
          <ClassPicker value={draft.stock_classes} onChange={v => setDraft(d => d && ({ ...d, stock_classes: v }))} note={seeAll(draft.role) ? "Komandan selalu melihat semua kelompok stok." : undefined} />
          <Switch label="Akun aktif" checked={draft.is_active} hint={draft.is_active ? undefined : "Akun nonaktif tidak dapat membuka data apa pun"} onChange={v => setDraft(d => d && ({ ...d, is_active: v }))} />
        </>}
        {formErr && <p className="dg-note dg-err" role="alert">{formErr}</p>}
        <div className="adm-actions">{!only && <><button type="button" className="dg-btn adm-danger" onClick={removeAccount} disabled={saving}>Hapus akun</button><span className="adm-spacer" /></>}<button type="button" className="dg-btn" onClick={closeEdit} disabled={saving}>Batal</button><button type="button" className="dg-btn dg-btn-accent" onClick={saveEdit} disabled={saving}>{saving ? "Menyimpan…" : "Simpan"}</button></div>
      </div></div></Portal>;
    })()}

    {invite && <Portal><div className="dg-modal" data-lenis-prevent role="dialog" aria-modal="true" aria-label="Akun baru" onMouseDown={e => { if (e.target === e.currentTarget && !saving) setInvite(null); }}>
      <div className="dg-modal-card dg-editor adm-editor">
        <div><div className="dg-eyebrow">Akun baru</div><h3>Undang lewat email</h3></div>
        <div className="adm-inputs">
          <label><span className="adm-label">Nama lengkap</span><input value={invite.full_name} onChange={e => setInvite(v => v && ({ ...v, full_name: e.target.value }))} autoComplete="off" /></label>
          <label><span className="adm-label">Email</span><input type="email" value={invite.email} onChange={e => setInvite(v => v && ({ ...v, email: e.target.value }))} autoComplete="off" /></label>
          <label><span className="adm-label">Pangkat</span><input value={invite.rank_title} onChange={e => setInvite(v => v && ({ ...v, rank_title: e.target.value }))} placeholder="mis. Letda" /></label>
        </div>
        <Seg label="Peran" value={invite.role} onChange={v => setInvite(d => d && ({ ...d, role: v }))} options={[["viewer", ROLE_LABEL.viewer], ["operator", ROLE_LABEL.operator], ["officer", ROLE_LABEL.officer]]} />
        <Seg label="Departemen" value={invite.department_code} onChange={v => setInvite(d => d && ({ ...d, department_code: v }))} options={DEPTS} />
        <ClassPicker value={invite.stock_classes} onChange={v => setInvite(d => d && ({ ...d, stock_classes: v }))} />
        {formErr && <p className="dg-note dg-err" role="alert">{formErr}</p>}
        <div className="adm-actions"><button type="button" className="dg-btn" onClick={() => setInvite(null)} disabled={saving}>Batal</button><button type="button" className="dg-btn dg-btn-accent" onClick={sendInvite} disabled={saving}>{saving ? "Mengirim…" : "Kirim undangan"}</button></div>
      </div></div></Portal>}
  </section>;
}
