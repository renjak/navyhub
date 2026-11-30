/* Uji lokal Personel demo (Versi 2.1.4, diperbarui Versi 2.1.6). Tanpa jaringan luar, tanpa rahasia, tidak menyentuh
   Supabase mana pun.
   Jalankan dari root repo:  node --experimental-strip-types supabase/demo/test-personnel.mjs
   Versi 2.1.6 (keputusan pemilik): baris personel Komandan KRI TIDAK dikunci lagi — dapat diubah seperti baris lain di
   UI, proxy, mesin offline dan database demo (supabase/demo/v216.sql); NRP fiktif berupa angka biasa tanpa "DEMO-";
   tabel Rencana Bekal Ulang/Rakit Penolong tidak lagi ada di daftar izin proxy maupun mesin offline.
   Bagian:
     A. dataset bersama (src/app/demo/dataset.ts): aturan kunci Komandan sudah tidak ada, Komandan = data asli tanpa NRP,
        NRP fiktif lain angka biasa, tabel 2.1.5 tanpa resupply_plans/resupply_plan_items/liferafts; UI PersonnelEditor.tsx
        tidak lagi memuat teks/aturan kunci;
     B. rantai online seperti di browser: supabase-js → demoFetch (demo/data.ts) → proxy /api/demo (route.ts)
        → upstream Supabase TIRUAN (server HTTP lokal 127.0.0.1) yang mencatat permintaan personel;
     C. mesin offline demo/data.ts (?demo=local).
   Panggilan sama dengan PersonnelEditor.tsx: update(...).eq("id").eq("unit_id").select("id") dan insert(...).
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
const { DEMO_UNIT_ID, DEMO_KOMANDAN_PERSONNEL_ID: K, KOMANDAN_NAME, KOMANDAN_RANK } = ds;
const OTHER = "6440d3a0-0001-4000-8000-000000000002";
const GONE = ["resupply_plans", "resupply_plan_items", "liferafts"];

let pass = 0, failCount = 0;
const ok = (cond, label, extra = "") => { if (cond) pass++; else { failCount++; console.log(`  GAGAL: ${label}${extra ? " — " + extra : ""}`); } };
const section = t => console.log(`\n== ${t}`);

/** Semua kolom yang dapat diubah di dialog Personel (PersonnelEditor.tsx KEYS) + updated_at. */
const FULL = {
  full_name: "Uji Personel (demo)", rank_title: "Serda Nav", nrp: "99001", position: "Uji jabatan", department_code: "OPS",
  roster_period: "2026-10-01", tmt_entry: "010115", tmt_last_promotion: "010122", birth_place: "Uji", birth_date: "2000-01-02",
  education_general: "SMA (uji)", education_military: "Dikmaba (uji)", education_professional: "Dikspes (uji)", remarks: "Catatan uji",
};

/* =====================================================================================
   A. dataset bersama + UI
   ===================================================================================== */
section("A. dataset bersama (Versi 2.1.6)");
ok(K === "6440d3a0-0001-4000-8000-000000000001", "id personel Komandan = uid(T.personnel, 1)");
ok(!("DEMO_KOMANDAN_LOCK_MSG" in ds) && !("demoPersonnelFilterHitsKomandan" in ds), "aturan/pesan kunci Komandan sudah dihapus dari dataset");
const data0 = ds.buildDemoDataset(Date.now());
const kRow = data0.personnel.find(p => p.id === K);
ok(!!kRow && kRow.full_name === KOMANDAN_NAME && kRow.rank_title === KOMANDAN_RANK && kRow.position === "Komandan" && kRow.nrp === null,
  "baris Komandan: nama/pangkat/jabatan asli, NRP kosong");
const others = data0.personnel.filter(p => p.id !== K);
ok(others.length === 38 && others.every(p => typeof p.nrp === "string" && /^\d+$/.test(p.nrp)), "NRP fiktif awak lain berupa angka biasa (tanpa \"DEMO-\")",
  others.filter(p => !/^\d+$/.test(String(p.nrp))).map(p => p.nrp).join(","));
