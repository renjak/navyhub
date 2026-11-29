"use client";
import Portal from "./Portal";
import { useMemo, useState } from "react";
import { PARTS, assetCode } from "./vessel3d/data";
import { CONDITIONS, conditionLabel, conditionRank, dateId, legacyText, statusLabel, todayWib } from "./displayId";
import "./styles/maint.css";

/* Modul Kondisi Teknis (id internal NAVYMAINT) — tampilan dark glass. Hanya presentasi: laporan,
   perubahan aset dan status lewat handler host (MaintenanceEditors / page.tsx; status tetap hanya
   Admin/Komandan). Nilai kosong tampil "—". Kondisi aset ditampilkan lewat conditionLabel(),
   status lewat statusLabel(); teks lama berbahasa Inggris lewat legacyText(). */

type Row = Record<string, any>;
type Section = "ALL" | "SEWACO" | "PLATFORM";
type Props = {
  assets: Row[]; faults: Row[]; busy: boolean;
  section: Section; setSection: (s: Section) => void;
  search: string; setSearch: (v: string) => void;
  canOperate: boolean; canManage: boolean;
  onReload: () => void;
  onReportFault: () => void;
  onAddAsset: () => void;
  onEditAsset: (r: Row) => void;
  onStatus: (r: Row, status: string) => void;
  onShowOnShip: (partId: string) => void;
  ship3d: React.ReactNode;
  editors: React.ReactNode;
  notice: string;
};

const STATUSES = ["reported", "in_progress", "completed", "deferred"] as const;
const PILL: Record<string, string> = { reported: "dg-pill-stale", in_progress: "dg-pill-proxy", completed: "dg-pill-live", deferred: "dg-pill-none" };
const OPEN = ["reported", "in_progress"];
/** Label + kelas pill kondisi aset. Teks tak dikenal tampil apa adanya dengan pill abu-abu. */
const condPill = (v: unknown): [string, string] => {
  const label = conditionLabel(v);
  if (!(CONDITIONS as readonly string[]).includes(label)) return [label, "dg-pill-none"];
  const r = conditionRank(label);
  return [label, r >= 3 ? "dg-pill-bad" : r >= 1 ? "dg-pill-stale" : "dg-pill-live"];
};
const PRIO = /^Prioritas (rendah|sedang|tinggi):\s*/i;
const TAG = /^\[(3D-[A-Z0-9]+)\]\s*/i;
const CODE2PART: Record<string, (typeof PARTS)[number]> = Object.fromEntries(PARTS.map(p => [assetCode(p).toUpperCase(), p]));
const subOf = (category: any): "SEWACO" | "PLATFORM" => (String(category || "").toUpperCase().includes("PLATFORM") ? "PLATFORM" : "SEWACO");
const fmtDate = (d: unknown) => (d ? dateId(String(d).slice(0, 10)) : "—");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

