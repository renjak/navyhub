import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import {
  DEMO_UNIT_ID, DEMO_USER_ID, DEMO_ARCHIVE_BUCKET, DEMO_ARCHIVE_MAX_BYTES, DEMO_ARCHIVE_TTL_MS, DEMO_ARCHIVE_UPLOADS_PER_HOUR,
  DEMO_ARCHIVE_MAX_FILES, DEMO_ARCHIVE_MAX_TOTAL_BYTES, DEMO_ARCHIVE_LINK_TTL_S, DEMO_ARCHIVE_INLINE_EXT, DEMO_ARCHIVE_MSG,
  DEMO_ARCHIVE_MAGIC_LEN, demoArchiveCheckFile, demoArchiveCheckRow, demoArchiveExt, demoArchiveMimeFor, demoArchivePathOk,
  DEMO_V215_TABLES, DEMO_V215_SPECS, DEMO_V217_TABLES, DEMO_V217_SPECS, demoPatchColumnMsg,
  DEMO_ACCOUNT_IDENTITY_RPC, DEMO_ACCOUNT_IDENTITY_ARGS, demoAccountIdentityArgsError,
} from "../../../demo/dataset";

/* Proxy demo web bersama (KABUZEN) → proyek Supabase DEMO (bukan produksi).
   - Browser (demo/data.ts) mengirim /rest/v1/*, /functions/v1/* dan /storage/v1/* ke /api/demo/<path yang sama>.
   - Kunci service demo hanya dibaca di server dari DEMO_SUPABASE_SERVICE_ROLE_KEY; header
     apikey/Authorization dari browser tidak pernah diteruskan (identitas klien diabaikan;
     setiap pengunjung adalah akun demo KABUZEN).
   - Hanya tabel/RPC dalam daftar izin; PATCH wajib id=eq.<uuid>; DELETE hanya archive_documents
     dengan id=eq.<uuid> (dokumen contoh ditolak); body ≤ 64 KB (unggahan arsip ≤ 4 MB);
     batas laju per IP; penulisan hanya dari halaman yang sama (same-origin) dan dapat dimatikan
     dengan DEMO_WRITES_ENABLED=false.
   - Storage: HANYA bucket arsip-kapal (Pusat Arsip): unggah (POST /storage/v1/object/arsip-kapal/<path>),
     hapus (DELETE /storage/v1/object/arsip-kapal {prefixes}) dan tautan bertanda
     (POST /storage/v1/object/sign/arsip-kapal/<path>) → /api/demo/file/<token> (HMAC, 60 detik, same-origin,
     header aman). Unggahan: ≤ 4 MB, PDF/Word/Excel/JPG/PNG (MIME + ekstensi + magic bytes), path
     '<unit demo>/<uuid>/<nama>', 20 unggahan per IP per jam, maks. 300 file pengunjung; terhapus otomatis
     setelah 24 jam (pembersihan oportunistik paling sering sekali per 10 menit per instance).
   - Menolak berjalan bila DEMO_SUPABASE_URL menunjuk ke produksi, dan memeriksa tabel penanda
     demo_meta sebelum meneruskan. Bila tidak dapat meneruskan: 503 + header x-alnav-demo: offline
     (klien lalu beralih ke mesin lokal di browser).
   - vessel_gps_positions TIDAK pernah lewat sini (posisi nyata tetap dari /api/demo-position).
   - Personel (Versi 2.1.4): POST/PATCH menerima semua kolom data personel (nama, pangkat, NRP, jabatan, departemen,
     periode, TMT, tempat/tanggal lahir, pendidikan, keterangan, source_label, updated_at); id dibuang dan unit_id selalu
     unit demo; PATCH tetap wajib id=eq.<uuid>, DELETE personel tidak tersedia. Versi 2.1.6: baris personel Komandan KRI
     tidak dikunci lagi dan diteruskan seperti baris lain (trigger kunci database demo dihapus oleh supabase/demo/v216.sql).
   - Versi 2.1.5 (daftar izin bersama DEMO_V215_SPECS di demo/dataset.ts): readiness_reports dan night_orders
     (GET/HEAD/POST/PATCH/DELETE), night_order_acks (GET/HEAD/POST), crew_notices dan tide_entries (GET/HEAD/POST/DELETE).
     Kolom pelaku dipaksa KABUZEN, kolom yang diisi trigger dibuang; DELETE tetap wajib tepat satu id=eq.<uuid>, hanya
     ditambah filter eq yang dikirim UI (status). Versi 2.1.6: resupply_plans, resupply_plan_items dan liferafts (Rencana
     Bekal Ulang dan Rakit Penolong) dihapus dari daftar izin (tabelnya dihapus di database demo oleh supabase/demo/v216.sql),
     jadi permintaan ke tabel itu dijawab 404/PGRST205 tanpa diteruskan.
     vessel_sensor_readings hanya GET/HEAD (selalu kosong di demo); fungsi ingest sensor/GPS tidak pernah dibuka.
     Sebelum baca tabel 2.1.5, proxy memanggil demo_ensure_v215() paling sering sekali per 10 menit per instance.
     "Tarik kembali" (PATCH {status:'draft'} dengan id + status=eq.diajukan) lewat jalur PATCH biasa; trigger demo
     memutuskan.
   - Versi 2.1.7 (daftar izin bersama DEMO_V217_SPECS): command_board (Papan Komando: OPERASI/BINPANG + Perintah Khusus
     Komandan, satu baris per unit) hanya GET/HEAD dan PATCH — tanpa POST/DELETE (405). Body PATCH hanya boleh
     operation_mode, operation_name, special_order (kolom yang diisi trigger dibuang, kolom lain 400); unit selalu
     dipaksa ke unit demo; PATCH boleh dengan id=eq.<uuid> atau hanya filter unit (tabel berisi satu baris per unit).
     Validasi dan pelaku (KABUZEN) diputuskan trigger guard_command_board di database demo (supabase/demo/v217.sql).
     Sebelum baca, proxy memanggil demo_ensure_v215() (batas sama) yang juga memastikan baris papan unit demo ada.
   - Versi 2.1.8: RPC admin_update_account_identity (ubah nama akun dan pangkat; pemilik: "di web oleh user yang aktif
     pakai web nya" = KABUZEN, admin di data demo). Hanya POST, tepat tiga argumen (p_profile_id uuid|null, p_full_name
     teks|null, p_rank_title teks|null; bentuk lain 400 tanpa diteruskan, demoAccountIdentityArgsError di dataset.ts).
     Pemanggil, unit, normalisasi dan validasi diputuskan fungsi database demo (supabase/demo/v218.sql) dengan pesan
     yang sama dengan migrasi produksi; galatnya diteruskan apa adanya. Bila fungsi belum ada di database demo,
     PostgREST menjawab PGRST202 dan UI menampilkan "Ubah nama dan pangkat belum aktif di database ini." */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_BODY = 64 * 1024;
/** Unggahan arsip: file ≤ 4 MB + ruang untuk pembungkus multipart. */
const MAX_UPLOAD_BODY = DEMO_ARCHIVE_MAX_BYTES + 64 * 1024;
const STORAGE_TIMEOUT_MS = 12_000;
const CLEANUP_EVERY_MS = 10 * 60_000;
const ARCHIVE_TABLE = "archive_documents";
const FILE_ROUTE = "/api/demo/file/";
const MAX_STRING = 10_000;
const UPSTREAM_TIMEOUT_MS = 8_000;
const SENTINEL_OK_TTL_MS = 10 * 60_000;
const SENTINEL_FAIL_TTL_MS = 30_000;
const ENSURE_EVERY_MS = 10 * 60_000;
const ENSURE_RETRY_MS = 60_000;
const READ_LIMIT = 600, READ_WINDOW_MS = 60_000;
const WRITE_WINDOW_MS = 5 * 60_000;
/* New rows per IP per hour (all tables together). The demo DB refuses inserts past 5000 rows per table, so a few
   large anonymous batches must not be able to fill it (P12-SEC-2). A PHST import of about a week is ~300 rows. */
const ROW_WINDOW_MS = 60 * 60_000;
/** Section C items per PHST day accepted from the demo (normal PHST: about 10–30). */
const MAX_CHECK_ITEMS = 60;
const PROD_PROJECT_REF = "unrczmuesfcelqeesrnp";

/* ---------- daftar izin ---------- */
/* m: G=GET H=HEAD P=POST U=PATCH D=DELETE. required = kolom pelaku yang selalu diisi DEMO_USER_ID saat POST
   (dan saat PATCH bila dikirim); optional = diisi DEMO_USER_ID hanya bila dikirim tidak kosong. */
