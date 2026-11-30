"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import Portal from "./Portal";
import { useNav } from "./NavRuntime";

/* Idle sign-out (audit 2026-11-26, F3). Two-step verification was removed on owner request
   (2026-11-26); sign-in is email + password.
   - Sign-out after 15 minutes without activity, with a 60-second warning, synced across tabs.
   - While this device is the Master GPS AND is actually reporting (last fix sent ≤ 3 min ago) the screen is locked
     instead, so position reporting continues; unlocking needs the account password. Otherwise (Master GPS off, or on
     but failing) the normal idle sign-out applies (2.1.8 review).
   - Sign-out is local to this device ({ scope: "local" }), so signing out elsewhere never ends the session of the
     Admin device that serves as the ship position (2.1.8). */

const IDLE_MIN = 15;
const IDLE_MS = IDLE_MIN * 60_000, WARN_MS = 60_000, KEY = "alnav-last-activity";
const readLast = () => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } };

export function IdleGuard({ sb, email }: { sb: SupabaseClient; email: string }) {
  const { tracking, trackState, lastSentAt } = useNav();
  const reporting = tracking && trackState === "ACTIVE" && !!lastSentAt && Date.now() - Date.parse(lastSentAt) < 3 * 60_000;
  const last = useRef(Date.now());
  const [phase, setPhase] = useState<"active" | "warn" | "locked">("active");
  const [left, setLeft] = useState(60);
  const phaseRef = useRef(phase); phaseRef.current = phase;
  const trackingRef = useRef(reporting); trackingRef.current = reporting;

  const touch = useCallback(() => {
    const now = Date.now();
    if (now - last.current < 5000 && phaseRef.current === "active") return;
    last.current = now;
    try { localStorage.setItem(KEY, String(now)); } catch { /* per-tab only */ }
    if (phaseRef.current === "warn") setPhase("active");
  }, []);

  useEffect(() => {
    last.current = Math.max(Date.now(), readLast());
    try { localStorage.setItem(KEY, String(last.current)); } catch { /* ignore */ }
    const onAct = () => { if (phaseRef.current !== "locked") touch(); };
    const evs = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
    evs.forEach(e => window.addEventListener(e, onAct, { passive: true, capture: true }));
    const tick = () => {
      if (phaseRef.current === "locked") return;
      const idle = Date.now() - Math.max(last.current, readLast());
      if (idle >= IDLE_MS) {
        if (trackingRef.current) setPhase("locked");
        else void sb.auth.signOut({ scope: "local" });
      } else if (idle >= IDLE_MS - WARN_MS) { setPhase("warn"); setLeft(Math.ceil((IDLE_MS - idle) / 1000)); }
      else if (phaseRef.current === "warn") setPhase("active");
    };
    const iv = window.setInterval(tick, 1000);
    const vis = () => { if (document.visibilityState === "visible") tick(); };
    document.addEventListener("visibilitychange", vis);
    return () => { evs.forEach(e => window.removeEventListener(e, onAct, { capture: true } as any)); window.clearInterval(iv); document.removeEventListener("visibilitychange", vis); };
  }, [sb, touch]);

  if (phase === "warn") return <Portal><div className="dg-modal dg-sec-idle" role="alertdialog" aria-modal="true" aria-labelledby="idle-title">
    <div className="dg-modal-card dg-editor dg-sec-dialog">
      <h3 id="idle-title">Masih aktif?</h3>
      <p>Demi keamanan, {reporting ? "layar akan dikunci" : "Anda akan keluar otomatis"} dalam <b>{left}</b> detik karena tidak ada aktivitas.</p>
      <div className="dg-head-actions"><button type="button" className="dg-btn dg-btn-accent" onClick={() => { last.current = 0; touch(); }} autoFocus>Tetap masuk</button>
        <button type="button" className="dg-btn" onClick={() => void sb.auth.signOut({ scope: "local" })}>Keluar sekarang</button></div>
    </div></div></Portal>;
  if (phase === "locked") return <LockScreen sb={sb} email={email} onUnlock={() => { last.current = 0; setPhase("active"); touch(); }} />;
  return null;
}

function LockScreen({ sb, email, onUnlock }: { sb: SupabaseClient; email: string; onUnlock: () => void }) {
  const [password, setPassword] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr("");
    const { error } = await sb.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) { setErr("Kata sandi tidak diterima."); return; }
    setPassword(""); onUnlock();
  };
  return <Portal><div className="dg-sec-lock" role="dialog" aria-modal="true" aria-label="Layar terkunci" data-lenis-prevent>
    <form className="loginbox dg-sec-box" onSubmit={submit}>
      <img className="alnav-brand-logo alnav-login-logo" src="/branding/alnav-dms-logo.jpg" alt="Logo resmi ALNAV DMS" />
      <small>LAYAR TERKUNCI</small><h1 className="dg-sec-title">Terkunci</h1>
      <p>Tidak ada aktivitas selama {IDLE_MIN} menit. Master GPS tetap mengirim posisi perangkat Admin (proksi posisi kapal, bukan GPS kapal) selama layar terkunci.</p>
      <label htmlFor="lock-password">Kata sandi untuk {email}</label>
      <input id="lock-password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required autoFocus />
      {err && <div className="error" role="alert">{err}</div>}
      <button disabled={busy}>{busy ? "Memeriksa…" : "Buka kunci"}</button>
      <button type="button" className="dg-sec-link" onClick={() => void sb.auth.signOut({ scope: "local" })}>Keluar (menghentikan Master GPS)</button>
    </form>
  </div></Portal>;
}
