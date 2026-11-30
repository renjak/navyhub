"use client";
import { useCallback, useEffect, useRef } from "react";

/* Fokus papan ketik setelah aksi dialog (Versi 2.1.5, temuan UX-1).
   Dialog bersama (OpsDialog, PeopleDialog) mengembalikan fokus ke tombol pembukanya. Setelah aksi status (Tarik kembali,
   Diketahui Komandan, Terbitkan, hapus) daftar dimuat ulang dan tombol pembuka itu hilang atau nonaktif, sehingga fokus
   jatuh ke <body> dan Tab berikutnya melompat ke awal menu samping. Modul di sini menyediakan:
   - moveFocus: pindahkan fokus ke elemen yang masih terlihat (kartu, catatan status) tanpa mengubah markup;
   - byFocusId: cari kartu lewat atribut data-focus-id;
   - useFocusAfterReload: setelah daftar berikutnya ter-render, pulihkan fokus bila hilang. */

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