type TableSpec = {
  m: string; unit: boolean; upsert?: string[]; required?: string[]; optional?: string[]; strip?: string[]; stripPatch?: string[]; maxRows?: number;
  /** Filter eq tambahan yang boleh menyertai DELETE id=eq.<uuid> (mis. status=eq.draft). */
  deleteFilters?: string[];
  /** Extra row check after normalisation: returns an Indonesian refusal text, or null. `count` = rows in this request. */
  check?: (row: Record<string, unknown>, count: number) => string | null;
  /** Columns the proxy always sets on POST (after `check`). */
  force?: () => Record<string, unknown>;
  /** Versi 2.1.7: the only columns a PATCH body may carry (after `strip`); anything else → 400. */
  patchOnly?: string[];
  /** Versi 2.1.7: one row per unit, so PATCH may target the (forced) demo unit without id=eq.<uuid>. */
  patchByUnit?: boolean;
};
const TABLES: Record<string, TableSpec> = {
  profiles: { m: "GH", unit: true },
  personnel: { m: "GHPU", unit: true },
  inventory_items: { m: "GHPU", unit: true, stripPatch: ["stock_ready", "stock_unready", "initial_quantity"] },
  stock_movements: { m: "GHP", unit: true, required: ["recorded_by"], strip: ["approved_by", "approved_at"] },
  maintenance_assets: { m: "GHPU", unit: true },
  maintenance_records: { m: "GHPU", unit: true, required: ["reported_by"] },
  activity_logs: { m: "GHPU", unit: true, required: ["created_by"], strip: ["verified_by", "verified_at"], maxRows: 500, check: checkActivityLog },
  phst_daily_orders: { m: "GHPU", unit: true, upsert: ["unit_id,activity_date"], optional: ["created_by"] },
  phst_checklist_items: { m: "GHPU", unit: true, upsert: ["daily_order_id,sequence_no"], optional: ["checked_by"], maxRows: MAX_CHECK_ITEMS, check: checkChecklistItem },
  phst_commander_reviews: { m: "GHP", unit: true, required: ["reviewed_by"] },
  sea_watch_rotations: { m: "GHP", unit: true, upsert: ["unit_id,duty_date,watch_code"], required: ["set_by"], maxRows: 3 },
  daily_watch_reports: { m: "GHPU", unit: true, required: ["created_by"], strip: ["approved_by", "approved_at"], stripPatch: ["report_data", "duty_date", "assignment_id"], check: checkWatchReport },
  daily_watch_assignments: { m: "GH", unit: true },
  checklist_runs: { m: "GH", unit: true },
  checklist_responses: { m: "GH", unit: false },
  checklist_items: { m: "GH", unit: false },
  checklists: { m: "GH", unit: true },
  /* Pusat Arsip: unggahan pengunjung selalu is_seed = false dan kedaluwarsa 24 jam (database demo juga memaksanya). */
  archive_documents: {
    m: "GHPD", unit: true, required: ["uploaded_by"], strip: ["is_seed", "expires_at", "uploaded_by_name", "created_at"],
    check: row => demoArchiveCheckRow(row),
    force: () => ({ is_seed: false, expires_at: new Date(Date.now() + DEMO_ARCHIVE_TTL_MS).toISOString() }),
  },
  /* Versi 2.1.5: alur dijaga trigger database demo (supabase/demo/v215.sql); KABUZEN = admin dapat mencoba setiap langkah. */
  ...Object.fromEntries(DEMO_V215_TABLES.map(name => {
    const v = DEMO_V215_SPECS[name];
    return [name, { m: v.m, unit: true, required: v.required, optional: v.optional, strip: v.strip, maxRows: v.maxRows, deleteFilters: v.deleteFilters } satisfies TableSpec];
  })),
  /* Versi 2.1.7: Papan Komando — GET/HEAD/PATCH saja; trigger database demo memvalidasi dan mengisi pelaku. */
  ...Object.fromEntries(DEMO_V217_TABLES.map(name => {
    const v = DEMO_V217_SPECS[name];
    return [name, { m: v.m, unit: true, strip: v.strip, patchOnly: v.patchOnly, patchByUnit: v.patchByUnit } satisfies TableSpec];
  })),
};
/** Tabel yang isinya dijaga demo_ensure_v215(): tabel 2.1.5 (kecuali sensor: selalu kosong) dan, sejak v217.sql,
    baris Papan Komando unit demo. */
const V215_ENSURE = new Set<string>([...DEMO_V215_TABLES.filter(n => n !== "vessel_sensor_readings"), ...DEMO_V217_TABLES]);
/* ---------- row checks (function declarations: hoisted above TABLES) ---------- */
const PHST_CATEGORIES = ["A. SITUASI", "B. TUGAS POKOK", "C. UMUM", "D. KHUSUS", "F. LAIN-LAIN", "PHST META"];
/** Several rows in one request are only accepted in the PHST-import shape (page.tsx importPhstPlans). */
function checkActivityLog(row: Record<string, unknown>, count: number): string | null {
  if (count <= 1) return null;
  const ok = typeof row.category === "string" && PHST_CATEGORIES.includes(row.category)
    && typeof row.activity_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.activity_date)
    && typeof row.title === "string" && row.title.trim().length > 0;
  return ok ? null : "Penyimpanan banyak kegiatan sekaligus hanya untuk impor PHST.";
}
/** Section C has at most MAX_CHECK_ITEMS items per day (upsert key daily_order_id + sequence_no). */
function checkChecklistItem(row: Record<string, unknown>): string | null {
  const n = row.sequence_no;
  if (n === undefined) return null;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= MAX_CHECK_ITEMS ? null : `Nomor urut ceklis harus 1–${MAX_CHECK_ITEMS}.`;
}
/** report_data is rendered by the archive (print/Word/CSV): only the shape the app writes, flat scalar rows. */
const REPORT_LISTS = ["activity_logs", "checklist_runs", "checklist_responses", "checklist_items"];
const REPORT_KEYS = [...REPORT_LISTS, "watch_assignment", "generated_at", "generated_by"];
function scalarCell(v: unknown): boolean { return v === null || typeof v === "number" || typeof v === "boolean" || (typeof v === "string" && v.length <= 4000); }
function flatRow(v: unknown): boolean {
  return !!v && typeof v === "object" && !Array.isArray(v) && Object.entries(v as Record<string, unknown>).every(([k, x]) => /^[a-z_][a-z0-9_]{0,62}$/.test(k) && scalarCell(x));
}
function checkWatchReport(row: Record<string, unknown>): string | null {
  if (!("report_data" in row)) return null;
  const bad = "Isi rekap jaga tidak valid untuk demo.";
  const d = row.report_data;
  if (!d || typeof d !== "object" || Array.isArray(d)) return bad;
  for (const [k, v] of Object.entries(d as Record<string, unknown>)) {
    if (!REPORT_KEYS.includes(k)) return bad;
    if (REPORT_LISTS.includes(k)) { if (!Array.isArray(v) || v.length > 500 || !v.every(flatRow)) return bad; }
    else if (k === "watch_assignment") { if (v !== null && !flatRow(v)) return bad; }
    else if (!(v === null || (typeof v === "string" && v.length <= 200))) return bad;
  }
  return null;
}
type RpcSpec = {
  m: string; write: boolean; args: string[]; required: string[];
  /** Versi 2.1.8: pemeriksaan bentuk argumen tambahan (setelah daftar argumen); { code, message } → 400, tidak diteruskan. */
  check?: (args: Record<string, unknown>) => { code: string; message: string } | null;
};
const RPCS: Record<string, RpcSpec> = {
  personnel_directory: { m: "GHP", write: false, args: [], required: [] },
  admin_update_account: {
    m: "P", write: true,
    args: ["p_profile_id", "p_role", "p_department_code", "p_is_department_head", "p_stock_classes", "p_is_active"],
    required: ["p_profile_id", "p_role", "p_department_code", "p_is_department_head", "p_stock_classes", "p_is_active"],
  },
  report_maintenance_fault: {
    m: "P", write: true,
    args: ["p_issue", "p_priority", "p_asset_id", "p_part_code", "p_part_name", "p_category", "p_location", "p_report_date"],
    required: ["p_issue"],
  },
  /* Versi 2.1.8: ubah nama akun dan pangkat (aturan bersama di dataset.ts; fungsi database demo: supabase/demo/v218.sql). */
  [DEMO_ACCOUNT_IDENTITY_RPC]: {
    m: "P", write: true, args: [...DEMO_ACCOUNT_IDENTITY_ARGS], required: [...DEMO_ACCOUNT_IDENTITY_ARGS],
    check: args => demoAccountIdentityArgsError(args),
  },
};
const FUNCTIONS = ["admin-invite-user", "admin-manage-user"] as const;
type FnName = (typeof FUNCTIONS)[number];
const INVITE_KEYS = ["email", "full_name", "rank_title", "role", "department_code", "is_department_head", "stock_classes", "can_access_class_v"];

