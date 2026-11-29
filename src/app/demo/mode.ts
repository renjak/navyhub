/* Web demo ("KABUZEN") vs the real, login-protected app.
   - Android/iOS app (Capacitor shell) and the installed home-screen PWA keep the normal login.
   - A plain browser tab opens the no-login demo with a fictional dataset served in the browser.
   - "?login=1" lets an authorised user reach the real sign-in from a browser tab (remembered on
     that device); "?demo=1" goes back to the demo. */

const FORCE_LOGIN_KEY = "alnav-force-login";

function detect(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as any;
  if (w.Capacitor?.isNativePlatform?.()) return false;
  try { if (window.matchMedia?.("(display-mode: standalone)").matches || w.navigator?.standalone === true) return false; } catch { /* ignore */ }
  try {
    const q = new URLSearchParams(window.location.search);
    if (q.get("login") === "1") localStorage.setItem(FORCE_LOGIN_KEY, "1");
    if (q.get("demo") === "1") localStorage.removeItem(FORCE_LOGIN_KEY);
    if (localStorage.getItem(FORCE_LOGIN_KEY) === "1") return false;
  } catch { /* storage blocked: stay in demo */ }
  return true;
}

/** True only in a browser tab of the web app (never on the server, never in the native app or installed PWA). */
export const IS_WEB_DEMO = detect();

/** Leave the demo and open the real sign-in on this device. */
export function openRealSignIn() {
  try { localStorage.setItem(FORCE_LOGIN_KEY, "1"); } catch { /* ignore */ }
  window.location.href = "/?login=1";
}
