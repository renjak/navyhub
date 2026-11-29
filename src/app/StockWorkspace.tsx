"use client";
import Portal from "./Portal";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import "./styles/stock.css";
import { STOCK_GROUPS, groupOf, isMainTank, type StockGroup, type StockGroupId } from "./stockGroups";
import { categoryLabel, dateId, depLabel, legacyText, nfId, purposeLabel, qtyUnit, statusLabel, todayWib } from "./displayId";
import { UNGROUPED, UNGROUPED_LABEL, canMoveItem, groupAllowed, itemAllowed, recorderName, type NewItemDraft, type StockAccess } from "./StockEditors";

/* Modul Stok & Logistik (tema dark glass). Tampilan per kelompok stok (stockGroups.ts), bukan per kelas.
   Penulisan data ada di StockEditors.tsx (tambah/ubah barang, catat masuk/keluar) dan di handler
   tangki/skoci page.tsx; saldo hanya berubah lewat catatan masuk/keluar yang dihitung database.
   Amunisi hanya tampil untuk akun yang berhak (kelas V); RLS tetap penentu akhir. Nilai kosong tampil "—". */

type Row = Record<string, any>;
type Props = {
  rows: Row[]; movements: Row[]; busy: boolean;
  search: string; setSearch: (v: string) => void;
  canOperate: boolean; canManage: boolean; canAccessClassV: boolean; allowedClasses?: string[];
  /** Departemen akun (OPS/SIN/EKA/LOG): tombol "Catat" hanya untuk barang yang boleh dicatat akun ini. */
  departmentCode?: string | null;
  /** Klien Supabase untuk mencari nama pencatat (profiles id → "pangkat nama"). */
  supabase?: any;
  /** Opsional: peta pencatat yang sudah dicari page.tsx; bila ada, pencarian sendiri dilewati. */
  recorders?: Record<string, string>;
  /** Tombol "Perbarui isi" tangki / "Isi liter" skoci. Bawaan canManage; samakan dengan syarat modal page.tsx. */
  canAdjustTanks?: boolean;
  /** Kelompok terpilih (id STOCK_GROUPS atau "_none"); nilai lama seperti "I" otomatis jatuh ke kelompok pertama. */
  selectedClass: string | null; setSelectedClass: (id: string) => void;
  onReload: () => void;
  onNewMovement: (itemId?: string) => void;
  onNewItem: (draft: NewItemDraft) => void;
  onEditItem: (item: Row) => void;
  onEditSupply: (item: Row) => void;
  onEditSkiff: (item: Row) => void;
  tank3d: ReactNode;
  editors: ReactNode;
  notice: string;
};
type Tab = { id: string; label: string; description: string; group: StockGroup | null };

const isLow = (r: Row) => Number(r.minimum_stock || 0) > 0 && Number(r.stock_ready || 0) <= Number(r.minimum_stock || 0);
const isSkiff = (r: Row) => !isMainTank(r) && /skoci|penyelamat/i.test(String(r.item_name || "") + " " + String(r.category || ""));
// kategori Inggris lama yang ditulis UI versi kelas ("Class IV · Damage Control") → nama Indonesia; data tidak diubah
const LEGACY_CLASS_CAT: Record<string, string> = { I: "Bahan Makanan", III: "Bahan Bakar", IV: "Pengendalian Kerusakan", V: "Amunisi", VIII: "Medis", IX: "Suku Cadang" };
const catText = (v: unknown) => { const m = /^class\s+(i|iii|iv|v|viii|ix)\b/i.exec(String(v ?? "").trim()); return m ? LEGACY_CLASS_CAT[m[1].toUpperCase()] : categoryLabel(v); };
const UNGROUPED_DESC = "Barang dengan kategori lama yang belum cocok dengan kelompok mana pun. Pilih Ubah untuk menentukan kelompoknya. Hanya terlihat oleh Admin dan Komandan.";

