/* Uji lokal Pusat Arsip demo (Versi 2.1.4). Tanpa jaringan luar, tanpa rahasia, tidak menyentuh Supabase mana pun.
   Jalankan dari root repo:  node --experimental-strip-types supabase/demo/test-archive.mjs
   Bagian:
     A. aturan bersama (src/app/demo/dataset.ts): path, MIME, magic bytes, ukuran, baris, dokumen contoh;
     B. rantai online seperti di browser: supabase-js (storage-js/postgrest-js asli) → demoFetch (demo/data.ts)
        → proxy /api/demo (route.ts) → upstream Supabase TIRUAN (server HTTP lokal 127.0.0.1);
     C. mesin offline demo/data.ts (?demo=local): file sebagai Blob di memori.
   Keluar dengan kode 1 bila ada yang gagal. */
import { registerHooks } from "node:module";
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolveObjectURL } from "node:buffer";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try { return nextResolve(specifier, context); }
    catch (err) {
      if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]sx?(\?.*)?$/.test(specifier)) return nextResolve(specifier + ".ts", context);
      throw err;
    }
  },
});

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
const mod = p => pathToFileURL(join(repo, p)).href;
const ds = await import(mod("src/app/demo/dataset.ts"));
const { createClient } = await import(mod("src/node_modules/@supabase/supabase-js/dist/index.mjs"));
const { DEMO_UNIT_ID, DEMO_USER_ID, DEMO_ARCHIVE_MSG: MSG } = ds;

let pass = 0, failCount = 0;
const ok = (cond, label, extra = "") => { if (cond) pass++; else { failCount++; console.log(`  GAGAL: ${label}${extra ? " — " + extra : ""}`); } };
const section = t => console.log(`\n== ${t}`);

/* ---------- contoh file ---------- */
const bytes = (...parts) => new Uint8Array(parts.flatMap(p => (typeof p === "string" ? [...Buffer.from(p, "latin1")] : p)));
const PDF = bytes("%PDF-1.4\n% contoh demo\n1 0 obj << >> endobj\n%%EOF\n");
const PNG = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "IHDR....");
const JPG = bytes([0xff, 0xd8, 0xff, 0xe0], "JFIF....");
const DOCX = bytes([0x50, 0x4b, 0x03, 0x04], "[Content_Types].xml");
const XLS = bytes([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], "OLE2....");
const HTML = bytes("<html><script>alert(1)</script></html>");
const uuid = () => crypto.randomUUID();
const vpath = name => `${DEMO_UNIT_ID}/${uuid()}/${name}`;
const head = b => b.subarray(0, ds.DEMO_ARCHIVE_MAGIC_LEN);

/* =====================================================================================
   A. aturan bersama
   ===================================================================================== */
