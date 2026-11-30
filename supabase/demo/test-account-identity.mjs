/* Uji lokal Versi 2.1.8 demo: ubah nama akun dan pangkat (RPC admin_update_account_identity). Tanpa jaringan luar, tanpa
   rahasia, tidak menyentuh Supabase mana pun.
   Jalankan dari root repo:  node --experimental-strip-types supabase/demo/test-account-identity.mjs
   Pemilik (30 Nov 2026): "Di web maupun di aplikasi, nama akun dan pangkat dapat di edit oleh admin, kalau di web oleh user
   yang aktif pakai web nya" — di web demo pengguna aktif = KABUZEN (admin di data demo).
   Bagian:
     A. aturan bersama (src/app/demo/dataset.ts) ↔ supabase/demo/v218.sql ↔ migrasi produksi
        20261130160000_v218_account_identity.sql ↔ skrip uji produksi: pesan identik, fungsi demo = fungsi produksi kecuali
        pelaku (private.demo_user_id()), hak eksekusi, normalisasi spasi seperti \s PostgreSQL produksi (en_US.UTF-8,
        diperiksa 30 Nov 2026), batas 2/120/60 dihitung per karakter, bentuk argumen;
     B. rantai online seperti di browser: supabase-js → demoFetch (demo/data.ts) → proxy /api/demo (route.ts)
        → upstream Supabase TIRUAN (server HTTP lokal 127.0.0.1) yang mencatat permintaan;
     C. mesin offline demo/data.ts (?demo=local) — termasuk perbandingan jawaban bentuk argumen dengan proxy.
   Bentuk panggilan sama dengan src/app/AccountIdentity.tsx: sb.rpc("admin_update_account_identity",
   { p_profile_id, p_full_name, p_rank_title }) dengan ketiga argumen selalu dikirim (pangkat kosong = "").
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
const { DEMO_UNIT_ID, DEMO_USER_ID } = ds;
const RPC = "admin_update_account_identity";
const M = ds.DEMO_ACCOUNT_IDENTITY_MSG, AM = ds.DEMO_ACCOUNT_IDENTITY_ARGS_MSG;
const KMD = "6440d3a0-0000-4000-8000-0000000000a2";
const BAGUS = "6440d3a0-0000-4000-8000-0000000000a6";
const FAJAR = "6440d3a0-0000-4000-8000-0000000000a7";
const UNKNOWN = "00000000-0000-4000-8000-00000000dead";
const sql = readFileSync(join(repo, "supabase/demo/v218.sql"), "utf8");
const prodMig = readFileSync(join(repo, "supabase/migrations/20261130160000_v218_account_identity.sql"), "utf8");
const prodTest = readFileSync(join(repo, "supabase/tests/20261130_v218_account_identity_tests.sql"), "utf8");
const ch = c => String.fromCharCode(c);
const NBSP = ch(0xa0), IDEO = ch(0x3000), BOM = ch(0xfeff);

let pass = 0, failCount = 0;
const ok = (cond, label, extra = "") => { if (cond) pass++; else { failCount++; console.log(`  GAGAL: ${label}${extra ? " — " + extra : ""}`); } };
const section = t => console.log(`\n== ${t}`);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const without = (row, ...keys) => { const o = { ...row }; for (const k of keys) delete o[k]; return o; };

/* =====================================================================================
   A. aturan bersama ↔ SQL demo ↔ migrasi produksi
   ===================================================================================== */
section("A. aturan bersama, v218.sql dan migrasi produksi");
ok(ds.DEMO_ACCOUNT_IDENTITY_RPC === RPC && same([...ds.DEMO_ACCOUNT_IDENTITY_ARGS], ["p_profile_id", "p_full_name", "p_rank_title"]),
  "nama RPC dan tiga argumen sesuai kontrak");
ok(M.role === "Hanya Admin aktif yang dapat mengubah nama dan pangkat akun." && M.notFound === "Akun tidak ditemukan di satuan ini."
  && M.name === "Nama akun wajib diisi (2–120 karakter)." && M.rank === "Pangkat maksimal 60 karakter.", "pesan sesuai kontrak");