ok(others.find(p => p.id === OTHER)?.nrp === "10413", "contoh: NRP indeks 1 = 10413");
ok(data0.phst_daily_orders.every(o => o.duty_officer_nrp == null || /^\d+$/.test(o.duty_officer_nrp)), "NRP Perwira Jaga di order PHST tanpa \"DEMO-\"");
ok(data0.daily_watch_assignments.every(a => [a.old_watch_nrp, a.new_watch_nrp].every(v => v == null || /^\d+$/.test(v))), "NRP serah terima jaga tanpa \"DEMO-\"");
ok(ds.demoTemplates().roster.every(r => /^\d+$/.test(r.duty_officer_nrp)), "templat jadwal Perwira Jaga (demo_ensure_today) tanpa \"DEMO-\"");
const allJson = JSON.stringify(data0);
ok(!/"[a-z_]*nrp":"DEMO-/.test(allJson) && !/DEMO-1\d{4}/.test(allJson), "tidak ada NRP \"DEMO-…\" di seluruh dataset (termasuk report_data)");
ok(!/DEMO-LOT-/.test(allJson) && /"LOT-\d+"/.test(allJson) && /"DEMO-644"/.test(allJson), "2.1.9: nomor lot tanpa awalan DEMO (LOT-…); kode unit DEMO-644 (penjaga) tidak diubah");
const d215 = ds.buildDemoV215Dataset(Date.now(), data0);
ok(GONE.every(t => !ds.DEMO_V215_TABLES.includes(t) && !(t in ds.DEMO_V215_SPECS) && !(t in d215)), "tabel Rencana Bekal Ulang/Rakit Penolong tidak ada di daftar 2.1.5 maupun dataset");
ok(["readiness_reports", "night_orders", "night_order_acks", "crew_notices", "tide_entries", "vessel_sensor_readings"].every(t => ds.DEMO_V215_TABLES.includes(t) && Array.isArray(d215[t])),
  "tabel 2.1.5 lain tetap ada");
const editorSrc = readFileSync(join(repo, "src/app/PersonnelEditor.tsx"), "utf8");
ok(!/terkunci di demo|isDemoLockedPersonnel|DEMO_KOMANDAN|dg-ppl-lock/.test(editorSrc), "PersonnelEditor.tsx tanpa teks/aturan kunci Komandan");

/* =====================================================================================
   B. rantai online: supabase-js → demoFetch → proxy → upstream tiruan
   ===================================================================================== */
section("B. proxy /api/demo (online)");
const KEY = "uji-service-key";
const up = { calls: [] };
const json = (res, status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(body === undefined ? "" : JSON.stringify(body)); };
const server = createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks).toString("utf8");
  const u = new URL(req.url, "http://upstream"), p = u.pathname, m = req.method;
  if (req.headers.apikey !== KEY) return json(res, 401, { message: "kunci salah" });
  if (m === "GET" && p === "/rest/v1/demo_meta") return json(res, 200, [{ is_demo: true }]);
  if (p === "/rest/v1/personnel") {
    up.calls.push({ m, qs: u.searchParams.toString(), body: body ? JSON.parse(body) : null });
    if (m === "PATCH") return json(res, 200, [{ id: u.searchParams.get("id")?.replace(/^eq\./, "") }]);
    if (m === "POST") return json(res, 201);
    if (m === "GET") return json(res, 200, []);
  }
  json(res, 404, { message: `rute tiruan tidak ada: ${m} ${p}` });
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
  headers.set("x-forwarded-for", "10.0.0.9");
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

