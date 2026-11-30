/* Demo web KABUZEN — transport supabase-js untuk mode demo di browser.
   Mode "online" (normal): /rest/v1/* dan /functions/v1/* diteruskan ke proxy same-origin
   /api/demo/<path yang sama>, yang menyimpan ke database DEMO bersama (proyek Supabase demo,
   bukan produksi; semua pengunjung melihat data yang sama). Data demo seluruhnya fiktif.
   Storage: hanya bucket "arsip-kapal" (Pusat Arsip) — unggah/hapus/tautan bertanda lewat proxy
   (online) atau disimpan sebagai Blob di memori tab ini (offline); bucket lain tetap ditolak.
   Tautan bertanda harus dipetakan dengan resolveDemoFileUrl() sebelum dibuka (lihat di bawah).
   Tetap lokal di browser: sesi login KABUZEN (/auth/v1/*) dan
   posisi kapal (vessel_gps_positions → /api/demo-position: posisi nyata terakhir, hanya-baca;
   simulasi tidak pernah disimpan sebagai telemetri).
   Mode "offline": bila proxy menjawab "x-alnav-demo: offline" atau jaringan gagal, tab ini
   beralih ke mesin lokal di memori (dibangun dari buildDemoDataset) sampai halaman dimuat ulang.
   Penulisan yang gagal karena jaringan/timeout TIDAK diulang secara lokal (504), karena mungkin
   sudah tersimpan di server. "?demo=local" memaksa mode offline (untuk pengujian).
   Versi 2.1.4: personel dapat ditambah/diubah dengan semua kolom (NRP, Periode, TMT, data pribadi, pendidikan,
   keterangan); data personel Komandan KRI (data asli) dikunci: PATCH/DELETE personnel yang dapat mengenai barisnya
   ditolak (42501), sama dengan proxy dan database demo (supabase/demo/komandan-lock.sql).
   Versi 2.1.5: tabel Laporan Kesiapan, Perintah Malam (+ tanda baca), Pengumuman, Rencana Bekal Ulang (+ baris),
   Rakit Penolong, Pasang Surut & Arus (daftar izin bersama DEMO_V215_SPECS di dataset.ts) lewat proxy saat online,
   dan di mesin lokal saat offline dengan trigger yang sama seperti supabase/demo/v215.sql (termasuk divisi tetap per
   departemen dan "Tarik kembali" laporan/rencana yang diajukan). vessel_sensor_readings hanya-baca dan kosong (tidak ada
   data sensor demo tersimpan; ingest tidak pernah tersedia). */
import {
  buildDemoDataset, demoTemplates, DEMO_UNIT_ID, DEMO_USER_ID, type DemoRow,
  DEMO_ARCHIVE_BUCKET, DEMO_ARCHIVE_SEED, DEMO_ARCHIVE_TTL_MS, DEMO_ARCHIVE_UPLOADS_PER_HOUR, DEMO_ARCHIVE_MAX_FILES,
  DEMO_ARCHIVE_MAX_TOTAL_BYTES, DEMO_ARCHIVE_MAX_BYTES, DEMO_ARCHIVE_LINK_TTL_S, DEMO_ARCHIVE_MSG, DEMO_ARCHIVE_MAGIC_LEN,
  DEMO_ARCHIVE_STATIC_RE, demoArchiveCheckFile, demoArchiveCheckRow, demoArchiveMimeFor, demoArchivePathOk,
  buildDemoV215Dataset, demoReadinessSnapshot, DEMO_V215_TABLES, DEMO_V215_SPECS, DEMO_V215_MSG, type DemoV215Table,
  DEMO_KOMANDAN_LOCK_MSG, demoPersonnelFilterHitsKomandan,
} from "./dataset";
import { DEPARTMENT_DIVISIONS, divisionsFor } from "../orgDivisions";

export { DEMO_UNIT_ID, DEMO_USER_ID };

type Row = DemoRow;
const UNIT = DEMO_UNIT_ID;
const DAY = 864e5;
const iso = (ms: number) => new Date(ms).toISOString();
/** Kunci tanggal YYYY-MM-DD hari ini (WIB, UTC+7 tanpa DST). */
const todayKey = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

/** Teks spanduk demo (dipakai page.tsx sesuai status). */
export const DEMO_BANNER_TEXT = {
  online: "Data demo — jangan masukkan data asli.",
  offline: "Demo offline — perubahan hanya tersimpan sementara di browser ini.",
} as const;

/* =====================================================================================
   Status backend demo
   ===================================================================================== */
export type DemoStatus = "online" | "offline";
function forcedLocal(): boolean {
  try { return typeof window !== "undefined" && new URLSearchParams(window.location.search).get("demo") === "local"; } catch { return false; }
}
let status: DemoStatus = forcedLocal() ? "offline" : "online";
const listeners = new Set<(s: DemoStatus) => void>();
/** "online" = database demo bersama lewat proxy; "offline" = mesin lokal di tab ini. */
export function getDemoStatus(): DemoStatus { return status; }
/** Berlangganan perubahan status (cocok untuk useSyncExternalStore). Mengembalikan fungsi berhenti. */
export function subscribeDemoStatus(cb: (s: DemoStatus) => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}
function goOffline() {
  if (status === "offline") return;
  status = "offline";
  listeners.forEach(f => { try { f(status); } catch { /* abaikan */ } });
}

/* =====================================================================================
   Penerus ke proxy /api/demo
   ===================================================================================== */
const PROXY_BASE = "/api/demo";
const PASS_HEADERS = ["accept", "prefer", "content-type", "accept-profile", "content-profile", "x-upsert"];
const READ_TIMEOUT_MS = 12_000, WRITE_TIMEOUT_MS = 20_000, UPLOAD_TIMEOUT_MS = 120_000;
const MSG_TIMEOUT = "Server demo tidak merespons. Periksa kembali apakah data tersimpan sebelum mengulang.";

async function forward(url: URL, method: string, headers: Headers, body: BodyInit | null, callerSignal: AbortSignal | null | undefined, timeoutMs?: number): Promise<Response | null> {
  const read = method === "GET" || method === "HEAD";
  const out = new Headers();                                   // apikey, Authorization, x-client-info tidak diteruskan
  for (const k of PASS_HEADERS) { const v = headers.get(k); if (v) out.set(k, v); }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs ?? (read ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS));
  const onAbort = () => ctl.abort();
  callerSignal?.addEventListener("abort", onAbort);
  let res: Response;
  try {
    res = await fetch(PROXY_BASE + url.pathname + url.search, {
      method, headers: out, body: read ? undefined : body ?? undefined, cache: "no-store", credentials: "same-origin", signal: ctl.signal,
    });
  } catch (e) {
    if (callerSignal?.aborted) throw e;                        // dibatalkan pemanggil: perilaku fetch biasa
    goOffline();
    if (read) return null;                                     // baca: dijawab mesin lokal
    return jsonRes({ code: "ALNAV504", message: MSG_TIMEOUT, details: null, hint: null }, 504);
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", onAbort);
  }
  /* Server hanya mengirim "offline" bila permintaan TIDAK diteruskan → aman dijawab lokal
     (diputuskan di sini, sebelum postgrest-js mencoba ulang 503). */
  if (res.headers.get("x-alnav-demo") === "offline") { goOffline(); return null; }
  return res;
}

/* Proxy menolak body > 64 KB. Insert massal (mis. impor PHST → ratusan activity_logs) dipecah
   menjadi beberapa POST ≤ 56 KB yang dikirim berurutan; hasil "return=representation" digabung.
   Catatan: tidak atomik antar-potongan (potongan yang sudah berhasil tetap tersimpan). */
const CHUNK_BYTES = 56 * 1024;
const utf8Len = (s: string) => (typeof TextEncoder !== "undefined" ? new TextEncoder().encode(s).length : s.length * 3);
async function forwardChunked(url: URL, method: string, headers: Headers, body: string | null, signal: AbortSignal | null | undefined): Promise<Response | null> {
  if (method !== "POST" || !body || body.length < 2 || body[0] !== "[" || utf8Len(body) <= CHUNK_BYTES) return forward(url, method, headers, body, signal);
  let rows: unknown[];
  try { const v = JSON.parse(body); if (!Array.isArray(v)) return forward(url, method, headers, body, signal); rows = v; } catch { return forward(url, method, headers, body, signal); }
  const chunks: string[] = [];
  let cur: string[] = [], size = 2;
  for (const r of rows) {
    const s = JSON.stringify(r), n = utf8Len(s) + 1;
    if (cur.length && size + n > CHUNK_BYTES) { chunks.push("[" + cur.join(",") + "]"); cur = []; size = 2; }
    cur.push(s); size += n;
  }
  if (cur.length) chunks.push("[" + cur.join(",") + "]");
  const merged: unknown[] = [];
  let last: Response | null = null;
  for (let i = 0; i < chunks.length; i++) {
    const r = await forward(url, method, headers, chunks[i], signal);
    /* "offline" pada potongan pertama: belum ada yang tersimpan → aman dijawab lokal. Setelahnya: jangan ulang lokal. */
    if (!r) return i === 0 ? null : jsonRes({ code: "ALNAV504", message: MSG_TIMEOUT, details: null, hint: null }, 504);
    if (!r.ok) return r;
    last = r;
    if (r.status !== 204) { try { const j = await r.clone().json(); if (Array.isArray(j)) merged.push(...j); } catch { /* return=minimal */ } }
  }
  if (!last) return null;
  if (!(headers.get("prefer") || "").includes("return=representation")) return new Response(null, { status: last.status });
  return jsonRes(merged, last.status);
}

/** fetch() pengganti yang diberikan ke supabase-js di demo web. */
export async function demoFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = typeof Request !== "undefined" && input instanceof Request ? input : null;
  const url = new URL(req ? req.url : String(input));
  const method = (init?.method || req?.method || "GET").toUpperCase();
  const headers = new Headers(init?.headers || req?.headers);
  const p = url.pathname;
  if (p.startsWith("/storage/v1/")) return demoStorage(url, method, headers, init?.body ?? (req && method !== "GET" && method !== "HEAD" ? await req.blob() : null), init?.signal ?? req?.signal);
  const bodyText = typeof init?.body === "string" ? init.body : req && method !== "GET" && method !== "HEAD" ? await req.text() : null;
  const localOnly = p.startsWith("/auth/v1/") || /^\/rest\/v1\/vessel_gps_positions(\/|$)/.test(p);
  if (!localOnly && status === "online" && (p.startsWith("/rest/v1/") || p.startsWith("/functions/v1/"))) {
    const r = await forwardChunked(url, method, headers, bodyText, init?.signal ?? req?.signal);
    if (r) return r;
  }
  return handleLocal(url, method, headers, bodyText);
}

/* =====================================================================================
   Pusat Arsip: Storage bucket arsip-kapal (proxy saat online; Blob di memori tab saat offline)
   Batas & pesan sama dengan proxy (aturan bersama di dataset.ts): 4 MB, PDF/Word/Excel/JPG/PNG
   (MIME + ekstensi + magic bytes), path '<unit demo>/<uuid>/<nama>', 20 unggahan/jam, maks. 300 file,
   terhapus otomatis setelah 24 jam. Dokumen contoh (static:/demo-docs/…) tidak dapat dihapus.
   ===================================================================================== */
const FILE_PREFIX = "/api/demo/file/";
const STORAGE_OBJECT = "/storage/v1/object/";
type StorageOp = { kind: "upload" | "remove" | "sign" | "static-sign"; path: string } | { kind: "refused" };
function storageOp(pathname: string, method: string): StorageOp {
  if (!pathname.startsWith(STORAGE_OBJECT)) return { kind: "refused" };
  let rest: string;
  try { rest = decodeURIComponent(pathname.slice(STORAGE_OBJECT.length)); } catch { return { kind: "refused" }; }
  const bucket = DEMO_ARCHIVE_BUCKET + "/", sign = "sign/" + bucket;
  if (method === "POST" && rest.startsWith(sign)) {
    const path = rest.slice(sign.length);
    return { kind: path.startsWith("static:") ? "static-sign" : "sign", path };
  }
  if (method === "DELETE" && rest === DEMO_ARCHIVE_BUCKET) return { kind: "remove", path: "" };
  if (method === "POST" && rest.startsWith(bucket)) return { kind: "upload", path: rest.slice(bucket.length) };
  return { kind: "refused" };
}
/** Galat bergaya Storage API ({statusCode, error, message}). */
const storageErr = (status: number, message: string, error = "Error") => jsonRes({ statusCode: String(status), error, message }, status);
const fileErrStatus = (msg: string) => (msg === DEMO_ARCHIVE_MSG.size ? 413 : msg === DEMO_ARCHIVE_MSG.empty || msg === DEMO_ARCHIVE_MSG.path ? 400 : 415);
/** File dari body unggahan storage-js (FormData berisi File, atau Blob/ArrayBuffer mentah). */
function bodyBlob(body: unknown): Blob | null {
  if (typeof FormData !== "undefined" && body instanceof FormData) {
    const found: Blob[] = [];
    body.forEach(v => { if (typeof v !== "string") found.push(v); });
    return found.length === 1 ? found[0] : null;
  }
  if (typeof Blob !== "undefined" && body instanceof Blob) return body;
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return new Blob([body as BlobPart]);
  return null;
}
/** MIME yang dilaporkan browser bila ada (diperiksa terhadap ekstensi), selain itu MIME baku ekstensi. */
function declaredMime(blob: Blob, path: string): string {
  const t = (blob.type || "").trim().toLowerCase();
  return t && t !== "application/octet-stream" ? t : demoArchiveMimeFor(path) || "application/octet-stream";
}