for (const [k, msg] of Object.entries(M)) {
  ok(sql.includes(`'${msg}'`) && prodMig.includes(`'${msg}'`) && prodTest.includes(`'${msg}'`), `pesan ${k} identik di TS, v218.sql, migrasi dan uji produksi`);
}
const fnBody = t => {
  const i = t.indexOf("create or replace function public.admin_update_account_identity(");
  if (i < 0) return null;
  const a = t.indexOf("$$", i), b = t.indexOf("$$;", a + 2);
  return t.slice(i, b + 3);
};
const demoBody = fnBody(sql), prodBody = fnBody(prodMig);
ok(!!demoBody && !!prodBody && demoBody.split("private.demo_user_id()").length === 2, "v218.sql: fungsi demo ditemukan, pelaku = private.demo_user_id()");
ok(!!demoBody && demoBody.replace("private.demo_user_id()", "(select auth.uid())") === prodBody,
  "fungsi demo identik dengan migrasi produksi kecuali pelaku (aturan, urutan, SQLSTATE, pesan, audit)");
ok(!!prodBody && prodTest.includes(prodBody), "skrip uji produksi memuat isi migrasi apa adanya");
ok(/security definer\s+set search_path = ''/.test(prodBody || "") && /security definer\s+set search_path = ''/.test(demoBody || ""), "SECURITY DEFINER + search_path kosong (produksi dan demo)");
ok(prodMig.includes("revoke all on function public.admin_update_account_identity(uuid, text, text) from public, anon;")
  && prodMig.includes("grant execute on function public.admin_update_account_identity(uuid, text, text) to authenticated;"),
  "produksi: EXECUTE hanya authenticated (bukan anon/PUBLIC)");
ok(sql.includes("revoke all on function public.admin_update_account_identity(uuid, text, text) from public, anon, authenticated;")
  && sql.includes("grant execute on function public.admin_update_account_identity(uuid, text, text) to service_role;"),
  "demo: EXECUTE hanya service_role (proxy)");
ok(/update public\.profiles set\s+full_name = v_name,\s+rank_title = v_rank,\s+updated_at = now\(\)\s+where id = target\.id;/.test(prodBody || ""),
  "fungsi hanya mengubah full_name, rank_title, updated_at");
ok(!/\b(role|is_active|unit_id|department_code|is_department_head|stock_classes|can_access_class_v)\s*=/.test((prodBody || "").slice((prodBody || "").indexOf("update public.profiles"), (prodBody || "").indexOf("insert into public.audit_logs"))),
  "tidak ada kolom hak akses di UPDATE");
ok(/STOP: database ini tampak seperti PRODUKSI/.test(sql) && sql.indexOf("do $guard$") > 0 && sql.indexOf("do $guard$") < sql.indexOf("create or replace function public.admin_update_account_identity("), "v218.sql: penjaga produksi sebelum fungsi dibuat");
ok(!/\b(drop|truncate|delete from)\b/i.test(sql.replace(/^--.*$/gm, "")), "v218.sql: tanpa perintah destruktif (di luar komentar)");
ok(/raise exception using errcode = 'P0001', message = 'batalkan uji mandiri v218'/.test(sql), "v218.sql: uji mandiri selalu dibatalkan");

/* normalisasi seperti \s PostgreSQL produksi (probe 30 Nov 2026: semua di bawah = spasi, U+FEFF bukan) */
const N = ds.demoNormalizeIdentityText;
ok(N("  Budi \t  Santoso\n ") === "Budi Santoso", "spasi beruntun → satu, tepi dibuang (A-01 produksi)");
ok(N(" Serma  Laut\t(E) ") === "Serma Laut (E)", "pangkat dirapikan (A-01 produksi)");
ok(N("Ani" + NBSP + IDEO + " Lestari" + NBSP) === "Ani Lestari", "U+00A0 dan U+3000 dirapikan (A-06 produksi)");
const PG_WS = [9, 10, 11, 12, 13, 32, 0x85, 0xa0, 0x1680, 0x2000, 0x2003, 0x2007, 0x2008, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000];
ok(PG_WS.every(c => N("a" + ch(c) + "b") === "a b"), "setiap spasi yang dikenali \\s produksi ikut dirapikan",
  PG_WS.filter(c => N("a" + ch(c) + "b") !== "a b").map(c => c.toString(16)).join(","));
