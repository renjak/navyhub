"use client";
import { useId, useState, type KeyboardEvent } from "react";
import { OpsDialog } from "./Readiness";
import { friendlyError } from "./displayId";

/* Nama akun & pangkat (Versi 2.1.8, pemilik: "Di web maupun di aplikasi, nama akun dan pangkat dapat di edit oleh
   admin, kalau di web oleh user yang aktif pakai web nya").
   - Penulisan hanya lewat RPC public.admin_update_account_identity (SECURITY DEFINER): database memeriksa pemanggil
     adalah Admin aktif satuan itu, menormalkan dan memvalidasi isian, hanya mengubah full_name/rank_title dan menulis
     log audit. Aturan di bawah hanya cerminan agar galat tampil sebelum dikirim; database tetap penentu akhir.
   - Web demo (KABUZEN): akun demo adalah Admin di data demo, jadi pengguna web aktif dapat mengubah nama/pangkatnya
     sendiri lewat RPC yang sama (proksi /api/demo dan mesin luring ?demo=local).
   - Fungsi belum dipasang di database → pesan tetap, tanpa galat mentah. */

export const NAME_MAX = 120;
export const RANK_MAX = 60;
export const IDENTITY_MISSING_TEXT = "Ubah nama dan pangkat belum aktif di database ini.";

/** Rapikan isian: spasi di awal/akhir dibuang, spasi berurutan menjadi satu (sama dengan fungsi database). */
export const tidyText = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const chars = (s: string) => Array.from(s).length;

/** Galat validasi nama/pangkat (sudah dirapikan), atau "" bila sah. */
export function identityProblem(fullName: string, rankTitle: string): string {
  const n = chars(fullName);
  if (n < 2 || n > NAME_MAX) return `Nama akun wajib diisi (2–${NAME_MAX} karakter).`;
  if (chars(rankTitle) > RANK_MAX) return `Pangkat maksimal ${RANK_MAX} karakter.`;
  return "";
}

/** Fungsi RPC belum ada di database (PostgREST PGRST202 / Postgres 42883). HTTP 404 saja TIDAK cukup: P0002
    ("Akun tidak ditemukan di satuan ini.") juga dijawab 404 dan harus tampil sebagai pesan itu. */
function missingRpc(e: any, _status?: number): boolean {
  const c = String(e?.code ?? ""), m = String(e?.message ?? "");
  if (c === "P0002") return false;
  return c === "PGRST202" || c === "42883" || /could not find the function/i.test(m);
}

export type IdentityResult = { ok: true; fullName: string; rankTitle: string | null } | { ok: false; missing: boolean; message: string };

/** Simpan nama dan pangkat satu akun lewat RPC. Isian dirapikan dan divalidasi lebih dulu. */
export async function saveAccountIdentity(sb: any, profileId: string, fullName: string, rankTitle: string): Promise<IdentityResult> {
  const name = tidyText(fullName), rank = tidyText(rankTitle);
  const bad = identityProblem(name, rank);
  if (bad) return { ok: false, missing: false, message: bad };
  try {
    const { error, status } = await sb.rpc("admin_update_account_identity", { p_profile_id: profileId, p_full_name: name, p_rank_title: rank });
    if (error) return missingRpc(error, status) ? { ok: false, missing: true, message: IDENTITY_MISSING_TEXT } : { ok: false, missing: false, message: friendlyError(error) };
    return { ok: true, fullName: name, rankTitle: rank || null };
  } catch (e) {
    return { ok: false, missing: false, message: friendlyError(e) };
  }
}

/** Dialog "Ubah nama & pangkat" untuk akun yang sedang dipakai (kartu akun di menu samping; hanya Admin). */
export function AccountIdentityDialog({ sb, profileId, fullName, rankTitle, onClose, onSaved }: {
  sb: any; profileId: string; fullName: string | null; rankTitle: string | null;
  onClose: () => void; onSaved: (fullName: string, rankTitle: string | null) => void | Promise<void>;
}) {
  const startName = fullName ?? "", startRank = rankTitle ?? "";
  const [name, setName] = useState(startName), [rank, setRank] = useState(startRank);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const id = useId();
  const changed = tidyText(name) !== tidyText(startName) || tidyText(rank) !== tidyText(startRank);
  const save = async () => {
    if (busy) return;
    const bad = identityProblem(tidyText(name), tidyText(rank));
    if (bad) { setErr(bad); return; }
    if (!changed) { onClose(); return; }
    setBusy(true); setErr("");
    const r = await saveAccountIdentity(sb, profileId, name, rank);
    if (!r.ok) { setBusy(false); setErr(r.missing ? r.message : "Tidak tersimpan: " + r.message); return; }
    try { await onSaved(r.fullName, r.rankTitle); } catch { /* tersimpan; tampilan diperbarui saat profil dimuat ulang */ }
    setBusy(false);
    onClose();
  };
  /* Enter di isian menyimpan (kecuali saat menyusun teks IME). */
  const onEnter = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void save(); } };
  return <OpsDialog kicker="Akun Anda · Admin" title="Ubah nama & pangkat" sub="Tampil di menu samping, sapaan Dasbor dan daftar Administrasi. Peran dan hak akses tidak berubah."
    onClose={onClose} busy={busy} dirty={name !== startName || rank !== startRank} status={err}
    actions={<><button type="button" className="dg-btn" onClick={onClose} disabled={busy}>Batal</button>
      <button type="button" className="dg-btn dg-btn-accent" onClick={save} disabled={busy}>{busy ? "Menyimpan…" : "Simpan"}</button></>}>
    <label className="dg-ops-field" htmlFor={id + "n"}><span className="dg-ops-label">Nama akun <em>wajib</em></span>
      <input id={id + "n"} value={name} maxLength={NAME_MAX} autoComplete="off" autoFocus onKeyDown={onEnter} onChange={e => { setName(e.target.value); setErr(""); }} />
      <small>{name.length}/{NAME_MAX}</small></label>
    <label className="dg-ops-field" htmlFor={id + "r"}><span className="dg-ops-label">Pangkat <em className="is-opt">opsional</em></span>
      <input id={id + "r"} value={rank} maxLength={RANK_MAX} autoComplete="off" onKeyDown={onEnter} onChange={e => { setRank(e.target.value); setErr(""); }} />
      <small>{rank.length}/{RANK_MAX} · mis. Letda · kosongkan bila tidak ada</small></label>
  </OpsDialog>;
}
