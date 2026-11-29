/* KABUZEN web demo: a fictional dataset and a tiny in-browser stand-in for the Supabase REST API.
   Every person, item, fault and order here is invented (NRPs are "DEMO-…"). Nothing is sent to
   the production database: reads and writes stay in this browser tab's memory. The only real value
   is the vessel position, fetched from /api/demo-position (latest fix only, no other data). */

type Row = Record<string, any>;
const UNIT = "d3m0d3m0-0000-4000-8000-000000000644";
export const DEMO_USER_ID = "d3m0d3m0-0000-4000-8000-0000000000a1";

const wib = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(d);
const NOW = Date.now(), iso = (ms: number) => new Date(ms).toISOString();
const day = (n: number) => wib(new Date(NOW - n * 864e5));
const TODAY = day(0);
let seq = 1; const id = (p: string) => `${p}-${(seq++).toString().padStart(4, "0")}`;
let seed = 644; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];

/* ---------- accounts (Administration) ---------- */
const ALL = ["I", "III", "IV", "V", "VIII", "IX"];
const me = { id: DEMO_USER_ID, full_name: "KABUZEN", rank_title: "", unit_id: UNIT, role: "admin", is_active: true, department_code: null, is_department_head: false, can_access_class_v: true, stock_classes: ALL, email: "kabuzen@demo.alnav", created_at: iso(NOW - 90 * 864e5) };
const accounts: Row[] = [me,
  { id: id("acc"), full_name: "Arif Wicaksono", rank_title: "Mayor Laut (P)", role: "commander", department_code: null, is_department_head: false, stock_classes: ALL, can_access_class_v: true },
  { id: id("acc"), full_name: "Dimas Saputra", rank_title: "Lettu Laut (P)", role: "officer", department_code: "OPS", is_department_head: true, stock_classes: ["I", "III", "IV", "V"], can_access_class_v: true },
  { id: id("acc"), full_name: "Rizky Hidayat", rank_title: "Letda Laut (T)", role: "officer", department_code: "SIN", is_department_head: true, stock_classes: ["I", "III", "IX"], can_access_class_v: false },
  { id: id("acc"), full_name: "Yoga Prasetyo", rank_title: "Letda Laut (E)", role: "officer", department_code: "EKA", is_department_head: true, stock_classes: ["I", "IV", "IX"], can_access_class_v: false },
  { id: id("acc"), full_name: "Bagus Santoso", rank_title: "Serka Ttu", role: "operator", department_code: "LOG", is_department_head: false, stock_classes: ["I", "III", "IV", "VIII"], can_access_class_v: false },
  { id: id("acc"), full_name: "Fajar Nugroho", rank_title: "Kopda Ekl", role: "viewer", department_code: "EKA", is_department_head: false, stock_classes: ["I"], can_access_class_v: false },
].map(a => ({ unit_id: UNIT, is_active: true, email: `${String(a.full_name).split(" ")[0].toLowerCase()}@demo.alnav`, created_at: iso(NOW - 60 * 864e5), ...a }));

