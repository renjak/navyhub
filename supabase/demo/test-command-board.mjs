/* Uji lokal Versi 2.1.7 demo: Papan Komando (command_board) dan Status Kesiapan Kapal = SIAP. Tanpa jaringan luar, tanpa
   rahasia, tidak menyentuh Supabase mana pun.
   Jalankan dari root repo:  node --experimental-strip-types supabase/demo/test-command-board.mjs
   Bagian:
     A. dataset bersama (src/app/demo/dataset.ts) ↔ supabase/demo/v217.sql: laporan contoh hari ini yang diajukan/Diketahui
        Komandan semuanya "siap", tidak ada "tidak_siap" hari ini, rantai draf/diajukan tetap ada; isi papan contoh
        (OPERASI "Laskar Sakti-26", Perintah Khusus bertanda "(demo)"); teks identik di TS dan SQL; aturan daftar izin
        DEMO_V217_SPECS (GET/HEAD/PATCH saja, kolom PATCH terbatas);
     B. rantai online seperti di browser: supabase-js → demoFetch (demo/data.ts) → proxy /api/demo (route.ts)
        → upstream Supabase TIRUAN (server HTTP lokal 127.0.0.1) yang mencatat permintaan;
     C. mesin offline demo/data.ts (?demo=local) dengan trigger guard_command_board tiruan.
   Bentuk panggilan sama dengan DashboardHome.tsx: select("*").eq("unit_id").maybeSingle() dan
   update(patch).eq("unit_id").eq("id").select("*").
   Keluar dengan kode 1 bila ada yang gagal. */
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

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
const { DEMO_UNIT_ID, DEMO_USER_ID, DEMO_COMMAND_BOARD_ID: BOARD_ID } = ds;
const OTHER_UNIT = "00000000-0000-4000-8000-000000000001";
const KMD = "6440d3a0-0000-4000-8000-0000000000a2";
const sql = readFileSync(join(repo, "supabase/demo/v217.sql"), "utf8");

let pass = 0, failCount = 0;
const ok = (cond, label, extra = "") => { if (cond) pass++; else { failCount++; console.log(`  GAGAL: ${label}${extra ? " — " + extra : ""}`); } };
const section = t => console.log(`\n== ${t}`);
const allSiap = r => r.personel_status === "siap" && r.materiil_status === "siap" && r.logistik_status === "siap";
const levels = r => [r.personel_status, r.materiil_status, r.logistik_status];

/* =====================================================================================
   A. dataset bersama ↔ v217.sql
   ===================================================================================== */
section("A. dataset bersama dan v217.sql");
const now = Date.now();
const base = ds.buildDemoDataset(now), d215 = ds.buildDemoV215Dataset(now, base), d217 = ds.buildDemoV217Dataset(now, base);
const today = ds.wibDateKey(now);
const todayRows = d215.readiness_reports.filter(r => r.report_date === today);
const acked = todayRows.filter(r => r.status === "diketahui"), filed = todayRows.filter(r => r.status !== "draft");
ok(todayRows.length === 9, "9 laporan contoh hari ini (4 departemen + 5 divisi)", String(todayRows.length));
ok(acked.length >= 1 && acked.every(allSiap), "laporan hari ini yang Diketahui Komandan semuanya siap → Status Kesiapan Kapal = SIAP");
ok(filed.length >= 5 && filed.every(allSiap), "laporan hari ini yang diajukan/diketahui semuanya siap → ubin Kesiapan Kapal \"Hari ini: Siap\"");
ok(todayRows.every(r => !levels(r).includes("tidak_siap")), "tidak ada tidak_siap hari ini");
ok(todayRows.some(r => r.status === "draft") && todayRows.some(r => r.status === "diajukan"), "rantai draf → diajukan → Diketahui tetap terlihat");
ok(todayRows.filter(r => r.status === "diajukan").length === 4, "4 laporan hari ini menunggu Diketahui Komandan (+1 kemarin = 5)");
const sin = todayRows.find(r => r.department_code === "SIN" && r.division === null);
ok(sin?.summary === ds.DEMO_READINESS_SIN_SUMMARY && sin?.commander_note === ds.DEMO_READINESS_SIN_NOTE && sin.status === "diketahui",
  "SIN hari ini: ringkasan + Catatan Komandan baru, Diketahui Komandan");