const svg = (d: ReactNode) => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const ICON: Record<string, ReactNode> = {
  bahan_bakar: svg(<path d="M12 3s6 6.4 6 11a6 6 0 0 1-12 0c0-4.6 6-11 6-11z" />),
  air_tawar: svg(<path d="M3 9c2 0 2-2 4.5-2S10 9 12 9s2-2 4.5-2S19 9 21 9M3 15c2 0 2-2 4.5-2s2.5 2 4.5 2 2-2 4.5-2 2.5 2 4.5 2" />),
  bahan_basah: svg(<><path d="M5 19c0-8 6-14 15-14 0 9-6 15-14 15" /><path d="M5 19l7-7" /></>),
  bahan_kering: svg(<><path d="M3 7l9-4 9 4v10l-9 4-9-4z" /><path d="M3 7l9 4 9-4M12 11v10" /></>),
  amunisi: svg(<><path d="M9 21V10c0-3 1.5-6 3-7 1.5 1 3 4 3 7v11z" /><path d="M9 15h6" /></>),
  medis: svg(<path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z" />),
  suku_cadang: svg(<><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></>),
  [UNGROUPED]: svg(<><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01" /></>),
};

export default function StockWorkspace(p: Props) {
  const { rows, movements, canManage, canOperate } = p;
  const access = useMemo<StockAccess>(() => ({ canManage, canAccessClassV: p.canAccessClassV, allowedClasses: p.allowedClasses }), [canManage, p.canAccessClassV, p.allowedClasses]);
  const [moveFilter, setMoveFilter] = useState<"all" | "inbound" | "outbound">("all");

  // kelompok per barang (diturunkan dari kategori + supply_class; tanpa kolom baru)
  const byGroup = useMemo(() => {
    const m: Record<string, Row[]> = {};
    for (const r of rows) { const k = groupOf(r) ?? UNGROUPED; (m[k] ||= []).push(r); }
    return m;
  }, [rows]);
  const visibleRows = useMemo(() => rows.filter(r => itemAllowed(r, access)), [rows, access]);
  const inGroup = (id: string) => (byGroup[id] || []).filter(r => itemAllowed(r, access));
  const activeRows = visibleRows.filter(r => r.is_active !== false);
  const lowCount = activeRows.filter(isLow).length;
  const accessible = STOCK_GROUPS.filter(g => groupAllowed(g, access));
  const filled = accessible.filter(g => inGroup(g.id).length).length;
  const ammoAllowed = groupAllowed("amunisi", access);
  const itemById = useMemo(() => Object.fromEntries(rows.map(r => [r.id, r])), [rows]);
  const month = todayWib().slice(0, 7);
  const movesMonth = movements.filter(m => String(m.movement_date || "").startsWith(month)).length;

  // tab: 7 kelompok (Amunisi hanya bila berhak) + "Belum dikelompokkan" untuk Admin/Komandan bila ada isinya
  const tabs: Tab[] = [
    ...STOCK_GROUPS.filter(g => !g.restricted || groupAllowed(g, access)).map(g => ({ id: g.id, label: g.label, description: g.description, group: g })),
    ...(canManage && (byGroup[UNGROUPED] || []).length ? [{ id: UNGROUPED, label: UNGROUPED_LABEL, description: UNGROUPED_DESC, group: null }] : []),
  ];
  const sel = tabs.find(t => t.id === p.selectedClass) || tabs[0];
  const locked = sel.group ? !groupAllowed(sel.group, access) : !canManage;
  const items = locked ? [] : inGroup(sel.id);
  const hsd = sel.id === "bahan_bakar" ? items.find(r => r.category === "BBM") : undefined;
  const skiff = sel.id === "bahan_bakar" ? items.find(isSkiff) : undefined;
  const water = sel.id === "air_tawar" ? items.find(r => r.category === "Air Tawar") : undefined;
  const special = [hsd, skiff, water].filter(Boolean) as Row[];
  const q = p.search.trim().toLowerCase();
  const regular = items.filter(r => !special.includes(r)).filter(r => !q || [r.item_code, r.item_name, r.category, r.brand, r.lot_no].some(v => String(v || "").toLowerCase().includes(q)));
  const moves = movements.filter(m => moveFilter === "all" || m.movement_type === moveFilter);
  const movable = (r: Row) => canOperate && canMoveItem(r, access, p.departmentCode);
  const canAdjust = p.canAdjustTanks ?? canManage;
  const newItem = (group: StockGroupId | null, extra: Partial<NewItemDraft> = {}) => p.onNewItem({ group, ...extra });

  // "Dicatat oleh": nama pencatat dari profiles (recorded_by → auth.users, jadi tidak bisa di-embed; kueri kedua)
  const [names, setNames] = useState<Record<string, string>>({});
  // id yang pencariannya gagal: tampil "—" (bukan "…" terus-menerus) dan dicoba lagi saat daftar catatan berubah
  const failedNames = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!p.supabase || p.recorders) return;
    const ids = Array.from(new Set(movements.map(m => m.recorded_by).filter(Boolean).map(String))).filter(id => !(id in names) || failedNames.current.has(id)).slice(0, 300);
    if (!ids.length) return;
    let alive = true;
    const giveUp = () => {
      for (const id of ids) failedNames.current.add(id);
      setNames(prev => { const next = { ...prev }; for (const id of ids) if (!next[id]) next[id] = ""; return next; });
    };
    (async () => {
      try {
        const { data, error } = await p.supabase.from("profiles").select("id,full_name,rank_title").in("id", ids);
        if (!alive) return;
        if (error) { giveUp(); return; }
        const found: Record<string, string> = {};
        for (const id of ids) { found[id] = ""; failedNames.current.delete(id); }
        for (const r of (data || []) as Row[]) found[String(r.id)] = recorderName(r);
        setNames(prev => ({ ...prev, ...found }));
      } catch { if (alive) giveUp(); }
    })();
    return () => { alive = false; };
  }, [movements, p.supabase, p.recorders]); // names sengaja bukan dependensi: hanya penyaring cache
  const recorder = (id: unknown) => {
    const k = String(id ?? "");
    if (!k) return "—";
    const v = p.recorders ? p.recorders[k] : names[k];
    if (v === undefined) return p.supabase && !p.recorders ? "…" : "—";
    return v || "—";
  };

  const supplyCard = (r: Row | undefined, title: string, kicker: string, kind: "tank" | "skiff") => {
    const unit = String(r?.unit_of_measure || "liter");
    const qty = Number(r?.stock_ready || 0), cap = Number(r?.capacity_liters || 0);
    const pct = r && cap > 0 && kind === "tank" ? Math.max(0, Math.min(100, Math.round((qty / cap) * 100))) : null;
    const tone = pct === null ? "var(--dg-info)" : pct < 15 ? "var(--dg-bad)" : pct < 30 ? "var(--dg-warn)" : "var(--dg-ok)";
    return <div className="dg-well dg-supply" key={title}>
      <span>{kicker}</span>
      <b className="dg-h">{title}</b>
      <div className="dg-supply-qty"><strong className="dg-h">{r ? nfId(qty, 2) : "—"}</strong><small>{r ? unit + " tersedia" : "belum ada data"}</small></div>
      {kind === "tank" && <><div className="dg-bar"><i style={{ width: (pct ?? 0) + "%", background: tone }} /></div><small>{pct === null ? "—" : pct + "%"} · kapasitas {r && cap ? qtyUnit(cap, unit) : "—"}</small></>}
      {kind === "skiff" && <small>Dicatat dalam liter aktual, tanpa persentase kapasitas.</small>}
      {r && (canAdjust || movable(r)) && <div className="dg-btn-row dg-stk-supply-actions">
        {canAdjust && <button type="button" className="dg-btn" onClick={() => (kind === "skiff" ? p.onEditSkiff(r) : p.onEditSupply(r))}>{kind === "skiff" ? "Isi liter" : "Perbarui isi"}</button>}
        {movable(r) && <button type="button" className="dg-btn" onClick={() => p.onNewMovement(r.id)}>Catat masuk/keluar</button>}
      </div>}
      {canManage && !r && kind === "skiff" && <button type="button" className="dg-btn" onClick={() => newItem("bahan_bakar", { item_code: "BBM-SKOCI", item_name: "Bahan Bakar Skoci", category: "Bahan Bakar Skoci", unit_of_measure: "Liter" })}>Tambah data BBM skoci</button>}
    </div>;
  };

  return <div className="dg-stock dg-stk">
    <section className="dg-titlebar">
      <div><div className="dg-eyebrow">Logistik · KRI ALAMANG-644</div><h1 className="dg-h">Stok &amp; Logistik</h1><p>Saldo dihitung otomatis dari catatan masuk/keluar. Data mengikuti hak akses akun ini.</p></div>
      <div className="dg-btn-row dg-stock-actions">
        {canOperate && <button type="button" className="dg-btn dg-btn-accent" onClick={() => p.onNewMovement()}>+ Catat masuk/keluar</button>}
        {canManage && <button type="button" className="dg-btn" onClick={() => newItem(sel.group ? sel.group.id : null)}>+ Tambah barang</button>}
        <button type="button" className="dg-btn" onClick={p.onReload} disabled={p.busy}>{p.busy ? "Memuat…" : "Muat ulang"}</button>
      </div>
    </section>

    {p.notice && <p className="dg-note dg-notice" role="status">{p.notice}</p>}
    <Portal>{p.editors}</Portal>

    <section className="dg-row dg-kpis">
      <div className="dg-glass dg-card dg-kpi"><span>Barang aktif</span><b className="dg-h">{nfId(activeRows.length)}</b><small>{filled} dari {accessible.length} kelompok terisi</small></div>
      <div className={"dg-glass dg-card dg-kpi" + (lowCount ? " is-warn" : "")}><span>Stok menipis</span><b className="dg-h">{nfId(lowCount)}</b><small>sisa siap ≤ stok minimum</small></div>
      <div className="dg-glass dg-card dg-kpi"><span>Catatan bulan ini</span><b className="dg-h">{nfId(movesMonth)}</b><small>dari {nfId(movements.length)} catatan terakhir</small></div>
      {ammoAllowed
        ? <div className="dg-glass dg-card dg-kpi"><span>Amunisi</span><b className="dg-h">{nfId(inGroup("amunisi").length)}</b><small>barang · akses terbatas</small></div>
        : <div className="dg-glass dg-card dg-kpi"><span>Kelompok tersedia</span><b className="dg-h">{nfId(accessible.length)}</b><small>sesuai hak akses akun ini</small></div>}
    </section>

    {p.tank3d}

    <section className="dg-glass dg-card">
      <div className="dg-card-head"><div><div className="dg-eyebrow">Kelompok stok</div><h2 className="dg-h dg-card-title">Persediaan per kelompok</h2></div></div>
      <div className="dg-class-picker dg-stk-groups" role="tablist" aria-label="Kelompok stok">
        {tabs.map(t => {
          const lock = t.group ? !groupAllowed(t.group, access) : false, list = lock ? [] : inGroup(t.id), low = list.some(r => r.is_active !== false && isLow(r));
          return <button type="button" role="tab" key={t.id} aria-selected={sel.id === t.id} onClick={() => p.setSelectedClass(t.id)} className={(low ? "is-warn" : "") + (t.group ? "" : " is-none")}>
            <span className="dg-class-id">{ICON[t.id]}</span>
            <span className="dg-class-text"><b>{t.label}</b><small>{lock ? "Tidak tersedia" : list.length ? `${nfId(list.length)} barang${low ? " · stok menipis" : ""}` : "Kosong"}</small></span>
          </button>;
        })}
      </div>

      <div className="dg-class-detail" key={sel.id}>
        <div className="dg-card-head">
          <div><div className="dg-eyebrow">Kelompok · {sel.label}</div><h3 className="dg-h dg-card-title">{sel.description}</h3>
            {sel.group?.restricted && <div className="dg-chips"><span>Akses terbatas: hanya Admin, Komandan dan akun berizin</span></div>}</div>
          {canManage && !locked && sel.group && <button type="button" className="dg-btn" onClick={() => newItem(sel.group!.id)}>+ Tambah barang {sel.label}</button>}
        </div>

        {locked ? <div className="dg-empty"><b>{sel.label} tidak tersedia untuk akun ini.</b><span>Minta Admin menambahkan kelompok ini ke akses stok Anda.</span></div> : <>
          {(sel.id === "bahan_bakar" || sel.id === "air_tawar") && <div className="dg-supply-grid">
            {sel.id === "air_tawar" && supplyCard(water, "Air Tawar", "Tangki air tawar kapal", "tank")}
            {sel.id === "bahan_bakar" && supplyCard(hsd, "HSD · BBM utama", "Tangki bahan bakar · penggerak utama", "tank")}
            {sel.id === "bahan_bakar" && supplyCard(skiff, "BBM Skoci", "Skoci penyelamat", "skiff")}
          </div>}
          <label className="dg-search dg-stock-search"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg><input value={p.search} onChange={e => p.setSearch(e.target.value)} placeholder="Cari barang (kode, nama, merek, lot)…" aria-label="Cari barang" /></label>
          {regular.length ? <div className="table-wrap dg-table dg-stk-items"><table><thead><tr><th>Kode</th><th>Nama barang</th><th className="num">Siap</th><th className="num">Tidak siap</th><th className="num">Minimum</th><th>Status</th>{(canManage || canOperate) && <th><span className="dg-sr">Aksi</span></th>}</tr></thead>
            <tbody>{regular.map(r => {
              const off = r.is_active === false, low = !off && isLow(r), cat = catText(r.category);
              return <tr key={r.id} className={(low ? "is-low" : "") + (off ? " is-off" : "")}>
                <td className="mono" data-label="Kode">{r.item_code || "—"}</td>
                <td data-label="Nama barang"><b>{legacyText(r.item_name) || "—"}</b><small>{[cat !== sel.label && cat, r.brand, r.lot_no && "Lot " + r.lot_no, r.department_code && depLabel(r.department_code)].filter(Boolean).join(" · ")}</small></td>
                <td className="num" data-label="Siap">{qtyUnit(r.stock_ready, r.unit_of_measure)}</td>
                <td className="num" data-label="Tidak siap">{isMainTank(r) ? "—" : qtyUnit(r.stock_unready, r.unit_of_measure)}</td>
                <td className="num" data-label="Minimum">{qtyUnit(r.minimum_stock, r.unit_of_measure)}</td>
                <td data-label="Status"><span className={"dg-pill " + (low ? "dg-pill-stale" : "dg-pill-none")}><i />{off ? "Nonaktif" : low ? "Menipis" : "Tercatat"}</span></td>
                {(canManage || canOperate) && <td className="dg-row-actions">{movable(r) && <button type="button" className="dg-btn" onClick={() => p.onNewMovement(r.id)}>Catat</button>}{canManage && <button type="button" className="dg-btn" onClick={() => p.onEditItem(r)}>Ubah</button>}</td>}
              </tr>;
            })}</tbody></table></div>
            : <div className="dg-empty"><b>{q ? "Tidak ada barang yang cocok." : special.length ? "Belum ada barang lain di kelompok ini." : "Belum ada barang di kelompok ini."}</b><span>{q ? "Coba kata kunci lain." : canManage && sel.group ? "Tambahkan lewat tombol Tambah barang." : "Tidak ada data contoh yang ditampilkan."}</span></div>}
        </>}
      </div>
    </section>

    <section className="dg-glass dg-card">
      <div className="dg-card-head">
        <div><div className="dg-eyebrow">Riwayat</div><h2 className="dg-h dg-card-title">Catatan masuk/keluar</h2><div className="dg-sub">100 catatan terakhir. Saldo diperbarui otomatis oleh database.</div></div>
        <div role="group" aria-label="Jenis catatan" className="dg-seg dg-seg-sm">{([["all", "Semua"], ["inbound", "Masuk"], ["outbound", "Keluar"]] as const).map(([k, l]) => <button type="button" key={k} aria-pressed={moveFilter === k} onClick={() => setMoveFilter(k)}>{l}</button>)}</div>
      </div>
      {moves.length ? <ul className="dg-stk-moves">{moves.map(m => {
        const it = itemById[m.item_id], kind = String(m.movement_type || ""), unit = it?.unit_of_measure;
        const extra = [
          m.movement_purpose && "Keperluan: " + purposeLabel(m.movement_purpose),
          m.reference_no && "Ref. " + m.reference_no,
          m.condition_status && m.condition_status !== "not_applicable" && "Kondisi: " + statusLabel(m.condition_status),
          m.notes && legacyText(m.notes),
        ].filter(Boolean) as string[];
        return <li key={m.id} className={"dg-stk-move is-" + (kind || "none")}>
          <p className="dg-stk-move-line"><span className="dg-stk-move-parts">
            {/* setiap bagian diawali pemisah "·"; pemisah di awal baris tersembunyi (lihat stock.css), jadi
                baris yang terlipat tidak menyisakan titik menggantung. Spasi menjaga teks untuk pembaca layar. */}
            <span className="dg-stk-part"><span className="dg-stk-sep" aria-hidden="true">·</span><span className={"dg-pill " + (kind === "inbound" ? "dg-pill-live" : kind === "outbound" ? "dg-pill-proxy" : "dg-pill-none")}><i />{statusLabel(kind)}</span></span>{" "}
            <span className="dg-stk-part"><span className="dg-stk-sep" aria-hidden="true">·</span><b className="dg-stk-qtytext">{qtyUnit(m.quantity, unit)}</b></span>{" "}
            <span className="dg-stk-part dg-stk-item"><span className="dg-stk-sep" aria-hidden="true">·</span>{legacyText(it?.item_name) || "—"}</span>{" "}
            <span className="dg-stk-part"><span className="dg-stk-sep" aria-hidden="true">·</span>Dicatat oleh <b>{recorder(m.recorded_by)}</b></span>{" "}
            <span className="dg-stk-part"><span className="dg-stk-sep" aria-hidden="true">·</span><time dateTime={m.movement_date || undefined}>{dateId(m.movement_date)}</time></span>
          </span></p>
          {extra.length > 0 && <small>{extra.join(" · ")}</small>}
        </li>;
      })}</ul>
        : <div className="dg-empty"><b>Belum ada catatan{moveFilter !== "all" ? " untuk filter ini" : ""}.</b></div>}
    </section>
  </div>;
}