{
  const sb = await demoClient("");
  /* Komandan: diteruskan seperti baris lain (tidak dikunci lagi) */
  up.calls = [];
  let r = await sb.from("personnel").update({ ...FULL, nrp: "99000", id: OTHER, unit_id: "00000000-0000-4000-8000-000000000000", updated_at: new Date().toISOString() })
    .eq("id", K).eq("unit_id", DEMO_UNIT_ID).select("id");
  const kPatch = up.calls.find(c => c.m === "PATCH");
  ok(!r.error && Array.isArray(r.data) && r.data.length === 1 && r.data[0].id === K, "PATCH Komandan berhasil (tidak 42501)", JSON.stringify(r.error));
  ok(!!kPatch && new URLSearchParams(kPatch.qs).get("id") === `eq.${K}`, "PATCH Komandan diteruskan ke database demo dengan id=eq.<Komandan>");
  ok(!!kPatch && kPatch.body.nrp === "99000" && Object.keys(FULL).filter(k => k !== "nrp").every(k => kPatch.body[k] === FULL[k]),
    "PATCH Komandan meneruskan semua kolom yang diubah");
  ok(!!kPatch && !("id" in kPatch.body) && !("unit_id" in kPatch.body), "PATCH Komandan: id dan unit_id tetap dibuang");
  ok(!!kPatch && new URLSearchParams(kPatch.qs).getAll("unit_id").includes(`eq.${DEMO_UNIT_ID}`), "PATCH Komandan dibatasi unit demo");

  /* aturan umum yang tetap berlaku untuk semua baris */
  up.calls = [];
  r = await sb.from("personnel").update({ remarks: "x" }).eq("unit_id", DEMO_UNIT_ID);
  ok(!!r.error, "PATCH tanpa filter id → ditolak proxy", JSON.stringify(r.error));
  r = await sb.from("personnel").update({ remarks: "x" }).in("id", [OTHER]);
  ok(!!r.error, "PATCH id=in.(…) → ditolak proxy", JSON.stringify(r.error));
  r = await sb.from("personnel").delete().eq("id", K);
  ok(r.error?.code === "ALNAV405", "DELETE Komandan → tidak tersedia di demo (405), sama dengan personel lain", JSON.stringify(r.error));
  r = await sb.from("personnel").delete().eq("id", OTHER);
  ok(r.error?.code === "ALNAV405", "DELETE personel lain → tidak tersedia di demo (405)", JSON.stringify(r.error));
  ok(up.calls.length === 0, "permintaan yang ditolak tidak diteruskan ke database demo");

  /* tabel yang dihapus di 2.1.6: tidak ada di daftar izin, tidak diteruskan */
  for (const t of GONE) {
    up.calls = [];
    r = await sb.from(t).select("*");
    ok(r.error?.code === "PGRST205" && up.calls.length === 0, `GET ${t} → 404 PGRST205 tanpa diteruskan`, JSON.stringify(r.error));
    r = await sb.from(t).insert({ unit_id: DEMO_UNIT_ID });
    ok(r.error?.code === "PGRST205", `POST ${t} → 404 PGRST205`, JSON.stringify(r.error));
  }

  /* personel lain: semua kolom diteruskan, id/unit_id tidak dapat diubah */
  up.calls = [];
  r = await sb.from("personnel").update({ ...FULL, id: K, unit_id: "00000000-0000-4000-8000-000000000000", updated_at: new Date().toISOString() })
    .eq("id", OTHER).eq("unit_id", DEMO_UNIT_ID).select("id");
  const patch = up.calls.find(c => c.m === "PATCH");
  ok(!r.error && Array.isArray(r.data) && r.data.length === 1, "PATCH personel lain berhasil", JSON.stringify(r.error));
  ok(!!patch && Object.keys(FULL).every(k => patch.body[k] === FULL[k]), "PATCH meneruskan semua kolom yang diubah (NRP, Periode, TMT, data pribadi, pendidikan, keterangan)");
  ok(!!patch && !("id" in patch.body) && !("unit_id" in patch.body) && "updated_at" in patch.body, "PATCH: id dan unit_id dibuang, updated_at diteruskan");
  ok(!!patch && new URLSearchParams(patch.qs).getAll("unit_id").includes(`eq.${DEMO_UNIT_ID}`), "PATCH dibatasi unit demo");

  up.calls = [];
  r = await sb.from("personnel").insert({ ...FULL, unit_id: "00000000-0000-4000-8000-000000000000", id: K, source_label: "Input manual ALNAV DMS", sequence_no: 40 });
  const post = up.calls.find(c => c.m === "POST");
  ok(!r.error, "POST personel baru berhasil", JSON.stringify(r.error));
  ok(!!post && Object.keys(FULL).every(k => post.body[k] === FULL[k]) && post.body.source_label === "Input manual ALNAV DMS" && post.body.sequence_no === 40,
    "POST meneruskan semua kolom");
  ok(!!post && post.body.unit_id === DEMO_UNIT_ID && !("id" in post.body), "POST: unit_id dipaksa unit demo, id dibuang (tidak dapat menimpa baris lain)");
}
server.close();

/* =====================================================================================
   C. mesin offline (?demo=local)
   ===================================================================================== */
