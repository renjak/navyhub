"use client";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { OPS_DEPTS, OpsConfirm, OpsDialog, OpsTabs, SeedChip, atWib, isDateKey, isMissingTable, takeOpsTab, who, type OpsProps } from "./Readiness";
import { byFocusId, useFocusAfterReload } from "./focusReturn";
import { IS_WEB_DEMO } from "./demo/mode";
import { dateId, depLabel, friendlyError, nfId, todayWib } from "./displayId";
import { isMainTank } from "./stockGroups";
import "./styles/ops.css";

/* Stok & Logistik · Rencana Bekal Ulang (Versi 2.1.5) — tabel public.resupply_plans + public.resupply_plan_items.
   - Penyusun ("pengelola rencana") departemen D: Admin; atau akun non-peninjau yang menjadi Kepala Departemen D atau
     berasal dari DEPLOG (LOG mengelola rencana semua departemen). Cermin private.can_manage_resupply; RLS tetap penentu.
   - "Buat rencana" menyusun baris otomatis dari persediaan departemen yang terlihat oleh akun ini:
       stok < stok minimum            → diminta = minimum − stok
       tangki (BBM / Air Tawar) < 70% → diminta = kapasitas − stok
     Setiap baris dapat diubah/dihapus, baris manual boleh ditambah. Jumlah tidak pernah dikarang: hanya dihitung dari
     nilai stok nyata atau diketik pengguna; tanpa data, daftar kosong.
   - Draf → "Ajukan ke Komandan" → Komandan/Admin "Disetujui Komandan" → rencana dan barisnya terkunci (trigger DB).
   - "Tarik kembali" (diajukan → draf) selama belum disetujui: akun yang sama dengan yang berhak mengajukan rencana itu
     (pengelola rencana departemennya). Baris dapat diubah lagi karena rencana kembali berstatus draf.
   - Bila tabel belum ada (sebelum migrasi), modul menampilkan pesan dan tidak mengarang data. */

type Row = Record<string, any>;
type Plan = {
  id: string; department_code: string; plan_date: string; title: string | null; notes: string | null; status: "draf" | "diajukan" | "disetujui";
  created_by: string; created_by_name: string | null; created_at: string; updated_at: string; submitted_by_name: string | null; submitted_at: string | null;
  approved_by_name: string | null; approved_at: string | null; commander_note: string | null; is_seed?: boolean | null;
};
/** Baris di penyunting: angka stok tetap angka (atau null), jumlah diminta berupa teks isian. */
export type DraftLine = {
  key: string; id?: string; item_id: string | null; item_code?: string | null; item_name: string; unit_of_measure: string | null; supply_class: string | null;
  current_qty: number | null; minimum_qty: number | null; capacity_qty: number | null; requested: string; notes: string;
};
type Props = OpsProps & { canAccessClassV?: boolean };

/* is_seed hanya ada di database demo (rencana contoh tidak dapat dihapus); kueri produksi tidak berubah. */
const PLAN_COLS = "id,department_code,plan_date,title,notes,status,created_by,created_by_name,created_at,updated_at,submitted_by_name,submitted_at,approved_by_name,approved_at,commander_note" + (IS_WEB_DEMO ? ",is_seed" : "");
const LINE_COLS = "id,plan_id,item_id,item_name,unit_of_measure,supply_class,current_qty,minimum_qty,capacity_qty,requested_qty,notes,created_at";
const INV_COLS = "id,item_code,item_name,category,supply_class,department_code,unit_of_measure,stock_ready,minimum_stock,capacity_liters,is_active";
const INACTIVE = "Rencana bekal ulang belum aktif di database ini.";
const STATUS_TEXT: Record<string, string> = { draf: "Draf", diajukan: "Diajukan", disetujui: "Disetujui Komandan" };
const TANK_THRESHOLD = 0.7;

const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const round2 = (n: number) => Math.round(n * 100) / 100;
let keySeq = 0;
const newKey = () => `l${Date.now().toString(36)}${(keySeq++).toString(36)}`;
const planTitle = (p: Pick<Plan, "title" | "department_code">) => (p.title && p.title.trim() ? p.title.trim() : `Rencana Bekal Ulang ${depLabel(p.department_code)}`);
/** Rencana contoh di demo web (is_seed): tidak dapat dihapus, ditandai "Contoh". Di produksi selalu false. */
const isSeedPlan = (p: Pick<Plan, "is_seed"> | null | undefined) => IS_WEB_DEMO && p?.is_seed === true;

/** Hak akun (cermin private.can_manage_resupply dan persetujuan Komandan/Admin). Tarik kembali = canManage
    (akun yang berhak mengajukan rencana departemen itu). */
export function resupplyRights(p: Pick<OpsProps, "role" | "departmentCode" | "isDepartmentHead" | "viewer">) {
  const viewer = !!p.viewer || p.role === "viewer";
  const dept = String(p.departmentCode ?? "").toUpperCase();
  const admin = !viewer && p.role === "admin";
  const canManage = (d: string) => admin || (!viewer && ["commander", "officer", "operator"].includes(p.role) && (dept === "LOG" || (!!p.isDepartmentHead && dept === d)));
  return { canManage, canApprove: !viewer && (p.role === "admin" || p.role === "commander"), depts: OPS_DEPTS.filter(canManage) as string[] };
}