/* ---------- personnel (fictional crew of 39) ---------- */
const FIRST = ["Andi", "Budi", "Cahyo", "Dedi", "Eko", "Fikri", "Galih", "Hendra", "Irfan", "Joko", "Kurnia", "Lukman", "Made", "Nanda", "Oki", "Putu", "Rahmat", "Sigit", "Taufik", "Wahyu", "Yusuf", "Zainal", "Agus", "Bayu", "Dwi", "Ferry", "Gilang", "Hari", "Ilham", "Krisna"];
const LAST = ["Pratama", "Saputra", "Wibowo", "Kurniawan", "Setiawan", "Siregar", "Lubis", "Nugraha", "Ramadhan", "Hakim", "Permana", "Gunawan", "Susanto", "Purnomo", "Firmansyah", "Simanjuntak", "Tanjung", "Harahap"];
const ROLES: [string, string, string][] = [
  ["Mayor Laut (P)", "Komandan", "OPS"], ["Kapten Laut (P)", "Perwira Pelaksana", "OPS"], ["Lettu Laut (P)", "Kadep Operasi", "OPS"], ["Letda Laut (T)", "Kadep Mesin", "SIN"],
  ["Letda Laut (E)", "Kadep Elektronika", "EKA"], ["Letda Laut (S)", "Kadep Logistik", "LOG"], ["Peltu Mes", "Bintara Mesin", "SIN"], ["Pelda Nav", "Bintara Navigasi", "OPS"],
  ["Serma Ekl", "Bintara Elektronika", "EKA"], ["Serka Ttu", "Bintara Logistik", "LOG"], ["Serka Mes", "Juru Mesin", "SIN"], ["Sertu Ekl", "Juru Radar", "EKA"],
  ["Sertu Bah", "Juru Mudi", "OPS"], ["Serda Mes", "Juru Mesin", "SIN"], ["Serda Kom", "Juru Komunikasi", "EKA"], ["Serda Ang", "Juru Tembak", "OPS"],
  ["Kopka Mes", "Juru Motor", "SIN"], ["Kopka Bah", "Juru Bahari", "OPS"], ["Kopda Ekl", "Juru Listrik", "EKA"], ["Kopda Ttu", "Juru Masak", "LOG"],
  ["Koptu Bah", "Juru Mudi", "OPS"], ["Koptu Mes", "Juru Mesin", "SIN"], ["Kopda Kes", "Juru Kesehatan", "LOG"], ["Klk Bah", "Juru Bahari", "OPS"],
  ["Klk Mes", "Juru Motor", "SIN"], ["Kls Ekl", "Juru Listrik", "EKA"], ["Kld Bah", "Juru Bahari", "OPS"], ["Kld Mes", "Juru Mesin", "SIN"],
  ["Klk Ang", "Juru Tembak", "OPS"], ["Kls Kom", "Juru Komunikasi", "EKA"], ["Kld Ttu", "Juru Masak", "LOG"], ["Kls Bah", "Juru Mudi", "OPS"],
  ["Klk Mes", "Juru Motor", "SIN"], ["Kld Ekl", "Juru Radar", "EKA"], ["Kls Ttu", "Juru Logistik", "LOG"], ["Kld Bah", "Juru Bahari", "OPS"],
  ["Klk Ang", "Juru Senjata", "OPS"], ["Kls Mes", "Juru Mesin", "SIN"], ["Kld Kom", "Juru Komunikasi", "EKA"]];
const personnel: Row[] = ROLES.map(([rank, pos, dep], i) => ({ id: id("per"), unit_id: UNIT, roster_period: TODAY, sequence_no: i + 1,
  full_name: `${FIRST[i % FIRST.length]} ${LAST[(i * 7) % LAST.length]}`, rank_title: rank, position: pos, department_code: dep,
  nrp: `DEMO-${String(10400 + i * 13)}`, has_nrp: true, created_at: iso(NOW - 120 * 864e5), updated_at: iso(NOW - 3 * 864e5) }));

/* ---------- stock ---------- */
const INV: [string, string, string, string, number, string, number?][] = [
  ["III", "BBM", "HSD (solar)", "LOG", 12850, "Liter", 20000], ["I", "Air Tawar", "Air tawar", "LOG", 5620, "Liter", 8000],
  ["III", "BBM", "Oli mesin SAE 40", "SIN", 420, "Liter"], ["III", "BBM", "Bensin skoci penyelamat", "OPS", 180, "Liter"],
  ["I", "Class I · Subsistence", "Beras", "LOG", 640, "Kg"], ["I", "Class I · Subsistence", "Air mineral kemasan", "LOG", 96, "Dus"], ["I", "Class I · Subsistence", "Lauk kaleng", "LOG", 210, "Kaleng"],
  ["IV", "Class IV · Damage Control", "Selang pemadam 2,5 in", "OPS", 6, "Unit"], ["IV", "Class IV · Damage Control", "APAR CO2 5 kg", "OPS", 14, "Unit"], ["IV", "Class IV · Damage Control", "Kayu ganjal & baji", "OPS", 40, "Batang"],
  ["V", "Class V · Ammunition", "Munisi latihan kaliber kecil (demo)", "OPS", 2400, "Butir"], ["V", "Class V · Ammunition", "Suar isyarat (demo)", "OPS", 24, "Buah"],
  ["VIII", "Class VIII · Medical Stores", "Kotak P3K", "LOG", 4, "Unit"], ["VIII", "Class VIII · Medical Stores", "Tandu lipat", "LOG", 2, "Unit"], ["VIII", "Class VIII · Medical Stores", "Obat luka & perban", "LOG", 30, "Paket"],
  ["IX", "Class IX · Spare Parts", "Filter oli mesin utama", "SIN", 8, "Unit"], ["IX", "Class IX · Spare Parts", "Impeller pompa pendingin", "SIN", 3, "Unit"], ["IX", "Class IX · Spare Parts", "Lampu navigasi LED", "EKA", 6, "Unit"], ["IX", "Class IX · Spare Parts", "Fuse 10 A", "EKA", 50, "Buah"]];
