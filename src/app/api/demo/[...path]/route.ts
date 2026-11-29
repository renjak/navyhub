import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { DEMO_UNIT_ID, DEMO_USER_ID } from "../../../demo/dataset";

/* Proxy demo web bersama (KABUZEN) → proyek Supabase DEMO (bukan produksi).
   - Browser (demo/data.ts) mengirim /rest/v1/* dan /functions/v1/* ke /api/demo/<path yang sama>.
   - Kunci service demo hanya dibaca di server dari DEMO_SUPABASE_SERVICE_ROLE_KEY; header
     apikey/Authorization dari browser tidak pernah diteruskan (identitas klien diabaikan;
     setiap pengunjung adalah akun demo KABUZEN).
   - Hanya tabel/RPC dalam daftar izin; PATCH wajib id=eq.<uuid>; DELETE ditolak; body ≤ 64 KB;
     batas laju per IP; penulisan hanya dari halaman yang sama (same-origin) dan dapat dimatikan
     dengan DEMO_WRITES_ENABLED=false.
   - Menolak berjalan bila DEMO_SUPABASE_URL menunjuk ke produksi, dan memeriksa tabel penanda
     demo_meta sebelum meneruskan. Bila tidak dapat meneruskan: 503 + header x-alnav-demo: offline
     (klien lalu beralih ke mesin lokal di browser).
   - vessel_gps_positions TIDAK pernah lewat sini (posisi nyata tetap dari /api/demo-position). */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

const MAX_BODY = 64 * 1024;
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
/* m: G=GET H=HEAD P=POST U=PATCH. required = kolom pelaku yang selalu diisi DEMO_USER_ID saat POST
   (dan saat PATCH bila dikirim); optional = diisi DEMO_USER_ID hanya bila dikirim tidak kosong. */
type TableSpec = {
  m: string; unit: boolean; upsert?: string[]; required?: string[]; optional?: string[]; strip?: string[]; stripPatch?: string[]; maxRows?: number;
  /** Extra row check after normalisation: returns an Indonesian refusal text, or null. `count` = rows in this request. */
  check?: (row: Record<string, unknown>, count: number) => string | null;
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
};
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
type RpcSpec = { m: string; write: boolean; args: string[]; required: string[] };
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
};
const FUNCTIONS = ["admin-invite-user", "admin-manage-user"] as const;
type FnName = (typeof FUNCTIONS)[number];
const INVITE_KEYS = ["email", "full_name", "rank_title", "role", "department_code", "is_department_head", "stock_classes", "can_access_class_v"];

type Target =
  | { kind: "health" }
  | { kind: "table"; name: string; spec: TableSpec }
  | { kind: "rpc"; name: string; spec: RpcSpec }
  | { kind: "fn"; name: FnName };

const LETTER: Record<string, string> = { GET: "G", HEAD: "H", POST: "P", PATCH: "U" };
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
const ALLOW = "GET, HEAD, POST, PATCH";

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
const PREFER_OK = new Set(["return=representation", "return=minimal", "count=exact", "resolution=merge-duplicates", "missing=default"]);
const ACCEPT_OK = new Set(["application/json", "application/vnd.pgrst.object+json", "application/vnd.pgrst.object+json;nulls=stripped", "application/vnd.pgrst.array+json;nulls=stripped"]);

type Query = { params: URLSearchParams; columns: boolean; conflict: string | null };
function validateQuery(t: Target, method: string, sp: URLSearchParams): Query | string {
  const out = new URLSearchParams();
  let hasId = false, columns = false, conflict: string | null = null;
  const isTable = t.kind === "table";
  for (const [k, v] of sp) {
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
    out.append(k, v);
  }
  if (t.kind === "table" && t.spec.unit && method !== "POST") out.append("unit_id", `eq.${DEMO_UNIT_ID}`);
  if (method === "PATCH" && !hasId) return "Perubahan data harus menyebut satu baris (id).";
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

/* ---------- penanganan utama ---------- */
function parseTarget(path: string[]): Target | { notFound: string } {
  if (path.length === 1 && path[0] === "health") return { kind: "health" };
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
  if (method === "DELETE") return fail(405, "Hapus data tidak tersedia di demo.", "ALNAV405", { allow: ALLOW });
  if (!own(LETTER, method)) return fail(405, "Metode tidak tersedia di demo.", "ALNAV405", { allow: ALLOW });

  const t = parseTarget(path || []);
  if ("notFound" in t) return fail(404, t.notFound === "PGRST202" ? "Fungsi tidak tersedia di demo." : "Sumber data tidak tersedia di demo.", t.notFound);
  const allowed = t.kind === "health" ? "GH" : t.kind === "fn" ? "P" : t.spec.m;
  if (!allowed.includes(LETTER[method])) return fail(405, "Metode tidak tersedia untuk sumber data ini di demo.", "ALNAV405", { allow: ALLOW });

  const cfg = config();
  if (!cfg) return offline();
  if (t.kind === "health") return (await sentinel(cfg)) ? reply(200, { ok: true, writes: writesEnabled() }) : offline();

  const write = t.kind === "fn" || (t.kind === "rpc" ? t.spec.write : method === "POST" || method === "PATCH");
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

  const headers: Record<string, string> = { accept: filterAccept(req.headers.get("accept")) };
  if (prefer.length) headers.prefer = prefer.join(",");
  if (payload !== undefined) headers["content-type"] = "application/json";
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