section("A. aturan bersama (dataset.ts)");
{
  const p = vpath("surat-pengajuan.pdf");
  ok(ds.demoArchivePathOk(p), "path valid");
  ok(!ds.demoArchivePathOk(p.replace(DEMO_UNIT_ID, "6440d3a0-0000-4000-8000-000000000645")), "unit lain ditolak");
  ok(!ds.demoArchivePathOk(`${DEMO_UNIT_ID}/bukan-uuid/a.pdf`), "uuid salah ditolak");
  ok(!ds.demoArchivePathOk(`${DEMO_UNIT_ID}/${uuid()}/a..pdf`), "'..' ditolak");
  ok(!ds.demoArchivePathOk(`${DEMO_UNIT_ID}/${uuid()}/.rahasia.pdf`), "nama diawali titik ditolak");
  ok(!ds.demoArchivePathOk(`${DEMO_UNIT_ID}/${uuid()}/x/a.pdf`), "kedalaman lain ditolak");
  ok(!ds.demoArchivePathOk(`${DEMO_UNIT_ID}/${uuid()}/virus.exe`), "ekstensi .exe ditolak");
  ok(!ds.demoArchivePathOk(`${DEMO_UNIT_ID}/${uuid()}/halaman.html`), "ekstensi .html ditolak");
  ok(!ds.demoArchivePathOk(`${DEMO_UNIT_ID}/${uuid()}/a.constructor`), "kunci prototipe ditolak");
  ok(ds.demoArchivePathOk(`${DEMO_UNIT_ID}/${uuid()}/Foto_Kapal-01.JPEG`), "ekstensi huruf besar diterima");
  ok(!ds.demoArchivePathOk("static:/demo-docs/surat-masuk-jadwal-docking-demo.pdf"), "path statis bukan path unggahan");

  for (const [name, buf] of [["a.pdf", PDF], ["a.png", PNG], ["a.jpg", JPG], ["a.jpeg", JPG], ["a.docx", DOCX], ["a.xlsx", DOCX], ["a.doc", XLS], ["a.xls", XLS]]) {
    ok(ds.demoArchiveMagicOk(name, head(buf)), `magic ${name}`);
  }
  ok(!ds.demoArchiveMagicOk("a.pdf", head(PNG)), "PNG berkedok .pdf ditolak");
  ok(!ds.demoArchiveMagicOk("a.png", head(HTML)), "HTML berkedok .png ditolak");
  ok(!ds.demoArchiveMagicOk("a.docx", head(XLS)), "OLE2 berkedok .docx ditolak");
  ok(!ds.demoArchiveMagicOk("a.pdf", new Uint8Array(2)), "file terlalu pendek ditolak");

  ok(ds.demoArchiveMimeOk("a.jpg", "image/pjpeg") && ds.demoArchiveMimeOk("a.jpeg", "image/jpg"), "alias JPEG diterima");
  ok(ds.demoArchiveMimeOk("a.pdf", "application/pdf; charset=binary"), "parameter MIME diabaikan");
  ok(!ds.demoArchiveMimeOk("a.pdf", "text/html"), "MIME text/html untuk .pdf ditolak");
  ok(!ds.demoArchiveMimeOk("a.docx", "application/msword"), "MIME .doc untuk .docx ditolak");

  const f = (path, mime, size, h) => ds.demoArchiveCheckFile({ path, mime, size, head: h });
  ok(f(vpath("a.pdf"), "application/pdf", PDF.length, head(PDF)) === null, "file PDF valid");
  ok(f(vpath("a.pdf"), "application/pdf", 0, head(PDF)) === MSG.empty, "file kosong");
  ok(f(vpath("a.pdf"), "application/pdf", 4 * 1024 * 1024 + 1, head(PDF)) === MSG.size, "lebih dari 4 MB");
  ok(f(vpath("a.pdf"), "application/pdf", 4 * 1024 * 1024, head(PDF)) === null, "tepat 4 MB diterima");
  ok(f(vpath("a.pdf"), "image/png", PDF.length, head(PDF)) === MSG.mime, "MIME tidak sesuai ekstensi");
  ok(f(vpath("a.pdf"), "application/pdf", PNG.length, head(PNG)) === MSG.magic, "isi tidak sesuai jenis");
  ok(f(vpath("a.exe"), "application/octet-stream", 10, head(PDF)) === MSG.type, "jenis tidak diizinkan");
  ok(f("lain/a.pdf", "application/pdf", 10, head(PDF)) === MSG.path, "path salah");

  const row = () => ({ unit_id: DEMO_UNIT_ID, uploaded_by: DEMO_USER_ID, title: " Surat uji ", category: "surat_pengajuan", doc_number: "SP/1/DEMO",
    doc_date: "2026-11-29", department_code: "LOG", classification: "terbatas", description: null, storage_path: vpath("a.pdf"),
    file_name: "Surat Pengajuan Ü.pdf", mime_type: "application/pdf", size_bytes: 1234 });
  ok(ds.demoArchiveCheckRow(row()) === null, "baris valid");
  ok(ds.demoArchiveCheckRow({ ...row(), is_seed: true }) !== null, "kolom is_seed ditolak");
  ok(ds.demoArchiveCheckRow({ ...row(), category: "rahasia_negara" }) !== null, "kategori tidak dikenal ditolak");
  ok(ds.demoArchiveCheckRow({ ...row(), doc_date: "2026-02-30" }) !== null, "tanggal tidak ada ditolak");
  ok(ds.demoArchiveCheckRow({ ...row(), title: "   " }) !== null, "judul kosong ditolak");
  ok(ds.demoArchiveCheckRow({ ...row(), title: "x".repeat(201) }) !== null, "judul > 200 ditolak");
  ok(ds.demoArchiveCheckRow({ ...row(), department_code: "XYZ" }) !== null, "departemen tidak dikenal ditolak");
  ok(ds.demoArchiveCheckRow({ ...row(), uploaded_by: uuid() }) !== null, "pengunggah lain ditolak");
  ok(ds.demoArchiveCheckRow({ ...row(), size_bytes: 5 * 1024 * 1024 }) === MSG.size, "ukuran baris > 4 MB ditolak");
  ok(ds.demoArchiveCheckRow({ ...row(), file_name: "a\nb.pdf" }) !== null, "nama file dengan kontrol ditolak");

  ok(ds.DEMO_ARCHIVE_SEED.length >= 6 && ds.DEMO_ARCHIVE_SEED.length <= 8, "6–8 dokumen contoh");
  for (const s of ds.DEMO_ARCHIVE_SEED) {
    const file = join(repo, "src/public", s.storage_path.slice("static:".length));
    const buf = existsSync(file) ? readFileSync(file) : null;
    ok(ds.DEMO_ARCHIVE_STATIC_RE.test(s.storage_path) && s.is_seed === true && s.expires_at === null, `contoh ${s.file_name}: path statis`);
    ok(!!buf && buf.length === s.size_bytes, `contoh ${s.file_name}: ukuran sama`, buf ? `${buf.length} vs ${s.size_bytes}` : "file tidak ada");
    ok(!!buf && buf.subarray(0, 8).toString("latin1") === "%PDF-1.4" && buf.subarray(-6).toString("latin1") === "%%EOF\n", `contoh ${s.file_name}: PDF 1.4`);
    ok(!!buf && buf.toString("latin1").includes("DOKUMEN DEMO \\227 FIKTIF") && !/\(demo\)|-DEMO\b/.test(s.title + " " + s.doc_number), `contoh ${s.file_name}: judul/nomor tanpa tanda demo (2.1.9); isi PDF tetap bertanda contoh`);
    ok((ds.DEMO_ARCHIVE_CATEGORIES).includes(s.category), `contoh ${s.file_name}: kategori valid`);
  }
}