ok(N("a" + BOM + "b") === "a" + BOM + "b", "U+FEFF bukan spasi (sama dengan produksi; berbeda dari \\s JavaScript)");
ok(N(null) === "" && N(undefined) === "" && N("   ") === "", "null/kosong → teks kosong");

const V = ds.demoAccountIdentityValues;
const vOk = (n, r, name, rank) => { const v = V(n, r); return v.ok && v.full_name === name && v.rank_title === rank; };
const vErr = (n, r, msg) => { const v = V(n, r); return !v.ok && v.code === "22023" && v.message === msg; };
ok(vOk("Ab", "Kopda", "Ab", "Kopda"), "nama tepat 2 karakter diterima (A-13)");
ok(vOk("n".repeat(120), "r".repeat(60), "n".repeat(120), "r".repeat(60)), "nama 120 + pangkat 60 diterima (A-14)");
ok(vOk("É".repeat(120), null, "É".repeat(120), null), "120 x É diterima (dihitung per karakter, A-16)");
ok(vOk("Budi Santoso", "a".repeat(29) + " \t\n  " + "b".repeat(30), "Budi Santoso", "a".repeat(29) + " " + "b".repeat(30)), "pangkat dirapikan menjadi tepat 60 diterima (A-17)");
ok(vOk("A" + " ".repeat(200) + "B", "Pratu", "A B", "Pratu"), "\"A\" + 200 spasi + \"B\" → \"A B\" (A-18)");
ok(vOk("Uji Viewer Baru", "  \t  ", "Uji Viewer Baru", null) && vOk("X Y", "", "X Y", null) && vOk("X Y", null, "X Y", null), "pangkat kosong/spasi/null → null (A-04, A-06)");
ok(vErr("", "Kopda", M.name) && vErr(" \t\n " + NBSP, "Kopda", M.name) && vErr(null, "Kopda", M.name) && vErr(" A ", "Kopda", M.name),
  "nama kosong / hanya spasi / null / 1 karakter → 22023 (V-01..V-04)");
ok(vErr("n".repeat(121), "Kopda", M.name) && vErr("É".repeat(121), "Kopda", M.name), "nama 121 karakter → 22023 (V-05, V-06)");
ok(vErr("Budi Santoso", "r".repeat(61), M.rank) && vErr("Budi Santoso", "a".repeat(30) + "    " + "b".repeat(30), M.rank), "pangkat 61 (juga setelah dirapikan) → 22023 (V-07, V-08)");
ok(vErr("", "r".repeat(61), M.name), "nama diperiksa sebelum pangkat (V-09)");

const AE = ds.demoAccountIdentityArgsError;
const good = { p_profile_id: BAGUS, p_full_name: "X Y", p_rank_title: "" };
ok(AE(good) === null && AE({ ...good, p_profile_id: null }) === null && AE({ ...good, p_full_name: null, p_rank_title: null }) === null
  && AE({ ...good, p_profile_id: BAGUS.toUpperCase() }) === null, "bentuk argumen sah (id null / teks null / uuid huruf besar → diputuskan fungsi)");
ok(same(AE({ p_profile_id: BAGUS, p_full_name: "X Y" }), { code: "PGRST202", message: AM.keys }), "argumen kurang → PGRST202");
ok(same(AE({ ...good, extra: 1 }), { code: "PGRST202", message: AM.keys }), "argumen lebih → PGRST202");
ok(same(AE(null), { code: "PGRST202", message: AM.keys }) && same(AE([good]), { code: "PGRST202", message: AM.keys }), "bukan objek → PGRST202");
ok(same(AE({ ...good, p_profile_id: "abc" }), { code: "22023", message: AM.shape }) && same(AE({ ...good, p_profile_id: 5 }), { code: "22023", message: AM.shape }),
  "id bukan uuid → 22023");
ok([123, true, { a: 1 }, ["a"]].every(v => same(AE({ ...good, p_full_name: v }), { code: "22023", message: AM.shape }) && same(AE({ ...good, p_rank_title: v }), { code: "22023", message: AM.shape })),
  "nama/pangkat bukan teks → 22023");

/* =====================================================================================
   B. rantai online: supabase-js → demoFetch → proxy → upstream tiruan
   ===================================================================================== */
