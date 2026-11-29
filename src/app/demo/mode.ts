/* Demo web ("KABUZEN") vs aplikasi asli yang memakai login.
   - Aplikasi Android/iOS (Capacitor) dan PWA yang dipasang di layar utama tetap memakai login.
   - Tab browser biasa membuka demo tanpa login. Data demo (fiktif) disimpan bersama di database
     DEMO lewat proxy /api/demo (lihat demo/data.ts); bila proxy tidak tersedia, tab beralih ke
     mesin lokal di memori browser.
   - "?login=1" membuka sign-in asli dari tab browser (diingat di perangkat itu); "?demo=1" kembali
     ke demo dan menghapus sesi login asli yang tersimpan di browser ini. "?demo=local" juga kembali ke
     demo dan memaksa mesin lokal (untuk pengujian). */

const FORCE_LOGIN_KEY = "alnav-force-login";

function detect(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as any;
  if (w.Capacitor?.isNativePlatform?.()) return false;
  try { if (window.matchMedia?.("(display-mode: standalone)").matches || w.navigator?.standalone === true) return false; } catch { /* ignore */ }
  try {
    const q = new URLSearchParams(window.location.search);
    if (q.get("login") === "1") localStorage.setItem(FORCE_LOGIN_KEY, "1");
    if (q.get("demo") === "1" || q.get("demo") === "local") {
      localStorage.removeItem(FORCE_LOGIN_KEY);
      // switching this tab to the shared demo also ends the real session stored on this origin, so a real
      // Supabase token never sits next to demo content that other visitors can write
      for (const k of Object.keys(localStorage)) if (/^sb-.+-auth-token(-code-verifier)?$/.test(k) && k !== "sb-demo-auth-token") localStorage.removeItem(k);
    }
    if (localStorage.getItem(FORCE_LOGIN_KEY) === "1") return false;
  } catch { /* storage blocked: stay in demo */ }
  return true;
}

/** True hanya di tab browser aplikasi web (tidak pernah di server, aplikasi native, atau PWA terpasang). */
export const IS_WEB_DEMO = detect();

/** Keluar dari demo dan buka sign-in asli di perangkat ini. */
export function openRealSignIn() {
  try { localStorage.setItem(FORCE_LOGIN_KEY, "1"); } catch { /* ignore */ }
  window.location.href = "/?login=1";
}