/** Baris otomatis dari persediaan departemen `dept` (hanya nilai stok nyata; tanpa data → []). */
export function draftResupplyLines(items: Row[], dept: string): DraftLine[] {
  const out: DraftLine[] = [];
  for (const it of items) {
    if (it?.is_active === false || String(it?.department_code ?? "").toUpperCase() !== dept) continue;
    const stock = num(it.stock_ready), min = num(it.minimum_stock), cap = num(it.capacity_liters);
    if (stock === null || stock < 0) continue;
    const tank = isMainTank(it) && cap !== null && cap > 0;
    let requested: number | null = null;
    if (tank && stock / cap! < TANK_THRESHOLD) requested = cap! - stock;
    else if (min !== null && min > 0 && stock < min) requested = min - stock;
    if (requested === null || round2(requested) <= 0) continue;
    out.push({
      key: newKey(), item_id: String(it.id), item_code: it.item_code ?? null, item_name: String(it.item_name ?? "").trim() || String(it.item_code ?? "—"),
      unit_of_measure: it.unit_of_measure ? String(it.unit_of_measure) : null, supply_class: it.supply_class ? String(it.supply_class) : null,
      current_qty: stock, minimum_qty: min !== null && min > 0 ? min : null, capacity_qty: tank ? cap : null, requested: String(round2(requested)), notes: "",
    });
  }
  return out.sort((a, b) => a.item_name.localeCompare(b.item_name, "id"));
}

/** Alasan baris (dihitung dari angka tersimpan, bukan teks tersimpan). */
function lineReason(l: Pick<DraftLine, "item_id" | "current_qty" | "minimum_qty" | "capacity_qty">): string {
  if (l.capacity_qty && l.current_qty !== null) return `Tangki ${nfId(Math.round((l.current_qty / l.capacity_qty) * 100))}% dari kapasitas`;
  if (l.minimum_qty && l.current_qty !== null && l.current_qty < l.minimum_qty) return "Di bawah stok minimum";
  return l.item_id ? "Dipilih dari persediaan" : "Baris manual";
}