const inventory: Row[] = INV.map(([cls, cat, name, dep, qty, uom, cap], i) => ({ id: id("inv"), unit_id: UNIT, item_code: `${cls}-${String(i + 1).padStart(2, "0")}`, item_name: name, category: cat,
  supply_class: cls, department_code: dep, capacity_liters: cap ?? null, stock_ready: qty, stock_unready: i % 7 === 3 ? 1 : 0, minimum_stock: Math.round(qty * 0.25),
  unit_of_measure: uom, is_active: true, created_at: iso(NOW - 80 * 864e5), updated_at: iso(NOW - (i % 5) * 864e5) }));
const movements: Row[] = [];
for (let d = 0; d < 14; d++) {
  const it = inventory[d % inventory.length], out = d % 3 !== 0;
  movements.push({ id: id("mov"), unit_id: UNIT, item_id: it.id, movement_type: out ? "outbound" : "inbound", quantity: Math.max(1, Math.round(Number(it.stock_ready) * (out ? 0.05 : 0.12))),
    movement_date: day(d), condition_status: "not_applicable", movement_purpose: out ? "Pemakaian harian" : "Pengisian di dermaga", reference_no: `DEMO/${String(100 + d)}`,
    notes: out ? "Pemakaian rutin (demo)" : "Penerimaan logistik (demo)", recorded_by: DEMO_USER_ID, created_at: iso(NOW - d * 864e5 - 3600e3) });
}

/* ---------- maintenance ---------- */
const ASSETS: [string, string, string, string, string][] = [
  ["ME-1", "Mesin utama 1 (kiri)", "PLATFORM · Propulsion", "Engine room", "Baik"], ["ME-2", "Mesin utama 2 (tengah)", "PLATFORM · Propulsion", "Engine room", "Perlu perhatian"],
  ["ME-3", "Mesin utama 3 (kanan)", "PLATFORM · Propulsion", "Engine room", "Baik"], ["GEN-1", "Generator 1", "PLATFORM · Electrical", "Generator room", "Baik"],
  ["GEN-2", "Generator 2", "PLATFORM · Electrical", "Generator room", "Baik"], ["STR-1", "Steering gear", "PLATFORM · Hull", "Aft peak & steering gear", "Baik"],
  ["RD-1", "Radar navigasi", "SEWACO · Sensors", "Bridge", "Perlu perhatian"], ["GYR-1", "Kompas gyro", "SEWACO · Navigation", "Bridge", "Baik"],
  ["RAD-1", "Radio HF/VHF", "SEWACO · Communications", "Radio room", "Baik"], ["GUN-1", "Meriam haluan (demo)", "SEWACO · Weapons", "Fore deck", "Baik"],
  ["FP-1", "Pompa pemadam", "PLATFORM · Damage control", "Engine room", "Baik"], ["AC-1", "Pendingin ruangan anjungan", "PLATFORM · Auxiliary", "Bridge", "Baik"]];
const assets: Row[] = ASSETS.map(([c, n, cat, loc, cond]) => ({ id: id("ast"), unit_id: UNIT, asset_code: c, asset_name: n, category: cat, location_label: loc, condition_label: cond, is_active: true, created_at: iso(NOW - 200 * 864e5) }));
const A = (code: string) => assets.find(a => a.asset_code === code)!.id;
const maintenance: Row[] = [
  { asset_id: A("RD-1"), report_date: day(0), issue_description: "[3D-RADAR] Navigation radar — Medium: tampilan berkedip saat jarak 12 NM (demo)", status: "reported" },
  { asset_id: A("ME-2"), report_date: day(1), issue_description: "[3D-ME2] Main engine 2 (centre) — High: getaran tidak normal pada RPM tinggi (demo)", status: "in_progress", action_taken: "Pemeriksaan dudukan mesin" },
  { asset_id: A("GEN-2"), report_date: day(4), issue_description: "Generator 2 — Low: kebocoran kecil pada sambungan pendingin (demo)", status: "completed", action_taken: "Klem diganti", completed_at: iso(NOW - 3 * 864e5) },
  { asset_id: A("AC-1"), report_date: day(6), issue_description: "Pendingin anjungan — Low: hembusan lemah (demo)", status: "completed", action_taken: "Filter dibersihkan", completed_at: iso(NOW - 5 * 864e5) },
].map((r, i) => ({ id: id("mnt"), unit_id: UNIT, reported_by: DEMO_USER_ID, action_taken: null, completed_at: null, created_at: iso(NOW - (i * 1.3 + 0.1) * 864e5), updated_at: iso(NOW - i * 864e5), ...r }));

