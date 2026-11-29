/* Generator seed database demo ALNAV DMS.
   Jalankan dari root repo:  node --experimental-strip-types supabase/demo/gen-seed.ts
   (Node 22+). Membaca src/app/demo/dataset.ts (satu sumber data demo) dan menulis
   supabase/demo/seed.sql yang berisi:
     1. templat private.demo_* untuk demo_ensure_today(),
     2. fungsi private.demo_seed() (INSERT berurutan sesuai foreign key; tanggal/waktu ditulis
        relatif terhadap hari ini WIB sehingga demo_reset() kapan pun menghasilkan data "segar"),
     3. pengisian pertama bila database masih kosong (reset penuh: select public.demo_reset();).
   Pemeriksaan sebelum menulis: setiap kolom ada di schema.sql, id bagian 3D sesuai
   src/app/vessel3d/data.ts, dan saldo stok konsisten dengan trigger saldo. Tidak ada koneksi
   jaringan dan tidak ada rahasia yang dibaca. */
import { registerHooks } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/* dataset.ts mengimpor "../stockGroups" tanpa ekstensi (gaya Next.js); tambahkan ".ts" saat resolve. */
registerHooks({
  resolve(specifier, context, nextResolve) {
    try { return nextResolve(specifier, context); }
    catch (err) {
      if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier)) return nextResolve(specifier + ".ts", context);
      throw err;
    }
  },
});

type Row = Record<string, unknown>;
const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
const ds = await import(join(repo, "src/app/demo/dataset.ts")) as typeof import("../../src/app/demo/dataset.ts");

const DAY = 864e5;
const today0 = ds.wibDayStart(Date.now());
const nowMs = today0 + DAY - 1;                 // akhir hari WIB: tidak ada waktu yang terpotong di dataset
const todayKey = ds.wibDateKey(today0);
const data = ds.buildDemoDataset(nowMs);

/* ---------- pemeriksaan: kolom harus ada di schema.sql ---------- */
const schema = readFileSync(join(here, "schema.sql"), "utf8");
const columns = new Map<string, Set<string>>();
for (const m of schema.matchAll(/CREATE TABLE (?:public\.)?(\w+) \(([\s\S]*?)\n\);/g)) {
  const cols = new Set<string>();
  for (const line of m[2].split("\n")) {
    const c = line.match(/^\s+"?([a-z_][a-z0-9_]*)"?\s+[a-z]/i);
    if (c && c[1].toUpperCase() !== "CONSTRAINT" && c[1].toUpperCase() !== "PRIMARY") cols.add(c[1]);
  }
  columns.set(m[1], cols);
}
const problems: string[] = [];
for (const table of ds.DEMO_TABLES) {
  const cols = columns.get(table);
  if (!cols) { problems.push(`tabel ${table} tidak ada di schema.sql`); continue; }
  for (const row of data[table] || []) for (const k of Object.keys(row)) if (!cols.has(k)) problems.push(`${table}.${k} bukan kolom`);
}
for (const k of Object.keys(data)) if (!(ds.DEMO_TABLES as readonly string[]).includes(k)) problems.push(`kunci dataset ${k} tidak ada di DEMO_TABLES`);

