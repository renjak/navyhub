"use client";
import { useMemo, type CSSProperties } from "react";
import { haluanView, useNav, timeWibSec } from "./NavRuntime";

/* Sensor onboard (Versi 2.1.5): kartu ringkas Haluan (Gyro), Kedalaman dan Cuaca.
   Data nyata hanya dari public.vessel_sensor_readings (ditulis oleh ingest perangkat keras onboard); tidak ada nilai
   karangan. Haluan: gyro ≤ 120 detik, selain itu "—" (COG bukan haluan). Kedalaman dan cuaca: ≤ 10 menit, selain itu "—".
   Simulasi NMEA (DELTA D3): selama "Simulasi navigasi" berjalan dan permukaan ini mengizinkan simulasi (allowSim),
   kartu menampilkan nilai hasil uraian kalimat NMEA simulasi dari NavRuntime (simSensors) dengan label teks
   "SIMULASI NMEA" dan daftar lipat kalimat mentahnya. Nilai simulasi hanya di memori, tidak pernah disimpan.
   Memakai kelas dark-glass yang sudah ada (dg-grid2, dg-well, dg-span2, dg-note, dg-pill); tanpa CSS baru.
   Dipasang di dalam NavRuntimeProvider. */

const fmt = (v: number, digits = 1) => v.toLocaleString("id-ID", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const deg3 = (v: number) => String(((Math.round(v) % 360) + 360) % 360).padStart(3, "0") + "°";

const MINI_GRID: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(118px, 1fr))", gap: "8px 14px", margin: "6px 0 0" };
const MINI_ITEM: CSSProperties = { minWidth: 0 };
const MINI_KEY: CSSProperties = { margin: 0, fontSize: 12, color: "var(--dg-dim)" };
const MINI_VAL: CSSProperties = { margin: 0, fontSize: 16, fontWeight: 600, fontVariantNumeric: "tabular-nums", overflowWrap: "anywhere" };
const CHIP: CSSProperties = { display: "inline-flex", marginLeft: 6, padding: "0 8px", fontSize: 11, lineHeight: "18px", letterSpacing: ".04em", verticalAlign: "middle", whiteSpace: "nowrap" };
const RAW_BOX: CSSProperties = { margin: 0, padding: "0 12px 2px" };
const RAW_SUMMARY: CSSProperties = { cursor: "pointer", padding: "12px 0", lineHeight: "20px", fontSize: 13, fontWeight: 600, color: "var(--dg-ink-2, inherit)" };
const RAW_LIST: CSSProperties = { listStyle: "none", margin: "0 0 10px", padding: 0, display: "grid", gap: 4 };
const RAW_ITEM: CSSProperties = { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", fontSize: 12, lineHeight: 1.45, overflowWrap: "anywhere", wordBreak: "break-all", whiteSpace: "normal", minWidth: 0 };

function Mini({ k, v }: { k: string; v: string }) {
  return <div style={MINI_ITEM}><dt style={MINI_KEY}>{k}</dt><dd style={MINI_VAL}>{v}</dd></div>;
}
/** Label teks (bukan hanya warna) untuk nilai simulasi. */
export function SimNmeaChip() {
  return <span className="dg-pill dg-pill-demo" style={CHIP}>SIMULASI NMEA</span>;
}

export function SensorReadout({ showHeading = true, className = "", allowSim = true }: {
  /** false bila kartu Haluan sudah ditampilkan di tempat lain (mis. kartu Telemetri memakai useHaluan()). */
  showHeading?: boolean;
  className?: string;
  /** false = hanya data nyata walau simulasi berjalan (mis. kartu posisi nyata Jaga Laut di produksi). */
  allowSim?: boolean;
}) {
  const { sensors, sensorsState, sim, simSensors, simNmea } = useNav();
  const simOn = allowSim && !!sim && !!simSensors;
  const haluan = useMemo(() => (allowSim ? haluanView(sim, sensors, simSensors) : haluanView(null, sensors)), [allowSim, sim, sensors, simSensors]);
  const view = simOn && simSensors ? simSensors : sensors;
  const { depth, weather: w } = view;
  const hasWeather = !!(w.airTemp || w.humidity || w.pressure || w.windSpeed || w.windDir);
  const wind = w.windSpeed && w.windDir ? `${fmt(w.windSpeed.value)} kn dari ${deg3(w.windDir.value)}`
    : w.windSpeed ? `${fmt(w.windSpeed.value)} kn`
    : w.windDir ? `dari ${deg3(w.windDir.value)}`
    : "—";

  return <div className={("dg-grid2 " + className).trim()} role="group" aria-label={simOn ? "Sensor onboard · simulasi NMEA" : "Sensor onboard"}>
    {showHeading && <div className="dg-well">
      <span>{haluan.label}</span>
      <b>{haluan.value}</b>
      <small>{haluan.kind === "none" ? "Belum ada data gyro ≤ 2 menit; COG bukan haluan." : haluan.note}</small>
    </div>}
    <div className={"dg-well" + (showHeading ? "" : " dg-span2")}>
      <span>Kedalaman{simOn && <SimNmeaChip />}</span>
      <b>{depth ? fmt(depth.value) + " m" : "—"}</b>
      <small>{simOn
        ? (depth ? "Simulasi NMEA $SDDPT/$SDDBT, di bawah transduser — bukan echo sounder kapal · " + timeWibSec(depth.at) : "Kalimat kedalaman simulasi tidak tersedia.")
        : depth ? "Echo sounder, di bawah transduser · " + timeWibSec(depth.at) : "Belum ada data echo sounder ≤ 10 menit."}</small>
    </div>
    <div className="dg-well dg-span2">
      <span>Cuaca{w.at ? " · " + timeWibSec(w.at) : ""}{simOn && <SimNmeaChip />}</span>
      <dl style={MINI_GRID}>
        <Mini k="Suhu udara" v={w.airTemp ? fmt(w.airTemp.value) + " °C" : "—"} />
        <Mini k="Kelembapan" v={w.humidity ? fmt(w.humidity.value, 0) + " %" : "—"} />
        <Mini k="Tekanan" v={w.pressure ? fmt(w.pressure.value) + " hPa" : "—"} />
        <Mini k={simOn ? "Angin sejati" : "Angin"} v={wind} />
      </dl>
      {simOn
        ? <small>Simulasi NMEA $WIMDA — bukan stasiun cuaca kapal; nilai sintetis, tidak disimpan.</small>
        : !hasWeather && <small>Belum ada data stasiun cuaca ≤ 10 menit.</small>}
    </div>
    {simOn && simNmea.length > 0 && <details className="dg-well dg-span2" style={RAW_BOX}>
      <summary style={RAW_SUMMARY}>Kalimat NMEA (simulasi)</summary>
      <ul style={RAW_LIST} aria-label="Kalimat NMEA simulasi terbaru per jenis">
        {simNmea.map(s => <li key={s.slice(0, 6)} style={RAW_ITEM}>{s}</li>)}
      </ul>
      <small style={{ display: "block", margin: "0 0 10px" }}>Dibuat di perangkat ini dan diurai dengan parser yang sama seperti ingest kapal; tidak dikirim ke server. $WIMWV (angin relatif) hanya ditampilkan di sini.</small>
    </details>}
    {!simOn && sensorsState === "error" && <p className="dg-note dg-span2">Data sensor tidak dapat dimuat saat ini; nilai ditampilkan “—”.</p>}
  </div>;
}

export default SensorReadout;