/* ---------- PHST (Jaga Darat) ---------- */
const C = [["05:30", "Selesai waktu istirahat malam"], ["07:00", "Apel pagi"], ["08:00", "Upacara penaikan bendera"], ["08:00", "Pemeriksaan alat teknis dan senjata"], ["10:00", "Waktu istirahat minum"], ["12:00", "Istirahat siang"], ["14:00", "Apel siang"], ["16:00", "Selesai istirahat siang"], ["18:00", "Upacara penurunan bendera"], ["19:00", "Apel divisi jaga"], ["20:00", "Penempatan penjagaan"], ["22:00", "Pembatasan lampu penerangan"]];
const OFFICERS = ["Letda Laut (P) Dimas Saputra", "Letda Laut (T) Rizky Hidayat", "Letda Laut (E) Yoga Prasetyo", "Lettu Laut (P) Andi Pratama"];
const orders: Row[] = [], checks: Row[] = [], logs: Row[] = [];
for (let d = 0; d < 7; d++) {
  const date = day(d), o = { id: id("ord"), unit_id: UNIT, activity_date: date, duty_officer: OFFICERS[d % OFFICERS.length], duty_officer_nrp: `DEMO-${10400 + d * 13}`,
    duty_division: "Jaga Darat", duty_nco: `${pick(["Serka", "Sertu", "Serda"])} ${pick(FIRST)} ${pick(LAST)}`, duty_messenger: `Kld ${pick(FIRST)} ${pick(LAST)}`,
    duty_attire: d % 2 ? "PDL + Baret" : "PDH + Pet", situation: "Kapal sandar di dermaga (data simulasi)", readiness_level: "Tingkat III", main_task: "Binpang / Tapkonis", source_file: `PHST-DEMO-${date}.docx`, created_at: iso(NOW - d * 864e5) };
  orders.push(o);
  C.forEach(([t, a], i) => { const done = d > 0 || i < 4; checks.push({ id: id("chk"), unit_id: UNIT, daily_order_id: o.id, activity_date: date, sequence_no: i + 1, scheduled_time: t + ":00", activity_text: a,
    result: done ? (d > 0 && i === 7 ? "issue" : "completed") : "pending", execution_notes: d > 0 && i === 7 ? "Lampu tiang bendera redup (demo)" : null, checked_at: done ? iso(NOW - d * 864e5 - (12 - i) * 3600e3) : null, checked_by: done ? DEMO_USER_ID : null }); });
  const L = (category: string, title: string, description: string, time: string | null = null) => logs.push({ id: id("log"), unit_id: UNIT, activity_date: date, activity_time: time, category, title, description, status: "recorded", created_by: DEMO_USER_ID, created_at: iso(NOW - d * 864e5 - logs.length * 1000) });
  L("A. SITUASI", "Posisi", "Kapal sandar di dermaga (data simulasi)"); L("A. SITUASI", "Tingkat kesiagaan", "Tingkat III");
  L("B. TUGAS POKOK", "Tugas Pokok", "Binpang / Tapkonis");
  L("D. KHUSUS", "OPS", "Kegiatan:\n• Olahraga pagi di geladak\n• Latihan peran kebakaran"); L("D. KHUSUS", "SIN", "Kegiatan:\n• Perawatan mesin bantu\n• Pengecekan level oli");
  L("D. KHUSUS", "EKA", "Kegiatan:\n• Uji fungsi radio VHF"); L("D. KHUSUS", "LOG", "Kegiatan:\n• Penerimaan air tawar di dermaga");
  L("F. LAIN-LAIN", "Waspada terhadap tamu yang keluar masuk", ""); L("F. LAIN-LAIN", "Tingkatkan kewaspadaan bahaya kebakaran", "");
  [["07:00", "Apel pagi dilaksanakan"], ["09:30", "Pengisian air tawar 1.500 L"], ["13:15", "Pemeriksaan ruang mesin"], ["19:00", "Serah terima jaga"]].forEach(([t, x]) => L("KEGIATAN", x, `${x} (demo)`, t + ":00"));
}
const rotations: Row[] = [["PH-MH", "A"], ["PT-DH", "B"], ["SH-LM", "C"]].map(([w, dv]) => ({ id: id("rot"), unit_id: UNIT, duty_date: TODAY, watch_code: w, division: dv, set_by: accounts[2].id, updated_at: iso(NOW - 2 * 3600e3) }));
const reports: Row[] = Array.from({ length: 6 }, (_, i) => ({ id: id("rpt"), unit_id: UNIT, duty_date: day(i + 1), status: i ? "approved" : "submitted",
  approved_at: i ? iso(NOW - i * 864e5) : null, approved_by: i ? accounts[1].id : null, approval_text: i ? "Laporan diterima. (demo)" : null, created_by: accounts[2].id,
  report_data: { watch_assignment: { new_watch_name: OFFICERS[(i + 1) % OFFICERS.length], new_watch_rank: "" }, activity_logs: [] }, created_at: iso(NOW - (i + 1) * 864e5) }));