export default function Resupply(p: Props) {
  const { supabase: sb, unitId } = p;
  const rights = useMemo(() => resupplyRights(p), [p.role, p.departmentCode, p.isDepartmentHead, p.viewer]); // eslint-disable-line react-hooks/exhaustive-deps
  const [plans, setPlans] = useState<Plan[]>([]), [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true), [inactive, setInactive] = useState(false), [msg, setMsg] = useState("");
  const [filter, setFilter] = useState<"semua" | Plan["status"]>("semua");
  const [open, setOpen] = useState<Plan | "new" | null>(null);
  const [withdraw, setWithdraw] = useState<Plan | null>(null), [wBusy, setWBusy] = useState(false), [wErr, setWErr] = useState("");
  const noticeRef = useRef<HTMLParagraphElement | null>(null);
  /* fokus setelah aksi: tombol pembuka dapat hilang saat daftar dimuat ulang (focusReturn.ts) */
  const keepFocus = useFocusAfterReload(plans);
  const cardOrNotice = (id: unknown) => () => byFocusId(id) ?? noticeRef.current;

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await sb.from("resupply_plans").select(PLAN_COLS).eq("unit_id", unitId).order("plan_date", { ascending: false }).order("created_at", { ascending: false }).limit(100);
    if (error) { setLoading(false); setPlans([]); if (isMissingTable(error)) setInactive(true); else setMsg("Rencana bekal ulang gagal dimuat: " + friendlyError(error)); return; }
    setInactive(false);
    const list = (data || []) as Plan[];
    setPlans(list);
    if (list.length) {
      const r = await sb.from("resupply_plan_items").select("plan_id").in("plan_id", list.map(x => x.id)).limit(5000);
      /* kueri berhasil: rencana tanpa baris = 0 baris (bukan "—"); "— baris" hanya bila jumlah gagal dimuat */
      const m: Record<string, number> = Object.fromEntries(list.map(x => [x.id, 0]));
      for (const x of (r.error ? [] : r.data || []) as Row[]) m[x.plan_id] = (m[x.plan_id] || 0) + 1;
      setCounts(r.error ? {} : m);
    } else setCounts({});
    setLoading(false);
  }, [sb, unitId]);
  useEffect(() => { void load(); }, [load]);

  const runWithdraw = async () => {
    if (!withdraw || wBusy) return;
    const pl = withdraw;
    setWBusy(true); setWErr("");
    try {
      const { data, error } = await sb.from("resupply_plans").update({ status: "draf" }).eq("id", pl.id).eq("unit_id", unitId).eq("status", "diajukan").select("id");
      if (error) { setWErr("Rencana gagal ditarik kembali: " + friendlyError(error)); return; }
      if (!data?.length) { setWErr("Rencana tidak dapat ditarik kembali (sudah diproses atau Anda tidak berwenang)."); void load(); return; }
      keepFocus(cardOrNotice(pl.id));
      setWithdraw(null);
      setMsg(`${planTitle(pl)} ditarik kembali menjadi draf; baris rencana dapat diubah lagi.`);
      await load();
    } catch (e) { setWErr(friendlyError(e)); }
    finally { setWBusy(false); }
  };

  const shown = filter === "semua" ? plans : plans.filter(x => x.status === filter);
  const waiting = plans.filter(x => x.status === "diajukan").length;

  return <div className="dg-ops dg-ops-resupply">
    <section className="dg-glass dg-card">
      <div className="dg-card-head">
        <div>
          <div className="dg-eyebrow">Departemen / DEPLOG → Komandan</div>
          <h2 className="dg-h dg-card-title">Rencana Bekal Ulang</h2>
          <div className="dg-sub">Draf disusun otomatis dari stok di bawah minimum dan tangki di bawah 70%, lalu diubah dan diajukan ke Komandan.</div>
        </div>
        {rights.depts.length > 0 && !inactive && <button type="button" className="dg-btn dg-btn-accent" onClick={() => { setMsg(""); setOpen("new"); }}>+ Buat rencana</button>}
      </div>
      {!inactive && <div className="dg-ops-tools">
        <div role="group" aria-label="Saring status" className="dg-seg dg-seg-sm dg-ops-seg">
          {([["semua", "Semua"], ["draf", "Draf"], ["diajukan", `Diajukan${waiting ? ` (${waiting})` : ""}`], ["disetujui", "Disetujui"]] as const).map(([k, l]) =>
            <button type="button" key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}
        </div>
      </div>}
      {!inactive && !rights.depts.length && !rights.canApprove && <p className="dg-note">Rencana disusun oleh Kepala Departemen, akun DEPLOG atau Admin; akun ini hanya dapat membaca.</p>}
    </section>
    {msg && <p ref={noticeRef} className="dg-note dg-notice" role="status">{msg}</p>}
    {inactive ? <div className="dg-empty"><b>{INACTIVE}</b><span>Rencana akan tampil setelah migrasi versi 2.1.5 dipasang.</span></div>
      : loading && !plans.length ? <p className="dg-note">Memuat…</p>
      : !shown.length ? <div className="dg-empty"><b>{plans.length ? "Tidak ada rencana dengan status ini." : "Belum ada rencana bekal ulang."}</b>{!plans.length && rights.depts.length > 0 && <span>Pilih “Buat rencana” untuk menyusun draf dari stok departemen.</span>}</div>
      : <ul className="dg-ops-plans">{shown.map(pl => <li key={pl.id} className={"dg-glass dg-ops-plan is-" + pl.status} data-focus-id={pl.id}>
          <header className="dg-ops-rhead">
            <div><b>{planTitle(pl)}</b><small>{depLabel(pl.department_code)} · {dateId(pl.plan_date)} · {counts[pl.id] != null ? `${nfId(counts[pl.id])} baris` : "— baris"}{isSeedPlan(pl) && <SeedChip />}</small></div>
            <span className={"dg-ops-status is-" + pl.status}>{STATUS_TEXT[pl.status] ?? "—"}</span>
          </header>
          <ol className="dg-ops-chain" aria-label="Rantai rencana">
            <li className="is-done"><b>Draf</b><small>{who(pl.created_by_name)} · {atWib(pl.created_at)}</small></li>
            <li className={pl.submitted_at ? "is-done" : ""}><b>Diajukan</b><small>{pl.submitted_at ? `${who(pl.submitted_by_name)} · ${atWib(pl.submitted_at)}` : "—"}</small></li>
            <li className={pl.approved_at ? "is-done" : ""}><b>Disetujui Komandan</b><small>{pl.approved_at ? `${who(pl.approved_by_name)} · ${atWib(pl.approved_at)}` : "—"}</small></li>
          </ol>
          {pl.commander_note && <p className="dg-ops-cnote"><span>Catatan Komandan</span>{pl.commander_note}</p>}
          <div className="dg-ops-actions">
            <button type="button" className={"dg-btn" + ((pl.status === "draf" && rights.canManage(pl.department_code)) || (pl.status === "diajukan" && rights.canApprove) ? " dg-btn-accent" : "")} onClick={() => { setMsg(""); setOpen(pl); }}>
              {pl.status === "draf" && rights.canManage(pl.department_code) ? "Buka & ubah" : pl.status === "diajukan" && rights.canApprove ? "Periksa & setujui" : "Lihat"}</button>
            {pl.status === "diajukan" && rights.canManage(pl.department_code) && <button type="button" className="dg-btn" onClick={() => { setMsg(""); setWErr(""); setWithdraw(pl); }}
              aria-label={`Tarik kembali ${planTitle(pl)}`}>Tarik kembali</button>}
          </div>
        </li>)}</ul>}
    <p className="dg-foot">Jumlah diminta dihitung dari saldo stok dan kapasitas tangki yang tercatat, atau diketik penyusun. “—” berarti belum ada data.</p>

    {open && <PlanDialog p={p} rights={rights} plan={open === "new" ? null : open} onClose={() => setOpen(null)}
      returnFocus={cardOrNotice(open === "new" ? null : open.id)}
      onDone={(m, keepOpen, planId) => { if (!keepOpen) keepFocus(cardOrNotice(planId)); setMsg(m); if (!keepOpen) setOpen(null); void load(); }} />}
    {withdraw && <OpsConfirm kicker={`Rencana Bekal Ulang · ${depLabel(withdraw.department_code)}`} title="Tarik kembali rencana?" busy={wBusy} error={wErr}
      text={<><p><b>{planTitle(withdraw)}</b> kembali menjadi <b>draf</b>; isi dan barisnya dapat diubah lagi. Komandan tidak lagi melihatnya sebagai rencana yang menunggu persetujuan.</p><p>Catatan pengajuan dihapus dan dicatat ulang saat rencana diajukan kembali.</p></>}
      confirmLabel="Tarik kembali" onCancel={() => { if (!wBusy) { setWithdraw(null); setWErr(""); } }} onConfirm={runWithdraw} returnFocus={cardOrNotice(withdraw.id)} />}
  </div>;
}