/* =====================================================================================
   Upstream Supabase TIRUAN (PostgREST + Storage minimal) di 127.0.0.1
   ===================================================================================== */
const KEY = "sb_secret_uji_lokal_bukan_rahasia";
const up = {
  objects: new Map(),            // path → { type, bytes, at, id }
  rows: ds.DEMO_ARCHIVE_SEED.map(r => ({ ...r })),
  usage: null,                   // {files, bytes} paksa
  calls: [],
};
const json = (res, status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(body === undefined ? "" : JSON.stringify(body)); };
const pgFilter = (rows, sp) => rows.filter(r => {
  for (const [k, v] of sp) {
    if (["select", "limit", "order", "columns"].includes(k)) continue;
    if (k === "or") { const now = Date.now(); if (!(r.expires_at == null || Date.parse(r.expires_at) > now)) return false; continue; }
    const m = /^(eq|in|lte)\.(.*)$/s.exec(v);
    if (!m) throw new Error("filter tiruan tidak dikenal: " + k + "=" + v);
    const val = r[k];
    if (m[1] === "eq" && String(val) !== m[2]) return false;
    if (m[1] === "in" && !m[2].replace(/^\(|\)$/g, "").split(",").map(x => x.replace(/^"|"$/g, "")).includes(String(val))) return false;
    if (m[1] === "lte" && !(val != null && Date.parse(val) <= Date.parse(m[2]))) return false;
  }
  return true;
});
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  const u = new URL(req.url, "http://x");
  const p = decodeURIComponent(u.pathname), sp = u.searchParams, m = req.method;
  up.calls.push(`${m} ${p}`);
  if (req.headers.apikey !== KEY || req.headers.authorization) return json(res, 401, { message: "kunci salah" });
  const BKT = "/storage/v1/object/arsip-kapal";
  if (m === "GET" && p === "/rest/v1/demo_meta") return json(res, 200, [{ is_demo: true }]);
  if (m === "POST" && p === "/rest/v1/rpc/demo_archive_usage") {
    let bytesSum = 0; for (const o of up.objects.values()) bytesSum += o.bytes.length;
    return json(res, 200, up.usage ?? { files: up.objects.size, bytes: bytesSum });
  }
  if (m === "POST" && p === "/rest/v1/rpc/demo_archive_expired") {
    const now = Date.now(), listed = new Set(up.rows.map(r => r.storage_path));
    const a = up.rows.filter(r => !r.is_seed && Date.parse(r.expires_at) <= now).map(r => ({ storage_path: r.storage_path, has_row: true }));
    const b = [...up.objects].filter(([k, o]) => !listed.has(k) && now - o.at >= 864e5).map(([k]) => ({ storage_path: k, has_row: false }));
    return json(res, 200, [...a, ...b]);
  }
  if (p === "/rest/v1/archive_documents") {
    if (m === "GET" || m === "HEAD") { const rows = pgFilter(up.rows, sp); return m === "HEAD" ? json(res, 200) : json(res, 200, rows); }
    if (m === "POST") {
      const r = JSON.parse(body.toString("utf8"));
      const o = up.objects.get(r.storage_path);
      if (!o) return json(res, 409, { code: "23503", message: MSG.missingFile, details: null, hint: null });
      const row = { id: uuid(), ...r, size_bytes: o.bytes.length, mime_type: o.type, uploaded_by_name: "KABUZEN", created_at: new Date().toISOString() };
      up.rows.push(row);
      return json(res, 201);
    }
    if (m === "DELETE") {
      const hit = pgFilter(up.rows, sp);
      if (hit.some(r => r.is_seed)) return json(res, 403, { code: "42501", message: MSG.seed });
      up.rows = up.rows.filter(r => !hit.includes(r));
      return (req.headers.prefer || "").includes("return=representation") ? json(res, 200, hit.map(r => ({ id: r.id }))) : json(res, 204);
    }
  }
  if (m === "POST" && p.startsWith(BKT + "/")) {
    const path = p.slice(BKT.length + 1);
    if (up.objects.has(path)) return json(res, 400, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
    const id = uuid();
    up.objects.set(path, { type: req.headers["content-type"], bytes: body, at: Date.now(), id, upsert: req.headers["x-upsert"] });
    return json(res, 200, { Key: `arsip-kapal/${path}`, Id: id });
  }
  if (m === "GET" && p.startsWith("/storage/v1/object/authenticated/arsip-kapal/")) {
    const o = up.objects.get(p.slice("/storage/v1/object/authenticated/arsip-kapal/".length));
    if (!o) return json(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
    res.writeHead(200, { "content-type": "text/html", "content-length": o.bytes.length }); return res.end(o.bytes);   // jenis "berbahaya": proxy harus menggantinya
  }
  if (m === "DELETE" && p === BKT) {
    const { prefixes } = JSON.parse(body.toString("utf8"));
    const out = [];
    for (const k of prefixes) { const o = up.objects.get(k); if (o) { out.push({ name: k, bucket_id: "arsip-kapal", id: o.id }); up.objects.delete(k); } }
    return json(res, 200, out);
  }
  json(res, 404, { message: `rute tiruan tidak ada: ${m} ${p}` });
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
process.env.DEMO_SUPABASE_URL = `http://127.0.0.1:${port}`;
process.env.DEMO_SUPABASE_SERVICE_ROLE_KEY = KEY;
process.env.DEMO_RATE_SALT = "uji";

/* ---------- proxy: panggil handler route.ts seperti Next.js ---------- */
const route = await import(mod("src/app/api/demo/[...path]/route.ts"));
let currentIp = "10.0.0.1";
async function callRoute(url, init = {}, opts = {}) {
  const u = new URL(url, "http://app.test");
  const headers = new Headers(init.headers);
  headers.set("sec-fetch-site", opts.site ?? "same-origin");
  headers.set("x-forwarded-for", opts.ip ?? currentIp);
  const req = new Request(u, { method: init.method || "GET", headers, body: init.body ?? undefined, duplex: "half" });
  Object.defineProperty(req, "nextUrl", { value: u });
  const fn = route[req.method];
  if (typeof fn !== "function") return new Response(null, { status: 405 });
  const segs = u.pathname.replace(/^\/api\/demo\//, "").split("/").map(decodeURIComponent);
  return fn(req, { params: Promise.resolve({ path: segs }) });
}
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const s = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (s.startsWith("/api/demo/")) return callRoute(s, init);
  return realFetch(input, init);
};

/* ---------- klien demo seperti page.tsx ---------- */
async function demoClient(query) {
  globalThis.window = { location: { search: query, href: "http://app.test/" + query } };
  globalThis.location = { href: "http://app.test/" + query };
  const data = await import(mod("src/app/demo/data.ts") + "?" + encodeURIComponent(query || "online"));
  const sb = createClient("https://demo.supabase.co", "demo-public-key", {
    global: { fetch: data.demoFetch }, auth: { storage: data.demoAuthStorage("sb-demo-auth-token"), persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return { sb, data };
}
const fileOf = (buf, name, type) => new File([buf], name, { type });
const fileUrl = (data, signedUrl) => new URL(data.resolveDemoFileUrl(signedUrl), "http://app.test/").href;

/* =====================================================================================
   B. rantai online: supabase-js → demoFetch → proxy → upstream tiruan
   ===================================================================================== */
section("B. proxy online (supabase-js → demoFetch → route.ts → Supabase tiruan)");
{
  /* unggahan kedaluwarsa + objek yatim lama: harus dibersihkan oportunistik pada daftar pertama */
  const oldPath = vpath("lama.pdf"), orphan = vpath("yatim.pdf");
  up.objects.set(oldPath, { type: "application/pdf", bytes: Buffer.from(PDF), at: Date.now() - 2 * 864e5, id: uuid() });
  up.objects.set(orphan, { type: "application/pdf", bytes: Buffer.from(PDF), at: Date.now() - 2 * 864e5, id: uuid() });
  up.rows.push({ id: uuid(), unit_id: DEMO_UNIT_ID, title: "Lama (demo)", category: "laporan", storage_path: oldPath, file_name: "lama.pdf", size_bytes: PDF.length,
    uploaded_by: DEMO_USER_ID, is_seed: false, expires_at: new Date(Date.now() - 1000).toISOString(), created_at: new Date(Date.now() - 2 * 864e5).toISOString() });

  const { sb, data } = await demoClient("");
  const list = await sb.from("archive_documents").select("*").eq("unit_id", DEMO_UNIT_ID).order("created_at", { ascending: false }).limit(1000);
  ok(!list.error && Array.isArray(list.data), "daftar arsip terbaca", JSON.stringify(list.error));
  ok(list.data?.filter(r => r.is_seed).length === ds.DEMO_ARCHIVE_SEED.length, "dokumen contoh tampil");
  ok(!list.data?.some(r => r.storage_path === oldPath), "unggahan kedaluwarsa tidak tampil");
  ok(!up.objects.has(oldPath) && !up.objects.has(orphan) && !up.rows.some(r => r.storage_path === oldPath), "pembersihan: file kedaluwarsa + yatim dihapus (file lalu baris)");
  ok(data.getDemoStatus() === "online", "status tetap online");

  const head = await sb.from("archive_documents").select("*", { count: "exact", head: true }).eq("unit_id", DEMO_UNIT_ID);
  ok(!head.error, "HEAD count=exact (KPI dasbor) diterima", JSON.stringify(head.error));

  /* unggah → simpan baris → tautan → buka/unduh → hapus */
  const path = vpath("surat-pengajuan-uji.pdf");
  const upRes = await sb.storage.from("arsip-kapal").upload(path, fileOf(PDF, "Surat Pengajuan Uji.pdf", "application/pdf"), { contentType: "application/pdf", upsert: false, cacheControl: "3600" });
  ok(!upRes.error && upRes.data?.path === path && typeof upRes.data?.id === "string" && upRes.data?.fullPath === `arsip-kapal/${path}`, "upload: bentuk jawaban storage-js {path,id,fullPath}", JSON.stringify(upRes));
  const stored = up.objects.get(path);
  ok(stored && stored.type === "application/pdf" && stored.upsert === "false" && Buffer.compare(stored.bytes, Buffer.from(PDF)) === 0, "upload: objek tersimpan utuh dengan MIME baku, x-upsert false");

  const ins = await sb.from("archive_documents").insert({ unit_id: DEMO_UNIT_ID, title: "Surat Pengajuan Uji", category: "surat_pengajuan", doc_number: null,
    doc_date: "2026-11-29", department_code: "LOG", classification: "biasa", description: null, storage_path: path, file_name: "Surat Pengajuan Uji.pdf",
    mime_type: "application/pdf", size_bytes: PDF.length, uploaded_by: DEMO_USER_ID });
  ok(!ins.error, "insert baris arsip", JSON.stringify(ins.error));
  const row = up.rows.find(r => r.storage_path === path);
  ok(row && row.is_seed === false && Date.parse(row.expires_at) > Date.now() + 23.9 * 3600e3 && row.uploaded_by === DEMO_USER_ID && row.unit_id === DEMO_UNIT_ID, "proxy memaksa is_seed=false, expires_at +24 jam, KABUZEN, unit demo");

  const forgedPath = vpath("palsu.pdf");
  await sb.storage.from("arsip-kapal").upload(forgedPath, fileOf(PDF, "palsu.pdf", "application/pdf"));
  const forged = await sb.from("archive_documents").insert({ unit_id: "6440d3a0-0000-4000-8000-000000000645", title: "Palsu", category: "laporan", storage_path: forgedPath,
    file_name: "palsu.pdf", size_bytes: 10, uploaded_by: uuid(), is_seed: true, expires_at: null, uploaded_by_name: "Komandan", created_at: "2020-01-01T00:00:00Z" });
  const fr = up.rows.find(r => r.storage_path === forgedPath);
  ok(!forged.error && fr && fr.is_seed === false && !!fr.expires_at && fr.unit_id === DEMO_UNIT_ID && fr.uploaded_by === DEMO_USER_ID && fr.uploaded_by_name === "KABUZEN",
    "kolom terlindung dari klien (is_seed, expires_at, unit, pengunggah, nama) diganti proxy", JSON.stringify(forged.error || fr));
  const notFile = await sb.from("archive_documents").insert({ unit_id: DEMO_UNIT_ID, title: "Tanpa file", category: "laporan", storage_path: vpath("tidak-ada.pdf"), file_name: "x.pdf", size_bytes: 10, uploaded_by: DEMO_USER_ID });
  ok(!!notFile.error && notFile.error.message === MSG.missingFile, "baris tanpa file ditolak (trigger database)");
  const badRow = await sb.from("archive_documents").insert({ unit_id: DEMO_UNIT_ID, title: "x", category: "bocoran", storage_path: vpath("a.pdf"), file_name: "a.pdf", size_bytes: 10, uploaded_by: DEMO_USER_ID });
  ok(!!badRow.error && /Kategori/.test(badRow.error.message), "kategori tidak valid ditolak proxy");
  const twoRows = await sb.from("archive_documents").insert([{ title: "a" }, { title: "b" }]);
  ok(!!twoRows.error && /maksimal 1/.test(twoRows.error.message), "satu baris per penyimpanan");

  const sign = await sb.storage.from("arsip-kapal").createSignedUrl(path, 60);
  ok(!sign.error && /\/api\/demo\/file\//.test(sign.data?.signedUrl || ""), "createSignedUrl → /api/demo/file/<token>", JSON.stringify(sign));
  const viewUrl = fileUrl(data, sign.data.signedUrl);
  ok(viewUrl.startsWith("http://app.test/api/demo/file/"), "resolveDemoFileUrl → origin aplikasi", viewUrl);
  const view = await callRoute(viewUrl);
  const vbody = Buffer.from(await view.arrayBuffer());
  ok(view.status === 200 && Buffer.compare(vbody, Buffer.from(PDF)) === 0, "file tersaji utuh");
  ok(view.headers.get("content-type") === "application/pdf", "Content-Type dari daftar izin (bukan dari upstream)", view.headers.get("content-type"));
  ok(view.headers.get("x-content-type-options") === "nosniff" && view.headers.get("content-security-policy") === "sandbox; default-src 'none'", "nosniff + CSP sandbox");
  ok(/^inline; filename="surat-pengajuan-uji\.pdf"/.test(view.headers.get("content-disposition") || ""), "PDF inline", view.headers.get("content-disposition"));
  ok((view.headers.get("cache-control") || "").includes("no-store"), "tidak di-cache");

  const dl = await sb.storage.from("arsip-kapal").createSignedUrl(path, 60, { download: "Surat Pengajuan Ü (final).pdf" });
  const dres = await callRoute(fileUrl(data, dl.data.signedUrl));
  const cd = dres.headers.get("content-disposition") || "";
  ok(dres.status === 200 && cd.startsWith("attachment;") && cd.includes("filename*=UTF-8''Surat%20Pengajuan%20%C3%9C%20%28final%29.pdf"), "unduh: attachment + nama asli (RFC 5987)", cd);
  await dres.arrayBuffer();

  const docxPath = vpath("daftar.docx");
  const upDocx = await sb.storage.from("arsip-kapal").upload(docxPath, fileOf(DOCX, "daftar.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"), { upsert: false });
  ok(!upDocx.error, "upload DOCX", JSON.stringify(upDocx.error));
  await sb.from("archive_documents").insert({ unit_id: DEMO_UNIT_ID, title: "Daftar", category: "lain_lain", storage_path: docxPath, file_name: "daftar.docx", size_bytes: DOCX.length, uploaded_by: DEMO_USER_ID });
  const sDocx = await sb.storage.from("arsip-kapal").createSignedUrl(docxPath, 60);
  const rDocx = await callRoute(fileUrl(data, sDocx.data.signedUrl));
  ok((rDocx.headers.get("content-disposition") || "").startsWith("attachment;"), "Word selalu diunduh (bukan inline)");
  await rDocx.arrayBuffer();

  /* token rusak / kedaluwarsa */
  const tampered = viewUrl.replace(/\.([A-Za-z0-9_-]{43})\?/, (m, s) => "." + (s[0] === "A" ? "B" : "A") + s.slice(1) + "?");
  ok((await callRoute(tampered)).status === 403, "token diubah → 403");
  ok((await callRoute("http://app.test/api/demo/file/bukan-token")).status === 403, "token sembarang → 403");
  const realNow = Date.now;
  Date.now = () => realNow() + 61_000;
  const late = await callRoute(viewUrl);
  Date.now = realNow;
  ok(late.status === 410 && (await late.text()).includes("kedaluwarsa"), "token > 60 detik → 410");

  /* penolakan unggahan */
  const refuse = async (p, file, label, re) => {
    const r = await sb.storage.from("arsip-kapal").upload(p, file, { upsert: false });
    ok(!!r.error && re.test(r.error.message), label, JSON.stringify(r.error?.message));
  };
  await refuse(vpath("bukan-pdf.pdf"), fileOf(PNG, "bukan-pdf.pdf", "application/pdf"), "PNG berkedok PDF ditolak (magic bytes)", /tidak sesuai dengan jenisnya/);
  await refuse(vpath("halaman.pdf"), fileOf(HTML, "halaman.pdf", "text/html"), "MIME text/html untuk .pdf ditolak", /tidak sesuai dengan ekstensinya/);
  await refuse(vpath("program.exe"), fileOf(PDF, "program.exe", "application/octet-stream"), "ekstensi .exe ditolak", /Jenis file tidak diizinkan|Lokasi file/);
  await refuse(vpath("besar.pdf"), fileOf(new Uint8Array(4 * 1024 * 1024 + 10).fill(0x25), "besar.pdf", "application/pdf"), "file > 4 MB ditolak", /4 MB/);
  await refuse(`6440d3a0-0000-4000-8000-000000000645/${uuid()}/a.pdf`, fileOf(PDF, "a.pdf", "application/pdf"), "unit lain ditolak", /Lokasi file arsip tidak valid/);
  const ups = await sb.storage.from("arsip-kapal").upload(vpath("timpa.pdf"), fileOf(PDF, "timpa.pdf", "application/pdf"), { upsert: true });
  ok(!!ups.error && /ditimpa/.test(ups.error.message), "upsert ditolak");
  const other = await sb.storage.from("navyhub-files").upload(`x/${uuid()}.pdf`, fileOf(PDF, "a.pdf", "application/pdf"));
  ok(!!other.error && other.error.message === MSG.bucket, "bucket lain ditolak", JSON.stringify(other.error?.message));
  const dup = await sb.storage.from("arsip-kapal").upload(path, fileOf(PDF, "a.pdf", "application/pdf"), { upsert: false });
  ok(!!dup.error && dup.error.message === MSG.exists, "path yang sama ditolak (409)", JSON.stringify(dup.error?.message));
  const sStatic = await sb.storage.from("arsip-kapal").createSignedUrl("static:/demo-docs/surat-masuk-jadwal-docking-demo.pdf", 60);
  ok(!sStatic.error && data.resolveDemoFileUrl(sStatic.data.signedUrl) === "/demo-docs/surat-masuk-jadwal-docking-demo.pdf", "tautan dokumen contoh → /demo-docs/…");
  const sNone = await sb.storage.from("arsip-kapal").createSignedUrl(vpath("tidak-ada.pdf"), 60);
  ok(!!sNone.error && sNone.error.message === MSG.notFound, "tautan untuk file tanpa baris arsip ditolak");

  /* hapus */
  const seed = ds.DEMO_ARCHIVE_SEED[0];
  const delSeed = await sb.from("archive_documents").delete().eq("id", seed.id).select("id");
  ok(!!delSeed.error && delSeed.error.message === MSG.seed && up.rows.some(r => r.id === seed.id), "dokumen contoh tidak dapat dihapus", JSON.stringify(delSeed.error));
  const rmListed = await sb.storage.from("arsip-kapal").remove([path]);
  ok(!rmListed.error && Array.isArray(rmListed.data) && rmListed.data.length === 0 && up.objects.has(path), "file yang masih terdaftar tidak dapat dihapus langsung");
  const delRow = await sb.from("archive_documents").delete().eq("id", row.id).select("id");
  ok(!delRow.error && delRow.data?.length === 1 && delRow.data[0].id === row.id && !up.rows.some(r => r.id === row.id), "hapus baris unggahan pengunjung", JSON.stringify(delRow));
  ok(!up.objects.has(path), "file ikut dihapus proxy setelah barisnya terhapus");
  const rmAfter = await sb.storage.from("arsip-kapal").remove([path]);
  ok(!rmAfter.error && Array.isArray(rmAfter.data), "remove() klien sesudahnya tetap sukses (daftar kosong)");
  const orphanPath = vpath("gagal-simpan.png");
  await sb.storage.from("arsip-kapal").upload(orphanPath, fileOf(PNG, "gagal-simpan.png", "image/png"));
  const rmOrphan = await sb.storage.from("arsip-kapal").remove([orphanPath]);
  ok(!rmOrphan.error && rmOrphan.data?.length === 1 && rmOrphan.data[0].name === orphanPath && !up.objects.has(orphanPath), "file yatim (baris gagal) dapat dihapus pengunggah");
  const delMany = await callRoute(`http://app.test/api/demo/rest/v1/archive_documents?category=eq.laporan`, { method: "DELETE" });
  ok(delMany.status === 400, "DELETE tanpa id ditolak");
  const delOther = await callRoute(`http://app.test/api/demo/rest/v1/activity_logs?id=eq.${uuid()}`, { method: "DELETE" });
  ok(delOther.status === 405, "DELETE tabel lain tetap ditolak");

  /* same-origin, batas per IP, batas global */
  const raw = (p, body, type, o = {}) => callRoute(`http://app.test/api/demo/storage/v1/object/arsip-kapal/${p}`, { method: "POST", headers: { "content-type": type, "x-upsert": "false" }, body }, o);
  ok((await raw(vpath("a.pdf"), PDF, "application/pdf", { site: "cross-site" })).status === 403, "unggahan lintas situs ditolak");
  ok((await callRoute(`http://app.test/api/demo/storage/v1/object/sign/arsip-kapal/${docxPath}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }, { site: "cross-site" })).status === 403, "tautan lintas situs ditolak");
  let okCount = 0, last;
  for (let i = 0; i < ds.DEMO_ARCHIVE_UPLOADS_PER_HOUR + 1; i++) { last = await raw(vpath(`b${i}.pdf`), PDF, "application/pdf", { ip: "10.9.9.9" }); if (last.status === 200) okCount++; }
  ok(okCount === ds.DEMO_ARCHIVE_UPLOADS_PER_HOUR && last.status === 429 && (await last.json()).message === MSG.budget, `batas ${ds.DEMO_ARCHIVE_UPLOADS_PER_HOUR} unggahan per IP per jam`, `${okCount}/${last.status}`);
  up.usage = { files: ds.DEMO_ARCHIVE_MAX_FILES, bytes: 0 };
  const full = await raw(vpath("penuh.pdf"), PDF, "application/pdf", { ip: "10.8.8.8" });
  ok(full.status === 507 && (await full.json()).message === MSG.full, "batas global file pengunjung");
  up.usage = { files: 1, bytes: ds.DEMO_ARCHIVE_MAX_TOTAL_BYTES - 10 };
  ok((await raw(vpath("penuh2.pdf"), PDF, "application/pdf", { ip: "10.8.8.8" })).status === 507, "batas global total ukuran");
  up.usage = null;
  const multipart = new FormData();
  multipart.append("cacheControl", "3600");
  multipart.append("", new Blob([JPG], { type: "image/jpeg" }), "foto.jpg");
  const mp = await callRoute(`http://app.test/api/demo/storage/v1/object/arsip-kapal/${vpath("foto.jpg")}`, { method: "POST", body: multipart, headers: { "x-upsert": "false" } }, { ip: "10.7.7.7" });
  ok(mp.status === 200, "unggahan multipart (bawaan storage-js) diterima", String(mp.status));

  process.env.DEMO_WRITES_ENABLED = "false";
  const ro = await raw(vpath("ro.pdf"), PDF, "application/pdf", { ip: "10.6.6.6" });
  ok(ro.status === 403, "mode baca saja menolak unggahan");
  delete process.env.DEMO_WRITES_ENABLED;
  ok(!up.calls.some(c => /unrczmuesfcelqeesrnp/.test(c)), "tidak ada panggilan ke proyek produksi");
}

/* proxy menolak berjalan ke produksi */
{
  const saved = process.env.DEMO_SUPABASE_URL;
  process.env.DEMO_SUPABASE_URL = "https://unrczmuesfcelqeesrnp.supabase.co";
  const r = await callRoute(`http://app.test/api/demo/storage/v1/object/arsip-kapal/${vpath("a.pdf")}`, { method: "POST", headers: { "content-type": "application/pdf" }, body: PDF });
  ok(r.status === 503 && r.headers.get("x-alnav-demo") === "offline", "URL produksi → proxy offline (tidak meneruskan)");
  process.env.DEMO_SUPABASE_URL = saved;
}

/* =====================================================================================
   C. mesin offline (?demo=local)
   ===================================================================================== */
section("C. mesin offline (demo/data.ts, ?demo=local)");
{
  const { sb, data } = await demoClient("?demo=local");
  ok(data.getDemoStatus() === "offline", "status offline");
  const list = await sb.from("archive_documents").select("*").eq("unit_id", DEMO_UNIT_ID).order("created_at", { ascending: false }).limit(1000);
  ok(!list.error && list.data.length === ds.DEMO_ARCHIVE_SEED.length, "dokumen contoh tersedia offline");
  const path = vpath("foto-kapal.png");
  const upRes = await sb.storage.from("arsip-kapal").upload(path, fileOf(PNG, "Foto Kapal.png", "image/png"), { contentType: "image/png", upsert: false });
  ok(!upRes.error && upRes.data?.path === path && upRes.data?.fullPath === `arsip-kapal/${path}`, "upload offline", JSON.stringify(upRes.error));
  const ins = await sb.from("archive_documents").insert({ unit_id: DEMO_UNIT_ID, title: "Foto Kapal", category: "lain_lain", storage_path: path, file_name: "Foto Kapal.png",
    mime_type: "image/png", size_bytes: 999999, uploaded_by: DEMO_USER_ID, classification: "biasa" });
  ok(!ins.error, "insert offline", JSON.stringify(ins.error));
  const after = await sb.from("archive_documents").select("*").eq("storage_path", path);
  const r = after.data?.[0];
  ok(r && r.size_bytes === PNG.length && r.is_seed === false && r.expires_at && r.uploaded_by_name === "KABUZEN", "baris offline: ukuran dari file, 24 jam, KABUZEN", JSON.stringify(r));
  const noFile = await sb.from("archive_documents").insert({ unit_id: DEMO_UNIT_ID, title: "Tanpa file", category: "laporan", storage_path: vpath("x.pdf"), file_name: "x.pdf", size_bytes: 5, uploaded_by: DEMO_USER_ID });
  ok(!!noFile.error && noFile.error.message === MSG.missingFile, "baris tanpa file ditolak offline");
  const sign = await sb.storage.from("arsip-kapal").createSignedUrl(path, 60);
  const blobUrl = data.resolveDemoFileUrl(sign.data.signedUrl);
  const blob = blobUrl.startsWith("blob:") ? resolveObjectURL(blobUrl) : null;
  ok(!!blob && blob.type === "image/png" && Buffer.compare(Buffer.from(await blob.arrayBuffer()), Buffer.from(PNG)) === 0, "tautan offline → object URL Blob (image/png)");
  const bad = await sb.storage.from("arsip-kapal").upload(vpath("palsu.jpg"), fileOf(PDF, "palsu.jpg", "image/jpeg"));
  ok(!!bad.error && bad.error.message === MSG.magic, "offline: magic bytes diperiksa");
  const big = await sb.storage.from("arsip-kapal").upload(vpath("besar.pdf"), fileOf(new Uint8Array(4 * 1024 * 1024 + 1), "besar.pdf", "application/pdf"));
  ok(!!big.error && big.error.message === MSG.size, "offline: batas 4 MB");
  const delSeed = await sb.from("archive_documents").delete().eq("id", ds.DEMO_ARCHIVE_SEED[1].id).select("id");
  ok(!!delSeed.error && delSeed.error.message === MSG.seed, "offline: dokumen contoh tidak dapat dihapus");
  const del = await sb.from("archive_documents").delete().eq("id", r.id).select("id");
  ok(!del.error && del.data?.length === 1, "offline: hapus unggahan pengunjung");
  const rm = await sb.storage.from("arsip-kapal").remove([path]);
  ok(!rm.error && Array.isArray(rm.data), "offline: remove() sesudahnya sukses");
  let gone = false;
  try { data.resolveDemoFileUrl(sign.data.signedUrl); } catch (e) { gone = /tidak ditemukan|kedaluwarsa/.test(e.message); }
  ok(gone, "offline: tautan file terhapus tidak berlaku");
  const other = await sb.storage.from("navyhub-files").createSignedUrl("x/y.pdf", 60);
  ok(!!other.error && other.error.message === MSG.bucket, "offline: bucket lain ditolak");
}

server.close();
console.log(`\nLulus ${pass}, gagal ${failCount}.`);
process.exit(failCount ? 1 : 0);
