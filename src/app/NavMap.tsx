"use client";
import Portal from "./Portal";
import { useEffect, useState } from "react";
import { DEVICE_GPS_SOURCE, fixState, useNav } from "./NavRuntime";

/* Map button + modal (OpenStreetMap embed). 2.1.8 (owner): always the real position — the recorded fix, or in the web
   demo this device's GPS (or its last location while offline) — never the simulated track.
   UI is always Bahasa Indonesia (P2); `lang` is accepted and ignored so older callers still type-check. */
export default function NavMapButton({ label = "Buka peta", className = "dg-btn" }: { label?: string; className?: string; lang?: "en" | "id" }) {
  const { gps, reload } = useNav();
  const [open, setOpen] = useState(false);
  const shown = gps;
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  const src = "https://www.openstreetmap.org/export/embed.html?bbox=94.5%2C-11.5%2C141.5%2C6.5&layer=mapnik" + (shown ? "&marker=" + encodeURIComponent(shown.latitude + "," + shown.longitude) : "");
  const st = fixState(gps);
  const when = (iso: string) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short", hour12: false }).format(new Date(iso)) + " WIB";
  return <>
    <button type="button" className={className} onClick={() => setOpen(true)}>{label}</button>
    {open && <Portal><div className="dg-modal" data-lenis-prevent role="dialog" aria-modal="true" aria-label="Peta posisi KRI ALAMANG-644" onMouseDown={e => { if (e.target === e.currentTarget) setOpen(false); }}>
      <div className="dg-modal-card">
        <div className="dg-card-head">
          <div><div className="dg-eyebrow">Peta maritim Indonesia</div><h2 className="dg-h dg-card-title">Posisi KRI ALAMANG-644</h2></div>
          <button type="button" className="dg-icon-btn" aria-label="Tutup peta" onClick={() => setOpen(false)}>✕</button>
        </div>
        <iframe className="dg-map" title="Peta OpenStreetMap dengan posisi kapal" src={src} loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
        <div className="dg-map-foot">
          <span>{gps ? `${gps.source === "demo_fallback" ? "Posisi demo (cadangan) · bukan GPS kapal" : gps.source === DEVICE_GPS_SOURCE ? (st === "proxy" ? "GPS perangkat ini · terkini" : "Lokasi terakhir perangkat ini") : st === "live" ? "GPS kapal · terkini" : st === "proxy" ? "Perangkat Admin (proksi) · terkini, bukan GPS kapal" : "Posisi terakhir · data lama"} · ${when(gps.position_at)}` : "Belum ada data posisi kapal"}</span>
          <span className="dg-map-actions">
            <button type="button" className="dg-btn" onClick={reload}>Muat ulang</button>
            <a className="dg-btn" href={shown ? `https://www.openstreetmap.org/?mlat=${shown.latitude}&mlon=${shown.longitude}#map=9/${shown.latitude}/${shown.longitude}` : "https://www.openstreetmap.org/#map=5/-2.5/118"} target="_blank" rel="noreferrer">Buka di OpenStreetMap ↗</a>
          </span>
        </div>
      </div>
    </div></Portal>}
  </>;
}