section("B. proxy /api/demo (online)");
const KEY = "uji-service-key";
const up = { calls: [], missing: false };
const send = (res, status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(body === undefined ? "" : JSON.stringify(body)); };
const server = createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString("utf8");
  const u = new URL(req.url, "http://upstream"), p = u.pathname, m = req.method;
  if (req.headers.apikey !== KEY) return send(res, 401, { message: "kunci salah" });
  if (m === "GET" && p === "/rest/v1/demo_meta") return send(res, 200, [{ is_demo: true }]);
  up.calls.push({ m, p, qs: u.searchParams.toString(), body: text ? JSON.parse(text) : null, headers: req.headers });
  if (p === `/rest/v1/rpc/${RPC}` && m === "POST") {
    const b = text ? JSON.parse(text) : {};
    if (up.missing) return send(res, 404, { code: "PGRST202", details: null, hint: null, message: `Could not find the function public.${RPC}(p_full_name, p_profile_id, p_rank_title) in the schema cache` });
    if (b.p_profile_id === UNKNOWN) return send(res, 404, { code: "P0002", details: null, hint: null, message: M.notFound });
    if (b.p_full_name === "") return send(res, 400, { code: "22023", details: null, hint: null, message: M.name });
    res.writeHead(204); return res.end();
  }
  send(res, 404, { message: `rute tiruan tidak ada: ${m} ${p}` });
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
process.env.DEMO_SUPABASE_URL = `http://127.0.0.1:${server.address().port}`;
process.env.DEMO_SUPABASE_SERVICE_ROLE_KEY = KEY;
process.env.DEMO_RATE_SALT = "uji";