/* ---------- pemeriksaan: bagian 3D sama dengan src/app/vessel3d/data.ts ---------- */
const v3d = readFileSync(join(repo, "src/app/vessel3d/data.ts"), "utf8");
const parts = new Map<string, string>();
for (const m of v3d.matchAll(/P\("([A-Za-z0-9]+)",\s*"[^"]*",\s*"\w+",\s*\[[^\]]*\],\s*"(SEWACO|PLATFORM)"/g)) parts.set(m[1], m[2]);
if (!parts.size) problems.push("PARTS di vessel3d/data.ts tidak terbaca");
for (const [id, , cat] of ds.DEMO_3D_PARTS) {
  if (!parts.has(id)) problems.push(`bagian 3D ${id} tidak ada di vessel3d/data.ts`);
  else if (parts.get(id) !== cat) problems.push(`kategori bagian 3D ${id}: ${cat} ≠ ${parts.get(id)}`);
}
for (const id of parts.keys()) if (!ds.DEMO_3D_PARTS.some(p => p[0] === id)) problems.push(`bagian 3D ${id} belum punya aset demo`);

/* ---------- saldo awal = saldo akhir dataset dikurangi mutasi (trigger akan menerapkan ulang) ---------- */
const items = (data.inventory_items as Row[]).map(r => ({ ...r }));
const movements = [...(data.stock_movements as Row[])].sort((a, b) => Date.parse(String(a.created_at)) - Date.parse(String(b.created_at)));
for (const m of movements) {
  const it = items.find(i => i.id === m.item_id);
  if (!it) { problems.push(`mutasi ${m.id}: barang tidak ada`); continue; }
  const tank = it.category === "BBM" || it.category === "Air Tawar";
  if (tank !== (m.condition_status === "not_applicable")) problems.push(`mutasi ${m.reference_no}: kondisi ${m.condition_status} tidak cocok untuk ${it.category}`);
  const f = m.condition_status === "unready" ? "stock_unready" : "stock_ready";
  it[f] = Number(it[f]) - (m.movement_type === "inbound" ? 1 : m.movement_type === "outbound" ? -1 : 0) * Number(m.quantity);
}
for (const it of items) {
  if (Number(it.stock_ready) < 0 || Number(it.stock_unready) < 0) problems.push(`saldo awal negatif: ${it.item_code}`);
  if (it.capacity_liters != null && Number(it.stock_ready) > Number(it.capacity_liters)) problems.push(`saldo awal melebihi kapasitas: ${it.item_code}`);
}
/* replay maju: saldo antara tidak boleh negatif / melebihi kapasitas */
{
  const sim = new Map(items.map(i => [i.id, { r: Number(i.stock_ready), u: Number(i.stock_unready), cap: i.capacity_liters == null ? null : Number(i.capacity_liters), code: i.item_code }]));
  for (const m of movements) {
    const s = sim.get(m.item_id)!, d = (m.movement_type === "inbound" ? 1 : m.movement_type === "outbound" ? -1 : 0) * Number(m.quantity);
    if (m.condition_status === "unready") s.u += d; else s.r += d;
    if (s.r < 0 || s.u < 0 || (s.cap != null && s.r > s.cap)) problems.push(`saldo antara tidak valid: ${s.code} pada ${m.reference_no}`);
  }
}
if (problems.length) { console.error("seed demo TIDAK ditulis:\n- " + problems.join("\n- ")); process.exit(1); }

/* ---------- SQL ---------- */
const DATE = /^\d{4}-\d{2}-\d{2}$/, TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;
const q = (s: string) => "'" + s.replace(/'/g, "''") + "'";
const assertNoDates = (v: unknown, path: string): void => {
  if (typeof v === "string" && (DATE.test(v) || TS.test(v))) throw new Error(`tanggal di dalam JSON (${path}) tidak bisa dibuat relatif`);
  if (v && typeof v === "object") for (const [k, x] of Object.entries(v as Row)) assertNoDates(x, path + "." + k);
};
function lit(v: unknown, path: string): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") { if (!Number.isFinite(v)) throw new Error("angka tidak valid " + path); return String(v); }
  if (typeof v === "string") {
    if (DATE.test(v)) { const off = Math.round((Date.parse(v + "T00:00:00Z") - Date.parse(todayKey + "T00:00:00Z")) / DAY); return `private.demo_day(${off})`; }
    if (TS.test(v)) return `private.demo_ts(${Date.parse(v) - today0})`;
    if (v.includes("$seed$")) throw new Error("teks terlarang " + path);
    return q(v);
  }
  if (Array.isArray(v) && v.every(x => typeof x === "string")) return v.length ? `array[${v.map(x => q(x as string)).join(", ")}]::text[]` : "'{}'::text[]";
  if (typeof v === "object") { assertNoDates(v, path); return q(JSON.stringify(v)) + "::jsonb"; }
  throw new Error("nilai tidak didukung " + path);
}
function insert(table: string, rows: Row[], schemaName = "public", upsertKey?: string[]): string {
  if (!rows.length) return "";
  const cols = [...new Set(rows.flatMap(r => Object.keys(r)))];
  const values = rows.map((r, i) => "    (" + cols.map(c => (c in r ? lit(r[c], `${table}[${i}].${c}`) : "default")).join(", ") + ")");
  const upsert = upsertKey ? `\n  on conflict (${upsertKey.join(", ")}) do update set ${cols.filter(c => !upsertKey.includes(c)).map(c => `${c} = excluded.${c}`).join(", ")}` : "";
  return `  insert into ${schemaName}.${table} (${cols.map(c => (c === "position" ? '"position"' : c)).join(", ")}) values\n${values.join(",\n")}${upsert};\n`;
}

const tpl = ds.demoTemplates();
/* Templat ditulis dengan upsert (tanpa perintah destruktif); kunci = primary key tabel templat. */
const templateSql = [
  insert("demo_duty_roster", tpl.roster.map(r => ({ ...r })), "private", ["idx"]).replace(/^  /gm, ""),
  insert("demo_phst_template", tpl.sectionC.map(r => ({ ...r })), "private", ["seq"]).replace(/^  /gm, ""),
  insert("demo_day_logs", [0, 1, 2].flatMap(variant => tpl.dayLogs(variant).map((l, i) => ({ variant, sort: i + 1, ...l }))), "private", ["variant", "sort"]).replace(/^  /gm, ""),
].join("\n");

const seedRows: Record<string, Row[]> = { ...data, inventory_items: items, stock_movements: movements };
const body = ds.DEMO_TABLES.filter(t => t !== "audit_logs").map(t => insert(t, seedRows[t] || [])).filter(Boolean).join("\n");
const counts = ds.DEMO_TABLES.map(t => `${t}=${(data[t] || []).length}`).join(", ");

const sql = `-- =====================================================================================
-- ALNAV DMS — SEED DATABASE DEMO (DIBUAT OTOMATIS — jangan diedit manual)
-- Sumber: src/app/demo/dataset.ts · generator: supabase/demo/gen-seed.ts
--   node --experimental-strip-types supabase/demo/gen-seed.ts
-- Target: HANYA proyek Supabase demo (rjuldxmnfljslehxzsom). Jalankan setelah schema.sql dan
-- functions.sql. Seluruh isi FIKTIF. Tanggal/waktu relatif terhadap hari ini (WIB) melalui
-- private.demo_day()/private.demo_ts(), sehingga public.demo_reset() selalu menghasilkan
-- data dengan hari ini sebagai hari terakhir. File ini tidak berisi perintah destruktif di
-- tingkat atas: mengisi hanya bila kosong; reset penuh lewat public.demo_reset().
-- Jumlah baris: ${counts}
-- =====================================================================================

do $guard$
begin
  if to_regclass('private.vessel_gps_ingest_config') is not null or to_regproc('public.ingest_vessel_gps') is not null then
    raise exception 'STOP: database ini tampak seperti PRODUKSI ALNAV DMS.';
  end if;
  if to_regclass('public.demo_meta') is null or to_regproc('public.demo_reset') is null then
    raise exception 'STOP: jalankan schema.sql dan functions.sql demo lebih dulu (hanya di proyek demo).';
  end if;
end
$guard$;

-- ---------- templat untuk public.demo_ensure_today() ----------
${templateSql}
-- ---------- isi data demo (dipanggil oleh public.demo_reset()) ----------
create or replace function private.demo_seed() returns void
language plpgsql set search_path = '' as $seed$
begin
  -- Riwayat yang sudah disetujui/di-Randu memakai waktu lampau; trigger penjaga yang mengisi now()
  -- dimatikan hanya selama seed (DDL transaksional: bila gagal, trigger tetap aktif).
  alter table public.daily_watch_reports disable trigger guard_daily_watch_report_changes;
  alter table public.phst_commander_reviews disable trigger prepare_phst_commander_review;
  -- inventory_items memakai saldo AWAL; trigger apply_stock_movement_balance menerapkan mutasi.
${body}
  alter table public.daily_watch_reports enable trigger guard_daily_watch_report_changes;
  alter table public.phst_commander_reviews enable trigger prepare_phst_commander_review;
  truncate table public.audit_logs restart identity;
end
$seed$;
revoke all on function private.demo_seed() from public, anon, authenticated, service_role;

-- ---------- pengisian pertama (non-destruktif) ----------
-- Hanya mengisi bila database demo masih kosong. Untuk mengosongkan lalu mengisi ulang data demo
-- (misalnya setelah dipakai pengunjung), jalankan dari SQL editor:  select public.demo_reset();
do $fill$
begin
  if exists (select 1 from public.units) then
    raise notice 'Data demo sudah ada; tidak diisi ulang. Untuk reset penuh jalankan: select public.demo_reset();';
  else
    perform private.demo_seed();
    perform public.demo_ensure_today();
    raise notice 'Data demo terisi.';
  end if;
  -- sentinel untuk proxy: ditulis setelah data ada
  insert into public.demo_meta (id, is_demo) values (1, true) on conflict (id) do nothing;
end
$fill$;
`;
writeFileSync(join(here, "seed.sql"), sql);
console.log(`seed.sql ditulis (${(sql.length / 1024).toFixed(1)} KB). Hari ini (WIB): ${todayKey}. ${counts}`);