async function demoStorage(url: URL, method: string, headers: Headers, body: unknown, signal: AbortSignal | null | undefined): Promise<Response> {
  const op = storageOp(url.pathname, method);
  if (op.kind === "refused") return storageErr(400, DEMO_ARCHIVE_MSG.bucket);    // bucket lain (navyhub-files) tidak tersedia di demo
  if (op.kind === "static-sign") {                                               // file contoh statis: tanpa proxy
    if (!DEMO_ARCHIVE_STATIC_RE.test(op.path)) return storageErr(400, DEMO_ARCHIVE_MSG.path);
    return jsonRes({ signedURL: `${FILE_PREFIX}static.${op.path.slice("static:/demo-docs/".length)}?v=1` });
  }
  const upsert = (headers.get("x-upsert") || "").trim().toLowerCase() === "true";
  if (op.kind === "upload") {
    const blob = bodyBlob(body);
    if (!blob) return storageErr(400, DEMO_ARCHIVE_MSG.empty);
    if (status === "online" && !upsert && demoArchivePathOk(op.path) && blob.size <= DEMO_ARCHIVE_MAX_BYTES) {
      /* body mentah: Content-Type = MIME file (server memeriksa MIME + ekstensi + magic bytes) */
      const h = new Headers({ "content-type": declaredMime(blob, op.path), "x-upsert": "false" });
      const r = await forward(url, "POST", h, blob, signal, UPLOAD_TIMEOUT_MS);
      if (r) return r;
    }
    return localUpload(op.path, blob, upsert);
  }
  const text = typeof body === "string" ? body : null;
  if (status === "online") {
    const r = await forward(url, method, headers, text, signal);
    if (r) return r;
  }
  return op.kind === "remove" ? localRemove(text) : localSign(op.path, text);
}

/* ---------- mesin offline: file sebagai Blob di memori tab ini ---------- */
type LocalFile = { blob: Blob; size: number; mime: string; at: number; id: string; url?: string };
const localFiles = new Map<string, LocalFile>();
const localLinks = new Map<string, { path: string; exp: number }>();
const localUploads: number[] = [];
function dropLocalFile(path: unknown) {
  if (typeof path !== "string") return;
  const f = localFiles.get(path);
  if (f?.url) { try { URL.revokeObjectURL(f.url); } catch { /* abaikan */ } }
  localFiles.delete(path);
}
/** Unggahan pengunjung yang kedaluwarsa (24 jam) dan file tanpa baris arsip yang lebih tua dari 24 jam dibuang. */
function sweepArchiveLocal(now = Date.now()) {
  const rows = rowsOf("archive_documents");
  const expired = rows.filter(r => !r.is_seed && r.expires_at && Date.parse(r.expires_at) <= now);
  if (expired.length) {
    store().archive_documents = rows.filter(r => !expired.includes(r));
    expired.forEach(r => dropLocalFile(r.storage_path));
  }
  const listed = new Set(rowsOf("archive_documents").map(r => r.storage_path));
  for (const [path, f] of localFiles) if (!listed.has(path) && now - f.at > DEMO_ARCHIVE_TTL_MS) dropLocalFile(path);
  for (const [t, l] of localLinks) if (l.exp < now) localLinks.delete(t);
}
async function localUpload(path: string, blob: Blob, upsert: boolean): Promise<Response> {
  sweepArchiveLocal();
  if (upsert) return storageErr(400, DEMO_ARCHIVE_MSG.upsert);
  let head: Uint8Array;
  try { head = new Uint8Array(await blob.slice(0, DEMO_ARCHIVE_MAGIC_LEN).arrayBuffer()); } catch { return storageErr(400, DEMO_ARCHIVE_MSG.empty); }
  const bad = demoArchiveCheckFile({ path, mime: declaredMime(blob, path), size: blob.size, head });
  if (bad) return storageErr(fileErrStatus(bad), bad);
  if (localFiles.has(path)) return storageErr(409, DEMO_ARCHIVE_MSG.exists, "Duplicate");
  const now = Date.now();
  while (localUploads.length && now - localUploads[0] > 3600e3) localUploads.shift();
  let total = 0;
  for (const f of localFiles.values()) total += f.size;
  if (localFiles.size >= DEMO_ARCHIVE_MAX_FILES || total + blob.size > DEMO_ARCHIVE_MAX_TOTAL_BYTES) return storageErr(507, DEMO_ARCHIVE_MSG.full);
  if (localUploads.length >= DEMO_ARCHIVE_UPLOADS_PER_HOUR) return storageErr(429, DEMO_ARCHIVE_MSG.budget);
  localUploads.push(now);
  const mime = demoArchiveMimeFor(path) || "application/octet-stream", id = uuid();
  localFiles.set(path, { blob: new Blob([blob], { type: mime }), size: blob.size, mime, at: now, id });
  return jsonRes({ Key: `${DEMO_ARCHIVE_BUCKET}/${path}`, Id: id });
}
function localRemove(text: string | null): Response {
  sweepArchiveLocal();
  let v: unknown = null;
  try { v = text ? JSON.parse(text) : null; } catch { v = null; }
  const prefixes = v && typeof v === "object" && !Array.isArray(v) && Array.isArray((v as Row).prefixes) ? ((v as Row).prefixes as unknown[]) : null;
  if (!prefixes || !prefixes.length || prefixes.length > 20 || !prefixes.every(p => typeof p === "string")) return storageErr(400, "Daftar file yang dihapus tidak valid.");
  const paths = Array.from(new Set((prefixes as string[]).filter(p => !p.startsWith("static:"))));
  if (paths.some(p => !demoArchivePathOk(p))) return storageErr(400, DEMO_ARCHIVE_MSG.path);
  /* file yang masih terdaftar di arsip tidak dihapus langsung (sama dengan proxy) */
  const listed = new Set(rowsOf("archive_documents").map(r => r.storage_path));
  const out: Row[] = [];
  for (const p of paths) {
    const f = localFiles.get(p);
    if (!f || listed.has(p)) continue;
    out.push({ name: p, bucket_id: DEMO_ARCHIVE_BUCKET, id: f.id });
    dropLocalFile(p);
  }
  return jsonRes(out);
}
function localSign(path: string, text: string | null): Response {
  sweepArchiveLocal();
  if (!demoArchivePathOk(path)) return storageErr(400, DEMO_ARCHIVE_MSG.path);
  let want = NaN;
  try { want = Number(JSON.parse(text || "{}").expiresIn); } catch { want = NaN; }
  const ttl = Number.isFinite(want) && want >= 1 ? Math.min(Math.floor(want), DEMO_ARCHIVE_LINK_TTL_S) : DEMO_ARCHIVE_LINK_TTL_S;
  if (!rowsOf("archive_documents").some(r => r.storage_path === path) || !localFiles.has(path)) return storageErr(404, DEMO_ARCHIVE_MSG.notFound, "not_found");
  const token = "local." + uuid();
  localLinks.set(token, { path, exp: Date.now() + ttl * 1000 });
  return jsonRes({ signedURL: `${FILE_PREFIX}${token}?v=1` });
}

/** Ubah `signedUrl` hasil createSignedUrl() di demo menjadi URL yang dapat dibuka di origin aplikasi.
    storage-js menyusun "<url storage klien demo (https://demo.supabase.co/storage/v1)>" + signedURL
    (+ "&download=…"); host demo palsu itu tidak dapat dibuka, jadi bagian "/api/demo/file/…" dipakai
    relatif terhadap origin ini. Token "local." (mode offline) → object URL Blob di tab ini; "static." →
    file contoh /demo-docs/<nama>.pdf. Melempar Error (Bahasa Indonesia) bila tautan lokal tidak berlaku.
    URL lain dikembalikan apa adanya. */
export function resolveDemoFileUrl(signedUrl: string): string {
  let u: URL;
  try { u = new URL(signedUrl, typeof location !== "undefined" ? location.href : "http://localhost/"); } catch { return signedUrl; }
  const i = u.pathname.indexOf(FILE_PREFIX);
  if (i < 0) return signedUrl;
  const token = u.pathname.slice(i + FILE_PREFIX.length);
  if (token.startsWith("static.")) {
    const name = token.slice("static.".length);
    if (!DEMO_ARCHIVE_STATIC_RE.test("static:/demo-docs/" + name)) throw new Error(DEMO_ARCHIVE_MSG.badLink);
    return "/demo-docs/" + name;
  }
  if (token.startsWith("local.")) {
    const l = localLinks.get(token);
    if (!l || l.exp < Date.now()) throw new Error(DEMO_ARCHIVE_MSG.expired);
    const f = localFiles.get(l.path);
    if (!f) throw new Error(DEMO_ARCHIVE_MSG.notFound);
    if (!f.url) f.url = URL.createObjectURL(f.blob);
    return f.url;
  }
  return u.pathname.slice(i) + u.search;
}

/* =====================================================================================
   Sesi KABUZEN (selalu lokal; JWT tidak pernah diteruskan ke proxy)
   ===================================================================================== */
const DEMO_EMAIL = "kabuzen@demo.alnav";
const CREATED = iso(Date.now() - 90 * DAY);
const b64u = (o: object) => (typeof btoa === "function" ? btoa(JSON.stringify(o)) : "").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const DEMO_JWT = () => `${b64u({ alg: "HS256", typ: "JWT" })}.${b64u({ sub: DEMO_USER_ID, role: "authenticated", aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 * 24 * 365, email: DEMO_EMAIL })}.demo`;
const AUTH_USER = { id: DEMO_USER_ID, aud: "authenticated", role: "authenticated", email: DEMO_EMAIL, app_metadata: { provider: "email" }, user_metadata: { full_name: "KABUZEN" }, created_at: CREATED };

/** Penyimpanan auth di memori yang sudah berisi sesi demo (dibaca supabase-js saat mulai). */
export function demoAuthStorage(storageKey: string) {
  const session = JSON.stringify({ access_token: DEMO_JWT(), refresh_token: "demo", token_type: "bearer", expires_in: 3600 * 24 * 365, expires_at: Math.floor(Date.now() / 1000) + 3600 * 24 * 365, user: AUTH_USER });
  const mem: Record<string, string> = { [storageKey]: session };
  return { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v; }, removeItem: (k: string) => { delete mem[k]; } };
}

/* =====================================================================================
   Posisi kapal (lokal di kedua mode): posisi nyata terakhir dari /api/demo-position
   ===================================================================================== */
const fallbackFix = (): Row => ({
  id: "6440d3a0-00ff-4000-8000-000000000001", unit_id: UNIT, position_at: iso(Date.now() - 600e3), latitude: -6.1036, longitude: 106.8817,
  speed_knots: 0, course_degrees: 58, source: "demo_fallback", accuracy_m: null, satellites: null, fix_quality: "Posisi demo (posisi nyata tidak tersedia)",
});
let positions: Row[] = [fallbackFix()];
let posLoaded = 0;
let posFlight: Promise<void> | null = null;
/** Ambil posisi nyata paling sering sekali per ~55 s (poll NavRuntime 60 s selalu dapat data baru).
    Pembaca yang datang saat permintaan masih berjalan menunggu permintaan yang SAMA, sehingga layar
    pertama (intro, Telemetri, 3D) langsung memakai posisi nyata, bukan posisi cadangan. */
function refreshPosition(): Promise<void> {
  if (posFlight) return posFlight;
  if (Date.now() - posLoaded < 55_000) return Promise.resolve();
  posLoaded = Date.now();
  posFlight = (async () => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 4_000);
    try {
      const r = await fetch("/api/demo-position", { cache: "no-store", signal: ctl.signal });
      if (!r.ok) return;
      const j = await r.json();
      if (j && Number.isFinite(j.latitude) && Number.isFinite(j.longitude)) positions = [{ ...fallbackFix(), fix_quality: null, ...j, unit_id: UNIT }];
    } catch { /* tetap posisi terakhir / cadangan */ }
    finally { clearTimeout(timer); posFlight = null; }
  })();
  return posFlight;
}

/* =====================================================================================
   Mesin lokal (cadangan offline) — meniru PostgREST + trigger/RPC database demo
   ===================================================================================== */