const route = await import(mod("src/app/api/demo/[...path]/route.ts"));
async function callRoute(url, init = {}, site = "same-origin") {
  const u = new URL(url, "http://app.test");
  const headers = new Headers(init.headers);
  headers.set("sec-fetch-site", site);
  headers.set("x-forwarded-for", "10.0.0.18");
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
/* Bentuk argumen yang ditolak sebelum database (dibandingkan dengan mesin offline di bagian C). */
const BAD_ARGS = [
  ["argumen kurang (tanpa p_rank_title)", { p_profile_id: BAGUS, p_full_name: "X Y" }],
  ["argumen lebih", { p_profile_id: BAGUS, p_full_name: "X Y", p_rank_title: "", p_role: "admin" }],
  ["id bukan uuid", { p_profile_id: "bukan-uuid", p_full_name: "X Y", p_rank_title: "" }],
  ["nama berupa angka", { p_profile_id: BAGUS, p_full_name: 12345, p_rank_title: "" }],
  ["pangkat berupa larik", { p_profile_id: BAGUS, p_full_name: "X Y", p_rank_title: ["Mayor"] }],
  ["nama berupa objek", { p_profile_id: BAGUS, p_full_name: { a: 1 }, p_rank_title: null }],
];
const proxyBad = {};
const shapeOf = r => ({ status: r.status, code: r.error?.code ?? null, message: r.error?.message ?? null });

{
  const sb = await demoClient("");
  up.calls = [];
  let r = await sb.rpc(RPC, { p_profile_id: BAGUS, p_full_name: "  Bagus   Baru ", p_rank_title: "" });
  const c1 = up.calls.filter(c => c.p === `/rest/v1/rpc/${RPC}`);
  ok(!r.error && r.status === 204, "RPC (bentuk panggilan AccountIdentity.tsx) diteruskan dan berhasil (204)", JSON.stringify(r.error));
  ok(c1.length === 1 && c1[0].m === "POST" && same(c1[0].body, { p_profile_id: BAGUS, p_full_name: "  Bagus   Baru ", p_rank_title: "" }),
    "proxy meneruskan tepat tiga argumen apa adanya (normalisasi = tugas fungsi database)", JSON.stringify(c1[0]?.body));
  ok(c1.length === 1 && c1[0].headers.apikey === KEY && !String(c1[0].headers.authorization || "").includes("demo-public-key"),
    "kunci service hanya dari server; kunci klien tidak diteruskan");
  ok(up.calls.every(c => c.p === `/rest/v1/rpc/${RPC}`), "tidak ada panggilan lain (tanpa demo_ensure_*) untuk RPC ini");

  r = await sb.rpc(RPC, { p_profile_id: DEMO_USER_ID, p_full_name: "KABUZEN", p_rank_title: "Mayor Laut (P)" });
  ok(!r.error && up.calls.at(-1)?.body?.p_profile_id === DEMO_USER_ID, "akun sendiri (KABUZEN) diteruskan seperti akun lain", JSON.stringify(r.error));

  up.calls = [];
  for (const [label, args] of BAD_ARGS) {
    r = await sb.rpc(RPC, args);
    proxyBad[label] = shapeOf(r);
    const wantCode = label.startsWith("argumen") ? "PGRST202" : "22023";
    const wantMsg = label.startsWith("argumen") ? AM.keys : AM.shape;
    ok(r.status === 400 && r.error?.code === wantCode && r.error.message === wantMsg, `ditolak proxy: ${label} → 400 ${wantCode}`, JSON.stringify(shapeOf(r)));
  }
  ok(up.calls.length === 0, "argumen yang ditolak tidak diteruskan ke database demo", JSON.stringify(up.calls.map(c => c.p)));

  r = await sb.rpc(RPC, { p_profile_id: BAGUS, p_full_name: "X Y", p_rank_title: "" }, { get: true });
  ok(r.error?.code === "ALNAV405" && r.status === 405 && up.calls.length === 0, "GET RPC → 405 (hanya POST), tidak diteruskan", JSON.stringify(shapeOf(r)));

  r = await sb.rpc(RPC, { p_profile_id: BAGUS, p_full_name: "", p_rank_title: "" });
  ok(r.status === 400 && r.error?.code === "22023" && r.error.message === M.name, "galat validasi fungsi database diteruskan apa adanya (pesan Indonesia)", JSON.stringify(shapeOf(r)));
  r = await sb.rpc(RPC, { p_profile_id: UNKNOWN, p_full_name: "X Y", p_rank_title: "" });
  ok(r.status === 404 && r.error?.code === "P0002" && r.error.message === M.notFound,
    "P0002 diteruskan (HTTP 404 seperti PostgREST — UI harus membedakan dari fungsi yang belum ada lewat kode)", JSON.stringify(shapeOf(r)));

  up.missing = true;
  r = await sb.rpc(RPC, { p_profile_id: BAGUS, p_full_name: "X Y", p_rank_title: "" });
  ok(r.error?.code === "PGRST202" && r.status === 404, "fungsi belum ada di database demo (v218.sql belum diterapkan) → PGRST202 untuk \"belum aktif\"", JSON.stringify(shapeOf(r)));
  up.missing = false;

  /* penulisan hanya dari halaman yang sama dan saat penulisan demo aktif */
  up.calls = [];
  const body = JSON.stringify({ p_profile_id: BAGUS, p_full_name: "X Y", p_rank_title: "" });
  let raw = await callRoute(`/api/demo/rest/v1/rpc/${RPC}`, { method: "POST", headers: { "content-type": "application/json" }, body }, "cross-site");
  ok(raw.status === 403 && up.calls.length === 0, "permintaan lintas situs → 403, tidak diteruskan", String(raw.status));
  process.env.DEMO_WRITES_ENABLED = "false";
  raw = await callRoute(`/api/demo/rest/v1/rpc/${RPC}`, { method: "POST", headers: { "content-type": "application/json" }, body });
  const rawJson = await raw.json().catch(() => null);
  ok(raw.status === 403 && /mode baca saja/.test(rawJson?.message || "") && up.calls.length === 0, "mode baca saja → 403, tidak diteruskan", JSON.stringify(rawJson));
  delete process.env.DEMO_WRITES_ENABLED;
  raw = await callRoute(`/api/demo/rest/v1/rpc/${RPC}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify([{ p_profile_id: BAGUS }]) });
  ok(raw.status === 400 && up.calls.length === 0, "body larik → 400, tidak diteruskan", String(raw.status));
}
server.close();

/* =====================================================================================
   C. mesin offline (?demo=local)
   ===================================================================================== */
section("C. mesin offline demo/data.ts");
{
  const sb = await demoClient("?demo=local");
  const prof = async id => (await sb.from("profiles").select("*").eq("id", id).maybeSingle()).data;
  const allProfiles = async () => (await sb.from("profiles").select("*").order("id")).data || [];
  const personnel = async () => (await sb.from("personnel").select("*").order("id")).data || [];
  const startProfiles = await allProfiles(), startPersonnel = await personnel();
  ok(startProfiles.length >= 7 && startPersonnel.length > 0, "data demo terbaca (akun dan personel)");
  const me = await prof(DEMO_USER_ID);
  ok(me?.role === "admin" && me.is_active === true && me.unit_id === DEMO_UNIT_ID, "pengguna web aktif (KABUZEN) adalah Admin aktif unit demo");

  const b0 = await prof(BAGUS);
  let r = await sb.rpc(RPC, { p_profile_id: BAGUS, p_full_name: "  Bagus \t  Baru\n ", p_rank_title: " Serma  Laut\t(E) " });
  let b1 = await prof(BAGUS);
  ok(!r.error && r.status === 204, "KABUZEN mengubah akun lain di unit (204)", JSON.stringify(r.error));
  ok(b1?.full_name === "Bagus Baru" && b1.rank_title === "Serma Laut (E)", "nama dan pangkat dirapikan seperti fungsi database", JSON.stringify([b1?.full_name, b1?.rank_title]));
  ok(same(without(b1, "full_name", "rank_title", "updated_at"), without(b0, "full_name", "rank_title", "updated_at")),
    "role, is_active, unit_id, department_code, is_department_head, stock_classes, can_access_class_v tidak berubah");
  ok(b1.updated_at !== b0.updated_at && Math.abs(Date.parse(b1.updated_at) - Date.now()) < 60_000, "updated_at = sekarang");

  r = await sb.rpc(RPC, { p_profile_id: BAGUS, p_full_name: "Ani" + NBSP + IDEO + " Lestari" + NBSP, p_rank_title: "" });
  b1 = await prof(BAGUS);
  ok(!r.error && b1.full_name === "Ani Lestari" && b1.rank_title === null, "spasi Unicode dirapikan; pangkat kosong → null", JSON.stringify([b1?.full_name, b1?.rank_title]));
  r = await sb.rpc(RPC, { p_profile_id: BAGUS.toUpperCase(), p_full_name: "Bagus Santoso", p_rank_title: null });
  b1 = await prof(BAGUS);
  ok(!r.error && b1.full_name === "Bagus Santoso" && b1.rank_title === null, "uuid huruf besar menemukan akun yang sama (seperti tipe uuid)", JSON.stringify(r.error));

  r = await sb.rpc(RPC, { p_profile_id: DEMO_USER_ID, p_full_name: "  KABUZEN   Demo ", p_rank_title: "Mayor  Laut (P)" });
  const me1 = await prof(DEMO_USER_ID);
  ok(!r.error && me1.full_name === "KABUZEN Demo" && me1.rank_title === "Mayor Laut (P)", "pengguna web aktif mengubah nama/pangkatnya SENDIRI", JSON.stringify(r.error));
  ok(me1.role === "admin" && me1.is_active === true && same(without(me1, "full_name", "rank_title", "updated_at"), without(me, "full_name", "rank_title", "updated_at")),
    "akun sendiri tetap Admin aktif; kolom hak akses tidak berubah");

  /* akun nonaktif (dinonaktifkan lewat admin-manage-user) tetap dapat diubah identitasnya dan tetap nonaktif */
  const dis = await sb.functions.invoke("admin-manage-user", { body: { action: "delete", profile_id: FAJAR } });
  ok(dis.data?.success === true && dis.data.result === "disabled", "akun contoh dinonaktifkan (bukan dihapus)", JSON.stringify(dis.data || dis.error));
  r = await sb.rpc(RPC, { p_profile_id: FAJAR, p_full_name: "Fajar Nugroho Baru", p_rank_title: "Koptu Ekl" });
  const f1 = await prof(FAJAR);
  ok(!r.error && f1.full_name === "Fajar Nugroho Baru" && f1.rank_title === "Koptu Ekl" && f1.is_active === false, "akun nonaktif diubah identitasnya dan tetap nonaktif", JSON.stringify(r.error));

  /* validasi: kode/pesan sama dengan fungsi database; tidak ada yang berubah */
  const snap = await prof(BAGUS);
  const cases = [
    [{ p_full_name: "", p_rank_title: "Kopda" }, "22023", M.name],
    [{ p_full_name: " \t\n " + NBSP, p_rank_title: "Kopda" }, "22023", M.name],
    [{ p_full_name: null, p_rank_title: "Kopda" }, "22023", M.name],
    [{ p_full_name: " A ", p_rank_title: "Kopda" }, "22023", M.name],
    [{ p_full_name: "n".repeat(121), p_rank_title: "Kopda" }, "22023", M.name],
    [{ p_full_name: "É".repeat(121), p_rank_title: "Kopda" }, "22023", M.name],
    [{ p_full_name: "Budi Santoso", p_rank_title: "r".repeat(61) }, "22023", M.rank],
    [{ p_full_name: "Budi Santoso", p_rank_title: "a".repeat(30) + "    " + "b".repeat(30) }, "22023", M.rank],
    [{ p_full_name: "", p_rank_title: "r".repeat(61) }, "22023", M.name],
  ];
  for (const [args, code, msg] of cases) {
    r = await sb.rpc(RPC, { p_profile_id: BAGUS, ...args });
    ok(r.status === 400 && r.error?.code === code && r.error.message === msg, `ditolak: ${JSON.stringify(args).slice(0, 60)} → ${code}`, JSON.stringify(shapeOf(r)));
  }
  ok(same(await prof(BAGUS), snap), "masukan yang ditolak tidak mengubah apa pun (transaksi dibatalkan)");
  r = await sb.rpc(RPC, { p_profile_id: BAGUS, p_full_name: "É".repeat(120), p_rank_title: "r".repeat(60) });
  ok(!r.error && (await prof(BAGUS)).full_name === "É".repeat(120), "batas tepat 120 (per karakter) / 60 diterima", JSON.stringify(r.error));

  for (const [label, id] of [["akun tidak ada", UNKNOWN], ["id null", null]]) {
    r = await sb.rpc(RPC, { p_profile_id: id, p_full_name: "X Y", p_rank_title: "" });
    ok(r.status === 404 && r.error?.code === "P0002" && r.error.message === M.notFound, `${label} → P0002 (404)`, JSON.stringify(shapeOf(r)));
  }

  /* bentuk argumen: jawaban identik dengan proxy */
  for (const [label, args] of BAD_ARGS) {
    r = await sb.rpc(RPC, args);
    ok(same(shapeOf(r), proxyBad[label]), `bentuk argumen sama dengan proxy: ${label}`, JSON.stringify([shapeOf(r), proxyBad[label]]));
  }
  r = await sb.rpc(RPC, { p_profile_id: BAGUS, p_full_name: "X Y", p_rank_title: "" }, { get: true });
  ok(r.error?.code === "ALNAV405" && r.status === 405, "GET RPC → 405 (sama dengan proxy)", JSON.stringify(shapeOf(r)));

  /* tidak ada efek samping di luar full_name/rank_title/updated_at */
  const endProfiles = await allProfiles();
  const strip = rows => rows.map(p => without(p, "full_name", "rank_title", "updated_at", "is_active"));
  ok(endProfiles.length === startProfiles.length && same(strip(endProfiles), strip(startProfiles)),
    "tidak ada akun bertambah/berkurang; kolom hak akses semua akun tetap (is_active hanya berubah lewat admin-manage-user)");
  ok(endProfiles.filter(p => p.id !== FAJAR).every(p => p.is_active === startProfiles.find(s => s.id === p.id)?.is_active), "status aktif akun lain tidak berubah");
  ok(same(await personnel(), startPersonnel), "data personel (termasuk Komandan) tidak tersentuh — nama/pangkat akun terpisah dari data personel");
  const kmd = endProfiles.find(p => p.id === KMD), kmd0 = startProfiles.find(p => p.id === KMD);
  ok(same(kmd, kmd0), "akun Komandan (data asli) tidak diubah oleh uji ini");
}

console.log(`\nLulus ${pass}, gagal ${failCount}.`);
process.exit(failCount ? 1 : 0);
