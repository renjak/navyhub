"use client";
import { useCallback, useEffect, useRef, useState, type FocusEvent as ReactFocusEvent } from "react";

/* Fokus papan ketik setelah aksi dialog (Versi 2.1.5, temuan UX-1).
   Dialog bersama (OpsDialog, PeopleDialog) mengembalikan fokus ke tombol pembukanya. Setelah aksi status (Tarik kembali,
   Diketahui Komandan, Terbitkan, hapus) daftar dimuat ulang dan tombol pembuka itu hilang atau nonaktif, sehingga fokus
   jatuh ke <body> dan Tab berikutnya melompat ke awal menu samping. Modul di sini menyediakan:
   - moveFocus: pindahkan fokus ke elemen yang masih terlihat (kartu, catatan status) tanpa mengubah markup;
   - byFocusId: cari kartu lewat atribut data-focus-id;
   - useFocusAfterReload: setelah daftar berikutnya ter-render, pulihkan fokus bila hilang;
   - useDialogFocus: fokus dialog bersama (awal, saat proses selesai, dan saat ditutup). */

/** Fokus hilang: tidak ada elemen aktif, <body>, atau elemen aktif sudah dilepas dari halaman. */
export const focusLost = () => {
  const a = document.activeElement;
  return !a || a === document.body || !a.isConnected;
};
/** Masih ada dialog modal terbuka (fokusnya diurus dialog itu sendiri). */
const modalOpen = () => !!document.querySelector('[aria-modal="true"]');

/** Elemen dapat menerima fokus: terpasang, tidak nonaktif, terlihat. */
export function usable(el: Element | null | undefined): el is HTMLElement {
  return !!el && el instanceof HTMLElement && el !== document.body && el.isConnected
    && !(el as HTMLButtonElement).disabled && el.getAttribute("aria-hidden") !== "true" && el.getClientRects().length > 0;
}

/** Pindahkan fokus ke `el`. Elemen yang biasanya tidak dapat difokus (kartu, catatan status) diberi tabindex="-1"
    lebih dulu: dapat difokus lewat skrip, tidak masuk urutan Tab. Mengembalikan true bila fokus berpindah. */
export function moveFocus(el: Element | null | undefined, preventScroll = false): boolean {
  if (!usable(el)) return false;
  if (el.tabIndex < 0 && !el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll });
  return document.activeElement === el;
}

/** Elemen pertama [data-focus-id] yang terlihat dari daftar id (kartu laporan, rencana, perintah); null bila tidak ada. */
export function byFocusId(...ids: unknown[]): HTMLElement | null {
  for (const id of ids) {
    if (id === null || id === undefined || id === "") continue;
    const el = document.querySelector(`[data-focus-id="${CSS.escape(String(id))}"]`);
    if (usable(el)) return el;
  }
  return null;
}

export type FocusTarget = () => Element | null | undefined;

/** Pulihkan fokus setelah daftar dimuat ulang. `arm(target)` dipanggil ketika aksi berhasil (sebelum memuat ulang);
    ketika `version` (data daftar) berikutnya ter-render, bila fokus hilang dan tidak ada dialog terbuka, fokus
    dipindah ke `target()` (kartu yang diperbarui, lalu catatan status modul). Bila fokus masih di tempat yang sah
    (mis. tombol pembuka masih ada), tidak ada yang diubah. */
export function useFocusAfterReload(version: unknown) {
  const pending = useRef<{ v: unknown; target: FocusTarget } | null>(null);
  const current = useRef(version);
  useEffect(() => {
    current.current = version;
    const p = pending.current;
    if (!p || p.v === version) return;
    pending.current = null;
    window.setTimeout(() => { if (focusLost() && !modalOpen()) moveFocus(p.target()); }, 0);
  }, [version]);
  return useCallback((target: FocusTarget) => { pending.current = { v: current.current, target }; }, []);
}

/** Fokus dialog bersama (OpsDialog di Readiness.tsx, PeopleDialog di PersonnelEditor.tsx).
    - Awal: kartu dialog difokus setelah terpasang (isian autoFocus didahulukan) sehingga pembaca layar membaca judul.
    - Selama proses (busy) tombol yang sedang difokus menjadi nonaktif dan fokus jatuh ke <body>; setelah proses selesai
      (mis. konfirmasi gagal, dialog tetap terbuka) fokus dikembalikan ke elemen terakhir di dialog, atau ke kartu.
      Hanya dialog paling atas yang melakukannya (dialog bertumpuk, mis. konfirmasi di atas Rencana Bekal Ulang).
    - Saat ditutup: fokus kembali ke tombol pembuka; bila tombol itu sudah hilang atau nonaktif (kartu dirender ulang
      setelah aksi), ke `returnFocus()` (mis. kartu yang diperbarui atau catatan status). */
export function useDialogFocus(busy: boolean, returnFocus?: FocusTarget) {
  const [opener] = useState<HTMLElement | null>(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  const open = useRef(false), card = useRef<HTMLElement | null>(null), last = useRef<HTMLElement | null>(null);
  const back = useRef(returnFocus), wasBusy = useRef(busy);
  useEffect(() => { back.current = returnFocus; }, [returnFocus]);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      window.setTimeout(() => {
        if (open.current || !focusLost()) return;
        if (!moveFocus(opener, true)) moveFocus(back.current?.());
      }, 0);
    };
  }, [opener]);
  useEffect(() => {
    const was = wasBusy.current;
    wasBusy.current = busy;
    if (busy || !was) return;
    const t = window.setTimeout(() => {
      const c = card.current, modal = c?.parentElement;
      if (!c || !modal || !c.isConnected || !focusLost()) return;
      const all = document.querySelectorAll('[aria-modal="true"]');
      if (all[all.length - 1] !== modal) return;
      if (!(last.current && c.contains(last.current) && moveFocus(last.current, true))) c.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(t);
  }, [busy]);
  /* Portal memasang isi setelah render pertama: fokus awal diatur saat kartu terpasang. */
  const setCard = useCallback((el: HTMLElement | null) => {
    card.current = el;
    if (el) window.setTimeout(() => { if (el.isConnected && !el.contains(document.activeElement)) el.focus({ preventScroll: true }); }, 0);
  }, []);
  const onFocus = useCallback((e: ReactFocusEvent<HTMLElement>) => { if (e.target instanceof HTMLElement) last.current = e.target; }, []);
  return { cardRef: card, setCard, onFocus };
}