ok(!/belum dapat dioperasikan|dua mesin/.test(JSON.stringify(todayRows)), "teks lama \"Mesin utama 2 belum dapat dioperasikan\" tidak ada lagi di contoh hari ini");
/* teks dan tingkat identik di SQL (VALUES demo_ensure_v215) */
for (const r of todayRows) {
  const slot = r.division ? `${r.department_code}|${r.division}` : r.department_code;
  ok(sql.includes(`(0, '${slot}', '${r.status}', '${r.personel_status}', '${r.materiil_status}', '${r.logistik_status}',`), `v217.sql: tingkat ${slot} sama dengan TS`);
  ok(sql.includes(`'${r.summary.replace(/'/g, "''")}'`), `v217.sql: ringkasan ${slot} sama dengan TS`);
}
ok(sql.includes(`'${ds.DEMO_READINESS_SIN_NOTE}'`), "v217.sql: Catatan Komandan SIN sama dengan TS");
ok(!/\(0, '[A-Z|a-zA-Z]+', '[a-z]+', [^)]*'tidak_siap'/.test(sql), "v217.sql: tidak ada baris hari ini (offset 0) dengan tidak_siap");
const ensureSrc = sql.slice(sql.indexOf("create or replace function public.demo_ensure_v215()"), sql.indexOf("create or replace function public.demo_reset_v215()"));
ok(ensureSrc.length > 1000 && !ensureSrc.includes("tidak_siap"), "demo_ensure_v215() versi 2.1.7 tanpa tidak_siap");
/* Perintah Malam contoh selaras dengan SIAP (butir 3 baru), teks identik TS ↔ demo_ensure_v215() ↔ blok $night$ */
const nightLines = ds.DEMO_NIGHT_ORDER_BODY.split("\n");
const nightBlock = sql.slice(sql.indexOf("do $night$"), sql.indexOf("end\n$night$;"));
const vNew = nightBlock.slice(nightBlock.indexOf("v_new constant text"), nightBlock.indexOf("v_trg text[]"));
const sqlLine = l => l === nightLines[nightLines.length - 1] ? `'${l.replace(/'/g, "''")}'` : `E'${l.replace(/'/g, "''")}\\n'`;
ok(nightLines.length === 4 && !/Perintah Malam contoh — demo/.test(ds.DEMO_NIGHT_ORDER_BODY) && !/Mesin utama 2 dalam perbaikan|dalam perbaikan/.test(ds.DEMO_NIGHT_ORDER_BODY) && /^3\. Mesin utama dan generator siap;/.test(nightLines[2]),
  "Perintah Malam contoh hari ini selaras SIAP (butir 3 tidak lagi menyebut mesin dalam perbaikan; 2.1.9 tanpa baris penanda demo)");
ok(nightLines.every(l => ensureSrc.includes(sqlLine(l))), "v217.sql demo_ensure_v215(): Perintah Malam contoh identik dengan TS");
ok(nightBlock.length > 500 && nightLines.every(l => vNew.includes(sqlLine(l))), "v217.sql blok $night$: teks baru identik dengan TS");
ok(!ensureSrc.includes("Mesin utama 2 dalam perbaikan"), "demo_ensure_v215() tanpa butir 3 lama");
const d215Night = d215.night_orders?.find(o => o.order_date === today);
ok(d215Night?.body === ds.DEMO_NIGHT_ORDER_BODY && d215Night?.status === "terbit", "mesin offline: Perintah Malam hari ini = teks baru, terbit");

const board = d217.command_board;
ok(board.length === 1, "satu baris papan contoh");
const b0 = board[0];
ok(b0.id === BOARD_ID && b0.unit_id === DEMO_UNIT_ID && b0.operation_mode === "operasi" && b0.operation_name === "Laskar Sakti-26",
  "papan contoh: OPERASI \"Laskar Sakti-26\" untuk unit demo");
ok(typeof b0.special_order === "string" && !/\(demo\)/.test(b0.special_order) && b0.special_order.length > 0 && b0.special_order.length <= 4000, "Perintah Khusus contoh tanpa tanda (demo) (2.1.9)");
ok(b0.mode_updated_by === KMD && b0.special_order_updated_by === KMD && !!b0.mode_updated_by_name, "papan contoh diatur akun Komandan demo");
const wib = iso => new Date(Date.parse(iso) + 7 * 3600e3).toISOString();
ok(wib(b0.mode_updated_at).slice(11, 16) === "08:00" && wib(b0.special_order_updated_at).slice(11, 16) === "08:30"
  && wib(b0.mode_updated_at).slice(0, 10) === ds.wibDateKey(now - 864e5), "waktu contoh: kemarin 08.00 / 08.30 WIB");