const assignments: Row[] = Array.from({ length: 7 }, (_, d) => ({ id: id("asg"), unit_id: UNIT, duty_date: day(d), duty_role: "Perwira Jaga", watch_type: "Jaga Darat", new_watch_name: OFFICERS[d % OFFICERS.length].replace(/^\S+ \S+ \(\S+\) /, ""), new_watch_rank: "Letda Laut", created_at: iso(NOW - d * 864e5) }));

/* ---------- position fallback (used only when the real latest fix is unavailable) ---------- */
const fallbackFix = { unit_id: UNIT, position_at: iso(NOW - 600e3), latitude: -6.1036, longitude: 106.8817, speed_knots: 0, course_degrees: 58, source: "demo_fallback", accuracy_m: null, satellites: null, fix_quality: "Demo position (real fix unavailable)" };

const DB: Record<string, Row[]> = {
  profiles: accounts, personnel, inventory_items: inventory, stock_movements: movements, maintenance_assets: assets, maintenance_records: maintenance,
  phst_daily_orders: orders, phst_checklist_items: checks, activity_logs: logs, sea_watch_rotations: rotations, daily_watch_reports: reports, daily_watch_assignments: assignments,
  vessel_gps_positions: [fallbackFix], checklists: [], checklist_items: [], checklist_runs: [], checklist_responses: [], phst_schedule_items: [], phst_execution_records: [], phst_verifications: [],
  units: [{ id: UNIT, name: "KRI ALAMANG-644" }], departments: [],
};

/* real latest fix (position fields only), refreshed every minute */
let posLoaded = 0;
async function refreshPosition() {
  if (Date.now() - posLoaded < 60_000) return; posLoaded = Date.now();
  try {
    const r = await fetch("/api/demo-position", { cache: "no-store" }); if (!r.ok) return;
    const j = await r.json(); if (j && Number.isFinite(j.latitude) && Number.isFinite(j.longitude)) DB.vessel_gps_positions = [{ ...fallbackFix, ...j, unit_id: UNIT }];
  } catch { /* keep fallback */ }
}

