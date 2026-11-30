"use client";
import { useMemo, type CSSProperties } from "react";
import { haluanView, useNav, timeWibSec } from "./NavRuntime";

/* Sensor onboard (Versi 2.1.5): kartu ringkas Haluan (Gyro), Kedalaman dan Cuaca.
   Data nyata hanya dari public.vessel_sensor_readings (ditulis oleh ingest perangkat keras onboard); tidak ada nilai
   karangan. Haluan: gyro ≤ 120 detik, selain itu "—" (COG bukan haluan). Kedalaman dan cuaca: ≤ 10 menit, selain itu "—".
   Simulasi NMEA (DELTA D3): selama "Simulasi navigasi" berjalan dan permukaan ini mengizinkan simulasi (allowSim),
   kartu menampilkan nilai hasil uraian kalimat NMEA simulasi dari NavRuntime (simSensors) dengan label teks
   "SIMULASI NMEA". Nilai simulasi hanya di memori, tidak pernah disimpan.
   2.1.6 (keputusan pemilik): saat simulasi tidak ada catatan kecil di bawah nilai ("Simulasi NMEA $SDDPT/$SDDBT …",
   "Simulasi NMEA $WIMDA …") dan tidak ada daftar lipat kalimat NMEA mentah; chip "SIMULASI NMEA" tetap. Catatan data
   nyata (echo sounder, "Belum ada data … ≤ 10 menit") tidak berubah.
   Memakai kelas dark-glass yang sudah ada (dg-grid2, dg-well, dg-span2, dg-note, dg-pill); tanpa CSS baru.
   Dipasang di dalam NavRuntimeProvider. */

const fmt = (v: number, digits = 1) => v.toLocaleString("id-ID", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const deg3 = (v: number) => String(((Math.round(v) % 360) + 360) % 360).padStart(3, "0") + "°";

const MINI_GRID: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(118px, 1fr))", gap: "8px 14px", margin: "6px 0 0" };
const MINI_ITEM: CSSProperties = { minWidth: 0 };
const MINI_KEY: CSSProperties = { margin: 0, fontSize: 12, color: "var(--dg-dim)" };
const MINI_VAL: CSSProperties = { margin: 0, fontSize: 16, fontWeight: 600, fontVariantNumeric: "tabular-nums", overflowWrap: "anywhere" };
const CHIP: CSSProperties = { display: "inline-flex", marginLeft: 6, padding: "0 8px", fontSize: 11, lineHeight: "18px", letterSpacing: ".04em", verticalAlign: "middle", whiteSpace: "nowrap" };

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
  const { sensors, sensorsState, sim, simSensors } = useNav();
  const simOn = allowSim && !!sim && !!simSensors;
  const haluan = useMemo(() => (allowSim ? haluanView(sim, sensors, simSensors) : haluanView(null, sensors)), [allowSim, sim, sensors, simSensors]);
  /* catatan kosong (haluan simulasi, 2.1.6) tidak dirender */
  const headingNote = haluan.kind === "none" ? "Belum ada data gyro ≤ 2 menit; COG bukan haluan." : haluan.note;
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
      {headingNote && <small>{headingNote}</small>}
    </div>}
    <div className={"dg-well" + (showHeading ? "" : " dg-span2")}>
      <span>Kedalaman{simOn && <SimNmeaChip />}</span>
      <b>{depth ? fmt(depth.value) + " m" : "—"}</b>
      {simOn
        ? (!depth && <small>Kalimat kedalaman simulasi tidak tersedia.</small>)
        : <small>{depth ? "Echo sounder, di bawah transduser · " + timeWibSec(depth.at) : "Belum ada data echo sounder ≤ 10 menit."}</small>}
    </div>
    <div className="dg-well dg-span2">
      <span>Cuaca{w.at ? " · " + timeWibSec(w.at) : ""}{simOn && <SimNmeaChip />}</span>
      <dl style={MINI_GRID}>
        <Mini k="Suhu udara" v={w.airTemp ? fmt(w.airTemp.value) + " °C" : "—"} />
        <Mini k="Kelembapan" v={w.humidity ? fmt(w.humidity.value, 0) + " %" : "—"} />
        <Mini k="Tekanan" v={w.pressure ? fmt(w.pressure.value) + " hPa" : "—"} />
        <Mini k={simOn ? "Angin sejati" : "Angin"} v={wind} />
      </dl>
      {!simOn && !hasWeather && <small>Belum ada data stasiun cuaca ≤ 10 menit.</small>}
    </div>
    {!simOn && sensorsState === "error" && <p className="dg-note dg-span2">Data sensor tidak dapat dimuat saat ini; nilai ditampilkan “—”.</p>}
  </div>;
}

export default SensorReadout;