const sqlOrder = (() => {
  const m = sql.match(/'(Tingkatkan pengamatan[^']*)'\s*\|\|\s*'([^']*)'/);
  return m ? m[1] + m[2] : null;
})();
ok(sqlOrder === ds.DEMO_SPECIAL_ORDER, "v217.sql: Perintah Khusus contoh identik dengan TS", String(sqlOrder));
ok(sql.includes(`'${ds.DEMO_OPERATION_NAME}'`) && sql.includes(`'${BOARD_ID}'::uuid`), "v217.sql: nama operasi dan id papan sama dengan TS");
const prodMig = readFileSync(join(repo, "supabase/migrations/20261130150000_v217_command_board.sql"), "utf8");
for (const msg of Object.values(ds.DEMO_COMMAND_BOARD_MSG)) {
  ok(sql.includes(`'${msg}'`) && prodMig.includes(`'${msg}'`), `pesan trigger sama di TS, v217.sql dan migrasi produksi: ${msg.slice(0, 40)}`);
}
const spec = ds.DEMO_V217_SPECS.command_board;
ok(spec.m === "GHU" && !spec.m.includes("P") && !spec.m.includes("D"), "command_board: GET/HEAD/PATCH saja (tanpa POST/DELETE)");
ok(JSON.stringify(spec.patchOnly) === JSON.stringify(["operation_mode", "operation_name", "special_order"]) && spec.patchByUnit === true, "kolom PATCH terbatas; PATCH per unit");
ok(!ds.DEMO_V215_TABLES.includes("command_board") && ds.DEMO_V217_TABLES.includes("command_board"), "command_board di daftar 2.1.7 (bukan 2.1.5)");

/* =====================================================================================
   B. rantai online: supabase-js → demoFetch → proxy → upstream tiruan
   ===================================================================================== */
section("B. proxy /api/demo (online)");
const KEY = "uji-service-key";
const up = { calls: [], missing: false, row: { ...b0 } };
const send = (res, status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(body === undefined ? "" : JSON.stringify(body)); };
const server = createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString("utf8");
  const u = new URL(req.url, "http://upstream"), p = u.pathname, m = req.method;
  if (req.headers.apikey !== KEY) return send(res, 401, { message: "kunci salah" });
  if (m === "GET" && p === "/rest/v1/demo_meta") return send(res, 200, [{ is_demo: true }]);
  if (p === "/rest/v1/rpc/demo_ensure_v215") { up.calls.push({ m, p, qs: "", body: null }); return send(res, 200, { ok: true }); }
  if (p === "/rest/v1/command_board") {
    const body = text ? JSON.parse(text) : null;
    up.calls.push({ m, p, qs: u.searchParams.toString(), body, headers: req.headers });
    if (up.missing) return send(res, 404, { code: "PGRST205", details: null, hint: null, message: "Could not find the table 'public.command_board' in the schema cache" });
    if (m === "GET") return send(res, 200, [up.row]);
    if (m === "HEAD") { res.writeHead(200, { "content-range": "0-0/1" }); return res.end(); }
    if (m === "PATCH") {
      if (body.operation_mode === "operasi" && body.operation_name === "") return send(res, 400, { code: "23514", details: null, hint: null, message: "Nama operasi wajib diisi bila status OPERASI." });
      up.row = { ...up.row, ...body };
      return send(res, 200, [up.row]);
    }
  }
  send(res, 404, { message: `rute tiruan tidak ada: ${m} ${p}` });
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
process.env.DEMO_SUPABASE_URL = `http://127.0.0.1:${server.address().port}`;
process.env.DEMO_SUPABASE_SERVICE_ROLE_KEY = KEY;
process.env.DEMO_RATE_SALT = "uji";