type Spec = { m: string; unit: boolean; upsert?: string[]; required?: string[]; optional?: string[]; strip?: string[]; stripPatch?: string[]; updatedAt?: boolean; deleteFilters?: string[] };
/* Daftar izin & normalisasi SAMA dengan proxy (src/app/api/demo/[...path]/route.ts). */
const TABLES: Record<string, Spec> = {
  profiles: { m: "GH", unit: true, updatedAt: true },
  personnel: { m: "GHPU", unit: true, updatedAt: true },
  inventory_items: { m: "GHPU", unit: true, stripPatch: ["stock_ready", "stock_unready", "initial_quantity"], updatedAt: true },
  stock_movements: { m: "GHP", unit: true, required: ["recorded_by"], strip: ["approved_by", "approved_at"] },
  maintenance_assets: { m: "GHPU", unit: true, updatedAt: true },
  maintenance_records: { m: "GHPU", unit: true, required: ["reported_by"], updatedAt: true },
  activity_logs: { m: "GHPU", unit: true, required: ["created_by"], strip: ["verified_by", "verified_at"], updatedAt: true },
  phst_daily_orders: { m: "GHPU", unit: true, upsert: ["unit_id,activity_date"], optional: ["created_by"], updatedAt: true },
  phst_checklist_items: { m: "GHPU", unit: true, upsert: ["daily_order_id,sequence_no"], optional: ["checked_by"] },
  phst_commander_reviews: { m: "GHP", unit: true, required: ["reviewed_by"] },
  sea_watch_rotations: { m: "GHP", unit: true, upsert: ["unit_id,duty_date,watch_code"], required: ["set_by"], updatedAt: true },
  daily_watch_reports: { m: "GHPU", unit: true, required: ["created_by"], strip: ["approved_by", "approved_at"], updatedAt: true },
  daily_watch_assignments: { m: "GH", unit: true },
  checklist_runs: { m: "GH", unit: true },
  checklist_responses: { m: "GH", unit: false },
  checklist_items: { m: "GH", unit: false },
  checklists: { m: "GH", unit: true },
  archive_documents: { m: "GHPD", unit: true, required: ["uploaded_by"], strip: ["is_seed", "expires_at", "uploaded_by_name", "created_at"] },
  /* Versi 2.1.5 (aturan bersama dengan proxy: DEMO_V215_SPECS) */
  ...Object.fromEntries(DEMO_V215_TABLES.map(t => {
    const v = DEMO_V215_SPECS[t];
    return [t, { m: v.m, unit: true, required: v.required, optional: v.optional, strip: v.strip, updatedAt: v.updatedAt, deleteFilters: v.deleteFilters } satisfies Spec];
  })),
};
const V215 = new Set<string>(DEMO_V215_TABLES);
/** Tabel yang boleh DELETE (satu id) di demo. */
const DELETABLE = new Set<string>(["archive_documents", ...DEMO_V215_TABLES.filter(t => DEMO_V215_SPECS[t].m.includes("D"))]);
const UNIQUE: Record<string, string[][]> = {
  inventory_items: [["unit_id", "item_code"]],
  maintenance_assets: [["unit_id", "asset_code"]],
  phst_daily_orders: [["unit_id", "activity_date"]],
  phst_checklist_items: [["daily_order_id", "sequence_no"]],
  sea_watch_rotations: [["unit_id", "duty_date", "watch_code"]],
  daily_watch_reports: [["unit_id", "duty_date"]],
  daily_watch_assignments: [["unit_id", "duty_date"]],
  phst_commander_reviews: [["daily_order_id"]],
  archive_documents: [["storage_path"]],
  night_order_acks: [["order_id", "user_id"]],
};
const NUMERIC = ["quantity", "stock_ready", "stock_unready", "initial_quantity", "minimum_stock", "capacity_liters", "unit_price", "sequence_no", "manufacture_year",
  "current_qty", "minimum_qty", "capacity_qty", "requested_qty", "capacity_persons", "height_m", "current_speed_kn", "current_dir_deg"];
const CLASSES = ["I", "III", "IV", "V", "VIII", "IX"];
const PURPOSE_CODES = ["PENERIMAAN", "OPS", "LAT", "DIK", "PUS", "PENYESUAIAN"];
const CONDITIONS = ["Baik", "Perlu Perhatian", "Rusak Ringan", "Rusak Berat"];
const SEEDED_PREFIX = "6440d3a0-0000-4000-8000-";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Hanya kunci milik daftar itu sendiri (bukan "__proto__", "constructor", … dari Object.prototype). */
const own = <T,>(map: Record<string, T>, key: string): T | undefined => (Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined);

let DB: Record<string, Row[]> | null = null;
function store(): Record<string, Row[]> {
  if (!DB) {
    const now = Date.now(), base = buildDemoDataset(now);
    DB = { ...base, ...buildDemoV215Dataset(now, base), archive_documents: DEMO_ARCHIVE_SEED.map(r => ({ ...r })) };
  }
  return DB;
}
const rowsOf = (table: string): Row[] => { const s = store(); return (s[table] = s[table] || []); };
function clone<T>(v: T): T { return typeof structuredClone === "function" ? structuredClone(v) : JSON.parse(JSON.stringify(v)); }
/** Satu pernyataan = satu transaksi: bila ada galat, seluruh perubahan dibatalkan. */
function tx<T>(fn: () => T): T {
  const snap = clone(store());
  try { return fn(); } catch (e) { DB = snap; throw e; }
}
function uuid(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const b = new Uint8Array(16);
  if (c && typeof c.getRandomValues === "function") c.getRandomValues(b); else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/* ---------- galat bergaya PostgREST ---------- */
class PgErr extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}
const STATUS_BY_CODE: Record<string, number> = {
  "23505": 409, "23503": 409, "23502": 400, "23514": 400, "22023": 400, "22P02": 400, "42501": 403, P0001: 400, P0002: 404,
  PGRST116: 406, PGRST202: 404, PGRST205: 404, ALNAV400: 400, ALNAV405: 405,
};
function jsonRes(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", ...extra } });
}
const errRes = (e: PgErr) => jsonRes({ code: e.code, details: null, hint: null, message: e.message }, STATUS_BY_CODE[e.code] ?? 400);

/* ---------- evaluasi filter/urutan ---------- */
const parseVal = (v: string): unknown => v === "null" ? null : v === "true" ? true : v === "false" ? false : v;
const DATEISH = /^\d{4}-\d{2}-\d{2}/;
function asNum(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "string" && v.trim() !== "" && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
  return NaN;
}
/** Urutan seperti Postgres: NULL dianggap terbesar (ASC → NULLS LAST, DESC → NULLS FIRST). */
function cmp(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  const na = asNum(a), nb = asNum(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  const sa = String(a), sb = String(b);
  if (DATEISH.test(sa) && DATEISH.test(sb)) { const x = Date.parse(sa), y = Date.parse(sb); if (!isNaN(x) && !isNaN(y) && x !== y) return x - y; }
  if (/^[\d:.\-]+$/.test(sa) && /^[\d:.\-]+$/.test(sb)) return sa < sb ? -1 : sa > sb ? 1 : 0;
  return sa.localeCompare(sb, "id", { sensitivity: "base" });
}
function test(row: Row, col: string, expr: string): boolean {
  let neg = false;
  if (expr.startsWith("not.")) { neg = true; expr = expr.slice(4); }
  const dot = expr.indexOf("."), op = expr.slice(0, dot), raw = expr.slice(dot + 1), v = row[col];
  let ok: boolean;
  switch (op) {
    case "eq": ok = v != null && (String(v) === raw || cmp(v, raw) === 0 && asNum(v) === asNum(raw)); break;
    case "neq": ok = v != null && String(v) !== raw; break;
    case "gt": ok = v != null && cmp(v, raw) > 0; break;
    case "gte": ok = v != null && cmp(v, raw) >= 0; break;
    case "lt": ok = v != null && cmp(v, raw) < 0; break;
    case "lte": ok = v != null && cmp(v, raw) <= 0; break;
    case "is": ok = raw === "null" ? v == null : v === parseVal(raw); break;
    case "in": { const list = raw.replace(/^\(|\)$/g, "").split(",").map(s => s.trim().replace(/^"|"$/g, "")); ok = v != null && list.includes(String(v)); break; }
    case "like": case "ilike": {
      const re = new RegExp("^" + raw.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/[*%]/g, ".*") + "$", op === "ilike" ? "i" : "");
      ok = v != null && re.test(String(v)); break;
    }
    case "cs": { const want = raw.replace(/^\{|\}$/g, "").split(","); ok = Array.isArray(v) && want.every(w => v.includes(w)); break; }
    default: ok = true;
  }
  return neg ? !ok : ok;
}
const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);
function filterRows(rows: Row[], sp: URLSearchParams): Row[] {
  let out = rows.slice();
  for (const [k, v] of sp) {
    if (RESERVED.has(k)) continue;
    if (k === "or") {
      const parts = v.replace(/^\(|\)$/g, "").split(",");
      out = out.filter(r => parts.some(p => { const d = p.indexOf("."); return test(r, p.slice(0, d), p.slice(d + 1)); }));
    } else out = out.filter(r => test(r, k, v));
  }
  return out;
}
function project(rows: Row[], select: string | null): Row[] {
  const sel = (select || "*").replace(/\s+/g, "");
  if (!sel || sel.split(",").includes("*") || sel.includes("(")) return rows.map(r => ({ ...r }));
  const cols = sel.split(",").filter(Boolean).map(c => { const [alias, col] = c.includes(":") ? c.split(":") : [c, c]; return { alias, col: col.split("::")[0] }; });
  return rows.map(r => { const o: Row = {}; for (const { alias, col } of cols) o[alias.split("::")[0]] = r[col] ?? null; return o; });
}
function runQuery(all: Row[], sp: URLSearchParams): { rows: Row[]; total: number } {
  let rows = filterRows(all, sp);
  const order = sp.get("order");
  if (order) {
    const keys = order.split(",").map(s => { const [c, ...mods] = s.split("."); return { c, desc: mods.includes("desc"), nf: mods.includes("nullsfirst"), nl: mods.includes("nullslast") }; });
    rows.sort((a, b) => {
      for (const { c, desc, nf, nl } of keys) {
        const an = a[c] == null, bn = b[c] == null;
        if (an !== bn && (nf || nl)) return (an ? -1 : 1) * (nf ? 1 : -1);
        const r = cmp(a[c], b[c]);
        if (r) return desc ? -r : r;
      }
      return 0;
    });
  }
  const total = rows.length, off = Number(sp.get("offset") || 0), lim = Number(sp.get("limit") || 0);
  rows = rows.slice(off, lim ? off + lim : undefined);
  return { rows: project(rows, sp.get("select")), total };
}
const rangeHdr = (n: number, total: number) => ({ "content-range": n ? `0-${n - 1}/${total}` : `*/${total}` });
function readRes(all: Row[], method: string, sp: URLSearchParams, single: boolean): Response {
  const { rows, total } = runQuery(all, sp);
  if (method === "HEAD") return new Response(null, { status: 200, headers: rangeHdr(rows.length, total) });
  if (single) return rows.length === 1 ? jsonRes(rows[0]) : errRes(new PgErr("PGRST116", "Data yang diminta harus tepat satu baris."));
  return jsonRes(rows, 200, rangeHdr(rows.length, total));
}

/* ---------- nilai bawaan kolom (seperti DEFAULT di database) ---------- */
function defaults(table: string): Row {
  const t = iso(Date.now()), d = todayKey(), spec = own(TABLES, table);
  const base: Row = { id: uuid(), created_at: t };
  if (spec?.unit) base.unit_id = UNIT;
  if (spec?.updatedAt) base.updated_at = t;
  switch (table) {
    case "inventory_items": return { ...base, stock_ready: 0, stock_unready: 0, initial_quantity: 0, minimum_stock: 0, is_active: true, capacity_liters: null, supply_class: null, department_code: null };
    case "stock_movements": return { ...base, movement_date: d, condition_status: "ready", movement_purpose: null, reference_no: null, notes: null, approved_by: null, approved_at: null };
    case "maintenance_assets": return { ...base, category: "Peralatan", condition_label: "Baik", is_active: true, location_label: null, department_code: null };
    case "maintenance_records": return { ...base, report_date: d, status: "reported", asset_id: null, action_taken: null, assigned_to: null, completed_at: null, department_code: null };
    case "activity_logs": return { ...base, activity_date: d, activity_time: null, description: "", category: "Umum", status: "draft", verified_by: null, verified_at: null, department_code: null };
    case "phst_daily_orders": return { ...base, created_by: null, source_verified: false };
    case "phst_checklist_items": return { ...base, sequence_no: 0, scheduled_time: null, result: "pending", checked_by: null, checked_at: null, execution_notes: "" };
    case "phst_commander_reviews": return { ...base, commander_note: null };
    case "daily_watch_reports": return { ...base, report_data: {}, additional_notes: "", status: "draft", approval_text: null, approved_by: null, approved_at: null, assignment_id: null, department_code: null };
    /* kolom sama dengan produksi; source_label bawaan produksi = 'Daftar Nominatif KRI Alamang' (UI mengirim 'Input manual ALNAV DMS') */
    case "personnel": return { ...base, roster_period: d.slice(0, 8) + "01", sequence_no: null, full_name: null, birth_place: null, birth_date: null, rank_title: null, nrp: null,
      tmt_entry: null, tmt_last_promotion: null, position: null, education_general: null, education_military: null, education_professional: null, remarks: null,
      source_label: "Daftar Nominatif KRI Alamang", department_code: null };
    case "archive_documents": return { ...base, doc_number: null, doc_date: null, department_code: null, classification: "biasa", description: null, mime_type: null, uploaded_by_name: null, is_seed: false, expires_at: null };
    /* Versi 2.1.5 (kolom sama dengan migrasi produksi + is_seed khusus demo) */
    case "readiness_reports": return { ...base, report_date: d, division: null, summary: null, snapshot: null, status: "draft", created_by_name: null, submitted_by: null, submitted_by_name: null,
      submitted_at: null, acknowledged_by: null, acknowledged_by_name: null, acknowledged_at: null, commander_note: null, is_seed: false };
    case "night_orders": return { ...base, order_date: d, status: "draf", created_by_name: null, issued_at: null, issued_by: null, issued_by_name: null, is_seed: false };
    case "night_order_acks": { const { created_at: _omit, ...b } = base; void _omit; return { ...b, user_name: null, acknowledged_at: t, is_seed: false }; }
    case "crew_notices": return { ...base, priority: "biasa", posted_by_name: null, expires_at: null, is_seed: false };
    case "resupply_plans": return { ...base, plan_date: d, title: null, notes: null, status: "draf", created_by_name: null, submitted_by: null, submitted_by_name: null, submitted_at: null,
      approved_by: null, approved_by_name: null, approved_at: null, commander_note: null, is_seed: false };
    case "resupply_plan_items": return { ...base, item_id: null, unit_of_measure: null, supply_class: null, current_qty: null, minimum_qty: null, capacity_qty: null, notes: null, is_seed: false };
    case "liferafts": return { ...base, capacity_persons: null, raft_type: null, last_service_date: null, next_service_date: null, condition: "Baik", notes: null, updated_by: null, updated_by_name: null, is_seed: false };
    case "tide_entries": return { ...base, entry_time: null, height_m: null, current_speed_kn: null, current_dir_deg: null, notes: null, created_by_name: null, is_seed: false };
    default: return base;
  }
}
function coerce(r: Row) {
  for (const k of NUMERIC) if (typeof r[k] === "string" && Number.isFinite(asNum(r[k]))) r[k] = asNum(r[k]);
}
/** Normalisasi sama dengan proxy: unit demo, kolom pelaku = KABUZEN, kolom terlindung dibuang. */
function normalize(table: string, input: Row, method: "POST" | "PATCH"): Row {
  const spec = TABLES[table], row: Row = { ...input };
  delete row.id;
  if (spec.unit) { if (method === "POST") row.unit_id = UNIT; else delete row.unit_id; }
  for (const k of spec.strip || []) delete row[k];
  if (method === "PATCH") for (const k of spec.stripPatch || []) delete row[k];
  for (const k of spec.required || []) if (method === "POST" || k in row) row[k] = DEMO_USER_ID;
  for (const k of spec.optional || []) if (row[k] !== undefined && row[k] !== null) row[k] = DEMO_USER_ID;
  return row;
}

