"use client";
import type { CSSProperties } from "react";
import { useHaluan, useNav, timeWibSec } from "./NavRuntime";

/* Sensor onboard (Versi 2.1.5): kartu ringkas Haluan (Gyro), Kedalaman dan Cuaca.
   Data hanya dari public.vessel_sensor_readings (ditulis oleh ingest perangkat keras onboard); tidak ada nilai
   karangan. Haluan: gyro ≤ 120 detik, selain itu "—" (COG bukan haluan; simulasi tetap berlabel DEMO).
   Kedalaman dan cuaca: ≤ 10 menit, selain itu "—". Memakai kelas dark-glass yang sudah ada (dg-grid2, dg-well,
   dg-span2, dg-note); tidak ada CSS baru. Dipasang di dalam NavRuntimeProvider. */

const fmt = (v: number, digits = 1) => v.toLocaleString("id-ID", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const deg3 = (v: number) => String(((Math.round(v) % 360) + 360) % 360).padStart(3, "0") + "°";

const MINI_GRID: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(118px, 1fr))", gap: "8px 14px", margin: "6px 0 0" };
const MINI_ITEM: CSSProperties = { minWidth: 0 };
const MINI_KEY: CSSProperties = { margin: 0, fontSize: 12, color: "var(--dg-dim)" };
const MINI_VAL: CSSProperties = { margin: 0, fontSize: 16, fontWeight: 600, fontVariantNumeric: "tabular-nums", overflowWrap: "anywhere" };

function Mini({ k, v }: { k: string; v: string }) {
  return <div style={MINI_ITEM}><dt style={MINI_KEY}>{k}</dt><dd style={MINI_VAL}>{v}</dd></div>;
}

export function SensorReadout({ showHeading = true, className = "" }: {
  /** false bila kartu Haluan sudah ditampilkan di tempat lain (mis. kartu Telemetri memakai useHaluan()). */
  showHeading?: boolean;
  className?: string;
}) {
  const { sensors, sensorsState } = useNav();
  const haluan = useHaluan();
  const { depth, weather: w } = sensors;
  const hasWeather = !!(w.airTemp || w.humidity || w.pressure || w.windSpeed || w.windDir);
  const wind = w.windSpeed && w.windDir ? `${fmt(w.windSpeed.value)} kn dari ${deg3(w.windDir.value)}`
    : w.windSpeed ? `${fmt(w.windSpeed.value)} kn`
    : w.windDir ? `dari ${deg3(w.windDir.value)}`
    : "—";

  return <div className={("dg-grid2 " + className).trim()} role="group" aria-label="Sensor onboard">
    {showHeading && <div className="dg-well">
      <span>{haluan.label}</span>
      <b>{haluan.value}</b>
      <small>{haluan.kind === "none" ? "Belum ada data gyro ≤ 2 menit; COG bukan haluan." : haluan.note}</small>
    </div>}
    <div className={"dg-well" + (showHeading ? "" : " dg-span2")}>
      <span>Kedalaman</span>
      <b>{depth ? fmt(depth.value) + " m" : "—"}</b>
      <small>{depth ? "Echo sounder, di bawah transduser · " + timeWibSec(depth.at) : "Belum ada data echo sounder ≤ 10 menit."}</small>
    </div>
    <div className="dg-well dg-span2">
      <span>Cuaca{w.at ? " · " + timeWibSec(w.at) : ""}</span>
      <dl style={MINI_GRID}>
        <Mini k="Suhu udara" v={w.airTemp ? fmt(w.airTemp.value) + " °C" : "—"} />
        <Mini k="Kelembapan" v={w.humidity ? fmt(w.humidity.value, 0) + " %" : "—"} />
        <Mini k="Tekanan" v={w.pressure ? fmt(w.pressure.value) + " hPa" : "—"} />
        <Mini k="Angin" v={wind} />
      </dl>
      {!hasWeather && <small>Belum ada data stasiun cuaca ≤ 10 menit.</small>}
    </div>
    {sensorsState === "error" && <p className="dg-note dg-span2">Data sensor tidak dapat dimuat saat ini; nilai ditampilkan “—”.</p>}
  </div>;
}

export default SensorReadout;