const route = await import(mod("src/app/api/demo/[...path]/route.ts"));
async function callRoute(url, init = {}) {
  const u = new URL(url, "http://app.test");
  const headers = new Headers(init.headers);
  headers.set("sec-fetch-site", "same-origin");
  headers.set("x-forwarded-for", "10.0.0.17");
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
async function demoClient(query) {
  globalThis.window = { location: { search: query, href: "http://app.test/" + query } };
  globalThis.location = { href: "http://app.test/" + query };
  const data = await import(mod("src/app/demo/data.ts") + "?" + encodeURIComponent(query || "online"));
  return createClient("https://demo.supabase.co", "demo-public-key", {
    global: { fetch: data.demoFetch }, auth: { storage: data.demoAuthStorage("sb-demo-auth-token"), persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
const qsOf = c => new URLSearchParams(c.qs);

{
  const sb = await demoClient("");
  up.calls = [];
  let r = await sb.from("command_board").select("*").eq("unit_id", OTHER_UNIT).maybeSingle();
  const get = up.calls.find(c => c.m === "GET");
  ok(!r.error && r.data?.operation_name === "Laskar Sakti-26", "GET papan (bentuk panggilan Dasbor) berhasil", JSON.stringify(r.error));
  ok(!!get && qsOf(get).getAll("unit_id").length === 1 && qsOf(get).get("unit_id") === `eq.${DEMO_UNIT_ID}`, "GET: filter unit klien diganti unit demo");
  ok(up.calls.some(c => c.p === "/rest/v1/rpc/demo_ensure_v215"), "GET papan memanggil demo_ensure_v215() (baris papan dijamin ada)");
  ok(!!get && !get.headers.authorization?.includes("demo-public-key") && get.headers.apikey === KEY, "kunci service hanya dari server; kunci klien tidak diteruskan");

  r = await sb.from("command_board").select("id", { count: "exact", head: true });
  ok(!r.error && r.count === 1, "HEAD (hitungan) diteruskan", JSON.stringify(r.error));

  up.calls = [];
  r = await sb.from("command_board").update({ operation_mode: "binpang" }).eq("unit_id", OTHER_UNIT).eq("id", BOARD_ID).select("*");
  const p1 = up.calls.find(c => c.m === "PATCH");
  ok(!r.error && r.data?.[0]?.operation_mode === "binpang", "PATCH status BINPANG (bentuk panggilan Dasbor) berhasil", JSON.stringify(r.error));
  ok(!!p1 && JSON.stringify(p1.body) === JSON.stringify({ operation_mode: "binpang" }), "PATCH: body diteruskan apa adanya (kolom yang diizinkan)", JSON.stringify(p1?.body));
  ok(!!p1 && qsOf(p1).get("id") === `eq.${BOARD_ID}` && qsOf(p1).getAll("unit_id").length === 1 && qsOf(p1).get("unit_id") === `eq.${DEMO_UNIT_ID}`, "PATCH: id dipertahankan, unit dipaksa unit demo");

  up.calls = [];
  r = await sb.from("command_board").update({
    operation_mode: "operasi", operation_name: "Laskar Sakti-26", special_order: "Uji (demo)", id: "00000000-0000-4000-8000-0000000000aa", unit_id: OTHER_UNIT,
    mode_updated_by: KMD, mode_updated_by_name: "Palsu", mode_updated_at: "2000-01-01T00:00:00Z", special_order_updated_by: KMD,
    special_order_updated_by_name: "Palsu", special_order_updated_at: "2000-01-01T00:00:00Z", created_at: "2000-01-01T00:00:00Z", updated_at: "2000-01-01T00:00:00Z",
  }).eq("unit_id", DEMO_UNIT_ID).select("*");
  const p2 = up.calls.find(c => c.m === "PATCH");
  ok(!r.error, "PATCH tanpa id (satu baris per unit) diterima", JSON.stringify(r.error));
  ok(!!p2 && JSON.stringify(Object.keys(p2.body).sort()) === JSON.stringify(["operation_mode", "operation_name", "special_order"]), "PATCH: id, unit_id dan kolom yang diisi trigger dibuang", JSON.stringify(p2?.body));
  ok(!!p2 && qsOf(p2).get("unit_id") === `eq.${DEMO_UNIT_ID}` && !qsOf(p2).has("id"), "PATCH tanpa id dibatasi unit demo");

  up.calls = [];
  r = await sb.from("command_board").update({ special_order: "x", is_seed: true }).eq("id", BOARD_ID);
  ok(r.error?.code === "ALNAV400" && /Kolom "is_seed" tidak dapat diubah di demo\./.test(r.error.message), "PATCH kolom lain → 400 (tidak diteruskan)", JSON.stringify(r.error));
  r = await sb.from("command_board").update({ mode_updated_by: KMD, updated_at: "2000-01-01T00:00:00Z" }).eq("id", BOARD_ID);
  ok(r.error?.code === "ALNAV400" && /Tidak ada kolom yang dapat diubah/.test(r.error.message), "PATCH hanya kolom trigger → 400", JSON.stringify(r.error));
  r = await sb.from("command_board").insert({ unit_id: DEMO_UNIT_ID, operation_mode: "operasi", operation_name: "X" }).select("*");
  ok(r.error?.code === "ALNAV405", "POST papan → 405 (tanpa insert di demo)", JSON.stringify(r.error));
  r = await sb.from("command_board").delete().eq("id", BOARD_ID);
  ok(r.error?.code === "ALNAV405" && /Hapus data tidak tersedia di demo/.test(r.error.message), "DELETE papan → 405", JSON.stringify(r.error));
  r = await sb.from("command_board").upsert({ unit_id: DEMO_UNIT_ID, operation_mode: "operasi", operation_name: "X" });
  ok(r.error?.code === "ALNAV405", "upsert papan → 405", JSON.stringify(r.error));
  ok(up.calls.length === 0, "permintaan yang ditolak tidak diteruskan ke database demo", JSON.stringify(up.calls.map(c => c.m)));

  r = await sb.from("command_board").update({ operation_mode: "operasi", operation_name: "" }).eq("unit_id", DEMO_UNIT_ID).eq("id", BOARD_ID).select("*");
  ok(r.error?.code === "23514" && r.error.message === "Nama operasi wajib diisi bila status OPERASI.", "galat trigger database demo diteruskan apa adanya (pesan Indonesia)", JSON.stringify(r.error));

  up.missing = true;
  r = await sb.from("command_board").select("*").eq("unit_id", DEMO_UNIT_ID).maybeSingle();
  ok(r.error?.code === "PGRST205", "tabel belum ada (v217.sql belum diterapkan) → PGRST205 untuk tampilan \"—\" tanpa tombol Ubah", JSON.stringify(r.error));
  up.missing = false;
}
server.close();

/* =====================================================================================
   C. mesin offline (?demo=local)
   ===================================================================================== */
section("C. mesin offline demo/data.ts");
{
  const sb = await demoClient("?demo=local");
  const row = async () => (await sb.from("command_board").select("*").eq("unit_id", DEMO_UNIT_ID).maybeSingle()).data;
  let b = await row();
  ok(!!b && b.operation_mode === "operasi" && b.operation_name === "Laskar Sakti-26" && b.special_order === ds.DEMO_SPECIAL_ORDER && b.mode_updated_by === KMD,
    "papan contoh terbaca (OPERASI Laskar Sakti-26, Perintah Khusus contoh, oleh Komandan)");
  const before = b;

  /* Status Kesiapan Kapal: bentuk panggilan Dasbor */
  const today0 = ds.wibDateKey(Date.now());
  const rr = await sb.from("readiness_reports").select("personel_status,materiil_status,logistik_status,acknowledged_at").eq("unit_id", DEMO_UNIT_ID).eq("report_date", today0).eq("status", "diketahui").limit(200);
  ok(!rr.error && rr.data.length >= 1 && rr.data.every(allSiap), "mesin offline: laporan hari ini yang Diketahui Komandan semuanya siap (SIAP)", JSON.stringify(rr.error));
  const tile = await sb.from("readiness_reports").select("status,personel_status,materiil_status,logistik_status").eq("unit_id", DEMO_UNIT_ID).eq("report_date", today0).limit(200);
  ok(!tile.error && tile.data.filter(x => x.status !== "draft").every(allSiap), "mesin offline: ubin Kesiapan Kapal hari ini = Siap");

  let r = await sb.from("command_board").update({ operation_mode: "binpang" }).eq("unit_id", DEMO_UNIT_ID).eq("id", b.id).select("*");
  b = r.data?.[0];
  ok(!r.error && b?.operation_mode === "binpang" && b.operation_name === "Laskar Sakti-26", "BINPANG: nama operasi terakhir dibiarkan", JSON.stringify(r.error));
  ok(b?.mode_updated_by === DEMO_USER_ID && b.mode_updated_by_name === "KABUZEN" && b.mode_updated_at !== before.mode_updated_at && b.updated_at === b.mode_updated_at,
    "mode_updated_* = KABUZEN sekarang");
  ok(b?.special_order_updated_by === KMD && b.special_order_updated_at === before.special_order_updated_at, "special_order_updated_* tidak berubah");

  r = await sb.from("command_board").update({ special_order: " \n Perintah uji (demo)\t\n " }).eq("id", before.id).select("*");
  b = r.data?.[0];
  ok(!r.error && b?.special_order === "Perintah uji (demo)" && b.special_order_updated_by === DEMO_USER_ID && b.special_order_updated_by_name === "KABUZEN",
    "Perintah Khusus dipangkas; special_order_updated_* = KABUZEN", JSON.stringify(r.error));
  r = await sb.from("command_board").update({ special_order: "   " }).eq("id", before.id).select("*");
  ok(!r.error && r.data?.[0]?.special_order === null, "Perintah Khusus kosong → null (\"Belum ada perintah khusus.\")");

  r = await sb.from("command_board").update({ operation_mode: " OPERASI ", operation_name: "  Operasi\t  Uji   26 " }).eq("id", before.id).select("*");
  ok(!r.error && r.data?.[0]?.operation_mode === "operasi" && r.data[0].operation_name === "Operasi Uji 26", "OPERASI: huruf disamakan, nama dirapikan", JSON.stringify(r.data?.[0]));

  const stamp = (await row()).updated_at;
  await new Promise(res => setTimeout(res, 5));
  r = await sb.from("command_board").update({ operation_name: "Operasi Uji 26" }).eq("id", before.id).select("*");
  ok(!r.error && r.data?.[0]?.updated_at === stamp, "ubah tanpa perubahan isi: updated_at dan pelaku tetap");

  r = await sb.from("command_board").update({
    operation_name: "Laskar Sakti-26", id: "00000000-0000-4000-8000-0000000000aa", unit_id: OTHER_UNIT, mode_updated_by: KMD, mode_updated_by_name: "Palsu",
    mode_updated_at: "2000-01-01T00:00:00Z", created_at: "2000-01-01T00:00:00Z",
  }).eq("unit_id", DEMO_UNIT_ID).select("*");
  b = r.data?.[0];
  ok(!r.error && b?.id === before.id && b.unit_id === DEMO_UNIT_ID && b.mode_updated_by === DEMO_USER_ID && b.mode_updated_by_name === "KABUZEN"
    && b.created_at === before.created_at && b.operation_name === "Laskar Sakti-26", "PATCH tanpa id: nilai palsu id/unit/pelaku/waktu diabaikan", JSON.stringify(r.error));

  const cases = [
    [{ operation_mode: "operasi", operation_name: "  " }, "23514", "Nama operasi wajib diisi bila status OPERASI."],
    [{ operation_mode: "siaga" }, "23514", "Pilih status OPERASI atau BINPANG."],
    [{ operation_mode: null }, "23514", "Pilih status OPERASI atau BINPANG."],
    [{ operation_name: "n".repeat(121) }, "23514", "Nama operasi maksimal 120 karakter."],
    [{ special_order: "a".repeat(4001) }, "23514", "Perintah Khusus maksimal 4000 karakter."],
    [{ special_order: "x", is_seed: true }, "ALNAV400", 'Kolom "is_seed" tidak dapat diubah di demo.'],
    [{ updated_at: "2000-01-01T00:00:00Z" }, "ALNAV400", "Tidak ada kolom yang dapat diubah."],
  ];
  for (const [patch, code, msg] of cases) {
    r = await sb.from("command_board").update(patch).eq("id", before.id).select("*");
    ok(r.error?.code === code && r.error.message === msg, `ditolak: ${JSON.stringify(patch).slice(0, 50)} → ${code}`, JSON.stringify(r.error));
  }
  r = await sb.from("command_board").update({ operation_name: "n".repeat(120), special_order: "a".repeat(4000) }).eq("id", before.id).select("*");
  ok(!r.error && r.data?.[0]?.operation_name.length === 120 && r.data[0].special_order.length === 4000, "batas tepat 120 / 4000 karakter diterima", JSON.stringify(r.error));
  ok((await row()).operation_name.length === 120, "galat dibatalkan seluruhnya (baris tetap seperti perubahan sah terakhir)");

  r = await sb.from("command_board").insert({ unit_id: DEMO_UNIT_ID, operation_mode: "operasi", operation_name: "X" }).select("*");
  ok(r.error?.code === "ALNAV405", "insert papan → 405", JSON.stringify(r.error));
  r = await sb.from("command_board").delete().eq("id", before.id);
  ok(r.error?.code === "ALNAV405", "hapus papan → 405", JSON.stringify(r.error));
  const all = await sb.from("command_board").select("id");
  ok(!all.error && all.data.length === 1, "tetap tepat satu baris papan");
}

console.log(`\nLulus ${pass}, gagal ${failCount}.`);
process.exit(failCount ? 1 : 0);