/* ---------- CHECK constraint ---------- */
function checkRow(table: string, r: Row) {
  const bad = (msg: string) => { throw new PgErr("23514", msg); };
  const req = (k: string, label: string) => { if (r[k] === undefined || r[k] === null || r[k] === "") throw new PgErr("23502", `${label} wajib diisi.`); };
  switch (table) {
    case "stock_movements":
      req("item_id", "Barang");
      if (!["inbound", "outbound", "adjustment"].includes(r.movement_type)) throw new PgErr("22P02", "Jenis mutasi stok tidak valid.");
      if (!(Math.round(Number(r.quantity) * 100) / 100 > 0)) bad("Jumlah mutasi harus lebih dari 0.");
      if (!["ready", "unready", "not_applicable"].includes(r.condition_status)) bad("Kondisi stok tidak valid.");
      if (r.movement_purpose != null && !PURPOSE_CODES.includes(r.movement_purpose)) bad("Keperluan mutasi harus salah satu dari PENERIMAAN, OPS, LAT, DIK, PUS, PENYESUAIAN.");
      break;
    case "inventory_items":
      req("item_name", "Nama barang");
      if (r.supply_class != null && !CLASSES.includes(r.supply_class)) bad("Kelas suplai tidak valid.");
      for (const k of ["stock_ready", "stock_unready", "initial_quantity", "minimum_stock"]) if (Number(r[k] ?? 0) < 0) bad("Jumlah stok tidak boleh negatif.");
      if (r.capacity_liters != null && !(Number(r.capacity_liters) > 0)) bad("Kapasitas harus lebih dari 0.");
      break;
    case "maintenance_assets":
      req("asset_code", "Kode aset"); req("asset_name", "Nama aset");
      if (!["SEWACO", "PLATFORM"].includes(r.category)) bad("Kategori aset harus SEWACO atau PLATFORM.");
      break;
    case "maintenance_records":
      req("issue_description", "Uraian kerusakan");
      if (!["reported", "in_progress", "completed", "deferred"].includes(r.status)) throw new PgErr("22P02", "Status laporan kerusakan tidak valid.");
      break;
    case "activity_logs":
      if (typeof r.title !== "string" || r.title.length < 3 || r.title.length > 180) bad("Judul kegiatan harus 3–180 karakter.");
      if (!["draft", "submitted", "verified"].includes(r.status)) throw new PgErr("22P02", "Status kegiatan tidak valid.");
      break;
    case "phst_checklist_items":
      req("daily_order_id", "Logbook PHST"); req("activity_text", "Uraian kegiatan");
      if (!["pending", "completed", "issue", "not_done"].includes(r.result)) bad("Hasil ceklis tidak valid.");
      break;
    case "phst_daily_orders":
      req("activity_date", "Tanggal");
      break;
    case "sea_watch_rotations":
      if (!["PH-MH", "PT-DH", "SH-LM"].includes(r.watch_code)) bad("Kode jaga laut tidak valid.");
      if (!["A", "B", "C"].includes(r.division)) bad("Divisi harus A, B, atau C.");
      break;
    case "daily_watch_reports":
      req("duty_date", "Tanggal jaga");
      if (!["draft", "submitted", "approved"].includes(r.status)) bad("Status laporan jaga tidak valid.");
      if (r.approval_text != null && r.approval_text !== "APPROVED") bad("Teks persetujuan tidak valid.");
      break;
    case "personnel":
      req("full_name", "Nama lengkap");
      break;
  }
}

/* ---------- trigger database demo ---------- */
const reviewFor = (orderId: unknown) => rowsOf("phst_commander_reviews").find(r => r.daily_order_id === orderId);
const LOCKED = "Logbook tanggal ini sudah di-Randu Komandan; ceklis tidak dapat diubah.";
const rankName = (p: Row) => [String(p.rank_title ?? "").trim(), String(p.full_name ?? "").trim()].filter(Boolean).join(" ") || null;

function beforeInsert(table: string, r: Row) {
  if (table === "phst_checklist_items" && reviewFor(r.daily_order_id)) throw new PgErr("P0001", LOCKED);
  if (table === "phst_commander_reviews") {
    /* urutan & pesan sama dengan private.prepare_phst_commander_review (demo/produksi) */
    r.reviewed_by = r.reviewed_by ?? DEMO_USER_ID;
    const rp = rowsOf("profiles").find(p => p.id === r.reviewed_by);
    if (!rp || !rp.is_active || !rp.unit_id || !["commander", "admin"].includes(rp.role)) throw new PgErr("42501", "Hanya Komandan atau Admin yang dapat melakukan Komandan Randu.");
    const order = rowsOf("phst_daily_orders").find(o => o.id === r.daily_order_id && o.unit_id === rp.unit_id);
    if (!order || (r.unit_id != null && order.unit_id !== r.unit_id)) throw new PgErr("22023", "Logbook PHST tidak ditemukan pada unit ini.");
    r.unit_id = order.unit_id;
    if (reviewFor(order.id)) throw new PgErr("23505", "Logbook tanggal ini sudah di-Randu Komandan.");
    const items = rowsOf("phst_checklist_items").filter(c => c.daily_order_id === order.id);
    if (!items.length || items.some(c => c.result === "pending")) throw new PgErr("23514", "Ceklis belum lengkap: masih ada item yang belum ditandai.");
    const note = String(r.commander_note ?? "").trim();
    r.commander_note = note || null;
    if (note.length > 2000) throw new PgErr("23514", "Catatan Komandan maksimal 2000 karakter.");
    const now = iso(Date.now());
    r.duty_date = order.activity_date;
    r.reviewed_by_name = rankName(rp);
    r.reviewed_at = now;
    r.created_at = now;
  }
  if (table === "daily_watch_reports" && (r.approval_text != null || r.approved_by != null || r.approved_at != null)) {
    throw new PgErr("P0001", "Laporan tidak dapat disetujui saat dibuat.");
  }
  if (table === "profiles") r.can_access_class_v = Array.isArray(r.stock_classes) && r.stock_classes.includes("V");
  if (table === "archive_documents") prepareArchiveLocal(r);
  if (V215.has(table)) guard215("INSERT", table, null, r);
}
/** Sama dengan private.demo_prepare_archive_document (database demo): file harus sudah terunggah, ukuran dan MIME
    dari file, KABUZEN sebagai pengunggah, kedaluwarsa 24 jam; maks. 300 unggahan pengunjung. */
function prepareArchiveLocal(r: Row) {
  const f = typeof r.storage_path === "string" ? localFiles.get(r.storage_path) : undefined;
  if (!f) throw new PgErr("23503", DEMO_ARCHIVE_MSG.missingFile);
  if (rowsOf("archive_documents").filter(x => !x.is_seed).length >= DEMO_ARCHIVE_MAX_FILES) throw new PgErr("P0001", DEMO_ARCHIVE_MSG.full);
  const trimOrNull = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const me = rowsOf("profiles").find(p => p.id === DEMO_USER_ID);
  const now = Date.now();
  Object.assign(r, {
    unit_id: UNIT, uploaded_by: DEMO_USER_ID, is_seed: false, title: String(r.title ?? "").trim(), doc_number: trimOrNull(r.doc_number),
    description: trimOrNull(r.description), department_code: trimOrNull(r.department_code), doc_date: trimOrNull(r.doc_date),
    classification: trimOrNull(r.classification) || "biasa", file_name: String(r.file_name ?? "").trim(), size_bytes: f.size, mime_type: f.mime,
    uploaded_by_name: (me && rankName(me)) || "KABUZEN", created_at: iso(now), expires_at: iso(now + DEMO_ARCHIVE_TTL_MS),
  });
}
function beforeUpdate(table: string, old: Row, next: Row) {
  if (table === "phst_commander_reviews") throw new PgErr("42501", "Komandan Randu bersifat final dan tidak dapat diubah atau dihapus.");
  if (table === "phst_checklist_items" && (reviewFor(old.daily_order_id) || reviewFor(next.daily_order_id))) throw new PgErr("P0001", LOCKED);
  if (table === "daily_watch_reports") {
    if (old.approved_at != null) throw new PgErr("P0001", "Laporan jaga yang sudah disetujui tidak dapat diubah.");
    if (next.approval_text !== old.approval_text) {
      if (next.approval_text !== "APPROVED") throw new PgErr("P0001", "Hanya akun Komandan yang dapat menyetujui laporan.");
      next.approved_by = DEMO_USER_ID; next.approved_at = iso(Date.now()); next.status = "approved";
    } else { next.approved_by = old.approved_by; next.approved_at = old.approved_at; }
  }
  if (table === "profiles") next.can_access_class_v = Array.isArray(next.stock_classes) && next.stock_classes.includes("V");
  if (V215.has(table)) guard215("UPDATE", table, old, next);
}
/* numeric(14,2) in production: quantities and balances are kept to 2 decimals */
const round2 = (n: number) => Math.round(n * 100) / 100;
/** Salinan perilaku apply_stock_movement_balance (BBM/Air Tawar = tangki; lainnya ready/unready). */
function applyStockBalance(m: Row) {
  const it = rowsOf("inventory_items").find(x => x.id === m.item_id && x.unit_id === m.unit_id && x.is_active !== false);
  if (!it) throw new PgErr("P0001", "Item persediaan tidak ditemukan atau tidak aktif");
  const q = round2(Number(m.quantity)), delta = m.movement_type === "inbound" ? q : m.movement_type === "outbound" ? -q : 0;
  const ready = Number(it.stock_ready || 0), unready = Number(it.stock_unready || 0), now = iso(Date.now());
  if (it.category === "BBM" || it.category === "Air Tawar") {
    if (m.condition_status !== "not_applicable") throw new PgErr("P0001", "Status kondisi tidak berlaku untuk BBM/Air Tawar");
    if (ready + delta < 0) throw new PgErr("P0001", "Stok tidak mencukupi");
    if (it.capacity_liters != null && ready + delta > Number(it.capacity_liters)) throw new PgErr("P0001", "Transaksi melebihi kapasitas maksimum");
    it.stock_ready = round2(ready + delta); it.updated_at = now;
    return;
  }
  if (m.condition_status !== "ready" && m.condition_status !== "unready") throw new PgErr("P0001", "Pilih kondisi stok amunisi");
  if (m.condition_status === "ready") {
    if (ready + delta < 0) throw new PgErr("P0001", "Stok siap tidak mencukupi");
    it.stock_ready = round2(ready + delta);
  } else {
    if (unready + delta < 0) throw new PgErr("P0001", "Stok tidak siap tidak mencukupi");
    it.stock_unready = round2(unready + delta);
  }
  it.updated_at = now;
}
function afterInsert(table: string, r: Row) {
  if (table === "stock_movements") applyStockBalance(r);
}
function uniqueViolation(table: string, r: Row, except?: Row) {
  for (const keys of UNIQUE[table] || []) {
    if (keys.some(k => r[k] == null)) continue;
    if (rowsOf(table).some(x => x !== except && keys.every(k => String(x[k]) === String(r[k])))) throw new PgErr("23505", "Data dengan kunci yang sama sudah ada.");
  }
}