type Target =
  | { kind: "health" }
  | { kind: "table"; name: string; spec: TableSpec }
  | { kind: "rpc"; name: string; spec: RpcSpec }
  | { kind: "fn"; name: FnName }
  | { kind: "storage"; op: "object" | "remove" | "sign"; path: string }
  | { kind: "file"; token: string };

const LETTER: Record<string, string> = { GET: "G", HEAD: "H", POST: "P", PATCH: "U", DELETE: "D" };
/** Hanya kunci milik daftar itu sendiri (bukan "__proto__", "constructor", "toString", … dari Object.prototype). */
const own = <T,>(map: Record<string, T>, key: string): T | undefined => (Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined);

/* ---------- jawaban ---------- */
type Json = Record<string, unknown> | unknown[] | string | number | boolean | null;
function reply(status: number, body: Json | undefined, extra: Record<string, string> = {}): Response {
  const headers: Record<string, string> = { "cache-control": "no-store", ...extra };
  if (body !== undefined) headers["content-type"] = "application/json; charset=utf-8";
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers });
}
const fail = (status: number, message: string, code = `ALNAV${status}`, extra: Record<string, string> = {}) =>
  reply(status, { code, message, details: null, hint: null }, extra);
const offline = () => fail(503, "Demo bersama sedang tidak tersedia.", "ALNAV503", { "x-alnav-demo": "offline" });
const ALLOW = "GET, HEAD, POST, PATCH, DELETE";
/** Galat bergaya Storage API ({statusCode, error, message}; storage-js membaca message). */
const sfail = (status: number, message: string, error = "Error", extra: Record<string, string> = {}) =>
  reply(status, { statusCode: String(status), error, message }, extra);
/** Bucket/tabel arsip belum dibuat di database demo: pesan yang dikenali UI sebagai "belum aktif". */
const archiveInactive = () => sfail(404, "Bucket not found", "Bucket not found");

/* ---------- konfigurasi & pengaman produksi ---------- */
type Cfg = { base: string; key: string; jwt: boolean };
const hostOf = (raw: string | undefined) => { try { return raw ? new URL(raw).hostname.toLowerCase() : ""; } catch { return ""; } };
let warned = "";
function warnOnce(msg: string) { if (warned !== msg) { warned = msg; console.error("demo proxy: " + msg); } }

function config(): Cfg | null {
  const raw = (process.env.DEMO_SUPABASE_URL || "").trim();
  const key = (process.env.DEMO_SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!raw || !key) { warnOnce("DEMO_SUPABASE_URL / DEMO_SUPABASE_SERVICE_ROLE_KEY belum diatur; demo berjalan offline."); return null; }
  let u: URL;
  try { u = new URL(raw); } catch { warnOnce("DEMO_SUPABASE_URL tidak valid; demo berjalan offline."); return null; }
  const host = u.hostname.toLowerCase();
  const loopback = host === "127.0.0.1" || host === "localhost";
  const secure = u.protocol === "https:" || (u.protocol === "http:" && loopback && process.env.NODE_ENV !== "production");
  if (!secure) { warnOnce("DEMO_SUPABASE_URL harus https; demo berjalan offline."); return null; }
  const prodHosts = [hostOf(process.env.NEXT_PUBLIC_SUPABASE_URL), hostOf(process.env.SUPABASE_URL)].filter(Boolean);
  if (host.includes(PROD_PROJECT_REF) || raw.toLowerCase().includes(PROD_PROJECT_REF) || prodHosts.includes(host)) {
    warnOnce("DEMO_SUPABASE_URL menunjuk ke database PRODUKSI; proxy demo menolak berjalan.");
    return null;
  }
  return { base: u.origin + u.pathname.replace(/\/+$/, ""), key, jwt: key.startsWith("eyJ") };
}
const writesEnabled = () => (process.env.DEMO_WRITES_ENABLED || "").trim().toLowerCase() !== "false";
function rowLimit(): number {
  const n = Number(process.env.DEMO_ROW_LIMIT);
  return Number.isInteger(n) && n > 0 && n <= 100_000 ? n : 800;
}
function writeLimit(): number {
  const n = Number(process.env.DEMO_WRITE_LIMIT);
  return Number.isInteger(n) && n > 0 && n <= 10_000 ? n : 120;
}
function upstreamHeaders(cfg: Cfg, method: string, extra: Record<string, string> = {}): Record<string, string> {
  const h: Record<string, string> = { apikey: cfg.key, accept: "application/json", ...extra };
  if (cfg.jwt) h.authorization = `Bearer ${cfg.key}`;
  if (method === "GET" || method === "HEAD") h["accept-profile"] = "public"; else h["content-profile"] = "public";
  return h;
}

/* ---------- penanda demo_meta (cache per instance) ---------- */
let sentinelState: { ok: boolean; at: number; base: string } | null = null;
let sentinelFlight: Promise<boolean> | null = null;
async function sentinel(cfg: Cfg): Promise<boolean> {
  const now = Date.now();
  if (sentinelState && sentinelState.base === cfg.base && now - sentinelState.at < (sentinelState.ok ? SENTINEL_OK_TTL_MS : SENTINEL_FAIL_TTL_MS)) return sentinelState.ok;
  if (sentinelFlight) return sentinelFlight;
  sentinelFlight = (async () => {
    let ok = false;
    try {
      const r = await fetch(`${cfg.base}/rest/v1/demo_meta?select=is_demo&limit=1`, { headers: upstreamHeaders(cfg, "GET"), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4_000) });
      if (r.ok) { const j: unknown = await r.json(); ok = Array.isArray(j) && !!j[0] && (j[0] as Record<string, unknown>).is_demo === true; }
    } catch { ok = false; }
    if (!ok) warnOnce("penanda demo_meta tidak dapat dibaca dari database demo; demo berjalan offline.");
    sentinelState = { ok, at: Date.now(), base: cfg.base };
    return ok;
  })();
  try { return await sentinelFlight; } finally { sentinelFlight = null; }
}

/* ---------- demo_ensure_today() paling sering sekali per 10 menit per instance ---------- */
const wibToday = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const ensured = { at: 0, day: "" };
let ensureFlight: Promise<void> | null = null;
async function ensureToday(cfg: Cfg): Promise<void> {
  const today = wibToday();
  if (Date.now() - ensured.at < (ensured.day === today ? ENSURE_EVERY_MS : ENSURE_RETRY_MS)) return;
  if (ensureFlight) return ensureFlight;
  ensureFlight = (async () => {
    try {
      const r = await fetch(`${cfg.base}/rest/v1/rpc/demo_ensure_today`, {
        method: "POST", headers: upstreamHeaders(cfg, "POST", { "content-type": "application/json" }), body: "{}",
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5_000),
      });
      if (r.ok) ensured.day = today; else console.error(`demo proxy: demo_ensure_today gagal (HTTP ${r.status}).`);
    } catch { console.error("demo proxy: demo_ensure_today tidak merespons."); }
    finally { ensured.at = Date.now(); }
  })();
  try { await ensureFlight; } finally { ensureFlight = null; }
}

/* ---------- Versi 2.1.5: demo_ensure_v215() paling sering sekali per 10 menit per instance ----------
   Menjaga isi contoh harian (laporan kesiapan kemarin/hari ini, Perintah Malam hari ini, pasang surut hari ini/besok)
   dan memangkas baris contoh > 30 hari. 404 (v215.sql belum dipasang) tidak diulang lebih sering dari 10 menit. */
const ensured215 = { at: 0, day: "" };
let ensure215Flight: Promise<void> | null = null;
async function ensureV215(cfg: Cfg): Promise<void> {
  const today = wibToday();
  if (Date.now() - ensured215.at < (ensured215.day === today ? ENSURE_EVERY_MS : ENSURE_RETRY_MS)) return;
  if (ensure215Flight) return ensure215Flight;
  ensure215Flight = (async () => {
    try {
      const r = await fetch(`${cfg.base}/rest/v1/rpc/demo_ensure_v215`, {
        method: "POST", headers: upstreamHeaders(cfg, "POST", { "content-type": "application/json" }), body: "{}",
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5_000),
      });
      if (r.ok || r.status === 404) ensured215.day = today; else console.error(`demo proxy: demo_ensure_v215 gagal (HTTP ${r.status}).`);
      try { await r.body?.cancel(); } catch { /* abaikan */ }
    } catch { console.error("demo proxy: demo_ensure_v215 tidak merespons."); }
    finally { ensured215.at = Date.now(); }
  })();
  try { await ensure215Flight; } finally { ensure215Flight = null; }
}