section("C. mesin offline demo/data.ts");
{
  const sb = await demoClient("?demo=local");
  const sel = "id,full_name,rank_title,nrp,position,department_code,roster_period,tmt_entry,tmt_last_promotion,birth_place,birth_date,education_general,education_military,education_professional,remarks,sequence_no";
  const before = (await sb.from("personnel").select(sel).eq("id", K).maybeSingle()).data;
  ok(!!before && before.full_name === KOMANDAN_NAME && before.nrp === null, "Komandan terbaca (nama asli, NRP kosong)");
  const list = (await sb.from("personnel").select("id,nrp")).data || [];
  ok(list.length === 39 && list.filter(x => x.id !== K).every(x => /^\d+$/.test(String(x.nrp))), "NRP fiktif di mesin offline berupa angka biasa");
  let r = await sb.from("personnel").update({ nrp: "99000", roster_period: "2026-01-01", remarks: "Uji ubah Komandan" }).eq("id", K).eq("unit_id", DEMO_UNIT_ID).select("id");
  ok(!r.error && r.data?.length === 1, "update Komandan berhasil (tidak 42501)", JSON.stringify(r.error));
  const kAfter = (await sb.from("personnel").select(sel).eq("id", K).maybeSingle()).data;
  ok(!!kAfter && kAfter.nrp === "99000" && kAfter.roster_period === "2026-01-01" && kAfter.remarks === "Uji ubah Komandan" && kAfter.full_name === KOMANDAN_NAME,
    "perubahan Komandan tersimpan dan terbaca kembali");
  r = await sb.from("personnel").update({ remarks: "x" }).eq("unit_id", DEMO_UNIT_ID);
  ok(r.error?.code === "ALNAV400", "update tanpa filter id → ditolak (ALNAV400)", JSON.stringify(r.error));
  r = await sb.from("personnel").delete().eq("id", K);
  ok(r.error?.code === "ALNAV405", "hapus Komandan → tidak tersedia (riwayat personel dijaga), sama dengan personel lain", JSON.stringify(r.error));
  r = await sb.from("personnel").delete().eq("id", OTHER);
  ok(r.error?.code === "ALNAV405", "hapus personel lain → tidak tersedia (riwayat personel dijaga)", JSON.stringify(r.error));
  for (const t of GONE) {
    r = await sb.from(t).select("*");
    ok(r.error?.code === "PGRST205", `mesin offline: ${t} tidak tersedia (PGRST205)`, JSON.stringify(r.error));
  }

  r = await sb.from("personnel").update({ ...FULL, updated_at: new Date().toISOString() }).eq("id", OTHER).eq("unit_id", DEMO_UNIT_ID).select("id");
  ok(!r.error && r.data?.length === 1, "update personel lain (semua kolom) berhasil", JSON.stringify(r.error));
  const saved = (await sb.from("personnel").select(sel).eq("id", OTHER).maybeSingle()).data;
  ok(!!saved && Object.keys(FULL).every(k => saved[k] === FULL[k]), "semua kolom tersimpan dan terbaca kembali");

  r = await sb.from("personnel").insert({ ...FULL, nrp: "99002", unit_id: DEMO_UNIT_ID, source_label: "Input manual ALNAV DMS", sequence_no: 40 });
  ok(!r.error, "insert personel baru berhasil", JSON.stringify(r.error));
  const added = (await sb.from("personnel").select(sel + ",source_label").eq("nrp", "99002").maybeSingle()).data;
  ok(!!added && Object.keys(FULL).filter(k => k !== "nrp").every(k => added[k] === FULL[k]) && added.source_label === "Input manual ALNAV DMS" && added.sequence_no === 40,
    "personel baru terbaca dengan semua kolom");
  r = await sb.from("personnel").insert({ unit_id: DEMO_UNIT_ID, roster_period: "2026-11-01" });
  ok(r.error?.code === "23502", "insert tanpa nama → 23502", JSON.stringify(r.error));
  const dir = await sb.rpc("personnel_directory");
  const PRIVATE = ["birth_place", "birth_date", "tmt_entry", "tmt_last_promotion", "education_general", "education_military", "education_professional", "remarks"];
  ok(!dir.error && dir.data.length > 0 && dir.data.every(x => PRIVATE.every(k => !(k in x))), "direktori tanpa kolom pribadi", JSON.stringify(dir.error));
}

console.log(`\nLulus ${pass}, gagal ${failCount}.`);
process.exit(failCount ? 1 : 0);