export default function MaintenanceWorkspace(p: Props) {
  const { assets, faults, canManage, canOperate, section } = p;
  const [faultView, setFaultView] = useState<"open" | "all">("open");
  const assetById = useMemo(() => Object.fromEntries(assets.map(a => [a.id, a])), [assets]);

  const enriched = useMemo(() => faults.map((f): Row => {
    const desc = String(f.issue_description || ""), m = TAG.exec(desc);
    const asset = f.asset_id ? assetById[f.asset_id] : undefined;
    const part = (m ? CODE2PART[m[1].toUpperCase()] : undefined) ?? (asset ? CODE2PART[String(asset.asset_code || "").toUpperCase()] : undefined);
    const sub: "SEWACO" | "PLATFORM" | null = asset ? subOf(asset.category) : part ? part.cat : null;
    const body = m ? desc.slice(m[0].length) : desc;
    let text = legacyText(m && body.includes(" — ") ? body.slice(body.indexOf(" — ") + 3) : body).trim();
    const pm = PRIO.exec(text), prio = pm ? pm[1].toLowerCase() : null;
    if (pm) text = text.slice(pm[0].length);
    return { ...f, _text: text, _prio: prio, _part: part, _asset: asset, _sub: sub };
  }), [faults, assetById]);

  const q = p.search.trim().toLowerCase();
  const inSection = (s: string | null) => section === "ALL" || s === section || s === null;
  const faultList = enriched
    .filter(f => inSection(f._sub))
    .filter(f => faultView === "all" || OPEN.includes(f.status))
    .filter(f => !q || [f._text, f._asset?.asset_name, f._asset?.asset_code, f._part?.n, f.action_taken].some(v => String(v || "").toLowerCase().includes(q)));
  const assetList = assets
    .filter(a => section === "ALL" || subOf(a.category) === section)
    .filter(a => !q || [a.asset_code, a.asset_name, a.location_label, conditionLabel(a.condition_label)].some(v => String(v || "").toLowerCase().includes(q)));

  const open = enriched.filter(f => OPEN.includes(f.status));
  const month = todayWib().slice(0, 7);
  const doneMonth = enriched.filter(f => f.status === "completed" && String(f.completed_at || f.updated_at || "").slice(0, 7) === month).length;
  const attention = assets.filter(a => conditionRank(a.condition_label) > 0).length;
  /** Laporan terbuka untuk aset: tertaut lewat asset_id, atau laporan 3D lama yang hanya punya tag [3D-…]. */
  const openFor = (a: Row) => { const code = String(a.asset_code || "").toUpperCase(); return open.filter(f => f.asset_id === a.id || (!f.asset_id && f._part && assetCode(f._part).toUpperCase() === code)).length; };
  const countSub = (s: "SEWACO" | "PLATFORM") => ({ assets: assets.filter(a => subOf(a.category) === s).length, open: open.filter(f => f._sub === s).length });
  const sew = countSub("SEWACO"), plat = countSub("PLATFORM");

  return <div className="dg-maint">
    <section className="dg-titlebar">
      <div><div className="dg-eyebrow">Teknik · KRI ALAMANG-644</div><h1 className="dg-h">Kondisi Teknis</h1><p>Laporan kerusakan, daftar aset dan kesiapan teknis. Data mengikuti hak akses akun ini.</p></div>
      <div className="dg-btn-row dg-stock-actions">
        {canOperate && <button type="button" className="dg-btn dg-btn-accent" onClick={p.onReportFault}>+ Laporkan kerusakan</button>}
        {canManage && <button type="button" className="dg-btn" onClick={p.onAddAsset}>+ Tambah aset</button>}
        <button type="button" className="dg-btn" onClick={p.onReload} disabled={p.busy}>{p.busy ? "Memuat…" : "Muat ulang"}</button>
      </div>
    </section>

    {p.notice && <p className="dg-note dg-notice" role="status">{p.notice}</p>}
    <Portal>{p.editors}</Portal>

    <section className="dg-row dg-kpis">
      <div className={"dg-glass dg-card dg-kpi" + (open.length ? " is-warn" : "")}><span>Kerusakan terbuka</span><b className="dg-h">{open.length}</b><small>{open.filter(f => f.status === "in_progress").length} sedang dikerjakan</small></div>
      <div className="dg-glass dg-card dg-kpi"><span>Selesai bulan ini</span><b className="dg-h">{doneMonth}</b><small>dari {faults.length} laporan terakhir</small></div>
      <div className="dg-glass dg-card dg-kpi"><span>Aset terdaftar</span><b className="dg-h">{assets.length}</b><small>SEWACO {sew.assets} · PLATFORM {plat.assets}</small></div>
      <div className={"dg-glass dg-card dg-kpi" + (attention ? " is-warn" : "")}><span>Aset perlu perhatian</span><b className="dg-h">{attention}</b><small>kondisi selain Baik</small></div>
    </section>

    {p.ship3d}

    <div role="tablist" aria-label="Subsistem" className="dg-class-picker dg-sub-picker">
      {([["ALL", "Semua subsistem", `${assets.length} aset · ${open.length} terbuka`], ["SEWACO", "SEWACO", `Sensor, senjata & komando · ${sew.assets} aset · ${sew.open} terbuka`], ["PLATFORM", "PLATFORM", `Lambung, propulsi & permesinan bantu · ${plat.assets} aset · ${plat.open} terbuka`]] as Array<[Section, string, string]>).map(([id, label, sub]) =>
        <button type="button" role="tab" key={id} aria-selected={section === id} onClick={() => p.setSection(id)} className={id !== "ALL" && (id === "SEWACO" ? sew.open : plat.open) ? "is-warn" : ""}>
          <span className="dg-class-id dg-h">{id === "ALL" ? "∑" : id[0]}</span>
          <span className="dg-class-text"><b>{label}</b><small>{sub}</small></span>
        </button>)}
    </div>

    <label className="dg-search dg-stock-search"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg><input value={p.search} onChange={e => p.setSearch(e.target.value)} placeholder="Cari kerusakan dan aset (uraian, kode, nama, lokasi)…" aria-label="Cari kerusakan dan aset" /></label>

    <section className="dg-glass dg-card">
      <div className="dg-card-head">
        <div><div className="dg-eyebrow">Laporan kerusakan</div><h2 className="dg-h dg-card-title">{faultView === "open" ? "Kerusakan terbuka" : "Semua laporan kerusakan"}</h2><div className="dg-sub">200 laporan terakhir. {canManage ? "Ubah status dari setiap laporan." : "Hanya Admin atau Komandan yang dapat mengubah status."}</div></div>
        <div role="group" aria-label="Saring laporan" className="dg-seg dg-seg-sm">{([["open", "Terbuka"], ["all", "Semua"]] as const).map(([k, l]) => <button type="button" key={k} aria-pressed={faultView === k} onClick={() => setFaultView(k)}>{l}</button>)}</div>
      </div>
      {faultList.length ? <ul className="dg-faults" key={faultView + section}>{faultList.map(f => <li key={f.id} className={"dg-fault is-" + (f.status || "reported")}>
        <div className="dg-fault-main">
          <div className="dg-fault-top">
            <span className={"dg-pill " + (PILL[f.status] || "dg-pill-none")}><i />{statusLabel(f.status)}</span>
            <small>{fmtDate(f.report_date)}{f._sub ? " · " + f._sub : ""}{f._prio && <> · <span className={"mt-prio-tag is-" + f._prio}>Prioritas {cap(f._prio)}</span></>}</small>
          </div>
          <b>{f._part ? f._part.n : f._asset ? f._asset.asset_name : "Tidak tertaut ke bagian kapal"}</b>
          <p>{f._text || "—"}</p>
          {(f._asset || f.action_taken || f.completed_at) && <small>{[f._asset && `Aset ${f._asset.asset_code || ""} ${f._asset.asset_name || ""}`.trim() + " · " + conditionLabel(f._asset.condition_label), f.action_taken && "Tindakan: " + legacyText(f.action_taken), f.completed_at && "Selesai " + fmtDate(f.completed_at)].filter(Boolean).join(" · ")}</small>}
        </div>
        <div className="dg-fault-actions">
          {f._part && <button type="button" className="dg-btn" onClick={() => p.onShowOnShip(f._part!.id)}>Lihat di kapal</button>}
          {canManage && <label className="dg-sr-wrap"><span className="dg-sr">Ubah status</span><select value={f.status} onChange={e => p.onStatus(f, e.target.value)}>{STATUSES.map(v => <option key={v} value={v}>{statusLabel(v)}</option>)}</select></label>}
        </div>
      </li>)}</ul> : <div className="dg-empty"><b>{faultView === "open" ? "Tidak ada kerusakan terbuka" : "Belum ada laporan kerusakan"}{section !== "ALL" ? " di " + section : ""}{q ? " yang cocok dengan pencarian" : ""}.</b><span>{canOperate ? "Gunakan “+ Laporkan kerusakan” atau pilih bagian kapal pada model 3D." : "Belum ada yang dapat ditampilkan."}</span></div>}
    </section>

    <section className="dg-glass dg-card">
      <div className="dg-card-head"><div><div className="dg-eyebrow">Daftar aset</div><h2 className="dg-h dg-card-title">{section === "ALL" ? "Semua aset" : "Aset " + section}</h2><div className="dg-sub">{canManage ? "Kondisi naik otomatis saat kerusakan dilaporkan. Di tampilan Geladak model 3D Anda dapat memilih ruangan sebagai lokasi aset." : "Hanya baca untuk akun ini. Kondisi naik otomatis saat kerusakan dilaporkan."}</div></div></div>
      {assetList.length ? <div className="table-wrap dg-table"><table><thead><tr><th>Kode</th><th>Aset</th><th>Subsistem</th><th>Lokasi</th><th>Kondisi</th><th className="num">Kerusakan terbuka</th>{canManage && <th><span className="dg-sr">Aksi</span></th>}</tr></thead>
        <tbody>{assetList.map(a => { const c = condPill(a.condition_label); const n = openFor(a); return <tr key={a.id} className={conditionRank(a.condition_label) > 0 ? "is-low" : ""}>
          <td className="mono">{a.asset_code || "—"}</td>
          <td><b>{a.asset_name || "—"}</b>{a.is_active === false && <small>Tidak aktif</small>}</td>
          <td>{subOf(a.category)}</td>
          <td>{a.location_label || "—"}</td>
          <td><span className={"dg-pill " + c[1]}><i />{c[0]}</span></td>
          <td className="num">{n || "—"}</td>
          {canManage && <td className="dg-row-actions"><button type="button" className="dg-btn" onClick={() => p.onEditAsset(a)} aria-label={"Ubah aset " + (a.asset_code || a.asset_name || "")}>Ubah</button></td>}
        </tr>; })}</tbody></table></div>
        : <div className="dg-empty"><b>{q ? "Tidak ada aset yang cocok dengan pencarian." : "Belum ada aset terdaftar" + (section !== "ALL" ? " di " + section : "") + "."}</b><span>{canManage ? "Gunakan “+ Tambah aset” untuk mendaftarkan peralatan, atau laporkan kerusakan dari model 3D (aset bagian kapal dibuat otomatis)." : "Tidak ada data contoh yang ditampilkan."}</span></div>}
    </section>
  </div>;
}