/* =====================================================================================
   Versi 2.1.5 — trigger database demo (supabase/demo/v215.sql) di mesin lokal. Urutan, kode galat dan pesan sama
   dengan migrasi produksi 20261130120000/20261130120100; pelaku selalu KABUZEN (admin), jadi setiap langkah alur
   (susun, ajukan, diketahui/disetujui Komandan, terbitkan, tandai dibaca) dapat dicoba. Data contoh (is_seed) tidak
   dapat dihapus. Tanpa RLS di demo: pemeriksaan peran tetap dijalankan terhadap profil KABUZEN.
   ===================================================================================== */
const DEPTS = ["OPS", "SIN", "EKA", "LOG"];
const ASPECTS = ["siap", "siap_terbatas", "tidak_siap"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const tOrNull = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const tStr = (v: unknown): string => (v == null ? "" : String(v).trim());
/** char_length Postgres (titik kode, bukan unit UTF-16). */
const clen = (v: unknown): number => (typeof v === "string" ? Array.from(v).length : 0);
const lowerOr = (v: unknown) => String(v ?? "").toLowerCase();
const roleOf = (p: Row | undefined) => String(p?.role ?? "");
const OPERATORS = ["commander", "officer", "operator"];
const me215 = (): Row | undefined => rowsOf("profiles").find(p => p.id === DEMO_USER_ID);
const canDraftReadiness = (p: Row, dept: string) => !!p.unit_id && (roleOf(p) === "admin"
  || (p.department_code === dept && (["officer", "operator"].includes(roleOf(p)) || (!!p.is_department_head && OPERATORS.includes(roleOf(p))))));
const canSubmitReadiness = (p: Row, dept: string) => !!p.unit_id && (roleOf(p) === "admin"
  || (p.department_code === dept && !!p.is_department_head && OPERATORS.includes(roleOf(p))));
const canManageResupply = (p: Row, dept: string) => !!p.unit_id && (roleOf(p) === "admin"
  || (OPERATORS.includes(roleOf(p)) && (p.department_code === "LOG" || (!!p.is_department_head && p.department_code === dept))));
const canAccessClass = (p: Row | undefined, cls: unknown) => cls == null || cls === "" || ["admin", "commander"].includes(roleOf(p))
  || (!!p && Array.isArray(p.stock_classes) && p.stock_classes.includes(String(cls)));
function dateOk(v: unknown, label: string) {
  if (v == null) return;
  if (!(typeof v === "string" && DATE_RE.test(v) && !isNaN(Date.parse(v + "T00:00:00Z")))) throw new PgErr("22007", `${label} tidak valid.`);
}
function numOk(r: Row, k: string, lo: number, hi: number, msg: string) {
  if (r[k] == null) return;
  const n = asNum(r[k]);
  if (!Number.isFinite(n) || n < lo || n > hi) throw new PgErr("23514", msg);
  r[k] = n;
}
/** Aktif dan terhubung ke unit, atau galat 42501 dengan pesan tabel itu. */
function activeMe(msg: string, roles?: string[]): Row {
  const me = me215();
  if (!me || !me.is_active || !me.unit_id || (roles && !roles.includes(roleOf(me)))) throw new PgErr("42501", msg);
  return me;
}

const R_FINAL = "Laporan kesiapan yang sudah diketahui Komandan bersifat final dan tidak dapat diubah atau dihapus.";
const R_DUP = "Laporan kesiapan departemen ini untuk tanggal dan divisi tersebut sudah ada.";
const R_DIVISION = "Divisi tidak sesuai struktur organisasi departemen.";
/** Divisi dipangkas lalu ejaan huruf disamakan dengan daftar tetap (src/app/orgDivisions.ts), mis. "navkom" → "Navkom",
    seperti trigger demo/produksi; nilai lain dibiarkan apa adanya (ditolak oleh divisionOk / CHECK). */
const ALL_DIVISIONS: readonly string[] = Object.values(DEPARTMENT_DIVISIONS).flat();
function foldDivision(v: unknown): string | null {
  const d = tOrNull(typeof v === "string" ? v : v == null ? null : String(v));
  return d === null ? null : ALL_DIVISIONS.find(x => x.toLowerCase() === d.toLowerCase()) ?? d;
}
/** Divisi null (tingkat departemen) atau divisi milik departemen laporan; selain itu 23514 (pesan sama dengan trigger). */
function divisionOk(dept: unknown, division: unknown) {
  if (division != null && !divisionsFor(String(dept ?? "")).includes(String(division))) throw new PgErr("23514", R_DIVISION);
}
/** Perbandingan nilai seperti IS NOT DISTINCT FROM (undefined = null). */
const same215 = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
function guardReadiness(op: "INSERT" | "UPDATE", old: Row | null, r: Row) {
  if (op === "UPDATE" && old!.status === "diketahui") throw new PgErr("42501", R_FINAL);
  const me = activeMe("Akun Anda tidak aktif atau belum terhubung ke unit."), name = rankName(me), now = iso(Date.now());
  r.division = foldDivision(r.division);
  r.summary = tOrNull(r.summary);
  if (clen(r.summary) > 4000) throw new PgErr("23514", "Ringkasan laporan maksimal 4000 karakter.");
  const dup = (except?: Row) => rowsOf("readiness_reports").some(x => x !== except && x.unit_id === r.unit_id && x.report_date === r.report_date
    && x.department_code === r.department_code && lowerOr(x.division) === lowerOr(r.division));
  if (op === "INSERT") {
    r.created_by = r.created_by ?? me.id;
    if (r.created_by !== me.id) throw new PgErr("42501", "Laporan kesiapan hanya dapat dibuat atas nama akun sendiri.");
    r.unit_id = r.unit_id ?? me.unit_id;
    if (r.unit_id !== me.unit_id) throw new PgErr("42501", "Laporan kesiapan hanya dapat dibuat untuk unit Anda sendiri.");
    r.department_code = tStr(r.department_code).toUpperCase();
    if ((r.status ?? "draft") !== "draft") throw new PgErr("23514", "Laporan kesiapan baru harus disimpan sebagai draf.");
    r.status = "draft";
    if (!canDraftReadiness(me, r.department_code)) throw new PgErr("42501", "Akun Anda tidak berwenang menyusun laporan kesiapan departemen ini.");
    divisionOk(r.department_code, r.division);
    r.report_date = r.report_date ?? todayKey();
    dateOk(r.report_date, "Tanggal laporan");
    if (dup()) throw new PgErr("23505", R_DUP);
    Object.assign(r, {
      snapshot: null, submitted_by: null, submitted_by_name: null, submitted_at: null, acknowledged_by: null, acknowledged_by_name: null, acknowledged_at: null,
      commander_note: null, created_by_name: name, created_at: now, updated_at: now, is_seed: false,
    });
    checkReadiness(r);
    return;
  }
  const o = old!;
  Object.assign(r, { id: o.id, unit_id: o.unit_id, department_code: o.department_code, created_by: o.created_by, created_by_name: o.created_by_name, created_at: o.created_at, is_seed: o.is_seed });
  if (me.unit_id !== o.unit_id) throw new PgErr("42501", "Laporan kesiapan ini bukan milik unit Anda.");
  if (o.status === "draft" && (r.status === "draft" || r.status === "diajukan")) {
    if (r.status === "draft" && !canDraftReadiness(me, o.department_code)) throw new PgErr("42501", "Akun Anda tidak berwenang mengubah laporan kesiapan departemen ini.");
    if (r.status === "diajukan" && !canSubmitReadiness(me, o.department_code)) throw new PgErr("42501", "Hanya Kepala Departemen atau Admin yang dapat mengajukan laporan kesiapan ke Komandan.");
    divisionOk(r.department_code, r.division);
    r.report_date = r.report_date ?? o.report_date;
    dateOk(r.report_date, "Tanggal laporan");
    if ((r.report_date !== o.report_date || lowerOr(r.division) !== lowerOr(o.division)) && dup(o)) throw new PgErr("23505", R_DUP);
    Object.assign(r, { snapshot: null, acknowledged_by: null, acknowledged_by_name: null, acknowledged_at: null, commander_note: null });
    if (r.status === "diajukan") Object.assign(r, { submitted_by: me.id, submitted_by_name: name, submitted_at: now, snapshot: demoReadinessSnapshot(store(), o.unit_id, o.department_code, now) });
    else Object.assign(r, { submitted_by: null, submitted_by_name: null, submitted_at: null });
  } else if (o.status === "diajukan" && r.status === "diketahui") {
    if (!["admin", "commander"].includes(roleOf(me))) throw new PgErr("42501", "Hanya Komandan atau Admin yang dapat menandai laporan Diketahui Komandan.");
    const same = (k: string) => JSON.stringify(r[k] ?? null) === JSON.stringify(o[k] ?? null);
    if (!["report_date", "division", "personel_status", "materiil_status", "logistik_status", "summary", "snapshot", "submitted_by", "submitted_by_name", "submitted_at"].every(same)) {
      throw new PgErr("42501", "Laporan yang sudah diajukan tidak dapat diubah; Komandan hanya dapat menambahkan Catatan Komandan.");
    }
    r.commander_note = tOrNull(r.commander_note);
    if (clen(r.commander_note) > 2000) throw new PgErr("23514", "Catatan Komandan maksimal 2000 karakter.");
    Object.assign(r, { acknowledged_by: me.id, acknowledged_by_name: name, acknowledged_at: now });
  } else if (o.status === "draft" && r.status === "diketahui") throw new PgErr("23514", "Laporan kesiapan harus diajukan Kepala Departemen sebelum diketahui Komandan.");
  else if (o.status === "diajukan" && r.status === "diajukan") throw new PgErr("42501", "Laporan kesiapan yang sudah diajukan tidak dapat diubah.");
  else if (o.status === "diajukan" && r.status === "draft") {
    /* Tarik kembali: Admin atau Kepala Departemen laporan itu (akun yang boleh mengajukan), selama belum Diketahui. */
    if (!canSubmitReadiness(me, o.department_code)) throw new PgErr("42501", "Laporan kesiapan yang sudah diajukan tidak dapat dikembalikan ke draf.");
    const content = ["report_date", "division", "personel_status", "materiil_status", "logistik_status", "summary"];
    if (!content.every(k => same215(r[k], o[k])) || !same215(tOrNull(r.commander_note), o.commander_note)) {
      throw new PgErr("42501", "Saat menarik kembali laporan, isi laporan tidak dapat diubah sekaligus.");
    }
    Object.assign(r, { snapshot: null, submitted_by: null, submitted_by_name: null, submitted_at: null, acknowledged_by: null, acknowledged_by_name: null, acknowledged_at: null, commander_note: null });
  } else throw new PgErr("23514", "Status laporan kesiapan tidak valid.");
  r.updated_at = now;
  checkReadiness(r);
}
/** CHECK tabel readiness_reports (setelah trigger, seperti di Postgres). */
function checkReadiness(r: Row) {
  if (!DEPTS.includes(r.department_code)) throw new PgErr("23514", "Departemen harus OPS, SIN, EKA, atau LOG.");
  if (r.division != null && !divisionsFor(r.department_code).includes(r.division)) throw new PgErr("23514", R_DIVISION);
  for (const [k, label] of [["personel_status", "personel"], ["materiil_status", "materiil"], ["logistik_status", "logistik"]] as const) {
    if (r[k] == null || r[k] === "") throw new PgErr("23502", `Tingkat kesiapan ${label} wajib diisi.`);
    if (!ASPECTS.includes(r[k])) throw new PgErr("23514", `Tingkat kesiapan ${label} tidak valid.`);
  }
}

const N_FINAL = "Perintah Malam yang sudah terbit tidak dapat diubah atau dihapus.";
function guardNightOrder(op: "INSERT" | "UPDATE", old: Row | null, r: Row) {
  if (op === "UPDATE" && old!.status === "terbit") throw new PgErr("42501", N_FINAL);
  const me = activeMe("Hanya Komandan atau Admin yang dapat menulis atau menerbitkan Perintah Malam.", ["admin", "commander"]), name = rankName(me), now = iso(Date.now());
  r.body = tStr(r.body);
  if (clen(r.body) < 1 || clen(r.body) > 4000) throw new PgErr("23514", "Isi Perintah Malam wajib diisi (maks. 4000 karakter).");
  if (op === "INSERT") {
    r.created_by = r.created_by ?? me.id;
    if (r.created_by !== me.id) throw new PgErr("42501", "Perintah Malam hanya dapat dibuat atas nama akun sendiri.");
    r.unit_id = r.unit_id ?? me.unit_id;
    if (r.unit_id !== me.unit_id) throw new PgErr("42501", "Perintah Malam hanya dapat dibuat untuk unit Anda sendiri.");
    r.order_date = r.order_date ?? todayKey();
    r.status = tOrNull(r.status) || "draf";
    Object.assign(r, { created_by_name: name, created_at: now, is_seed: false });
  } else {
    const o = old!;
    Object.assign(r, { id: o.id, unit_id: o.unit_id, created_by: o.created_by, created_by_name: o.created_by_name, created_at: o.created_at, is_seed: o.is_seed });
    if (me.unit_id !== o.unit_id) throw new PgErr("42501", "Perintah Malam ini bukan milik unit Anda.");
    r.order_date = r.order_date ?? o.order_date;
  }
  dateOk(r.order_date, "Tanggal Perintah Malam");
  if (r.status === "terbit") Object.assign(r, { issued_by: me.id, issued_by_name: name, issued_at: now });
  else if (r.status === "draf") Object.assign(r, { issued_by: null, issued_by_name: null, issued_at: null });
  else throw new PgErr("23514", "Status Perintah Malam tidak valid.");
  r.updated_at = now;
}
function guardNightAck(r: Row) {
  const me = me215();
  r.user_id = r.user_id ?? DEMO_USER_ID;
  if (r.user_id !== DEMO_USER_ID) throw new PgErr("42501", "Tanda baca hanya dapat dicatat atas nama akun sendiri.");
  if (!me || !me.is_active || !me.unit_id || !["admin", "commander", "officer", "operator"].includes(roleOf(me))) throw new PgErr("42501", "Akun Anda tidak berwenang menandai Perintah Malam.");
  const order = rowsOf("night_orders").find(o => o.id === r.order_id && o.unit_id === me.unit_id && o.status === "terbit");
  if (!order || (r.unit_id != null && r.unit_id !== order.unit_id)) throw new PgErr("22023", "Perintah Malam tidak ditemukan pada unit ini atau belum terbit.");
  if (rowsOf("night_order_acks").some(a => a.order_id === order.id && a.user_id === me.id)) throw new PgErr("23505", "Anda sudah menandai Perintah Malam ini sebagai dibaca.");
  Object.assign(r, { unit_id: order.unit_id, user_name: rankName(me), acknowledged_at: iso(Date.now()), is_seed: false });
}
function guardNotice(r: Row) {
  r.posted_by = r.posted_by ?? DEMO_USER_ID;
  if (r.posted_by !== DEMO_USER_ID) throw new PgErr("42501", "Pengumuman hanya dapat dibuat atas nama akun sendiri.");
  const me = activeMe("Hanya Admin, Komandan atau Perwira yang dapat membuat pengumuman.", ["admin", "commander", "officer"]);
  r.unit_id = r.unit_id ?? me.unit_id;
  if (r.unit_id !== me.unit_id) throw new PgErr("42501", "Pengumuman hanya dapat dibuat untuk unit Anda sendiri.");
  r.title = tStr(r.title);
  if (clen(r.title) < 1 || clen(r.title) > 150) throw new PgErr("23514", "Judul pengumuman wajib diisi (maks. 150 karakter).");
  r.body = tStr(r.body);
  if (clen(r.body) < 1 || clen(r.body) > 2000) throw new PgErr("23514", "Isi pengumuman wajib diisi (maks. 2000 karakter).");
  r.priority = tStr(r.priority).toLowerCase() || "biasa";
  if (!["biasa", "penting"].includes(r.priority)) throw new PgErr("23514", "Prioritas pengumuman harus biasa atau penting.");
  if (r.expires_at != null) {
    const ms = Date.parse(String(r.expires_at));
    if (isNaN(ms)) throw new PgErr("22007", "Batas tayang pengumuman tidak valid.");
    if (ms <= Date.now()) throw new PgErr("23514", "Batas tayang pengumuman harus setelah waktu sekarang.");
    r.expires_at = iso(ms);
  }
  Object.assign(r, { posted_by_name: rankName(me), created_at: iso(Date.now()), is_seed: false });
}

const P_FINAL = "Rencana bekal ulang yang sudah disetujui Komandan bersifat final dan tidak dapat diubah atau dihapus.";
const I_LOCK = "Item rencana bekal ulang hanya dapat diubah selama rencana masih draf.";
function guardPlan(op: "INSERT" | "UPDATE", old: Row | null, r: Row) {
  if (op === "UPDATE" && old!.status === "disetujui") throw new PgErr("42501", P_FINAL);
  const me = activeMe("Akun Anda tidak aktif atau belum terhubung ke unit."), name = rankName(me), now = iso(Date.now());
  r.title = tOrNull(r.title);
  r.notes = tOrNull(r.notes);
  if (clen(r.title) > 150) throw new PgErr("23514", "Judul rencana maksimal 150 karakter.");
  if (clen(r.notes) > 2000) throw new PgErr("23514", "Catatan rencana maksimal 2000 karakter.");
  if (op === "INSERT") {
    r.created_by = r.created_by ?? me.id;
    if (r.created_by !== me.id) throw new PgErr("42501", "Rencana bekal ulang hanya dapat dibuat atas nama akun sendiri.");
    r.unit_id = r.unit_id ?? me.unit_id;
    if (r.unit_id !== me.unit_id) throw new PgErr("42501", "Rencana bekal ulang hanya dapat dibuat untuk unit Anda sendiri.");
    r.department_code = tStr(r.department_code).toUpperCase();
    if ((r.status ?? "draf") !== "draf") throw new PgErr("23514", "Rencana bekal ulang baru harus disimpan sebagai draf.");
    r.status = "draf";
    if (!canManageResupply(me, r.department_code)) throw new PgErr("42501", "Akun Anda tidak berwenang menyusun rencana bekal ulang departemen ini.");
    r.plan_date = r.plan_date ?? todayKey();
    Object.assign(r, {
      submitted_by: null, submitted_by_name: null, submitted_at: null, approved_by: null, approved_by_name: null, approved_at: null, commander_note: null,
      created_by_name: name, created_at: now, updated_at: now, is_seed: false,
    });
  } else {
    const o = old!;
    Object.assign(r, { id: o.id, unit_id: o.unit_id, department_code: o.department_code, created_by: o.created_by, created_by_name: o.created_by_name, created_at: o.created_at, is_seed: o.is_seed });
    if (me.unit_id !== o.unit_id) throw new PgErr("42501", "Rencana bekal ulang ini bukan milik unit Anda.");
    if (o.status === "draf" && (r.status === "draf" || r.status === "diajukan")) {
      if (!canManageResupply(me, o.department_code)) throw new PgErr("42501", "Akun Anda tidak berwenang mengubah rencana bekal ulang departemen ini.");
      r.plan_date = r.plan_date ?? o.plan_date;
      Object.assign(r, { approved_by: null, approved_by_name: null, approved_at: null, commander_note: null });
      if (r.status === "diajukan") {
        if (!rowsOf("resupply_plan_items").some(i => i.plan_id === o.id)) throw new PgErr("23514", "Rencana bekal ulang belum memiliki item.");
        Object.assign(r, { submitted_by: me.id, submitted_by_name: name, submitted_at: now });
      } else Object.assign(r, { submitted_by: null, submitted_by_name: null, submitted_at: null });
    } else if (o.status === "diajukan" && r.status === "disetujui") {
      if (!["admin", "commander"].includes(roleOf(me))) throw new PgErr("42501", "Hanya Komandan atau Admin yang dapat menyetujui rencana bekal ulang.");
      const same = (k: string) => JSON.stringify(r[k] ?? null) === JSON.stringify(o[k] ?? null);
      if (!["plan_date", "title", "notes", "submitted_by", "submitted_by_name", "submitted_at"].every(same)) {
        throw new PgErr("42501", "Rencana yang sudah diajukan tidak dapat diubah; Komandan hanya dapat menambahkan catatan.");
      }
      r.commander_note = tOrNull(r.commander_note);
      if (clen(r.commander_note) > 2000) throw new PgErr("23514", "Catatan Komandan maksimal 2000 karakter.");
      Object.assign(r, { approved_by: me.id, approved_by_name: name, approved_at: now });
    } else if (o.status === "draf" && r.status === "disetujui") throw new PgErr("23514", "Rencana bekal ulang harus diajukan sebelum disetujui Komandan.");
    else if (o.status === "diajukan" && r.status === "diajukan") throw new PgErr("42501", "Rencana bekal ulang yang sudah diajukan tidak dapat diubah.");
    else if (o.status === "diajukan" && r.status === "draf") {
      /* Tarik kembali: pengelola rencana departemen itu (akun yang boleh mengajukan), selama belum disetujui. */
      if (!canManageResupply(me, o.department_code)) throw new PgErr("42501", "Rencana bekal ulang yang sudah diajukan tidak dapat dikembalikan ke draf.");
      if (!["plan_date", "title", "notes"].every(k => same215(r[k], o[k])) || !same215(tOrNull(r.commander_note), o.commander_note)) {
        throw new PgErr("42501", "Saat menarik kembali rencana, isi rencana tidak dapat diubah sekaligus.");
      }
      Object.assign(r, { submitted_by: null, submitted_by_name: null, submitted_at: null, approved_by: null, approved_by_name: null, approved_at: null, commander_note: null });
    } else throw new PgErr("23514", "Status rencana bekal ulang tidak valid.");
    r.updated_at = now;
  }
  dateOk(r.plan_date, "Tanggal rencana");
  if (!DEPTS.includes(r.department_code)) throw new PgErr("23514", "Departemen harus OPS, SIN, EKA, atau LOG.");
}
function guardPlanItem(op: "INSERT" | "UPDATE" | "DELETE", old: Row | null, r: Row) {
  const plan = rowsOf("resupply_plans").find(p => p.id === (op === "INSERT" ? r.plan_id : old!.plan_id));
  if (op === "DELETE") {
    if (plan && plan.status !== "draf") throw new PgErr("42501", I_LOCK);
    return;
  }
  if (!plan) throw new PgErr("22023", "Rencana bekal ulang tidak ditemukan.");
  if (plan.status !== "draf") throw new PgErr("42501", I_LOCK);
  const me = me215();
  if (!me || !me.is_active || me.unit_id !== plan.unit_id || !canManageResupply(me, plan.department_code)) {
    throw new PgErr("42501", "Akun Anda tidak berwenang mengubah rencana bekal ulang departemen ini.");
  }
  const now = iso(Date.now());
  r.plan_id = plan.id;
  r.unit_id = plan.unit_id;
  if (op === "UPDATE") { r.id = old!.id; r.created_at = old!.created_at; r.is_seed = old!.is_seed; } else { r.created_at = now; r.is_seed = false; }
  r.item_name = tStr(r.item_name);
  if (clen(r.item_name) < 1 || clen(r.item_name) > 200) throw new PgErr("23514", "Nama barang wajib diisi (maks. 200 karakter).");
  r.unit_of_measure = tOrNull(r.unit_of_measure);
  if (clen(r.unit_of_measure) > 50) throw new PgErr("23514", "Satuan maksimal 50 karakter.");
  r.notes = tOrNull(r.notes);
  if (clen(r.notes) > 500) throw new PgErr("23514", "Keterangan item maksimal 500 karakter.");
  const q = asNum(r.requested_qty);
  if (r.requested_qty == null || !Number.isFinite(q) || !(q > 0)) throw new PgErr("23514", "Jumlah yang diminta harus lebih dari 0.");
  r.requested_qty = q;
  r.supply_class = tOrNull(r.supply_class)?.toUpperCase() ?? null;
  if (r.item_id != null) {
    const it = rowsOf("inventory_items").find(i => i.id === r.item_id && i.unit_id === plan.unit_id && canAccessClass(me, i.supply_class));
    if (!it) throw new PgErr("22023", "Barang persediaan tidak ditemukan pada unit ini.");
    r.supply_class = it.supply_class ?? null;
  }
  if (!canAccessClass(me, r.supply_class)) throw new PgErr("42501", "Akun Anda tidak berwenang atas kelas bekal ini.");
  if (r.supply_class != null && !CLASSES.includes(r.supply_class)) throw new PgErr("23514", "Kelas suplai tidak valid.");
  for (const k of ["current_qty", "minimum_qty", "capacity_qty"]) numOk(r, k, 0, Number.MAX_SAFE_INTEGER, "Jumlah stok tidak boleh negatif.");
  r.updated_at = now;
}

function guardLiferaft(op: "INSERT" | "UPDATE", old: Row | null, r: Row) {
  const me = activeMe("Hanya Admin, Komandan atau Perwira yang dapat mengubah data rakit penolong.", ["admin", "commander", "officer"]), now = iso(Date.now());
  if (op === "INSERT") { r.unit_id = r.unit_id ?? me.unit_id; r.created_at = now; r.is_seed = false; }
  else { r.id = old!.id; r.unit_id = old!.unit_id; r.created_at = old!.created_at; r.is_seed = old!.is_seed; }
  if (r.unit_id !== me.unit_id) throw new PgErr("42501", "Data rakit penolong hanya dapat disimpan untuk unit Anda sendiri.");
  r.code = tStr(r.code);
  if (clen(r.code) < 1 || clen(r.code) > 30) throw new PgErr("23514", "Kode rakit wajib diisi (maks. 30 karakter).");
  r.location = tStr(r.location);
  if (clen(r.location) < 1 || clen(r.location) > 120) throw new PgErr("23514", "Lokasi rakit wajib diisi (maks. 120 karakter).");
  r.raft_type = tOrNull(r.raft_type);
  if (clen(r.raft_type) > 60) throw new PgErr("23514", "Jenis rakit maksimal 60 karakter.");
  r.notes = tOrNull(r.notes);
  if (clen(r.notes) > 500) throw new PgErr("23514", "Keterangan rakit maksimal 500 karakter.");
  r.condition = tOrNull(r.condition) || "Baik";
  if (!CONDITIONS.includes(r.condition)) throw new PgErr("23514", "Kondisi rakit tidak valid.");
  if (r.capacity_persons != null) {
    const n = asNum(r.capacity_persons);
    if (!Number.isInteger(n) || n < 1 || n > 200) throw new PgErr("23514", "Kapasitas rakit harus 1–200 orang.");
    r.capacity_persons = n;
  }
  dateOk(r.last_service_date, "Tanggal servis terakhir");
  dateOk(r.next_service_date, "Tanggal servis berikutnya");
  if (rowsOf("liferafts").some(x => x.unit_id === r.unit_id && String(x.code).toUpperCase() === r.code.toUpperCase() && x.id !== r.id)) throw new PgErr("23505", "Kode rakit sudah dipakai.");
  Object.assign(r, { updated_by: me.id, updated_by_name: rankName(me), updated_at: now });
}
function guardTide(r: Row) {
  r.created_by = r.created_by ?? DEMO_USER_ID;
  if (r.created_by !== DEMO_USER_ID) throw new PgErr("42501", "Data pasang surut hanya dapat dicatat atas nama akun sendiri.");
  const me = activeMe("Hanya Admin, Komandan atau Perwira yang dapat menambah data pasang surut.", ["admin", "commander", "officer"]);
  r.unit_id = r.unit_id ?? me.unit_id;
  if (r.unit_id !== me.unit_id) throw new PgErr("42501", "Data pasang surut hanya dapat disimpan untuk unit Anda sendiri.");
  r.station = tStr(r.station);
  if (clen(r.station) < 1 || clen(r.station) > 120) throw new PgErr("23514", "Nama stasiun wajib diisi (maks. 120 karakter).");
  r.source_ref = tStr(r.source_ref);
  if (clen(r.source_ref) < 1 || clen(r.source_ref) > 200) throw new PgErr("23514", "Sumber data wajib diisi (maks. 200 karakter).");
  r.notes = tOrNull(r.notes);
  if (clen(r.notes) > 300) throw new PgErr("23514", "Keterangan maksimal 300 karakter.");
  r.kind = tStr(r.kind).toLowerCase();
  if (!["pasang", "surut", "arus"].includes(r.kind)) throw new PgErr("23514", "Jenis data harus pasang, surut, atau arus.");
  if (r.entry_date == null || r.entry_date === "") throw new PgErr("23502", "Tanggal wajib diisi.");
  dateOk(r.entry_date, "Tanggal");
  if (r.entry_time != null && r.entry_time !== "") {
    const t = String(r.entry_time).trim();
    if (!TIME_RE.test(t)) throw new PgErr("22007", "Jam tidak valid.");
    r.entry_time = t.length === 5 ? t + ":00" : t;
  } else r.entry_time = null;
  numOk(r, "height_m", -30, 30, "Tinggi air harus antara −30 dan 30 m.");
  numOk(r, "current_speed_kn", 0, 30, "Kecepatan arus harus 0–30 knot.");
  numOk(r, "current_dir_deg", 0, 360, "Arah arus harus 0–360°.");
  Object.assign(r, { created_by_name: rankName(me), created_at: iso(Date.now()), is_seed: false });
}

/** BEFORE INSERT/UPDATE trigger demo untuk tabel Versi 2.1.5. */
function guard215(op: "INSERT" | "UPDATE", table: string, old: Row | null, r: Row) {
  switch (table) {
    case "readiness_reports": return guardReadiness(op, old, r);
    case "night_orders": return guardNightOrder(op, old, r);
    case "night_order_acks":
      if (op !== "INSERT") throw new PgErr("42501", "Tanda baca Perintah Malam bersifat final dan tidak dapat diubah atau dihapus.");
      return guardNightAck(r);
    case "crew_notices":
      if (op !== "INSERT") throw new PgErr("42501", "Pengumuman tidak dapat diubah; hapus lalu buat pengumuman baru.");
      return guardNotice(r);
    case "resupply_plans": return guardPlan(op, old, r);
    case "resupply_plan_items": return guardPlanItem(op, old, r);
    case "liferafts": return guardLiferaft(op, old, r);
    case "tide_entries":
      if (op !== "INSERT") throw new PgErr("42501", "Data pasang surut tidak dapat diubah; hapus lalu masukkan ulang.");
      return guardTide(r);
    default: throw new PgErr("42501", "Data sensor hanya-baca di demo.");
  }
}
/** BEFORE DELETE: data contoh dilindungi (seperti dokumen contoh arsip), lalu kunci alur per tabel. */
const SEED_PROTECTED = new Set(["readiness_reports", "night_orders", "crew_notices", "resupply_plans", "liferafts", "tide_entries"]);
function beforeDelete215(table: string, old: Row) {
  if (SEED_PROTECTED.has(table) && old.is_seed === true) throw new PgErr("42501", DEMO_V215_MSG.seed);
  switch (table) {
    case "readiness_reports":
      if (old.status === "diketahui") throw new PgErr("42501", R_FINAL);
      if (old.status !== "draft") throw new PgErr("42501", "Laporan kesiapan yang sudah diajukan tidak dapat dihapus.");
      break;
    case "night_orders":
      if (old.status === "terbit") throw new PgErr("42501", N_FINAL);
      if (rowsOf("night_order_acks").some(a => a.order_id === old.id)) throw new PgErr("23503", "Perintah Malam ini masih memiliki tanda baca.");
      break;
    case "resupply_plans":
      if (old.status === "disetujui") throw new PgErr("42501", P_FINAL);
      if (old.status !== "draf") throw new PgErr("42501", "Rencana bekal ulang yang sudah diajukan tidak dapat dihapus.");
      break;
    case "resupply_plan_items": guardPlanItem("DELETE", old, old); break;
  }
}

/* ---------- demo_ensure_today (lokal): logbook PHST hari ini bila tab terbuka melewati tengah malam ---------- */
let ensuredDay = "";
function ensureTodayLocal() {
  const key = todayKey();
  if (ensuredDay === key) return;
  ensuredDay = key;
  const orders = rowsOf("phst_daily_orders");
  if (orders.some(o => o.unit_id === UNIT && o.activity_date === key)) return;
  const tpl = demoTemplates(), now = iso(Date.now());
  const dayNum = Math.round((Date.parse(key + "T00:00:00Z") - Date.parse("2000-01-01T00:00:00Z")) / DAY);
  const r = tpl.roster[((dayNum % tpl.roster.length) + tpl.roster.length) % tpl.roster.length];
  const order: Row = {
    id: uuid(), unit_id: UNIT, activity_date: key, duty_officer: r.duty_officer, duty_officer_nrp: r.duty_officer_nrp, duty_division: r.duty_division,
    duty_nco: r.duty_nco, duty_messenger: r.duty_messenger, duty_attire: r.duty_attire, situation: r.situation, readiness_level: r.readiness_level,
    main_task: r.main_task, source_file: r.source_file, source_verified: true, created_by: DEMO_USER_ID, created_at: now, updated_at: now,
  };
  orders.push(order);
  for (const c of tpl.sectionC) rowsOf("phst_checklist_items").push({
    id: uuid(), unit_id: UNIT, daily_order_id: order.id, sequence_no: c.seq, scheduled_time: c.scheduled_time, activity_text: c.activity_text,
    result: "pending", checked_by: null, checked_at: null, execution_notes: "", created_at: now,
  });
  for (const l of tpl.dayLogs(dayNum)) rowsOf("activity_logs").push({
    id: uuid(), unit_id: UNIT, activity_date: key, activity_time: l.activity_time, title: l.title, description: l.description, category: l.category,
    status: "draft", created_by: DEMO_USER_ID, verified_by: null, verified_at: null, created_at: now, updated_at: now,
    department_code: l.category === "D. KHUSUS" ? l.title : null,
  });
  const rot = rowsOf("sea_watch_rotations");
  if (!rot.some(x => x.duty_date === key)) ["PH-MH", "PT-DH", "SH-LM"].forEach((w, i) => rot.push({
    id: uuid(), unit_id: UNIT, duty_date: key, watch_code: w, division: ["A", "B", "C"][(i + dayNum % 3) % 3], set_by: r.officer_profile_id || DEMO_USER_ID,
    created_at: now, updated_at: now,
  }));
}

/* ---------- RPC lokal (tanda tangan sama dengan database demo) ---------- */
function rpcReportFault(a: Row): string {
  /* aturan & pesan sama dengan public.report_maintenance_fault (database demo) */
  const me = rowsOf("profiles").find(p => p.id === DEMO_USER_ID);
  if (!me || !me.is_active || !me.unit_id || !["admin", "commander", "officer", "operator"].includes(me.role)) throw new PgErr("42501", "Akun Anda tidak berwenang melaporkan kerusakan.");
  const issue = String(a.p_issue ?? "").trim();
  if (!issue) throw new PgErr("22023", "Uraian kerusakan wajib diisi.");
  if (issue.length > 4000) throw new PgErr("22023", "Uraian kerusakan terlalu panjang (maks. 4000 karakter).");
  const prio = String(a.p_priority ?? "sedang").trim().toLowerCase();
  const min = own<string>({ rendah: "Perlu Perhatian", sedang: "Rusak Ringan", tinggi: "Rusak Berat" }, prio);
  if (!min) throw new PgErr("22023", "Prioritas tidak dikenal (gunakan rendah, sedang, atau tinggi).");
  const reportDate = String(a.p_report_date ?? "").trim() || todayKey();
  if (reportDate > todayKey()) throw new PgErr("22023", "Tanggal laporan tidak boleh melewati hari ini (WIB).");
  const assets = rowsOf("maintenance_assets"), now = iso(Date.now());
  let asset: Row | undefined;
  if (a.p_asset_id != null) {
    asset = assets.find(x => x.id === a.p_asset_id && x.unit_id === UNIT);
    if (!asset) throw new PgErr("22023", "Aset tidak ditemukan pada unit ini.");
  } else {
    const code = String(a.p_part_code ?? "").trim().toUpperCase();
    if (code) {
      if (!/^3D-[A-Z0-9][A-Z0-9_-]{0,39}$/.test(code)) throw new PgErr("22023", "Kode bagian 3D tidak valid.");
      asset = assets.find(x => x.unit_id === UNIT && x.asset_code === code);
      if (!asset) {
        const cat = String(a.p_category ?? "").trim().toUpperCase();
        if (cat !== "SEWACO" && cat !== "PLATFORM") throw new PgErr("22023", "Kategori aset harus SEWACO atau PLATFORM.");
        asset = { ...defaults("maintenance_assets"), asset_code: code, asset_name: String(a.p_part_name ?? "").trim() || code, category: cat, location_label: String(a.p_location ?? "").trim() || null, condition_label: "Baik", is_active: true };
        assets.push(asset);
      }
    }
  }
  const rec: Row = { ...defaults("maintenance_records"), asset_id: asset ? asset.id : null, report_date: reportDate, issue_description: issue, status: "reported", reported_by: DEMO_USER_ID, department_code: asset ? asset.department_code ?? null : null };
  rowsOf("maintenance_records").push(rec);
  if (asset) {
    const rank = (v: unknown) => { const i = CONDITIONS.findIndex(c => c.toLowerCase() === String(v ?? "").trim().toLowerCase()); return i < 0 ? 0 : i; };
    if (rank(min) > rank(asset.condition_label)) asset.condition_label = min;
    asset.updated_at = now;
  }
  return rec.id;
}
function rpcAdminUpdate(a: Row) {
  const target = rowsOf("profiles").find(p => p.id === a.p_profile_id);
  if (!target || target.unit_id !== UNIT) throw new PgErr("P0002", "Akun tidak ditemukan pada unit ini.");
  if (target.id === DEMO_USER_ID || target.role === "admin") throw new PgErr("42501", "Akun Admin tidak dapat diubah di sini.");
  if (!["viewer", "operator", "officer", "commander"].includes(a.p_role)) throw new PgErr("22023", "Peran tidak diizinkan.");
  const dept = String(a.p_department_code ?? "").trim().toUpperCase() || null;
  if (dept && !["OPS", "SIN", "EKA", "LOG"].includes(dept)) throw new PgErr("22023", "Departemen tidak dikenal.");
  if (a.p_is_department_head && !dept) throw new PgErr("22023", "Kepala Departemen harus memiliki departemen.");
  if (a.p_stock_classes != null && (!Array.isArray(a.p_stock_classes) || a.p_stock_classes.some((c: unknown) => !CLASSES.includes(String(c))))) throw new PgErr("22023", "Kelas stok tidak valid.");
  const next: Row = {
    ...target, role: a.p_role, department_code: dept, is_department_head: !!a.p_is_department_head && !!dept,
    stock_classes: a.p_stock_classes ?? target.stock_classes, is_active: a.p_is_active ?? target.is_active, updated_at: iso(Date.now()),
  };
  beforeUpdate("profiles", target, next);
  Object.assign(target, next);
}
function personnelDirectory(): Row[] {
  return rowsOf("personnel").filter(p => p.unit_id === UNIT).map(p => ({
    id: p.id, unit_id: p.unit_id, roster_period: p.roster_period, sequence_no: p.sequence_no, full_name: p.full_name, rank_title: p.rank_title,
    nrp: p.nrp, position: p.position, department_code: p.department_code, has_nrp: !!String(p.nrp ?? "").trim(), created_at: p.created_at, updated_at: p.updated_at,
  })).sort((x, y) => cmp(x.sequence_no, y.sequence_no));
}

/* ---------- emulasi edge function (jawaban sama dengan proxy) ---------- */
function inviteUser(p: Row): Row {
  const email = String(p.email ?? "").trim().toLowerCase(), name = String(p.full_name ?? "").trim();
  const rank = String(p.rank_title ?? "").trim() || null, dept = String(p.department_code ?? "").trim().toUpperCase() || null;
  const role = String(p.role ?? "").trim().toLowerCase() || "viewer", head = p.is_department_head === true;
  let classes: string[];
  if (Array.isArray(p.stock_classes)) {
    const want = p.stock_classes.map((c: unknown) => String(c).trim().toUpperCase());
    if (want.some((c: string) => !CLASSES.includes(c))) return { success: false, error: "Kelas stok tidak valid" };
    classes = CLASSES.filter(c => want.includes(c));
  } else classes = CLASSES.filter(c => c !== "V" || p.can_access_class_v === true);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return { success: false, error: "Email tidak valid" };
  if (name.length < 3 || name.length > 120) return { success: false, error: "Nama lengkap wajib diisi (3–120 karakter)" };
  if (rank && rank.length > 120) return { success: false, error: "Pangkat terlalu panjang (maksimal 120 karakter)" };
  if (dept && !["OPS", "SIN", "EKA", "LOG"].includes(dept)) return { success: false, error: "Departemen tidak valid" };
  if (!["officer", "operator", "viewer"].includes(role)) return { success: false, error: "Peran akun tidak diizinkan" };
  if (head && !dept) return { success: false, error: "Kepala departemen harus memiliki departemen" };
  const row: Row = { ...defaults("profiles"), full_name: name, rank_title: rank, role, is_active: true, department_code: dept, is_department_head: head, stock_classes: classes };
  beforeInsert("profiles", row);
  rowsOf("profiles").push(row);
  return { success: true, message: "Akun demo dibuat (tanpa email undangan).", profile: { ...row } };
}
const LINKS: Array<[string, string]> = [
  ["activity_logs", "created_by"], ["activity_logs", "verified_by"], ["checklist_runs", "performed_by"], ["checklists", "created_by"],
  ["daily_watch_assignments", "selected_by"], ["daily_watch_reports", "created_by"], ["daily_watch_reports", "approved_by"],
  ["maintenance_records", "reported_by"], ["maintenance_records", "assigned_to"], ["phst_checklist_items", "checked_by"],
  ["phst_daily_orders", "created_by"], ["phst_commander_reviews", "reviewed_by"], ["sea_watch_rotations", "set_by"],
  ["stock_movements", "recorded_by"], ["stock_movements", "approved_by"],
];
function manageUser(p: Row): Row {
  const action = String(p.action ?? "").trim().toLowerCase(), id = String(p.profile_id ?? "");
  if (!["delete", "restore"].includes(action) || !UUID_RE.test(id)) return { success: false, error: "Permintaan tidak valid" };
  if (id === DEMO_USER_ID) return { success: false, error: "Akun Admin Anda sendiri tidak dapat dihapus" };
  const t = rowsOf("profiles").find(r => r.id === id);
  if (!t || t.unit_id !== UNIT) return { success: false, error: "Akun tidak ditemukan pada unit ini" };
  if (t.role === "admin") return { success: false, error: "Akun Admin tidak dapat dihapus di sini" };
  const now = iso(Date.now());
  if (action === "restore") { t.is_active = true; t.updated_at = now; return { success: true, result: "restored" }; }
  const linked = LINKS.some(([tbl, col]) => rowsOf(tbl).some(r => r[col] === id));
  if (linked || id.startsWith(SEEDED_PREFIX)) {
    t.is_active = false; t.updated_at = now;
    return { success: true, result: "disabled", message: "Akun ini memiliki riwayat catatan, jadi riwayatnya disimpan. Akun dinonaktifkan." };
  }
  store().profiles = rowsOf("profiles").filter(r => r !== t);
  return { success: true, result: "deleted" };
}

/* ---------- penanganan permintaan lokal ---------- */
const parseBody = (text: string | null): unknown => { if (!text) return null; try { return JSON.parse(text); } catch { return undefined; } };
const LETTER: Record<string, string> = { GET: "G", HEAD: "H", POST: "P", PATCH: "U", DELETE: "D" };

async function handleLocal(url: URL, method: string, headers: Headers, bodyText: string | null): Promise<Response> {
  const p = url.pathname, sp = url.searchParams;
  const accept = headers.get("accept") || "", prefer = headers.get("prefer") || "";
  const single = accept.includes("vnd.pgrst.object");
  const body = parseBody(bodyText);
  if (body === undefined) return errRes(new PgErr("ALNAV400", "Data tidak valid (bukan JSON)."));

  /* auth (sesi KABUZEN) */
  if (p.startsWith("/auth/v1/user")) return jsonRes(AUTH_USER);
  if (p.startsWith("/auth/v1/logout")) return new Response(null, { status: 204 });
  if (p.startsWith("/auth/v1/")) return jsonRes({ access_token: DEMO_JWT(), token_type: "bearer", expires_in: 3600 * 24 * 365, refresh_token: "demo", user: AUTH_USER });

  /* posisi kapal: hanya-baca */
  if (/^\/rest\/v1\/vessel_gps_positions(\/|$)/.test(p)) {
    if (method !== "GET" && method !== "HEAD") return errRes(new PgErr("ALNAV405", "Posisi kapal hanya-baca di demo."));
    await refreshPosition();
    return readRes(positions, method, sp, single);
  }

  try {
    /* edge function */
    if (p.startsWith("/functions/v1/")) {
      const fn = p.slice("/functions/v1/".length);
      if (fn !== "admin-invite-user" && fn !== "admin-manage-user") return errRes(new PgErr("ALNAV404", "Fungsi tidak tersedia di demo."));
      if (method !== "POST") return errRes(new PgErr("ALNAV405", "Metode tidak tersedia di demo."));
      if (!body || typeof body !== "object" || Array.isArray(body)) return jsonRes({ success: false, error: "Permintaan tidak valid" });
      return jsonRes(tx(() => fn === "admin-invite-user" ? inviteUser(body as Row) : manageUser(body as Row)));
    }

    const m = p.match(/^\/rest\/v1\/(rpc\/)?([a-z_][a-z0-9_]*)\/?$/);
    if (!m) return errRes(new PgErr("PGRST205", "Sumber data tidak tersedia di demo."));
    const [, rpc, name] = m;
    /* Data Komandan KRI (data asli) dikunci di demo: sama dengan proxy dan trigger database demo. */
    if (!rpc && name === "personnel" && (method === "PATCH" || method === "DELETE") && demoPersonnelFilterHitsKomandan(sp)) {
      return errRes(new PgErr("42501", DEMO_KOMANDAN_LOCK_MSG));
    }
    if (method === "DELETE" && (rpc || !DELETABLE.has(name))) return errRes(new PgErr("ALNAV405", "Hapus data tidak tersedia di demo."));

    if (rpc) {
      const args = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as Row;
      if (name === "personnel_directory") return readRes(personnelDirectory(), method === "HEAD" ? "HEAD" : "GET", sp, single);
      if (method !== "POST") return errRes(new PgErr("ALNAV405", "Metode tidak tersedia di demo."));
      if (name === "report_maintenance_fault") return jsonRes(tx(() => rpcReportFault(args)));
      if (name === "admin_update_account") { tx(() => rpcAdminUpdate(args)); return new Response(null, { status: 204 }); }
      return errRes(new PgErr("PGRST202", "Fungsi tidak tersedia di demo."));
    }

    const spec = own(TABLES, name);
    if (!spec) return errRes(new PgErr("PGRST205", "Sumber data tidak tersedia di demo."));
    if (!own(LETTER, method) || !spec.m.includes(LETTER[method])) return errRes(new PgErr("ALNAV405", "Metode tidak tersedia untuk sumber data ini di demo."));
    if (name.startsWith("phst_")) ensureTodayLocal();
    if (name === "archive_documents") sweepArchiveLocal();
    const table = name;

    if (method === "GET" || method === "HEAD") return readRes(rowsOf(table), method, sp, single);

    const representation = prefer.includes("return=representation");
    const ret = (rows: Row[], status: number): Response => {
      if (!representation) return new Response(null, { status: method === "POST" ? 201 : 204 });
      const out = project(rows, sp.get("select"));
      if (single) return out.length === 1 ? jsonRes(out[0], status) : errRes(new PgErr("PGRST116", "Data yang diminta harus tepat satu baris."));
      return jsonRes(out, status);
    };

    if (method === "POST") {
      const list = (Array.isArray(body) ? body : [body]).filter(x => x && typeof x === "object") as Row[];
      if (!list.length) return errRes(new PgErr("ALNAV400", "Data kosong."));
      const conflictRaw = sp.get("on_conflict");
      const merge = prefer.includes("resolution=merge-duplicates");
      const conflict = conflictRaw ? conflictRaw.replace(/["\s]/g, "") : null;
      if (merge !== !!conflict || (conflict && !(spec.upsert || []).includes(conflict))) return errRes(new PgErr("ALNAV400", "Upsert demo harus memakai on_conflict yang diizinkan."));
      const keys = conflict ? conflict.split(",") : null;
      const out = tx(() => list.map(input => {
        const r = normalize(table, input, "POST");
        coerce(r);
        if (table === "archive_documents") { const e = demoArchiveCheckRow(r); if (e) throw new PgErr("23514", e); }
        if (keys) {
          const hit = rowsOf(table).find(x => keys.every(k => x[k] != null && String(x[k]) === String(r[k])));
          if (hit) {
            const next: Row = { ...hit, ...r, id: hit.id, created_at: hit.created_at };
            if (spec.updatedAt && !("updated_at" in r)) next.updated_at = iso(Date.now());
            checkRow(table, next);
            beforeUpdate(table, hit, next);
            Object.assign(hit, next);
            return hit;
          }
        }
        const row: Row = { ...defaults(table), ...r };
        checkRow(table, row);
        beforeInsert(table, row);
        uniqueViolation(table, row);
        rowsOf(table).push(row);
        afterInsert(table, row);
        return row;
      }));
      return ret(out, 201);
    }

    /* DELETE Versi 2.1.5: satu id (+ filter eq yang diizinkan, mis. status=eq.draft); trigger demo; cascade baris rencana */
    if (method === "DELETE" && V215.has(table)) {
      const ids = sp.getAll("id");
      if (ids.length !== 1 || !/^eq\.[0-9a-f-]{36}$/i.test(ids[0])) return errRes(new PgErr("ALNAV400", "Hapus data harus menyebut satu baris (id)."));
      const extra = DEMO_V215_SPECS[table as DemoV215Table].deleteFilters || [];
      for (const [k, v] of sp) if (k !== "id" && k !== "select" && k !== "unit_id" && !(extra.includes(k) && /^eq\./.test(v))) return errRes(new PgErr("ALNAV400", "Hapus data hanya dengan satu id."));
      const out = tx(() => {
        const targets = filterRows(rowsOf(table), sp);
        targets.forEach(r => beforeDelete215(table, r));
        store()[table] = rowsOf(table).filter(r => !targets.includes(r));
        if (table === "resupply_plans" && targets.length) {
          const gone = new Set(targets.map(r => r.id));
          store().resupply_plan_items = rowsOf("resupply_plan_items").filter(i => !gone.has(i.plan_id));
        }
        return targets;
      });
      return ret(out, 200);
    }

    /* DELETE (hanya archive_documents, satu id; dokumen contoh ditolak; file ikut dihapus seperti proxy) */
    if (method === "DELETE") {
      const ids = sp.getAll("id");
      if (ids.length !== 1 || !/^eq\.[0-9a-f-]{36}$/i.test(ids[0])) return errRes(new PgErr("ALNAV400", "Hapus data harus menyebut satu baris (id)."));
      for (const [k] of sp) if (k !== "id" && k !== "select" && k !== "unit_id") return errRes(new PgErr("ALNAV400", "Hapus data hanya dengan satu id."));
      const targets = filterRows(rowsOf(table), sp);
      if (targets.some(r => r.is_seed)) return errRes(new PgErr("42501", DEMO_ARCHIVE_MSG.seed));
      store()[table] = rowsOf(table).filter(r => !targets.includes(r));
      targets.forEach(r => dropLocalFile(r.storage_path));
      return ret(targets, 200);
    }

    /* PATCH */
    const idf = sp.getAll("id");
    if (!idf.some(v => /^eq\.[0-9a-f-]{36}$/i.test(v))) return errRes(new PgErr("ALNAV400", "Perubahan data harus menyebut satu baris (id)."));
    if (!body || typeof body !== "object" || Array.isArray(body)) return errRes(new PgErr("ALNAV400", "Perubahan data harus berupa satu objek."));
    const patch = normalize(table, body as Row, "PATCH");
    coerce(patch);
    if (!Object.keys(patch).length) return errRes(new PgErr("ALNAV400", "Tidak ada kolom yang dapat diubah."));
    const out = tx(() => {
      const targets = filterRows(rowsOf(table), sp);
      const nexts = targets.map(row => {
        const next: Row = { ...row, ...patch };
        if (spec.updatedAt && !("updated_at" in patch)) next.updated_at = iso(Date.now());
        checkRow(table, next);
        beforeUpdate(table, row, next);
        return next;
      });
      targets.forEach((row, i) => Object.assign(row, nexts[i]));
      return targets;
    });
    return ret(out, 200);
  } catch (e) {
    if (e instanceof PgErr) return errRes(e);
    return errRes(new PgErr("P0001", "Terjadi kesalahan pada data demo lokal."));
  }
}
