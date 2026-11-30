"use client";
import { useId, useState, type ReactNode } from "react";
import Readiness, { OpsTabs, takeOpsTab, type OpsProps } from "./Readiness";
import "./styles/ops.css";

/* Kondisi Teknis — tab modul (Versi 2.1.6): "Kerusakan & Aset" | "Laporan Kesiapan".
   Dipindahkan dari Liferafts.tsx. Tab "Rakit Penolong" dihapus atas keputusan pemilik (30 Nov 2026), termasuk tabel
   public.liferafts (migrasi 20261130140000_v216_drop_resupply_liferafts.sql, dipasang saat rilis 2.1.6).
   `maint` = elemen MaintenanceWorkspace yang sudah ada (tidak diubah). Ubin dasbor "Kesiapan Kapal" membuka tab
   Laporan Kesiapan lewat requestOpsTab("NAVYMAINT", "kesiapan"). */

type MaintTab = "aset" | "kesiapan";
const MAINT_TABS = [
  ["aset", "Kerusakan & Aset", "Daftar aset, laporan kerusakan, model 3D"],
  ["kesiapan", "Laporan Kesiapan", "Departemen → Komandan"],
] as const;

export default function KondisiTeknisTabs({ maint, ...p }: OpsProps & { maint: ReactNode }) {
  const [tab, setTab] = useState<MaintTab>(() => (takeOpsTab("NAVYMAINT") === "kesiapan" ? "kesiapan" : "aset"));
  const base = useId().replace(/:/g, "");
  return <div className="dg-ops-module">
    <OpsTabs label="Bagian Kondisi Teknis" tabs={MAINT_TABS} value={tab} onChange={setTab} idBase={base} />
    <div role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-tab-${tab}`} className="dg-ops-panel">
      {tab === "aset" ? maint : <Readiness {...p} />}
    </div>
  </div>;
}