type Confirm = "submit" | "approve" | "delete";
function PlanDialog({ p, rights, plan, onClose, onDone, returnFocus }: {
  p: Props; rights: ReturnType<typeof resupplyRights>; plan: Plan | null; onClose: () => void;
  /** planId: rencana yang tersimpan/berubah (kartu sasaran fokus setelah dialog ditutup); null bila dihapus. */
  onDone: (msg: string, keepOpen?: boolean, planId?: string | null) => void; returnFocus?: () => Element | null | undefined;
}) {
  const { supabase: sb, unitId, userId } = p;
  const own = String(p.departmentCode ?? "").toUpperCase();
  const [dept, setDept] = useState(() => plan?.department_code ?? (rights.depts.includes(own) ? own : rights.depts[0] ?? "LOG"));
  const editable = plan ? plan.status === "draf" && rights.canManage(plan.department_code) : rights.depts.length > 0;
  const [head, setHead] = useState(() => ({ plan_date: plan?.plan_date ?? todayWib(), title: plan?.title ?? "", notes: plan?.notes ?? "" }));
  const [lines, setLines] = useState<DraftLine[]>([]), [orig, setOrig] = useState<Record<string, Row>>({}), [removed, setRemoved] = useState<string[]>([]);
  const [inv, setInv] = useState<Row[] | null>(null), [linesLoading, setLinesLoading] = useState(!!plan);
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [dirty, setDirty] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null), [confirmErr, setConfirmErr] = useState(""), [note, setNote] = useState("");
  /* id rencana: dari prop, atau dibuat saat simpan pertama (ref untuk logika, state untuk tampilan) */
  const planRef = useRef<string | null>(plan?.id ?? null);
  const [planId, setPlanId] = useState<string | null>(plan?.id ?? null);
  const touchedLines = useRef(false);
  const savedHead = useRef<{ plan_date: string; title: string | null; notes: string | null } | null>(plan ? { plan_date: plan.plan_date, title: plan.title ?? null, notes: plan.notes ?? null } : null);
  const id = useId();

  /* baris tersimpan */
  const loadLines = useCallback(async (pid: string) => {
    setLinesLoading(true);
    const { data, error } = await sb.from("resupply_plan_items").select(LINE_COLS).eq("plan_id", pid).order("created_at").limit(500);
    setLinesLoading(false);
    if (error) { setErr("Baris rencana gagal dimuat: " + friendlyError(error)); return; }
    const rows = (data || []) as Row[];
    setOrig(Object.fromEntries(rows.map(r => [r.id, r])));
    setRemoved([]);
    setLines(rows.map(r => ({
      key: r.id, id: r.id, item_id: r.item_id ?? null, item_name: String(r.item_name ?? ""), unit_of_measure: r.unit_of_measure ?? null, supply_class: r.supply_class ?? null,
      current_qty: num(r.current_qty), minimum_qty: num(r.minimum_qty), capacity_qty: num(r.capacity_qty), requested: r.requested_qty != null ? String(Number(r.requested_qty)) : "", notes: String(r.notes ?? ""),
    })));
  }, [sb]);
  useEffect(() => { if (plan) void loadLines(plan.id); }, [plan, loadLines]);

  /* persediaan departemen (hanya untuk penyusun) */
  useEffect(() => {
    if (!editable) return;
    let live = true;
    setInv(null);
    (async () => {
      const { data, error } = await sb.from("inventory_items").select(INV_COLS).eq("unit_id", unitId).eq("is_active", true).eq("department_code", dept).order("item_name").limit(2000);
      if (!live) return;
      if (error) { setInv([]); setErr("Persediaan departemen gagal dimuat: " + friendlyError(error)); return; }
      const rows = (data || []) as Row[];
      setInv(rows);
      if (!plan && !touchedLines.current) setLines(draftResupplyLines(rows, dept));
    })();
    return () => { live = false; };
  }, [sb, unitId, dept, editable, plan]);

  const linked = new Set(lines.map(l => l.item_id).filter(Boolean) as string[]);
  const suggestions = useMemo(() => (inv ? draftResupplyLines(inv, dept).filter(l => !linked.has(l.item_id!)) : []), [inv, dept, lines]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickable = (inv || []).filter(r => !linked.has(String(r.id)));

  const markDirty = () => { setDirty(true); setErr(""); touchedLines.current = true; };
  const setLine = (key: string, patch: Partial<DraftLine>) => { setLines(ls => ls.map(l => (l.key === key ? { ...l, ...patch } : l))); markDirty(); };
  const removeLine = (l: DraftLine) => { setLines(ls => ls.filter(x => x.key !== l.key)); if (l.id) setRemoved(r => [...r, l.id!]); markDirty(); };
  const addManual = () => { setLines(ls => [...ls, { key: newKey(), item_id: null, item_name: "", unit_of_measure: null, supply_class: null, current_qty: null, minimum_qty: null, capacity_qty: null, requested: "", notes: "" }]); markDirty(); };
  const addFromInventory = (itemId: string) => {
    const it = (inv || []).find(r => String(r.id) === itemId);
    if (!it) return;
    const auto = draftResupplyLines([it], dept)[0];
    const stock = num(it.stock_ready), min = num(it.minimum_stock), cap = num(it.capacity_liters);
    setLines(ls => [...ls, auto ?? {
      key: newKey(), item_id: String(it.id), item_code: it.item_code ?? null, item_name: String(it.item_name ?? "").trim() || String(it.item_code ?? "—"),
      unit_of_measure: it.unit_of_measure ?? null, supply_class: it.supply_class ?? null, current_qty: stock !== null && stock >= 0 ? stock : null,
      minimum_qty: min !== null && min > 0 ? min : null, capacity_qty: isMainTank(it) && cap && cap > 0 ? cap : null, requested: "", notes: "",
    }]);
    markDirty();
  };
  const addSuggestions = () => { setLines(ls => [...ls, ...suggestions]); markDirty(); };
  const changeDept = (d: string) => { if (d === dept) return; setDept(d); touchedLines.current = false; setLines([]); setDirty(true); };

  /** Periksa isian; mengembalikan teks galat atau "". */
  const validate = (forSubmit: boolean) => {
    if (!isDateKey(head.plan_date)) return "Tanggal rencana tidak valid.";
    if (head.title.trim().length > 150) return "Judul rencana maksimal 150 karakter.";
    if (head.notes.trim().length > 2000) return "Catatan rencana maksimal 2000 karakter.";
    for (const [i, l] of lines.entries()) {
      const n = `Baris ${i + 1}`;
      if (!l.item_name.trim() || l.item_name.trim().length > 200) return `${n}: nama barang wajib diisi (maks. 200 karakter).`;
      if ((l.unit_of_measure ?? "").trim().length > 50) return `${n}: satuan maksimal 50 karakter.`;
      const q = Number(l.requested.replace(",", "."));
      if (!l.requested.trim() || !Number.isFinite(q) || q <= 0) return `${n} (${l.item_name.trim()}): jumlah diminta harus lebih dari 0.`;
      if (l.notes.trim().length > 500) return `${n}: keterangan maksimal 500 karakter.`;
    }
    if (forSubmit && !lines.length) return "Rencana bekal ulang belum memiliki item.";
    return "";
  };
  const linePayload = (l: DraftLine) => ({
    item_name: l.item_name.trim(), unit_of_measure: (l.unit_of_measure ?? "").trim() || null, requested_qty: Number(l.requested.replace(",", ".")), notes: l.notes.trim() || null,
  });

  /** Simpan semua perubahan. Mengembalikan id rencana atau null bila gagal (galat sudah ditampilkan). */
  const persist = async (report: (m: string) => void = setErr): Promise<string | null> => {
    const v = validate(false);
    if (v) { report(v); return null; }
    const header = { plan_date: head.plan_date, title: head.title.trim() || null, notes: head.notes.trim() || null };
    let pid = planRef.current;
    if (!pid) {
      const { data, error } = await sb.from("resupply_plans").insert({ ...header, unit_id: unitId, department_code: dept, created_by: userId }).select("id");
      if (error) { report(isMissingTable(error) ? INACTIVE : "Rencana gagal disimpan: " + friendlyError(error)); return null; }
      if (!data?.length) { report("Rencana tidak tersimpan: server tidak mengembalikan data."); return null; }
      pid = String(data[0].id); planRef.current = pid; setPlanId(pid);
      savedHead.current = header;
    } else if (savedHead.current && (header.plan_date !== savedHead.current.plan_date || header.title !== savedHead.current.title || header.notes !== savedHead.current.notes)) {
      const { data, error } = await sb.from("resupply_plans").update(header).eq("id", pid).eq("unit_id", unitId).eq("status", "draf").select("id");
      if (error) { report("Rencana gagal disimpan: " + friendlyError(error)); return null; }
      if (!data?.length) { report("Rencana tidak tersimpan: sudah diajukan, dihapus, atau akun ini tidak berhak."); return null; }
      savedHead.current = header;
    }
    for (const rid of removed) {
      const { data, error } = await sb.from("resupply_plan_items").delete().eq("id", rid).eq("plan_id", pid).select("id");
      if (error) { report("Baris yang dihapus gagal diproses: " + friendlyError(error)); return null; }
      if (!data?.length && orig[rid]) { report("Baris tidak terhapus: rencana sudah diajukan atau akun ini tidak berhak. Muat ulang rencana."); return null; }
    }
    for (const l of lines.filter(x => x.id)) {
      const o = orig[l.id!], body = linePayload(l);
      if (o && body.item_name === String(o.item_name ?? "") && body.unit_of_measure === (o.unit_of_measure ?? null) && body.requested_qty === Number(o.requested_qty) && body.notes === (o.notes ?? null)) continue;
      const { data, error } = await sb.from("resupply_plan_items").update(body).eq("id", l.id).eq("plan_id", pid).select("id");
      if (error) { report(`Baris “${body.item_name}” gagal disimpan: ` + friendlyError(error)); return null; }
      if (!data?.length) { report(`Baris “${body.item_name}” tidak tersimpan: rencana sudah diajukan atau akun ini tidak berhak. Muat ulang rencana.`); return null; }
    }
    const fresh = lines.filter(x => !x.id);
    if (fresh.length) {
      const { data, error } = await sb.from("resupply_plan_items").insert(fresh.map(l => ({
        ...linePayload(l), plan_id: pid, unit_id: unitId, item_id: l.item_id, supply_class: l.supply_class, current_qty: l.current_qty, minimum_qty: l.minimum_qty, capacity_qty: l.capacity_qty,
      }))).select("id");
      if (!error && (data?.length ?? 0) !== fresh.length) { report("Sebagian baris baru tidak tersimpan. Muat ulang rencana lalu periksa kembali."); return null; }
      if (error) { report((plan ? "B" : "Rencana tersimpan sebagai draf, tetapi b") + "aris baru gagal disimpan: " + friendlyError(error) + " Isian tetap di layar; coba simpan lagi."); return null; }
    }
    /* sinkronkan dengan yang tersimpan (id baris baru, data asal untuk perbandingan berikutnya) */
    await loadLines(pid);
    setDirty(false); touchedLines.current = true;
    return pid;
  };

  const onSave = async () => {
    if (busy) return;
    setBusy(true); setErr("");
    try {
      const created = !planRef.current;
      const pid = await persist();
      if (!pid) { if (created && planRef.current) onDone("Rencana tersimpan sebagai draf; sebagian baris belum tersimpan.", true); return; }
      onDone(plan ? "Perubahan rencana disimpan." : `Draf rencana bekal ulang ${depLabel(dept)} tersimpan.`, false, pid);
    } catch (e) { setErr(friendlyError(e)); }
    finally { setBusy(false); }
  };

  const runConfirm = async () => {
    if (!confirm || busy) return;
    setBusy(true); setConfirmErr("");
    try {
      if (confirm === "delete") {
        const { data, error } = await sb.from("resupply_plans").delete().eq("id", planRef.current).eq("unit_id", unitId).eq("status", "draf").select("id");
        if (error) { setConfirmErr("Rencana gagal dihapus: " + friendlyError(error)); return; }
        if (!data?.length) { setConfirmErr("Rencana tidak dihapus: sudah diajukan, sudah dihapus, atau akun ini tidak berhak."); return; }
        onDone("Draf rencana bekal ulang dihapus.", false, null); return;
      }
      if (confirm === "submit") {
        const v = validate(true);
        if (v) { setConfirmErr(v); return; }
        const draftSaved = () => { if (!plan && planRef.current) onDone("Draf rencana tersimpan, tetapi belum diajukan ke Komandan.", true); };
        const pid = await persist(m => setConfirmErr(m + " Rencana belum diajukan."));
        if (!pid) { draftSaved(); return; }
        const { data, error } = await sb.from("resupply_plans").update({ status: "diajukan" }).eq("id", pid).eq("unit_id", unitId).eq("status", "draf").select("id");
        if (error) { setConfirmErr("Rencana gagal diajukan: " + friendlyError(error)); draftSaved(); return; }
        if (!data?.length) { setConfirmErr("Rencana tidak diajukan: sudah diajukan, dihapus, atau akun ini tidak berhak."); draftSaved(); return; }
        onDone(`Rencana bekal ulang ${depLabel(dept)} diajukan ke Komandan. Selama belum disetujui, rencana dapat ditarik kembali menjadi draf.`, false, pid); return;
      }
      const text = note.trim();
      if (text.length > 2000) { setConfirmErr("Catatan Komandan maksimal 2000 karakter."); return; }
      const { data, error } = await sb.from("resupply_plans").update({ status: "disetujui", commander_note: text || null }).eq("id", planRef.current).eq("unit_id", unitId).eq("status", "diajukan").select("id");
      if (error) { setConfirmErr("Rencana gagal disetujui: " + friendlyError(error)); return; }
      if (!data?.length) { setConfirmErr("Rencana tidak disetujui: sudah disetujui atau akun ini tidak berhak."); return; }
      onDone(`Rencana bekal ulang ${depLabel(dept)} disetujui Komandan dan kini final.`, false, planRef.current);
    } catch (e) { setConfirmErr(friendlyError(e)); }
    finally { setBusy(false); }
  };

  const status = plan?.status ?? "draf";
  /* demo web: rencana contoh (is_seed) tidak dapat dihapus, tombol Hapus draf tidak ditampilkan */
  const canDelete = !!plan && plan.status === "draf" && !isSeedPlan(plan) && (plan.created_by === userId || rights.canManage(plan.department_code));
  const canApprove = !!plan && plan.status === "diajukan" && rights.canApprove;
  const title = plan ? planTitle(plan) : "Buat rencana bekal ulang";

  return <>
    <OpsDialog wide kicker={`Rencana Bekal Ulang · ${depLabel(dept)} · ${STATUS_TEXT[status]}${isSeedPlan(plan) ? " · Contoh" : ""}`} title={title} returnFocus={returnFocus}
      sub={editable ? "Baris otomatis berasal dari stok yang tercatat; ubah jumlah atau hapus baris sebelum diajukan." : status === "draf" ? "Hanya pengelola rencana departemen ini yang dapat mengubah draf." : status === "diajukan" && plan && rights.canManage(plan.department_code) ? "Rencana sudah diajukan. Untuk mengubahnya, pilih “Tarik kembali” pada daftar rencana selama belum disetujui." : status === "diajukan" ? "Rencana sudah diajukan dan tidak dapat diubah." : "Rencana sudah disetujui Komandan dan bersifat final."}
      onClose={onClose} busy={busy} dirty={dirty} status={err}
      actions={<>
        <button type="button" className="dg-btn" onClick={onClose} disabled={busy}>{editable ? "Batal" : "Tutup"}</button>
        {canDelete && <button type="button" className="dg-btn dg-ops-danger-ghost" onClick={() => { setConfirmErr(""); setConfirm("delete"); }} disabled={busy}>Hapus draf</button>}
        {editable && <button type="button" className="dg-btn" onClick={onSave} disabled={busy}>{busy ? "Menyimpan…" : "Simpan draf"}</button>}
        {editable && <button type="button" className="dg-btn dg-btn-accent" onClick={() => { const v = validate(true); if (v) { setErr(v); return; } setConfirmErr(""); setConfirm("submit"); }} disabled={busy}>Ajukan ke Komandan</button>}
        {canApprove && <button type="button" className="dg-btn dg-btn-accent" onClick={() => { setConfirmErr(""); setNote(""); setConfirm("approve"); }} disabled={busy}>Disetujui Komandan</button>}
      </>}>
      {!plan && !planId && rights.depts.length > 1 && <div className="dg-ops-field" role="group" aria-label="Departemen">
        <span className="dg-ops-label">Departemen <em>wajib</em></span>
        <div className="dg-ops-choice">{rights.depts.map(d => <button type="button" key={d} aria-pressed={dept === d} className="is-none" onClick={() => changeDept(d)}>{depLabel(d)}</button>)}</div>
      </div>}
      {editable ? <div className="dg-ops-fgrid">
        <label className="dg-ops-field" htmlFor={id + "d"}><span className="dg-ops-label">Tanggal rencana <em>wajib</em></span>
          <input id={id + "d"} type="date" value={head.plan_date} onChange={e => { setHead(h => ({ ...h, plan_date: e.target.value })); setDirty(true); setErr(""); }} /></label>
        <label className="dg-ops-field" htmlFor={id + "t"}><span className="dg-ops-label">Judul <em className="is-opt">opsional</em></span>
          <input id={id + "t"} value={head.title} maxLength={150} placeholder={`Rencana Bekal Ulang ${depLabel(dept)}`} onChange={e => { setHead(h => ({ ...h, title: e.target.value })); setDirty(true); setErr(""); }} /></label>
        <label className="dg-ops-field is-wide" htmlFor={id + "n"}><span className="dg-ops-label">Catatan <em className="is-opt">opsional</em></span>
          <textarea id={id + "n"} value={head.notes} maxLength={2000} rows={2} onChange={e => { setHead(h => ({ ...h, notes: e.target.value })); setDirty(true); setErr(""); }} /></label>
      </div> : plan && <dl className="dg-ops-dl">
        <div><dt>Tanggal rencana</dt><dd>{dateId(plan.plan_date)}</dd></div>
        <div><dt>Disusun</dt><dd>{who(plan.created_by_name)} · {atWib(plan.created_at)}</dd></div>
        <div><dt>Diajukan</dt><dd>{plan.submitted_at ? `${who(plan.submitted_by_name)} · ${atWib(plan.submitted_at)}` : "—"}</dd></div>
        <div><dt>Disetujui Komandan</dt><dd>{plan.approved_at ? `${who(plan.approved_by_name)} · ${atWib(plan.approved_at)}` : "—"}</dd></div>
        {plan.notes && <div className="is-wide"><dt>Catatan</dt><dd className="dg-ops-text">{plan.notes}</dd></div>}
        {plan.commander_note && <div className="is-wide"><dt>Catatan Komandan</dt><dd className="dg-ops-text">{plan.commander_note}</dd></div>}
      </dl>}

      <div className="dg-ops-lines-head">
        <b>Barang diminta · {nfId(lines.length)} baris</b>
        {editable && inv === null && <small>Memuat persediaan {depLabel(dept)}…</small>}
      </div>
      {linesLoading ? <p className="dg-note">Memuat baris…</p> : !lines.length
        ? <p className="dg-ops-empty">{editable ? (inv && !suggestions.length ? `Tidak ada stok ${depLabel(dept)} di bawah minimum atau tangki di bawah 70% pada data yang terlihat. Tambahkan baris bila perlu.` : "Belum ada baris.") : "Belum ada baris."}</p>
        : <ul className="dg-ops-lines">{lines.map((l, i) => <li key={l.key} className="dg-ops-line">
            <div className="dg-ops-line-top">
              <span className="dg-ops-line-no" aria-hidden="true">{i + 1}</span>
              {editable && !l.item_id
                ? <label className="dg-ops-field dg-ops-grow"><span className="dg-ops-label">Nama barang <em>wajib</em></span><input value={l.item_name} maxLength={200} onChange={e => setLine(l.key, { item_name: e.target.value })} /></label>
                : <div className="dg-ops-grow"><b>{l.item_name || "—"}</b><small>{lineReason(l)}{l.item_code ? ` · ${l.item_code}` : ""}{l.supply_class ? ` · Kelas ${l.supply_class}` : ""}</small></div>}
              {editable && <button type="button" className="dg-btn dg-ops-danger-ghost dg-ops-nbtn" aria-label={`Hapus baris ${i + 1}`} onClick={() => removeLine(l)}>Hapus</button>}
            </div>
            <div className="dg-ops-line-nums">
              <span><small>Stok</small><b>{l.current_qty === null ? "—" : nfId(l.current_qty, 2)}</b></span>
              <span><small>Minimum</small><b>{l.minimum_qty === null ? "—" : nfId(l.minimum_qty, 2)}</b></span>
              <span><small>Kapasitas</small><b>{l.capacity_qty === null ? "—" : nfId(l.capacity_qty, 2)}</b></span>
              {editable
                ? <label className="dg-ops-field dg-ops-qty"><span className="dg-ops-label">Diminta <em>wajib</em></span>
                    <span className="dg-ops-qtybox"><input type="text" inputMode="decimal" value={l.requested} aria-label={`Jumlah diminta baris ${i + 1}`} onChange={e => setLine(l.key, { requested: e.target.value })} />
                      {l.item_id ? <b>{l.unit_of_measure || "—"}</b> : <input className="dg-ops-uom" value={l.unit_of_measure ?? ""} maxLength={50} placeholder="Satuan" aria-label={`Satuan baris ${i + 1}`} onChange={e => setLine(l.key, { unit_of_measure: e.target.value })} />}</span></label>
                : <span className="dg-ops-req"><small>Diminta</small><b>{l.requested ? nfId(Number(l.requested), 2) : "—"} {l.unit_of_measure ?? ""}</b></span>}
            </div>
            {editable
              ? <label className="dg-ops-field"><span className="dg-ops-label">Keterangan <em className="is-opt">opsional</em></span><input value={l.notes} maxLength={500} onChange={e => setLine(l.key, { notes: e.target.value })} /></label>
              : l.notes ? <p className="dg-ops-text">{l.notes}</p> : null}
          </li>)}</ul>}
      {editable && <div className="dg-ops-addrow">
        {suggestions.length > 0 && <button type="button" className="dg-btn" onClick={addSuggestions}>Isi otomatis dari stok ({nfId(suggestions.length)})</button>}
        {pickable.length > 0 && <label className="dg-ops-pick">Tambah dari persediaan
          <select value="" onChange={e => { if (e.target.value) addFromInventory(e.target.value); }}>
            <option value="">Pilih barang {depLabel(dept)}…</option>
            {pickable.map(r => <option key={r.id} value={r.id}>{r.item_name}{r.item_code ? ` (${r.item_code})` : ""}</option>)}
          </select></label>}
        <button type="button" className="dg-btn" onClick={addManual}>+ Baris manual</button>
      </div>}
      {p.canAccessClassV === false && <p className="dg-note">Baris amunisi (kelas V) hanya terlihat oleh akun berhak.</p>}
    </OpsDialog>
    {confirm === "delete" && <OpsConfirm kicker="Rencana Bekal Ulang" title="Hapus draf rencana?" danger busy={busy} error={confirmErr}
      text="Draf dan seluruh barisnya dihapus. Rencana yang sudah diajukan tidak dapat dihapus." confirmLabel="Hapus draf" onCancel={() => { if (!busy) setConfirm(null); }} onConfirm={runConfirm} />}
    {confirm === "submit" && <OpsConfirm kicker="Rencana Bekal Ulang" title="Ajukan ke Komandan?" busy={busy} error={confirmErr}
      text={<p>{dirty ? "Perubahan disimpan lebih dulu, lalu rencana" : "Rencana"} diajukan ke Komandan dan <b>tidak dapat diubah</b> ({nfId(lines.length)} baris). Selama belum disetujui, pengelola rencana dapat menariknya kembali menjadi draf.</p>}
      confirmLabel="Ajukan ke Komandan" onCancel={() => { if (!busy) setConfirm(null); }} onConfirm={runConfirm} />}
    {confirm === "approve" && <OpsConfirm kicker="Rencana Bekal Ulang" title="Disetujui Komandan" busy={busy} error={confirmErr}
      text={<p>Setelah disetujui, rencana dan seluruh barisnya <b>bersifat final dan terkunci</b>.</p>} confirmLabel="Disetujui Komandan" onCancel={() => { if (!busy) setConfirm(null); }} onConfirm={runConfirm}>
      <label className="dg-ops-field"><span className="dg-ops-label">Catatan Komandan <em className="is-opt">opsional</em></span>
        <textarea value={note} maxLength={2000} rows={3} onChange={e => setNote(e.target.value)} /><small>{note.length}/2000</small></label>
    </OpsConfirm>}
  </>;
}

/* ======================================================================= tab modul Stok & Logistik */
type StockTab = "persediaan" | "bekal";
const STOCK_TABS = [
  ["persediaan", "Persediaan", "Stok, tangki & riwayat"],
  ["bekal", "Rencana Bekal Ulang", "Draf dari stok → Komandan"],
] as const;
/** Stok & Logistik dengan dua tab. `stock` = elemen StockWorkspace yang sudah ada (tidak diubah). */
export function StockTabs({ stock, ...p }: Props & { stock: ReactNode }) {
  const [tab, setTab] = useState<StockTab>(() => (takeOpsTab("NAVYSTOCK") === "bekal" ? "bekal" : "persediaan"));
  const base = useId().replace(/:/g, "");
  return <div className="dg-ops-module">
    <OpsTabs label="Bagian Stok & Logistik" tabs={STOCK_TABS} value={tab} onChange={setTab} idBase={base} />
    <div role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-tab-${tab}`} className="dg-ops-panel">
      {tab === "persediaan" ? stock : <Resupply {...p} />}
    </div>
  </div>;
}