/* ---------- batas laju per IP (best effort, per instance; disarankan juga aturan WAF Vercel) ---------- */
const buckets = new Map<string, { n: number; reset: number }>();
function clientKey(req: NextRequest): string {
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || (req.headers.get("x-real-ip") || "").trim() || "lokal";
  return createHash("sha256").update(ip + "|" + (process.env.DEMO_RATE_SALT || "alnav-demo")).digest("hex").slice(0, 32);
}
/** Take `n` units from a bucket; refuses (and takes nothing) when the bucket would go over `limit`. */
function take(key: string, n: number, limit: number, windowMs: number): boolean {
  const now = Date.now();
  if (buckets.size > 20_000) for (const [k, b] of buckets) if (now >= b.reset) buckets.delete(k);
  let b = buckets.get(key);
  if (!b || now >= b.reset) { b = { n: 0, reset: now + windowMs }; buckets.set(key, b); }
  if (b.n + n > limit) return false;
  b.n += n;
  return true;
}
const ROWS_REFUSED = "Batas data demo untuk perangkat ini tercapai. Coba lagi dalam satu jam.";
function allow(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  if (buckets.size > 20_000) for (const [k, b] of buckets) if (now >= b.reset) buckets.delete(k);
  let b = buckets.get(key);
  if (!b || now >= b.reset) { b = { n: 0, reset: now + windowMs }; buckets.set(key, b); }
  b.n += 1;
  return b.n <= limit;
}

/* ---------- same-origin untuk penulisan ---------- */
function sameOrigin(req: NextRequest): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").split(",")[0].trim().toLowerCase();
  try { return !!host && new URL(origin).host.toLowerCase() === host; } catch { return false; }
}

/* ---------- validasi query ---------- */
const KEY_RE = /^[a-z_][a-z0-9_]{0,62}$/;
const SELECT_RE = /^[a-z0-9_,*]{1,600}$/;
const ORDER_PART = "[a-z_][a-z0-9_]*(\\.(asc|desc))?(\\.(nullsfirst|nullslast))?";
const ORDER_RE = new RegExp(`^${ORDER_PART}(,${ORDER_PART}){0,7}$`);
const COLUMNS_RE = /^"?[a-z0-9_]+"?(,"?[a-z0-9_]+"?){0,80}$/;
const FILTER_RE = /^(not\.)?(eq|neq|gt|gte|lt|lte|is|in|like)\.([\s\S]*)$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Nilai filter eq tambahan pada DELETE: kode status atau uuid. */
const DELETE_VALUE_RE = /^([a-z_]{1,20}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const PREFER_OK = new Set(["return=representation", "return=minimal", "count=exact", "resolution=merge-duplicates", "missing=default"]);
const ACCEPT_OK = new Set(["application/json", "application/vnd.pgrst.object+json", "application/vnd.pgrst.object+json;nulls=stripped", "application/vnd.pgrst.array+json;nulls=stripped"]);

type Query = { params: URLSearchParams; columns: boolean; conflict: string | null };
function validateQuery(t: Target, method: string, sp: URLSearchParams): Query | string {
  const out = new URLSearchParams();
  let hasId = false, columns = false, conflict: string | null = null;
  const isTable = t.kind === "table";
  for (const [k, v] of sp) {
    const delFilter = method === "DELETE" && t.kind === "table" && (t.spec.deleteFilters || []).includes(k);
    if (method === "DELETE" && k !== "select" && k !== "id" && k !== "unit_id" && !delFilter) return "Hapus data hanya dengan satu id.";
    if (k === "select") { if (!SELECT_RE.test(v)) return "Kolom yang diminta tidak diizinkan di demo."; out.append(k, v); continue; }
    if (k === "order") { if (method === "POST" && isTable) return "Parameter order tidak berlaku untuk penyimpanan."; if (!ORDER_RE.test(v)) return "Urutan data tidak diizinkan di demo."; out.append(k, v); continue; }
    if (k === "limit") { const n = Number(v); if (!/^\d{1,4}$/.test(v) || n < 1 || n > 2000) return "Batas jumlah data harus 1–2000."; out.append(k, v); continue; }
    if (k === "columns") { if (!(isTable && method === "POST") || !COLUMNS_RE.test(v)) return "Parameter columns tidak diizinkan."; columns = true; continue; }
    if (k === "on_conflict") {
      const norm = v.replace(/["\s]/g, "");
      if (!(t.kind === "table" && method === "POST" && (t.spec.upsert || []).includes(norm))) return "Kunci on_conflict tidak diizinkan untuk tabel ini.";
      conflict = norm; continue;
    }
    if (!KEY_RE.test(k) || k === "or" || k === "and" || k === "offset") return `Parameter "${k.slice(0, 40)}" tidak diizinkan di demo.`;
    if (isTable && method === "POST") return "Filter tidak berlaku untuk penyimpanan data baru.";
    if (t.kind === "table" && t.spec.unit && k === "unit_id") continue;          // diganti unit demo di bawah
    const f = FILTER_RE.exec(v);
    if (!f || v.length > 12_000) return `Filter "${k}" tidak diizinkan di demo.`;
    const op = f[2], val = f[3];
    if (op === "is" && !/^(null|true|false)$/.test(val)) return `Filter "${k}" tidak diizinkan di demo.`;
    if (op === "in") { if (!/^\(.*\)$/.test(val) || val.split(",").length > 300) return `Filter "${k}" tidak diizinkan di demo.`; }
    if (op === "like" && val.length > 64) return `Filter "${k}" terlalu panjang.`;
    if (k === "id" && !f[1] && op === "eq" && UUID_RE.test(val)) hasId = true;
    else if (delFilter) { if (f[1] || op !== "eq" || !DELETE_VALUE_RE.test(val)) return `Filter "${k}" tidak diizinkan untuk hapus data.`; }
    else if (method === "DELETE") return "Hapus data harus menyebut satu baris (id).";
    out.append(k, v);
  }
  if (t.kind === "table" && t.spec.unit && method !== "POST") out.append("unit_id", `eq.${DEMO_UNIT_ID}`);
  if (method === "PATCH" && !hasId && !(t.kind === "table" && t.spec.patchByUnit)) return "Perubahan data harus menyebut satu baris (id).";
  if (method === "DELETE" && (!hasId || out.getAll("id").length !== 1)) return "Hapus data harus menyebut satu baris (id).";
  return { params: out, columns, conflict };
}
function filterPrefer(raw: string | null): string[] {
  return (raw || "").split(",").map(s => s.trim().toLowerCase()).filter(s => PREFER_OK.has(s));
}
function filterAccept(raw: string | null): string {
  const a = (raw || "").replace(/\s+/g, "").toLowerCase();
  return ACCEPT_OK.has(a) ? a : "application/json";
}

/* ---------- body ---------- */
type BodyResult = { ok: true; value: unknown; empty: boolean } | { ok: false; status: number; message: string };
async function readBody(req: NextRequest): Promise<BodyResult> {
  const declared = Number(req.headers.get("content-length") || "0");
  if (Number.isFinite(declared) && declared > MAX_BODY) return { ok: false, status: 413, message: "Data terlalu besar untuk demo (maksimal 64 KB)." };
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (req.body) {
    const reader = req.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) { try { await reader.cancel(); } catch { /* abaikan */ } return { ok: false, status: 413, message: "Data terlalu besar untuk demo (maksimal 64 KB)." }; }
      chunks.push(value);
    }
  }
  const text = Buffer.concat(chunks.map(c => Buffer.from(c))).toString("utf8");
  if (!text.trim()) return { ok: true, value: undefined, empty: true };
  try { return { ok: true, value: JSON.parse(text), empty: false }; }
  catch { return { ok: false, status: 400, message: "Data tidak valid (bukan JSON)." }; }
}
/** Semua string ≤ 10.000 karakter, kedalaman ≤ 8, nama kolom tingkat atas sesuai pola. */
function sane(v: unknown, depth = 0): boolean {
  if (depth > 8) return false;
  if (typeof v === "string") return v.length <= MAX_STRING;
  if (v === null || typeof v === "number" || typeof v === "boolean") return true;
  if (Array.isArray(v)) return v.length <= 2000 && v.every(x => sane(x, depth + 1));
  if (typeof v === "object") return Object.entries(v as Record<string, unknown>).every(([k, x]) => k.length <= 120 && sane(x, depth + 1));
  return false;
}
const isRow = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function normalizeRow(spec: TableSpec, input: Record<string, unknown>, method: "POST" | "PATCH"): Record<string, unknown> | string {
  const row: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) { if (!KEY_RE.test(k)) return `Nama kolom "${k.slice(0, 40)}" tidak valid.`; row[k] = v; }
  delete row.id;
  if (spec.unit) { if (method === "POST") row.unit_id = DEMO_UNIT_ID; else delete row.unit_id; }
  for (const k of spec.strip || []) delete row[k];
  if (method === "PATCH") for (const k of spec.stripPatch || []) delete row[k];
  for (const k of spec.required || []) if (method === "POST" || k in row) row[k] = DEMO_USER_ID;
  for (const k of spec.optional || []) if (row[k] !== undefined && row[k] !== null) row[k] = DEMO_USER_ID;
  if (method === "PATCH" && spec.patchOnly) {
    const bad = Object.keys(row).find(k => !spec.patchOnly!.includes(k));
    if (bad !== undefined) return demoPatchColumnMsg(bad);
  }
  return row;
}