/* ---------- PostgREST-like evaluation ---------- */
const parseVal = (v: string): any => v === "null" ? null : v === "true" ? true : v === "false" ? false : v;
const cmp = (a: any, b: any) => { const na = Number(a), nb = Number(b); return Number.isFinite(na) && Number.isFinite(nb) && a !== "" && b !== "" && typeof a !== "boolean" ? na - nb : String(a ?? "").localeCompare(String(b ?? "")); };
function test(row: Row, col: string, expr: string): boolean {
  let neg = false; if (expr.startsWith("not.")) { neg = true; expr = expr.slice(4); }
  const dot = expr.indexOf("."), op = expr.slice(0, dot), raw = expr.slice(dot + 1), v = row[col];
  let ok = true;
  switch (op) {
    case "eq": ok = String(v) === String(parseVal(raw)) || (v === parseVal(raw)); break;
    case "neq": ok = String(v) !== String(parseVal(raw)); break;
    case "gt": ok = v != null && cmp(v, raw) > 0; break; case "gte": ok = v != null && cmp(v, raw) >= 0; break;
    case "lt": ok = v != null && cmp(v, raw) < 0; break; case "lte": ok = v != null && cmp(v, raw) <= 0; break;
    case "is": ok = raw === "null" ? v == null : v === parseVal(raw); break;
    case "in": { const list = raw.replace(/^\(|\)$/g, "").split(",").map(s => s.replace(/^"|"$/g, "")); ok = list.includes(String(v)); break; }
    case "like": case "ilike": { const re = new RegExp("^" + raw.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/[*%]/g, ".*") + "$", op === "ilike" ? "i" : ""); ok = re.test(String(v ?? "")); break; }
    case "cs": { const want = raw.replace(/^\{|\}$/g, "").split(","); ok = Array.isArray(v) && want.every(w => v.includes(w)); break; }
    default: ok = true;
  }
  return neg ? !ok : ok;
}
const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);
function query(table: string, sp: URLSearchParams) {
  let rows = (DB[table] || []).slice();
  for (const [k, v] of sp) if (!RESERVED.has(k)) {
    if (k === "or") { const parts = v.replace(/^\(|\)$/g, "").split(","); rows = rows.filter(r => parts.some(p => { const d = p.indexOf("."); return test(r, p.slice(0, d), p.slice(d + 1)); })); }
    else rows = rows.filter(r => test(r, k, v));
  }
  const order = sp.get("order");
  if (order) { const keys = order.split(",").map(s => { const [c, dir] = s.split("."); return { c, desc: dir === "desc" }; });
    rows.sort((a, b) => { for (const { c, desc } of keys) { const r = cmp(a[c], b[c]); if (r) return desc ? -r : r; } return 0; }); }
  const total = rows.length, off = Number(sp.get("offset") || 0), lim = Number(sp.get("limit") || 0);
  rows = rows.slice(off, lim ? off + lim : undefined);
  return { rows, total };
}
const json = (body: any, status = 200, extra: Record<string, string> = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json", ...extra } });
const rangeHdr = (n: number, total: number) => ({ "content-range": n ? `0-${n - 1}/${total}` : `*/${total}` });
function stamp(table: string, r: Row): Row {
  const t = iso(Date.now());
  const base: Row = { id: r.id ?? (globalThis.crypto?.randomUUID?.() || id(table)), unit_id: UNIT, created_at: t, updated_at: t };
  if (table === "maintenance_records") Object.assign(base, { status: "reported", completed_at: null, action_taken: null });
  if (table === "checklist_runs") Object.assign(base, { performed_at: t, completed_at: null });
  return { ...base, ...r };
}

const b64u = (o: object) => (typeof btoa === "function" ? btoa(JSON.stringify(o)) : "").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const DEMO_JWT = () => `${b64u({ alg: "HS256", typ: "JWT" })}.${b64u({ sub: DEMO_USER_ID, role: "authenticated", aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 * 24 * 365, email: "kabuzen@demo.alnav" })}.demo`;
const AUTH_USER = { id: DEMO_USER_ID, aud: "authenticated", role: "authenticated", email: me.email, app_metadata: { provider: "email" }, user_metadata: { full_name: "KABUZEN" }, created_at: me.created_at };

async function handle(url: URL, method: string, headers: Headers, bodyText: string | null): Promise<Response> {
  const p = url.pathname, single = (headers.get("accept") || "").includes("vnd.pgrst.object");
  const body = bodyText ? (() => { try { return JSON.parse(bodyText); } catch { return null; } })() : null;
  if (p.startsWith("/auth/v1/user")) return json(AUTH_USER);
  if (p.startsWith("/auth/v1/logout")) return new Response(null, { status: 204 });
  if (p.startsWith("/auth/v1/")) return json({ access_token: DEMO_JWT(), token_type: "bearer", expires_in: 3600 * 24 * 365, refresh_token: "demo", user: AUTH_USER });
  if (p.startsWith("/storage/v1/")) return json({ error: "Documents are not available in the demo." }, 400);
  if (p.startsWith("/functions/v1/")) {
    const fn = p.split("/").pop();
    if (fn === "admin-invite-user" && body) { const row = stamp("profiles", { full_name: body.full_name || body.email, rank_title: body.rank_title || "", role: body.role || "viewer", department_code: body.department_code || null, is_department_head: !!body.is_department_head, stock_classes: body.stock_classes || ["I"], can_access_class_v: (body.stock_classes || []).includes("V"), email: body.email, is_active: true }); DB.profiles.push(row); return json({ success: true, user_id: row.id, demo: true }); }
    if (fn === "admin-manage-user" && body) { const t = DB.profiles.find(r => r.id === body.profile_id || r.id === body.user_id); if (t) { if (body.action === "delete") DB.profiles = DB.profiles.filter(r => r !== t); else t.is_active = true; } return json({ success: true, mode: body.action === "delete" ? "deleted" : "restored", demo: true }); }
    return json({ success: true, demo: true });
  }
  const m = p.match(/\/rest\/v1\/(rpc\/)?([a-z_]+)/); if (!m) return json({});
  const [, rpc, name] = m;
  if (rpc) {
    if (name === "personnel_directory") { const { rows, total } = query("personnel", url.searchParams); return method === "HEAD" ? new Response(null, { status: 200, headers: rangeHdr(rows.length, total) }) : json(rows, 200, rangeHdr(rows.length, total)); }
    if (name === "admin_update_account" && body) { const t = DB.profiles.find(r => r.id === body.p_profile_id); if (t) Object.assign(t, { role: body.p_role, department_code: body.p_department_code, is_department_head: body.p_is_department_head, stock_classes: body.p_stock_classes, can_access_class_v: (body.p_stock_classes || []).includes("V"), is_active: body.p_is_active }); return json(null); }
    return json(null);
  }
  if (name === "vessel_gps_positions") await refreshPosition();
  const table = name; DB[table] = DB[table] || [];
  if (method === "GET" || method === "HEAD") {
    const { rows, total } = query(table, url.searchParams);
    if (method === "HEAD") return new Response(null, { status: 200, headers: rangeHdr(rows.length, total) });
    if (single) return rows.length ? json(rows[0]) : json({ code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: "The result contains 0 rows" }, 406);
    return json(rows, 200, rangeHdr(rows.length, total));
  }
  const ret = (rows: Row[], status: number) => (headers.get("prefer") || "").includes("return=representation") ? (single ? json(rows[0] ?? null, status) : json(rows, status)) : new Response(null, { status });
  if (method === "POST") {
    const list = (Array.isArray(body) ? body : [body]).filter(Boolean) as Row[];
    const conflict = url.searchParams.get("on_conflict"), upsert = (headers.get("prefer") || "").includes("resolution=merge-duplicates") || !!conflict;
    const out = list.map(r => {
      if (upsert) { const keys = (conflict || "id").split(","); const hit = DB[table].find(x => keys.every(k => String(x[k]) === String(r[k] ?? (k === "unit_id" ? UNIT : undefined)))); if (hit) { Object.assign(hit, r, { updated_at: iso(Date.now()) }); return hit; } }
      const row = stamp(table, r); DB[table].unshift(row); return row;
    });
    return ret(out, 201);
  }
  if (method === "PATCH") { const { rows } = query(table, url.searchParams); rows.forEach(r => Object.assign(r, body, { updated_at: body?.updated_at ?? iso(Date.now()) })); return ret(rows, 200); }
  if (method === "DELETE") { const { rows } = query(table, url.searchParams); DB[table] = DB[table].filter(r => !rows.includes(r)); return ret(rows, 200); }
  return json({}, 405);
}

/** fetch() replacement handed to supabase-js in the web demo. */
export async function demoFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = input instanceof Request ? input : null;
  const url = new URL(req ? req.url : String(input));
  const method = (init?.method || req?.method || "GET").toUpperCase();
  const headers = new Headers(init?.headers || req?.headers);
  const bodyText = typeof init?.body === "string" ? init.body : req && method !== "GET" && method !== "HEAD" ? await req.text() : null;
  return handle(url, method, headers, bodyText);
}

/** In-memory auth storage pre-seeded with the demo session (supabase-js reads it on start). */
export function demoAuthStorage(storageKey: string) {
  const session = JSON.stringify({ access_token: DEMO_JWT(), refresh_token: "demo", token_type: "bearer", expires_in: 3600 * 24 * 365, expires_at: Math.floor(Date.now() / 1000) + 3600 * 24 * 365, user: AUTH_USER });
  const mem: Record<string, string> = { [storageKey]: session };
  return { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v; }, removeItem: (k: string) => { delete mem[k]; } };
}