/* ---------- penerusan ke PostgREST demo ---------- */
async function forward(cfg: Cfg, method: string, path: string, params: URLSearchParams, headers: Record<string, string>, body: string | undefined, write: boolean): Promise<Response> {
  const qs = params.toString();
  let res: Response;
  try {
    res = await fetch(`${cfg.base}/${path}${qs ? "?" + qs : ""}`, {
      method, headers: upstreamHeaders(cfg, method, headers), body, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    return write ? fail(504, "Server demo tidak merespons. Periksa kembali apakah data tersimpan sebelum mengulang.") : offline();
  }
  const out: Record<string, string> = { "cache-control": "no-store" };
  for (const k of ["content-type", "content-range", "preference-applied"]) { const v = res.headers.get(k); if (v) out[k] = v; }
  const noBody = method === "HEAD" || res.status === 204 || res.status === 304;
  return new Response(noBody ? null : res.body, { status: res.status, headers: out });
}

/** Panggil RPC demo dan kembalikan {status, json} (untuk emulasi edge function). */
async function callRpc(cfg: Cfg, fn: string, args: Record<string, unknown>): Promise<{ status: number; json: unknown } | null> {
  try {
    const r = await fetch(`${cfg.base}/rest/v1/rpc/${fn}`, {
      method: "POST", headers: upstreamHeaders(cfg, "POST", { "content-type": "application/json" }), body: JSON.stringify(args),
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    let json: unknown = null;
    try { json = await r.json(); } catch { json = null; }
    return { status: r.status, json };
  } catch { return null; }
}

/* ---------- emulasi edge function (AdminAccess membaca success / result / error) ---------- */
async function emulateFunction(cfg: Cfg, name: FnName, body: unknown): Promise<Response> {
  if (!isRow(body)) return reply(200, { success: false, error: "Permintaan tidak valid" });
  let res: { status: number; json: unknown } | null;
  if (name === "admin-invite-user") {
    const p: Record<string, unknown> = {};
    for (const k of INVITE_KEYS) if (k in body) p[k] = body[k];
    res = await callRpc(cfg, "demo_invite_user", { p });
  } else {
    const action = String(body.action ?? ""), id = String(body.profile_id ?? "");
    if (!["delete", "restore"].includes(action) || !UUID_RE.test(id)) return reply(200, { success: false, error: "Permintaan tidak valid" });
    res = await callRpc(cfg, "demo_manage_user", { p_profile_id: id, p_action: action });
  }
  if (!res) return fail(504, "Server demo tidak merespons. Periksa kembali apakah perubahan tersimpan sebelum mengulang.");
  if (res.status >= 200 && res.status < 300 && isRow(res.json)) return reply(200, res.json as Record<string, unknown>);
  const msg = isRow(res.json) && typeof res.json.message === "string" ? res.json.message : "";
  return reply(200, { success: false, error: msg || (name === "admin-invite-user" ? "Akun demo gagal dibuat." : "Akun demo gagal diubah.") });
}

/* =====================================================================================
   Pusat Arsip: emulasi Storage (bucket arsip-kapal saja) + file bertanda same-origin
   ===================================================================================== */
function storageHeaders(cfg: Cfg, extra: Record<string, string> = {}): Record<string, string> {
  const h: Record<string, string> = { apikey: cfg.key, ...extra };
  if (cfg.jwt) h.authorization = `Bearer ${cfg.key}`;
  return h;
}
const objectUrl = (cfg: Cfg, route: string, path: string) =>
  `${cfg.base}/storage/v1/${route}/${DEMO_ARCHIVE_BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`;
/** Salinan Buffer sebagai Uint8Array<ArrayBuffer> (tipe body fetch/Response). */
const toBody = (b: Buffer): Uint8Array<ArrayBuffer> => { const u = new Uint8Array(b.byteLength); u.set(b); return u; };
const inList = (values: string[]) => `in.(${values.map(v => `"${v}"`).join(",")})`;
const SLOW = "Server demo tidak merespons. Coba lagi sebentar lagi.";

/** Baca baris archive_documents unit demo (service role). null = server demo tidak merespons. */
async function archiveRows(cfg: Cfg, params: URLSearchParams): Promise<{ status: number; rows: Record<string, unknown>[] } | null> {
  params.set("unit_id", `eq.${DEMO_UNIT_ID}`);
  try {
    const r = await fetch(`${cfg.base}/rest/v1/${ARCHIVE_TABLE}?${params}`, {
      headers: upstreamHeaders(cfg, "GET"), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    let j: unknown = null;
    try { j = await r.json(); } catch { j = null; }
    return { status: r.status, rows: r.ok && Array.isArray(j) ? j.filter(isRow) : [] };
  } catch { return null; }
}
/** Hapus objek bucket arsip-kapal (service role). */
async function removeObjects(cfg: Cfg, paths: string[]): Promise<{ ok: boolean; removed: Record<string, unknown>[] }> {
  if (!paths.length) return { ok: true, removed: [] };
  try {
    const r = await fetch(`${cfg.base}/storage/v1/object/${DEMO_ARCHIVE_BUCKET}`, {
      method: "DELETE", headers: storageHeaders(cfg, { "content-type": "application/json" }), body: JSON.stringify({ prefixes: paths }),
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
    });
    let j: unknown = null;
    try { j = await r.json(); } catch { j = null; }
    return { ok: r.ok, removed: r.ok && Array.isArray(j) ? j.filter(isRow) : [] };
  } catch { return { ok: false, removed: [] }; }
}
/** Isi bucket (batas global). "missing" = fungsi/bucket arsip belum dibuat di database demo. */
async function archiveUsage(cfg: Cfg): Promise<{ files: number; bytes: number } | "missing" | null> {
  const res = await callRpc(cfg, "demo_archive_usage", {});
  if (!res) return null;
  if (res.status === 404) return "missing";
  if (res.status !== 200 || !isRow(res.json)) return null;
  const files = Number(res.json.files), bytes = Number(res.json.bytes);
  return Number.isFinite(files) && Number.isFinite(bytes) ? { files, bytes } : null;
}

/* ---------- pembersihan oportunistik: unggahan > 24 jam dan objek yatim (paling sering 1×/10 menit/instance) ---------- */
let cleanedAt = 0;
let cleanupFlight: Promise<void> | null = null;
async function cleanupArchive(cfg: Cfg): Promise<void> {
  if (cleanupFlight) return cleanupFlight;
  if (Date.now() - cleanedAt < CLEANUP_EVERY_MS || !writesEnabled()) return;
  cleanedAt = Date.now();
  cleanupFlight = (async () => {
    try {
      const res = await callRpc(cfg, "demo_archive_expired", { p_limit: 50 });
      if (!res || res.status !== 200 || !Array.isArray(res.json)) return;
      const list = res.json.filter(isRow).filter(x => demoArchivePathOk(x.storage_path));
      if (!list.length) return;
      /* objek Storage lebih dulu, lalu barisnya (bila gagal, dicoba lagi pada putaran berikutnya) */
      const rm = await removeObjects(cfg, list.map(x => String(x.storage_path)));
      if (!rm.ok) { console.error("demo proxy: pembersihan arsip belum dapat menghapus file."); return; }
      const withRow = list.filter(x => x.has_row === true).map(x => String(x.storage_path));
      if (!withRow.length) return;
      const p = new URLSearchParams({ unit_id: `eq.${DEMO_UNIT_ID}`, is_seed: "eq.false", expires_at: `lte.${new Date().toISOString()}`, storage_path: inList(withRow) });
      const d = await fetch(`${cfg.base}/rest/v1/${ARCHIVE_TABLE}?${p}`, {
        method: "DELETE", headers: upstreamHeaders(cfg, "DELETE", { prefer: "return=minimal" }), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      if (!d.ok) console.error(`demo proxy: pembersihan baris arsip gagal (HTTP ${d.status}).`);
    } catch { console.error("demo proxy: pembersihan arsip tidak merespons."); }
  })();
  try { await cleanupFlight; } finally { cleanupFlight = null; }
}

/* ---------- tautan file bertanda: HMAC dari kunci turunan (kunci service tidak pernah dikirim) ---------- */
const fileKey = (cfg: Cfg) => createHmac("sha256", cfg.key).update("alnav-demo-arsip-file-link-v1").digest();
function makeFileToken(cfg: Cfg, path: string, ttlS: number): string {
  const payload = Buffer.from(JSON.stringify({ p: path, e: Math.floor(Date.now() / 1000) + ttlS })).toString("base64url");
  return `${payload}.${createHmac("sha256", fileKey(cfg)).update("file." + payload).digest("base64url")}`;
}
const TOKEN_RE = /^[A-Za-z0-9_-]{16,600}\.[A-Za-z0-9_-]{43}$/;
function readFileToken(cfg: Cfg, token: string): { path: string; expired: boolean } | null {
  if (!TOKEN_RE.test(token)) return null;
  const [payload, sig] = token.split(".");
  const want = createHmac("sha256", fileKey(cfg)).update("file." + payload).digest();
  const got = Buffer.from(sig, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  let j: unknown;
  try { j = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")); } catch { return null; }
  if (!isRow(j)) return null;
  const p = j.p, e = j.e;
  if (!demoArchivePathOk(p) || typeof e !== "number" || !Number.isInteger(e)) return null;
  return { path: p, expired: e < Math.floor(Date.now() / 1000) };
}

/* ---------- penyajian file: jenis dari daftar izin, nosniff, CSP sandbox, inline hanya PDF/gambar ---------- */
const FILE_HEADERS: Record<string, string> = {
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff",
  "content-security-policy": "sandbox; default-src 'none'",
  "referrer-policy": "no-referrer",
  "cross-origin-resource-policy": "same-origin",
  "x-robots-tag": "noindex, nofollow",
};
const textReply = (status: number, message: string) =>
  new Response(message + "\n", { status, headers: { ...FILE_HEADERS, "content-type": "text/plain; charset=utf-8" } });
/** Nama unduhan dari parameter download (storage-js), aman untuk header; ekstensi selalu sesuai isi file. */
function downloadName(raw: string | null, fallback: string): string {
  let s = (raw ?? "").trim();
  if (/%[0-9a-f]{2}/i.test(s)) { try { s = decodeURIComponent(s); } catch { /* biarkan */ } }
  s = s.replace(/[\u0000-\u001f\u007f"\\/:*?<>|]+/g, "_").replace(/^[.\s]+/, "").slice(0, 150).trim();
  if (!s) return fallback;
  if (demoArchiveMimeFor(s) !== demoArchiveMimeFor(fallback)) s += "." + demoArchiveExt(fallback);
  return s;
}
function disposition(kind: "inline" | "attachment", name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\%;]/g, "_");
  const star = encodeURIComponent(name).replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${star}`;
}
async function serveFile(req: NextRequest, method: string, token: string): Promise<Response> {
  if (method !== "GET" && method !== "HEAD") return textReply(405, "Metode tidak tersedia.");
  if (!allow("r:" + clientKey(req), READ_LIMIT, READ_WINDOW_MS)) return textReply(429, "Terlalu banyak permintaan. Coba lagi sebentar lagi.");
  const cfg = config();
  if (!cfg) return textReply(503, "Demo bersama sedang tidak tersedia.");
  const t = readFileToken(cfg, token);
  if (!t) return textReply(403, DEMO_ARCHIVE_MSG.badLink);
  if (t.expired) return textReply(410, DEMO_ARCHIVE_MSG.expired);
  if (!(await sentinel(cfg))) return textReply(503, "Demo bersama sedang tidak tersedia.");
  let res: Response;
  try {
    res = await fetch(objectUrl(cfg, "object/authenticated", t.path), {
      headers: storageHeaders(cfg), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
    });
  } catch { return textReply(504, SLOW); }
  const drop = async () => { try { await res.body?.cancel(); } catch { /* abaikan */ } };
  if (!res.ok) {
    await drop();
    const gone = res.status === 400 || res.status === 404;
    return textReply(gone ? 404 : 502, gone ? DEMO_ARCHIVE_MSG.notFound : "Penyimpanan demo menolak permintaan.");
  }
  const len = Number(res.headers.get("content-length") || "");
  if (!res.headers.get("content-encoding") && Number.isFinite(len) && len > DEMO_ARCHIVE_MAX_BYTES) { await drop(); return textReply(502, DEMO_ARCHIVE_MSG.size); }
  const name = t.path.split("/").pop() || "dokumen";
  const sp = req.nextUrl.searchParams;
  const attach = sp.has("download") || !DEMO_ARCHIVE_INLINE_EXT.includes(demoArchiveExt(name));
  const headers: Record<string, string> = {
    ...FILE_HEADERS,
    "content-type": demoArchiveMimeFor(name) || "application/octet-stream",
    "content-disposition": disposition(attach ? "attachment" : "inline", attach ? downloadName(sp.get("download"), name) : name),
  };
  if (method === "HEAD") { await drop(); return new Response(null, { status: 200, headers }); }
  return new Response(res.body, { status: 200, headers });
}

/* ---------- endpoint Storage yang dipakai storage-js ---------- */
type UploadBody = { ok: true; mime: string; bytes: Buffer } | { ok: false; status: number; message: string };
/** Body unggahan: mentah (Content-Type = MIME file; dari demo/data.ts) atau multipart (bawaan storage-js). */
async function readUpload(req: NextRequest): Promise<UploadBody> {
  const tooBig: UploadBody = { ok: false, status: 413, message: DEMO_ARCHIVE_MSG.size };
  const declared = Number(req.headers.get("content-length") || "0");
  if (Number.isFinite(declared) && declared > MAX_UPLOAD_BODY) return tooBig;
  const chunks: Buffer[] = [];
  let size = 0;
  if (req.body) {
    const reader = req.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_UPLOAD_BODY) { try { await reader.cancel(); } catch { /* abaikan */ } return tooBig; }
      chunks.push(Buffer.from(value));
    }
  }
  const buf = Buffer.concat(chunks);
  const ct = (req.headers.get("content-type") || "").trim();
  if (!/^multipart\/form-data/i.test(ct)) return { ok: true, mime: ct, bytes: buf };
  const files: File[] = [];
  try {
    const fd = await new Response(toBody(buf), { headers: { "content-type": ct } }).formData();
    fd.forEach(v => { if (typeof v !== "string") files.push(v); });
  } catch { return { ok: false, status: 400, message: "Data unggahan tidak valid." }; }
  if (files.length !== 1) return { ok: false, status: 400, message: files.length ? "Satu file per unggahan." : DEMO_ARCHIVE_MSG.empty };
  return { ok: true, mime: files[0].type, bytes: Buffer.from(await files[0].arrayBuffer()) };
}
function storageUpstreamError(status: number, j: unknown): Response {
  const msg = isRow(j) ? String(j.message ?? j.error ?? "") : "";
  const code = isRow(j) ? String(j.statusCode ?? "") : "";
  if (/bucket not found/i.test(msg)) return archiveInactive();
  if (status === 409 || code === "409" || /already exists|duplicate/i.test(msg)) return sfail(409, DEMO_ARCHIVE_MSG.exists, "Duplicate");
  if (status === 413 || code === "413" || /too large|maximum allowed size/i.test(msg)) return sfail(413, DEMO_ARCHIVE_MSG.size);
  if (status === 415 || code === "415" || /mime type/i.test(msg)) return sfail(415, DEMO_ARCHIVE_MSG.type);
  console.error(`demo proxy: Storage demo menolak permintaan (HTTP ${status}).`);
  return sfail(502, "Penyimpanan demo menolak permintaan. Coba lagi nanti.");
}
async function storageUpload(req: NextRequest, cfg: Cfg, ip: string, path: string): Promise<Response> {
  if ((req.headers.get("x-upsert") || "").trim().toLowerCase() === "true") return sfail(400, DEMO_ARCHIVE_MSG.upsert);
  if (!demoArchivePathOk(path)) return sfail(400, /^[^/]+\/[^/]+\/[^/]+$/.test(path) && demoArchiveMimeFor(path) === null ? DEMO_ARCHIVE_MSG.type : DEMO_ARCHIVE_MSG.path);
  const up = await readUpload(req);
  if (!up.ok) return sfail(up.status, up.message);
  const bad = demoArchiveCheckFile({ path, mime: up.mime, size: up.bytes.length, head: new Uint8Array(up.bytes.subarray(0, DEMO_ARCHIVE_MAGIC_LEN)) });
  if (bad) return sfail(bad === DEMO_ARCHIVE_MSG.size ? 413 : bad === DEMO_ARCHIVE_MSG.empty || bad === DEMO_ARCHIVE_MSG.path ? 400 : 415, bad);
  if (!(await sentinel(cfg))) return offline();
  await cleanupArchive(cfg);
  const usage = await archiveUsage(cfg);
  if (usage === "missing") return archiveInactive();
  if (!usage) return sfail(504, SLOW);
  if (usage.files >= DEMO_ARCHIVE_MAX_FILES || usage.bytes + up.bytes.length > DEMO_ARCHIVE_MAX_TOTAL_BYTES) return sfail(507, DEMO_ARCHIVE_MSG.full);
  if (!take("u:" + ip, 1, DEMO_ARCHIVE_UPLOADS_PER_HOUR, ROW_WINDOW_MS)) return sfail(429, DEMO_ARCHIVE_MSG.budget);
  let res: Response;
  try {
    res = await fetch(objectUrl(cfg, "object", path), {
      method: "POST", body: toBody(up.bytes), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
      headers: storageHeaders(cfg, { "content-type": demoArchiveMimeFor(path) || "application/octet-stream", "x-upsert": "false", "cache-control": "max-age=60" }),
    });
  } catch { return sfail(504, "Server demo tidak merespons. Periksa daftar arsip sebelum mengunggah ulang."); }
  let j: unknown = null;
  try { j = await res.json(); } catch { j = null; }
  if (!res.ok) return storageUpstreamError(res.status, j);
  const id = isRow(j) && typeof j.Id === "string" ? j.Id : isRow(j) && typeof j.id === "string" ? j.id : randomUUID();
  return reply(200, { Key: `${DEMO_ARCHIVE_BUCKET}/${path}`, Id: id });
}
async function storageRemove(req: NextRequest, cfg: Cfg): Promise<Response> {
  const b = await readBody(req);
  if (!b.ok) return sfail(b.status, b.message);
  const v = b.value;
  const prefixes = isRow(v) && Array.isArray(v.prefixes) ? v.prefixes : null;
  if (!prefixes || !prefixes.length || prefixes.length > 20 || !prefixes.every(p => typeof p === "string")) return sfail(400, "Daftar file yang dihapus tidak valid.");
  const paths = Array.from(new Set((prefixes as string[]).filter(p => !p.startsWith("static:"))));   // file contoh statis: tidak ada objek
  if (paths.some(p => !demoArchivePathOk(p))) return sfail(400, DEMO_ARCHIVE_MSG.path);
  if (!paths.length) return reply(200, []);
  if (!(await sentinel(cfg))) return offline();
  /* file yang masih terdaftar di arsip tidak dihapus langsung: hapus barisnya lebih dulu (contoh tidak bisa) */
  const rows = await archiveRows(cfg, new URLSearchParams({ select: "storage_path", storage_path: inList(paths) }));
  if (!rows) return sfail(504, SLOW);
  if (rows.status === 404) return archiveInactive();
  if (rows.status !== 200) return sfail(502, "Penyimpanan demo menolak permintaan. Coba lagi nanti.");
  const listed = new Set(rows.rows.map(r => r.storage_path));
  const free = paths.filter(p => !listed.has(p));
  if (!free.length) return reply(200, []);
  const rm = await removeObjects(cfg, free);
  if (!rm.ok) return sfail(502, "File belum dapat dihapus dari penyimpanan demo. Coba lagi nanti.");
  return reply(200, rm.removed.map(o => ({ name: o.name ?? null, bucket_id: DEMO_ARCHIVE_BUCKET, id: o.id ?? null })));
}
async function storageSign(req: NextRequest, cfg: Cfg, path: string): Promise<Response> {
  const b = await readBody(req);
  if (!b.ok) return sfail(b.status, b.message);
  if (path.startsWith("static:")) return sfail(400, DEMO_ARCHIVE_MSG.static);
  if (!demoArchivePathOk(path)) return sfail(400, DEMO_ARCHIVE_MSG.path);
  const want = isRow(b.value) ? Number(b.value.expiresIn) : NaN;
  const ttl = Number.isFinite(want) && want >= 1 ? Math.min(Math.floor(want), DEMO_ARCHIVE_LINK_TTL_S) : DEMO_ARCHIVE_LINK_TTL_S;
  if (!(await sentinel(cfg))) return offline();
  /* hanya file yang terdaftar di arsip dan belum kedaluwarsa */
  const rows = await archiveRows(cfg, new URLSearchParams({ select: "id,expires_at", storage_path: `eq.${path}`, limit: "1" }));
  if (!rows) return sfail(504, SLOW);
  if (rows.status === 404) return archiveInactive();
  const row = rows.rows[0];
  const exp = row && typeof row.expires_at === "string" ? Date.parse(row.expires_at) : NaN;
  if (!row || (Number.isFinite(exp) && exp <= Date.now())) return sfail(404, DEMO_ARCHIVE_MSG.notFound, "not_found");
  /* storage-js menyusun signedUrl = <url storage klien> + signedURL (+ "&download=…"); demo/data.ts
     resolveDemoFileUrl() memetakannya kembali ke /api/demo/file/<token> di origin ini. */
  return reply(200, { signedURL: `${FILE_ROUTE}${makeFileToken(cfg, path, ttl)}?v=1` });
}
async function handleArchiveStorage(req: NextRequest, method: string, t: Extract<Target, { kind: "storage" }>): Promise<Response> {
  const op = t.op === "object" ? (method === "POST" ? "upload" : null) : t.op === "remove" ? (method === "DELETE" ? "remove" : null) : method === "POST" ? "sign" : null;
  if (!op) return sfail(405, "Metode tidak tersedia untuk penyimpanan demo.", "Error", { allow: t.op === "remove" ? "DELETE" : "POST" });
  const cfg = config();
  if (!cfg) return offline();
  const write = op !== "sign";
  const ip = clientKey(req);
  if (!(write ? allow("w:" + ip, writeLimit(), WRITE_WINDOW_MS) : allow("r:" + ip, READ_LIMIT, READ_WINDOW_MS))) return sfail(429, "Terlalu banyak permintaan. Coba lagi sebentar lagi.");
  if (write && !writesEnabled()) return sfail(403, "Demo sedang dalam mode baca saja.");
  if (!sameOrigin(req)) return sfail(403, "Permintaan ditolak: penyimpanan hanya dari halaman demo ALNAV DMS.");
  if (op === "upload") return storageUpload(req, cfg, ip, t.path);
  if (op === "remove") return storageRemove(req, cfg);
  return storageSign(req, cfg, t.path);
}

/** DELETE archive_documents?id=eq.<uuid>: dokumen contoh ditolak; setelah baris terhapus, file Storage ikut dihapus
    (upaya terbaik; klien juga memanggil remove, dan sisa yatim dibersihkan otomatis setelah 24 jam). */
async function deleteArchiveRow(cfg: Cfg, params: URLSearchParams, headers: Record<string, string>): Promise<Response> {
  const id = (params.get("id") || "").replace(/^eq\./, "");
  const pre = await archiveRows(cfg, new URLSearchParams({ select: "id,is_seed,storage_path", id: `eq.${id}` }));
  if (!pre) return fail(504, "Server demo tidak merespons. Periksa kembali apakah dokumen terhapus sebelum mengulang.");
  if (pre.status === 404) return fail(404, "Arsip dokumen belum aktif di database ini.", "PGRST205");
  const row = pre.rows[0];
  if (row && row.is_seed === true) return fail(403, DEMO_ARCHIVE_MSG.seed, "42501");
  params.set("is_seed", "eq.false");
  const res = await forward(cfg, "DELETE", `rest/v1/${ARCHIVE_TABLE}`, params, headers, undefined, true);
  const path = row ? row.storage_path : null;
  if (res.ok && demoArchivePathOk(path)) {
    const rm = await removeObjects(cfg, [path]);
    if (!rm.ok) console.error("demo proxy: file arsip belum terhapus (akan dibersihkan otomatis).");
  }
  return res;
}

/* ---------- penanganan utama ---------- */
function parseTarget(path: string[]): Target | { notFound: string } {
  if (path.length === 1 && path[0] === "health") return { kind: "health" };
  if (path.length === 2 && path[0] === "file") return { kind: "file", token: path[1] };
  if (path[0] === "storage") {
    const rest = path[1] === "v1" && path[2] === "object" ? path.slice(3) : [];
    if (rest[0] === "sign" && rest[1] === DEMO_ARCHIVE_BUCKET && rest.length > 2) return { kind: "storage", op: "sign", path: rest.slice(2).join("/") };
    if (rest[0] === DEMO_ARCHIVE_BUCKET) return rest.length === 1 ? { kind: "storage", op: "remove", path: "" } : { kind: "storage", op: "object", path: rest.slice(1).join("/") };
    return { notFound: "STORAGE" };
  }
  if (path.length === 3 && path[0] === "rest" && path[1] === "v1") {
    const spec = own(TABLES, path[2]);
    return spec ? { kind: "table", name: path[2], spec } : { notFound: "PGRST205" };
  }
  if (path.length === 4 && path[0] === "rest" && path[1] === "v1" && path[2] === "rpc") {
    const spec = own(RPCS, path[3]);
    return spec ? { kind: "rpc", name: path[3], spec } : { notFound: "PGRST202" };
  }
  if (path.length === 3 && path[0] === "functions" && path[1] === "v1" && (FUNCTIONS as readonly string[]).includes(path[2])) return { kind: "fn", name: path[2] as FnName };
  return { notFound: "ALNAV404" };
}

async function handle(req: NextRequest, path: string[] | undefined): Promise<Response> {
  const method = req.method.toUpperCase();
  if (!own(LETTER, method)) return fail(405, "Metode tidak tersedia di demo.", "ALNAV405", { allow: ALLOW });

  const t = parseTarget(path || []);
  if ("notFound" in t) {
    if (t.notFound === "STORAGE") return sfail(400, DEMO_ARCHIVE_MSG.bucket);   // bucket lain (mis. navyhub-files) tidak tersedia di demo
    return fail(404, t.notFound === "PGRST202" ? "Fungsi tidak tersedia di demo." : "Sumber data tidak tersedia di demo.", t.notFound);
  }
  if (t.kind === "file") return serveFile(req, method, t.token);
  if (t.kind === "storage") return handleArchiveStorage(req, method, t);
  const allowed = t.kind === "health" ? "GH" : t.kind === "fn" ? "P" : t.spec.m;
  if (!allowed.includes(LETTER[method])) {
    return fail(405, method === "DELETE" ? "Hapus data tidak tersedia di demo." : "Metode tidak tersedia untuk sumber data ini di demo.", "ALNAV405", { allow: ALLOW });
  }

  const cfg = config();
  if (!cfg) return offline();
  if (t.kind === "health") return (await sentinel(cfg)) ? reply(200, { ok: true, writes: writesEnabled() }) : offline();

  const write = t.kind === "fn" || (t.kind === "rpc" ? t.spec.write : method === "POST" || method === "PATCH" || method === "DELETE");
  const ip = clientKey(req);
  if (!(write ? allow("w:" + ip, writeLimit(), WRITE_WINDOW_MS) : allow("r:" + ip, READ_LIMIT, READ_WINDOW_MS))) {
    return fail(429, "Terlalu banyak permintaan. Coba lagi sebentar lagi.");
  }
  if (write) {
    if (!writesEnabled()) return fail(403, "Demo sedang dalam mode baca saja.");
    if (!sameOrigin(req)) return fail(403, "Permintaan ditolak: penyimpanan hanya dari halaman demo ALNAV DMS.");
  }

  const q = t.kind === "fn" ? { params: new URLSearchParams(), columns: false, conflict: null } : validateQuery(t, method, req.nextUrl.searchParams);
  if (typeof q === "string") return fail(400, q);

  const prefer = filterPrefer(req.headers.get("prefer"));
  const merge = prefer.includes("resolution=merge-duplicates");
  if (t.kind === "table" && method === "POST" && merge !== !!q.conflict) return fail(400, "Upsert demo harus memakai on_conflict yang diizinkan.");

  let payload: string | undefined;
  let parsed: unknown;
  if (method === "POST" || method === "PATCH") {
    const b = await readBody(req);
    if (!b.ok) return fail(b.status, b.message);
    if (!b.empty && !sane(b.value)) return fail(400, "Isi data terlalu panjang atau tidak valid.");
    parsed = b.value;
    if (t.kind === "table") {
      const spec = t.spec;
      if (b.empty) return fail(400, "Data kosong.");
      let rows: Record<string, unknown>[];
      if (method === "PATCH") {
        if (!isRow(parsed)) return fail(400, "Perubahan data harus berupa satu objek.");
        rows = [parsed];
      } else {
        const list = Array.isArray(parsed) ? parsed : [parsed];
        if (!list.length || list.length > (spec.maxRows ?? 1)) return fail(400, `Jumlah baris per penyimpanan maksimal ${spec.maxRows ?? 1}.`);
        if (!list.every(isRow)) return fail(400, "Setiap baris harus berupa objek.");
        rows = list as Record<string, unknown>[];
      }
      const norm: Record<string, unknown>[] = [];
      for (const r of rows) {
        const n = normalizeRow(spec, r, method as "POST" | "PATCH");
        if (typeof n === "string") return fail(400, n);
        if (spec.check) { const e = spec.check(n, rows.length); if (e) return fail(400, e); }
        if (method === "POST" && spec.force) Object.assign(n, spec.force());
        norm.push(n);
      }
      if (method === "PATCH" && !Object.keys(norm[0]).length) return fail(400, "Tidak ada kolom yang dapat diubah.");
      if (method === "POST" && !take("n:" + ip, norm.length, rowLimit(), ROW_WINDOW_MS)) return fail(429, ROWS_REFUSED);
      if (q.columns) {
        const keys = Array.from(new Set(norm.flatMap(r => Object.keys(r))));
        q.params.set("columns", keys.map(k => `"${k}"`).join(","));
      }
      if (q.conflict) q.params.set("on_conflict", q.conflict);
      payload = JSON.stringify(Array.isArray(parsed) ? norm : norm[0]);
    } else if (t.kind === "rpc") {
      const args = b.empty ? {} : parsed;
      if (!isRow(args)) return fail(400, "Argumen fungsi harus berupa objek.");
      const keys = Object.keys(args);
      if (keys.some(k => !t.spec.args.includes(k)) || t.spec.required.some(k => !(k in args))) return fail(400, "Argumen fungsi tidak sesuai.", "PGRST202");
      if (t.spec.check) { const e = t.spec.check(args); if (e) return fail(400, e.message, e.code); }
      if (t.spec.write && !take("n:" + ip, 1, rowLimit(), ROW_WINDOW_MS)) return fail(429, ROWS_REFUSED);
      payload = JSON.stringify(args);
    }
  }

  if (!(await sentinel(cfg))) return offline();
  if (t.kind === "fn") {
    if (!take("n:" + ip, 1, rowLimit(), ROW_WINDOW_MS)) return fail(429, ROWS_REFUSED);
    return emulateFunction(cfg, t.name, parsed);
  }
  if (t.kind === "table" && t.name.startsWith("phst_")) await ensureToday(cfg);
  if (t.kind === "table" && (method === "GET" || method === "HEAD") && V215_ENSURE.has(t.name)) await ensureV215(cfg);

  const headers: Record<string, string> = { accept: filterAccept(req.headers.get("accept")) };
  if (prefer.length) headers.prefer = prefer.join(",");
  if (payload !== undefined) headers["content-type"] = "application/json";
  if (t.kind === "table" && t.name === ARCHIVE_TABLE) {
    if (method === "DELETE") return deleteArchiveRow(cfg, q.params, headers);
    if (method === "GET" || method === "HEAD") {
      await cleanupArchive(cfg);
      q.params.append("or", `(expires_at.is.null,expires_at.gt."${new Date().toISOString()}")`);   // unggahan kedaluwarsa tidak tampil
    }
  }
  const upstreamPath = t.kind === "table" ? `rest/v1/${t.name}` : `rest/v1/rpc/${t.name}`;
  return forward(cfg, method, upstreamPath, q.params, headers, payload, write);
}

/** Galat tak terduga → 500 JSON singkat (tanpa stack trace di jawaban maupun log). */
async function safeHandle(req: NextRequest, ctx: Ctx): Promise<Response> {
  try { return await handle(req, (await ctx.params).path); }
  catch (e) {
    console.error(`demo proxy: kesalahan tak terduga (${e instanceof Error ? e.name : typeof e}).`);
    return fail(500, "Terjadi kesalahan pada proxy demo.");
  }
}
type Ctx = { params: Promise<{ path: string[] }> };
export async function GET(req: NextRequest, ctx: Ctx) { return safeHandle(req, ctx); }
export async function HEAD(req: NextRequest, ctx: Ctx) { return safeHandle(req, ctx); }
export async function POST(req: NextRequest, ctx: Ctx) { return safeHandle(req, ctx); }
export async function PATCH(req: NextRequest, ctx: Ctx) { return safeHandle(req, ctx); }
export async function DELETE(req: NextRequest, ctx: Ctx) { return safeHandle(req, ctx); }
