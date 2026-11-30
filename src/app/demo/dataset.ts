/* ALNAV DMS — dataset demo bersama (KABUZEN). SELURUH isi fiktif dan khusus demo:
   nama, NRP (nomor fiktif biasa, mis. "10413"; Versi 2.1.6 tanpa awalan "DEMO-"), barang, kerusakan, PHST dan
   catatan jaga tidak berasal dari data asli (kecuali pangkat, nama dan jabatan Komandan, lihat KOMANDAN_NAME).
   Dipakai oleh dua sisi dengan isi yang sama:
   1. supabase/demo/gen-seed.ts → seed.sql untuk database demo (proyek rjuldxmnfljslehxzsom), dan
   2. mesin cadangan di browser bila proxy demo tidak tersedia.
   Modul ini murni TypeScript (tanpa DOM/Node API) dan deterministik: id UUID tetap, tanggal
   relatif terhadap hari ini (WIB). Setiap baris memakai nama kolom persis seperti skema produksi
   dan lolos CHECK/trigger produksi (kategori aset SEWACO/PLATFORM, kode keperluan mutasi,
   kondisi stok per kategori, approval_text hanya 'APPROVED'). Data posisi kapal TIDAK ada di sini:
   posisi nyata tetap dari /api/demo-position dan simulasi tidak pernah disimpan sebagai telemetri. */
import { STOCK_GROUPS, groupOf, type StockGroupId } from "../stockGroups";

export type DemoRow = Record<string, any>;

export const DEMO_UNIT_ID = "6440d3a0-0000-4000-8000-000000000644";
export const DEMO_USER_ID = "6440d3a0-0000-4000-8000-0000000000a1";

/** Urutan tabel yang aman untuk INSERT (foreign key). Semua kunci hasil buildDemoDataset. */
export const DEMO_TABLES = [
  "units", "departments", "profiles", "personnel", "inventory_items", "stock_movements",
  "maintenance_assets", "maintenance_records", "phst_daily_orders", "phst_checklist_items",
  "phst_commander_reviews", "activity_logs", "sea_watch_rotations", "daily_watch_assignments",
  "daily_watch_reports", "checklists", "checklist_items", "checklist_runs", "checklist_responses",
  "phst_templates", "phst_schedule_items", "phst_execution_records", "phst_verifications", "audit_logs",
] as const;
export type DemoTable = (typeof DEMO_TABLES)[number];

/* ---------- id & waktu ---------- */
const hex = (n: number, w: number) => n.toString(16).padStart(w, "0");
/** UUID deterministik: 6440d3a0-<tabel>-4000-8000-<nomor>. Tabel 0 = unit & akun. */
const uid = (table: number, n: number) => `6440d3a0-${hex(table, 4)}-4000-8000-${hex(n, 12)}`;
const T = { personnel: 1, inventory: 2, movement: 3, asset: 4, maint: 5, order: 6, check: 7, log: 8, rotation: 9, report: 10, assignment: 11, review: 12 };

const DAY = 864e5, WIB = 7 * 3600e3;
/** Tengah malam WIB (dalam ms UTC) untuk hari yang memuat ms. */
export const wibDayStart = (ms: number) => Math.floor((ms + WIB) / DAY) * DAY - WIB;
/** Kunci tanggal YYYY-MM-DD (WIB). */
export const wibDateKey = (ms: number) => new Date(ms + WIB).toISOString().slice(0, 10);
/** Nomor hari sejak 2000-01-01 untuk kunci YYYY-MM-DD (dipakai juga oleh demo_ensure_today di SQL). */
const dayNumber = (key: string) => Math.round((Date.parse(key + "T00:00:00Z") - Date.parse("2000-01-01T00:00:00Z")) / DAY);

/* ---------- akun (Administrasi) ---------- */
const ALL_CLASSES = ["I", "III", "IV", "V", "VIII", "IX"];
/** Komandan KRI ALAMANG-644 — data asli dari pemilik (30 Nov 2026). NRP, TMT dan riwayat pendidikan tidak diberikan,
    jadi dibiarkan kosong ("—"), tidak diisi data karangan. */
export const KOMANDAN_NAME = "Rudi Sulistiyanto, S.T., M.M.D.S.";
export const KOMANDAN_RANK = "Letkol Laut (P)";
/** Baris personel Komandan (data asli; uid(T.personnel, 1)). Versi 2.1.6 (keputusan pemilik): TIDAK dikunci lagi —
    dapat diubah di demo sama seperti baris personel lain (UI, proxy, mesin offline; trigger demo_lock_komandan_personnel
    dihapus oleh supabase/demo/v216.sql). public.demo_reset() mengembalikan pangkat/nama/jabatan dari dataset ini. */
export const DEMO_KOMANDAN_PERSONNEL_ID = uid(T.personnel, 1);
type Account = { n: number; full_name: string; rank_title: string; role: "admin" | "commander" | "officer" | "operator" | "viewer"; department_code: string | null; is_department_head: boolean; stock_classes: string[] };
const ACCOUNTS: Account[] = [
  { n: 0xa1, full_name: "KABUZEN", rank_title: "", role: "admin", department_code: null, is_department_head: false, stock_classes: ALL_CLASSES },
  /* Komandan KRI: data asli (keputusan pemilik, 30 Nov 2026); seluruh awak lain fiktif. */
  { n: 0xa2, full_name: KOMANDAN_NAME, rank_title: KOMANDAN_RANK, role: "commander", department_code: null, is_department_head: false, stock_classes: ALL_CLASSES },
  { n: 0xa3, full_name: "Dimas Saputra", rank_title: "Lettu Laut (P)", role: "officer", department_code: "OPS", is_department_head: true, stock_classes: ["I", "III", "IV", "V"] },
  { n: 0xa4, full_name: "Rizky Hidayat", rank_title: "Letda Laut (T)", role: "officer", department_code: "SIN", is_department_head: true, stock_classes: ["I", "III", "IX"] },
  { n: 0xa5, full_name: "Yoga Prasetyo", rank_title: "Letda Laut (E)", role: "officer", department_code: "EKA", is_department_head: true, stock_classes: ["I", "IV", "IX"] },
  { n: 0xa6, full_name: "Bagus Santoso", rank_title: "Serka Ttu", role: "operator", department_code: "LOG", is_department_head: false, stock_classes: ["I", "III", "IV", "VIII"] },
  { n: 0xa7, full_name: "Fajar Nugroho", rank_title: "Kopda Ekl", role: "operator", department_code: "EKA", is_department_head: false, stock_classes: ["I", "IX"] },
];
const ACC = {
  kabuzen: uid(0, 0xa1), komandan: uid(0, 0xa2), dimas: uid(0, 0xa3), rizky: uid(0, 0xa4), yoga: uid(0, 0xa5), bagus: uid(0, 0xa6), fajar: uid(0, 0xa7),
};
/** "Pangkat Nama" seperti snapshot trigger Randu (btrim(rank || ' ' || name)). */
const rankName = (rank: string | null | undefined, name: string) => `${rank || ""} ${name}`.trim();

/* ---------- personel (39 awak: Komandan = data asli, 38 lainnya fiktif) ---------- */
const ROLES: [string, string, string][] = [
  [KOMANDAN_RANK, "Komandan", "OPS"], ["Kapten Laut (P)", "Perwira Pelaksana", "OPS"], ["Lettu Laut (P)", "Kadep Operasi", "OPS"], ["Letda Laut (T)", "Kadep Mesin", "SIN"],
  ["Letda Laut (E)", "Kadep Elektronika", "EKA"], ["Letda Laut (S)", "Kadep Logistik", "LOG"], ["Peltu Mes", "Bintara Mesin", "SIN"], ["Pelda Nav", "Bintara Navigasi", "OPS"],
  ["Serma Ekl", "Bintara Elektronika", "EKA"], ["Serka Ttu", "Bintara Logistik", "LOG"], ["Serka Mes", "Juru Mesin", "SIN"], ["Sertu Ekl", "Juru Radar", "EKA"],
  ["Sertu Bah", "Juru Mudi", "OPS"], ["Serda Mes", "Juru Mesin", "SIN"], ["Serda Kom", "Juru Komunikasi", "EKA"], ["Serda Ang", "Juru Tembak", "OPS"],
  ["Kopka Mes", "Juru Motor", "SIN"], ["Kopka Bah", "Juru Bahari", "OPS"], ["Kopda Ekl", "Juru Listrik", "EKA"], ["Kopda Ttu", "Juru Masak", "LOG"],
  ["Koptu Bah", "Juru Mudi", "OPS"], ["Koptu Mes", "Juru Mesin", "SIN"], ["Kopda Kes", "Juru Kesehatan", "LOG"], ["Klk Bah", "Juru Bahari", "OPS"],
  ["Klk Mes", "Juru Motor", "SIN"], ["Kls Ekl", "Juru Listrik", "EKA"], ["Kld Bah", "Juru Bahari", "OPS"], ["Kld Mes", "Juru Mesin", "SIN"],
  ["Klk Ang", "Juru Tembak", "OPS"], ["Kls Kom", "Juru Komunikasi", "EKA"], ["Kld Ttu", "Juru Masak", "LOG"], ["Kls Bah", "Juru Mudi", "OPS"],
  ["Klk Mes", "Juru Motor", "SIN"], ["Kld Ekl", "Juru Radar", "EKA"], ["Kls Ttu", "Juru Logistik", "LOG"], ["Kld Bah", "Juru Bahari", "OPS"],
  ["Klk Ang", "Juru Senjata", "OPS"], ["Kls Mes", "Juru Mesin", "SIN"], ["Kld Kom", "Juru Komunikasi", "EKA"]];
/* Nama awak yang juga punya akun demo dibuat sama agar pencatat dan jaga konsisten. */
const FIXED_NAMES: Record<number, string> = { 0: KOMANDAN_NAME, 1: "Hendra Kurniawan", 2: "Dimas Saputra", 3: "Rizky Hidayat", 4: "Yoga Prasetyo", 5: "Taufik Ramadhan", 9: "Bagus Santoso", 18: "Fajar Nugroho" };
const FIRST = ["Andi", "Budi", "Cahyo", "Dedi", "Eko", "Fikri", "Galih", "Irfan", "Joko", "Kurnia", "Lukman", "Made", "Nanda", "Oki", "Putu", "Rahmat", "Sigit", "Wahyu", "Yusuf",
  "Zainal", "Agus", "Bayu", "Dwi", "Ferry", "Gilang", "Hari", "Ilham", "Krisna", "Rizal", "Slamet", "Teguh"];
const LAST = ["Pratama", "Wibowo", "Setiawan", "Siregar", "Lubis", "Nugraha", "Hakim", "Permana", "Gunawan", "Susanto", "Purnomo", "Firmansyah", "Simanjuntak", "Tanjung", "Harahap", "Maulana", "Sitompul"];
const personName = (i: number) => FIXED_NAMES[i] ?? `${FIRST[i % FIRST.length]} ${LAST[(i * 7 + 3) % LAST.length]}`;
/** NRP fiktif: angka biasa tanpa awalan "DEMO-" (Versi 2.1.6), mis. indeks 1 → "10413". Komandan (indeks 0) tanpa NRP. */
const nrpOf = (i: number) => String(10400 + i * 13);
const eduMilitary = (rank: string) => /Laut \(/.test(rank) ? "AAL / Sepa PK (demo)" : /^(Pel|Ser)/.test(rank) ? "Dikmaba (demo)" : "Dikmata (demo)";

/* ---------- PHST: templat harian (dipakai juga oleh demo_ensure_today) ---------- */
/** Bagian C (Umum) = ceklis Perwira Jaga, 12 butir. [jam, kegiatan] */
export const DEMO_SECTION_C: ReadonlyArray<readonly [string, string]> = [
  ["05:30", "Selesai waktu istirahat malam"], ["06:00", "Olahraga pagi"], ["07:00", "Apel pagi"], ["07:30", "Pemeriksaan alat teknis dan senjata"],
  ["08:00", "Upacara penaikan bendera"], ["10:00", "Waktu istirahat minum"], ["12:00", "Istirahat siang"], ["13:30", "Apel siang"],
  ["16:00", "Perawatan dan kebersihan kapal"], ["18:00", "Upacara penurunan bendera"], ["19:00", "Apel divisi jaga"], ["22:00", "Pembatasan lampu penerangan"],
];
const ORDER_META = {
  situation: "Kapal sandar di dermaga pangkalan (demo)", readiness_level: "Tingkat III (demo)", main_task: "Binpang / Tapkonis (demo)",
  source_file: "PHST-DEMO.docx",
};
/** Personel indeks → Perwira Jaga bergilir (semuanya punya akun demo). */
const ROSTER_OFFICERS: Array<{ personnel: number; account: string }> = [
  { personnel: 2, account: ACC.dimas }, { personnel: 3, account: ACC.rizky }, { personnel: 4, account: ACC.yoga },
];
const ROSTER_NCO = [10, 12, 13];        // Bintara Jaga (indeks personel)
const ROSTER_MESSENGER = [26, 27, 35];  // Caraka (indeks personel)
const DIVISIONS = ["A", "B", "C"];
const ATTIRE = ["PDH + Pet", "PDL + Baret", "PDU + Pet"];
const D_KHUSUS: Array<Record<string, string[]>> = [
  { OPS: ["Olahraga pagi di geladak", "Latihan peran kebakaran"], SIN: ["Perawatan mesin bantu", "Pengecekan level oli mesin utama"], EKA: ["Uji fungsi radio VHF"], LOG: ["Penerimaan air tawar di dermaga"] },
  { OPS: ["Latihan peran orang jatuh ke laut"], SIN: ["Pembersihan filter bahan bakar"], EKA: ["Pemeriksaan lampu navigasi"], LOG: ["Inventarisasi bahan kering"] },
  { OPS: ["Pemeliharaan senjata ringan"], SIN: ["Uji jalan generator 2"], EKA: ["Kalibrasi tampilan radar navigasi"], LOG: ["Penerimaan bahan basah mingguan"] },
];
const F_LAIN = ["Waspada terhadap tamu yang keluar masuk kapal", "Tingkatkan kewaspadaan bahaya kebakaran"];

/* ---------- stok ---------- */
type ItemDef = {
  code: string; name: string; group: StockGroupId; category?: string; cls?: string; dept: string; uom: string;
  ready: number; unready?: number; capacity?: number; min: number; extra?: DemoRow;
};
/* Saldo AWAL (sebelum mutasi 14 hari); saldo akhir dihitung dari mutasi di bawah. */
const ITEMS: ItemDef[] = [
  { code: "BBM-01", name: "HSD (solar) — tangki utama", group: "bahan_bakar", category: "BBM", dept: "LOG", uom: "Liter", ready: 9800, capacity: 20000, min: 5000 },
  { code: "BBM-SKOCI", name: "Bahan Bakar Skoci", group: "bahan_bakar", category: "Bahan Bakar Skoci", dept: "LOG", uom: "Liter", ready: 120, min: 50 },
  { code: "BBM-03", name: "Oli mesin SAE 40", group: "bahan_bakar", dept: "SIN", uom: "Liter", ready: 460, min: 100 },
  { code: "BBM-04", name: "Oli hidrolik mesin kemudi", group: "bahan_bakar", dept: "SIN", uom: "Liter", ready: 60, min: 20 },
  { code: "AT-01", name: "Air tawar — tangki utama", group: "air_tawar", category: "Air Tawar", dept: "LOG", uom: "Liter", ready: 2220, capacity: 8000, min: 2000 },
  { code: "AT-02", name: "Air minum galon cadangan", group: "air_tawar", dept: "LOG", uom: "Galon", ready: 24, min: 10 },
  { code: "BB-01", name: "Daging sapi beku", group: "bahan_basah", dept: "LOG", uom: "Kg", ready: 15, min: 20 },
  { code: "BB-02", name: "Ayam potong beku", group: "bahan_basah", dept: "LOG", uom: "Kg", ready: 30, min: 15 },
  { code: "BB-03", name: "Ikan segar", group: "bahan_basah", dept: "LOG", uom: "Kg", ready: 20, min: 10 },
  { code: "BB-04", name: "Sayur mayur", group: "bahan_basah", dept: "LOG", uom: "Kg", ready: 12, min: 15 },
  { code: "BB-05", name: "Telur ayam", group: "bahan_basah", dept: "LOG", uom: "Butir", ready: 90, min: 120 },
  { code: "BB-06", name: "Buah-buahan", group: "bahan_basah", dept: "LOG", uom: "Kg", ready: 18, min: 10 },
  { code: "BK-01", name: "Beras", group: "bahan_kering", dept: "LOG", uom: "Kg", ready: 420, min: 200 },
  { code: "BK-02", name: "Gula pasir", group: "bahan_kering", dept: "LOG", uom: "Kg", ready: 80, min: 25 },
  { code: "BK-03", name: "Minyak goreng", group: "bahan_kering", dept: "LOG", uom: "Liter", ready: 36, min: 12 },
  { code: "BK-04", name: "Mi instan", group: "bahan_kering", dept: "LOG", uom: "Dus", ready: 40, min: 10 },
  { code: "BK-05", name: "Air mineral kemasan", group: "bahan_kering", dept: "LOG", uom: "Dus", ready: 96, min: 30 },
  { code: "BK-06", name: "Lauk kaleng", group: "bahan_kering", dept: "LOG", uom: "Kaleng", ready: 210, min: 60 },
  { code: "BK-07", name: "Kopi bubuk", group: "bahan_kering", dept: "LOG", uom: "Kg", ready: 12, min: 4 },
  { code: "AMU-01", name: "Munisi 30 MM latihan (demo)", group: "amunisi", dept: "OPS", uom: "Butir", ready: 660, unready: 20, min: 200,
    extra: { caliber: "30", caliber_unit: "mm", ammo_type: "Latihan (demo)", lot_no: "DEMO-LOT-3001", manufacture_year: 2022 } },
  { code: "AMU-02", name: "Munisi 12,7 mm latihan (demo)", group: "amunisi", dept: "OPS", uom: "Butir", ready: 2600, min: 800,
    extra: { caliber: "12,7", caliber_unit: "mm", ammo_type: "Latihan (demo)", lot_no: "DEMO-LOT-1271", manufacture_year: 2021 } },
  { code: "AMU-03", name: "Suar isyarat (demo)", group: "amunisi", dept: "OPS", uom: "Buah", ready: 24, min: 12,
    extra: { ammo_type: "Isyarat (demo)", lot_no: "DEMO-LOT-SR01", manufacture_year: 2023 } },
  { code: "MED-01", name: "Kotak P3K", group: "medis", dept: "LOG", uom: "Unit", ready: 4, min: 2 },
  { code: "MED-02", name: "Obat luka & perban", group: "medis", dept: "LOG", uom: "Paket", ready: 34, min: 10 },
  { code: "MED-03", name: "Tandu lipat", group: "medis", dept: "LOG", uom: "Unit", ready: 2, min: 1 },
  { code: "MED-04", name: "Cairan infus", group: "medis", dept: "LOG", uom: "Botol", ready: 12, min: 6 },
  { code: "SC-01", name: "Filter oli mesin utama", group: "suku_cadang", dept: "SIN", uom: "Unit", ready: 2, unready: 1, min: 4 },
  { code: "SC-02", name: "Impeller pompa pendingin", group: "suku_cadang", dept: "SIN", uom: "Unit", ready: 3, min: 2 },
  { code: "SC-03", name: "Lampu navigasi LED", group: "suku_cadang", dept: "EKA", uom: "Unit", ready: 8, unready: 1, min: 4 },
  { code: "SC-04", name: "Sekering (fuse) 10 A", group: "suku_cadang", dept: "EKA", uom: "Buah", ready: 56, min: 20 },
  /* Barang lama kelas IV: tetap kelas IV, tampil di kelompok Suku Cadang. */
  { code: "IV-01", name: "APAR CO2 5 kg", group: "suku_cadang", category: "Peralatan Pengendalian Kerusakan", cls: "IV", dept: "OPS", uom: "Unit", ready: 14, min: 10 },
];

type MovDef = { d: number; t: string; item: string; type: "inbound" | "outbound"; qty: number; cond?: "ready" | "unready"; purpose: string | null; by: string; ref: string; notes: string };
/* ±2 pekan mutasi oleh beberapa operator (kronologis). Tangki utama: kondisi not_applicable. */
const MOVES: MovDef[] = [
  { d: -13, t: "08:30", item: "BBM-01", type: "inbound", qty: 6000, purpose: "PENERIMAAN", by: ACC.bagus, ref: "DEMO/BBM/001", notes: "Pengisian HSD dari mobil tangki di dermaga (demo)" },
  { d: -13, t: "10:00", item: "AT-01", type: "inbound", qty: 3000, purpose: "PENERIMAAN", by: ACC.bagus, ref: "DEMO/AT/001", notes: "Pengisian air tawar dari darat (demo)" },
  { d: -12, t: "09:00", item: "BK-01", type: "inbound", qty: 300, purpose: "PENERIMAAN", by: ACC.bagus, ref: "DEMO/LOG/014", notes: "Penerimaan beras dari gudang pangkalan (demo)" },
  { d: -11, t: "07:45", item: "BBM-01", type: "outbound", qty: 1800, purpose: "OPS", by: ACC.bagus, ref: "DEMO/BBM/002", notes: "Pemakaian mesin utama saat patroli (demo)" },
  { d: -10, t: "10:30", item: "AMU-01", type: "outbound", qty: 60, purpose: "LAT", by: ACC.dimas, ref: "DEMO/AMU/007", notes: "Latihan penembakan Meriam 30 MM (demo)" },
  { d: -10, t: "18:00", item: "AT-01", type: "outbound", qty: 1200, purpose: null, by: ACC.bagus, ref: "DEMO/AT/002", notes: "Pemakaian harian kapal (demo)" },
  { d: -9, t: "09:15", item: "SC-01", type: "inbound", qty: 6, purpose: "PENERIMAAN", by: ACC.rizky, ref: "DEMO/SC/003", notes: "Penerimaan filter oli dari gudang pangkalan (demo)" },
  { d: -8, t: "08:00", item: "BB-01", type: "inbound", qty: 40, purpose: "PENERIMAAN", by: ACC.bagus, ref: "DEMO/LOG/015", notes: "Penerimaan bahan basah mingguan (demo)" },
  { d: -8, t: "14:20", item: "SC-03", type: "outbound", qty: 2, purpose: null, by: ACC.yoga, ref: "DEMO/SC/004", notes: "Penggantian lampu navigasi di tiang utama (demo)" },
  { d: -7, t: "13:00", item: "BBM-03", type: "outbound", qty: 40, purpose: "OPS", by: ACC.rizky, ref: "DEMO/BBM/003", notes: "Penggantian oli mesin utama 2 (demo)" },
  { d: -6, t: "08:10", item: "BB-05", type: "inbound", qty: 300, purpose: "PENERIMAAN", by: ACC.bagus, ref: "DEMO/LOG/016", notes: "Penerimaan telur ayam (demo)" },
  { d: -6, t: "11:00", item: "MED-02", type: "outbound", qty: 4, purpose: null, by: ACC.bagus, ref: "DEMO/MED/002", notes: "Pemakaian di ruang kesehatan (demo)" },
  { d: -5, t: "07:30", item: "BBM-01", type: "outbound", qty: 2200, purpose: "OPS", by: ACC.bagus, ref: "DEMO/BBM/004", notes: "Pemakaian mesin utama dan generator (demo)" },
  { d: -4, t: "09:40", item: "BBM-SKOCI", type: "inbound", qty: 100, purpose: "PENERIMAAN", by: ACC.bagus, ref: "DEMO/BBM/005", notes: "Pengisian bahan bakar skoci (demo)" },
  { d: -4, t: "15:10", item: "SC-04", type: "outbound", qty: 6, purpose: null, by: ACC.fajar, ref: "DEMO/SC/005", notes: "Penggantian sekering panel listrik (demo)" },
  { d: -3, t: "10:00", item: "AMU-02", type: "outbound", qty: 200, purpose: "LAT", by: ACC.dimas, ref: "DEMO/AMU/008", notes: "Latihan penembakan senapan mesin (demo)" },
  { d: -3, t: "16:00", item: "AT-01", type: "inbound", qty: 2500, purpose: "PENERIMAAN", by: ACC.bagus, ref: "DEMO/AT/003", notes: "Pengisian air tawar dari darat (demo)" },
  { d: -2, t: "11:30", item: "BK-01", type: "outbound", qty: 60, purpose: null, by: ACC.bagus, ref: "DEMO/LOG/017", notes: "Pemakaian dapur (demo)" },
  { d: -2, t: "14:00", item: "BBM-SKOCI", type: "outbound", qty: 40, purpose: "LAT", by: ACC.bagus, ref: "DEMO/BBM/006", notes: "Latihan peran sekoci (demo)" },
  { d: -1, t: "08:30", item: "BB-04", type: "inbound", qty: 40, purpose: "PENERIMAAN", by: ACC.bagus, ref: "DEMO/LOG/018", notes: "Penerimaan sayur mayur (demo)" },
  { d: -1, t: "09:00", item: "BBM-01", type: "inbound", qty: 1050, purpose: "PENYESUAIAN", by: ACC.kabuzen, ref: "DEMO/BBM/007", notes: "Penyesuaian saldo hasil sounding tangki (demo)" },
  { d: 0, t: "07:15", item: "AT-01", type: "outbound", qty: 900, purpose: null, by: ACC.bagus, ref: "DEMO/AT/004", notes: "Pemakaian harian kapal (demo)" },
  { d: 0, t: "07:40", item: "BB-01", type: "outbound", qty: 8, purpose: null, by: ACC.bagus, ref: "DEMO/LOG/019", notes: "Pemakaian dapur (demo)" },
];

/* ---------- aset Kondisi Teknis: bagian model 3D (kode 3D-<ID BAGIAN>) + aset lain ---------- */
/* id bagian harus sama dengan PARTS di src/app/vessel3d/data.ts (diperiksa oleh gen-seed.ts). */
export const DEMO_3D_PARTS: ReadonlyArray<readonly [string, string, "SEWACO" | "PLATFORM", string, string]> = [
  ["gps", "Antena GPS", "SEWACO", "Tiang utama", "EKA"],
  ["radar", "Radar navigasi", "SEWACO", "Atap anjungan", "EKA"],
  ["radar2", "Radar kedua", "SEWACO", "Atap anjungan", "EKA"],
  ["eo", "Sensor penjejak", "SEWACO", "Tiang utama, platform 1", "EKA"],
  ["lamp", "Lampu sorot", "SEWACO", "Atap anjungan", "EKA"],
  ["satcom", "SATCOM", "SEWACO", "Geladak atas buritan", "EKA"],
  ["radio", "Peralatan radio", "SEWACO", "Ruang radio komunikasi", "EKA"],
  ["m1", "Mesin utama 1 (kiri)", "PLATFORM", "Ruang mesin", "SIN"],
  ["m2", "Mesin utama 2 (tengah)", "PLATFORM", "Ruang mesin", "SIN"],
  ["m3", "Mesin utama 3 (kanan)", "PLATFORM", "Ruang mesin", "SIN"],
  ["p1", "Baling-baling kiri", "PLATFORM", "Buritan, bawah air", "SIN"],
  ["p2", "Baling-baling tengah", "PLATFORM", "Buritan, bawah air", "SIN"],
  ["p3", "Baling-baling kanan", "PLATFORM", "Buritan, bawah air", "SIN"],
  ["kemudi", "Mesin kemudi", "PLATFORM", "Ceruk buritan", "SIN"],
  ["gun", "Meriam 30 MM", "SEWACO", "Geladak haluan", "OPS"],
  ["mgP", "Senapan mesin kiri", "SEWACO", "Geladak atas buritan", "OPS"],
  ["mgS", "Senapan mesin kanan", "SEWACO", "Geladak atas buritan", "OPS"],
  ["rl1", "Peluncur roket 1", "SEWACO", "Geladak utama buritan", "OPS"],
  ["rl2", "Peluncur roket 2", "SEWACO", "Geladak utama buritan", "OPS"],
  ["rhib", "Sekoci RHIB", "PLATFORM", "Geladak utama buritan", "OPS"],
  ["crane", "Derek sekoci", "PLATFORM", "Geladak utama buritan", "OPS"],
  ["windlass", "Jangkar & mesin jangkar", "PLATFORM", "Geladak haluan", "OPS"],
];
const OTHER_ASSETS: Array<[string, string, "SEWACO" | "PLATFORM", string, string]> = [
  ["GEN-1", "Generator 1", "PLATFORM", "Ruang mesin", "SIN"],
  ["GEN-2", "Generator 2", "PLATFORM", "Ruang mesin", "SIN"],
  ["PMP-PMK", "Pompa pemadam kebakaran", "PLATFORM", "Ruang mesin", "SIN"],
  ["AC-ANJ", "Pendingin ruangan anjungan", "PLATFORM", "Anjungan", "EKA"],
];
/** Kondisi tidak "Baik" harus sejalan dengan laporan kerusakan yang masih terbuka. */
const CONDITION: Record<string, string> = { "3D-RADAR": "Rusak Ringan", "3D-M2": "Rusak Berat", "3D-GUN": "Perlu Perhatian", "3D-SATCOM": "Perlu Perhatian" };
type FaultDef = { code: string; d: number; t: string; prio: "rendah" | "sedang" | "tinggi"; text: string; status: "reported" | "in_progress" | "completed" | "deferred"; by: string; action?: string; doneD?: number; assigned?: string };
const PRIO_TXT = { rendah: "Prioritas rendah", sedang: "Prioritas sedang", tinggi: "Prioritas tinggi" };
const FAULTS: FaultDef[] = [
  { code: "3D-RADAR", d: 0, t: "06:40", prio: "sedang", text: "Tampilan berkedip pada skala 12 NM (demo)", status: "reported", by: ACC.yoga },
  { code: "3D-M2", d: -1, t: "15:20", prio: "tinggi", text: "Getaran tidak normal pada putaran tinggi (demo)", status: "in_progress", by: ACC.rizky, assigned: ACC.rizky, action: "Pemeriksaan dudukan mesin dan kopling (demo)" },
  { code: "3D-GUN", d: -2, t: "10:05", prio: "rendah", text: "Karat ringan pada dudukan meriam (demo)", status: "reported", by: ACC.dimas },
  { code: "3D-SATCOM", d: -5, t: "13:45", prio: "rendah", text: "Sinyal melemah saat cuaca buruk (demo)", status: "deferred", by: ACC.yoga, action: "Menunggu suku cadang dari pangkalan (demo)" },
  { code: "GEN-2", d: -4, t: "09:30", prio: "rendah", text: "Kebocoran kecil pada sambungan pendingin (demo)", status: "completed", by: ACC.rizky, action: "Klem selang pendingin diganti; kondisi dinyatakan Baik (demo)", doneD: -3 },
  { code: "AC-ANJ", d: -6, t: "11:10", prio: "rendah", text: "Hembusan pendingin lemah (demo)", status: "completed", by: ACC.fajar, action: "Filter dibersihkan (demo)", doneD: -5 },
  { code: "3D-LAMP", d: -9, t: "20:15", prio: "sedang", text: "Lampu sorot tidak menyala (demo)", status: "completed", by: ACC.yoga, action: "Bohlam diganti (demo)", doneD: -8 },
];

/* ---------- PHST: hasil ceklis per hari ---------- */
/** Butir yang Tidak Terlaksana (hari relatif → [nomor urut, catatan]). Hari −6 memuat satu baris lama "issue". */
const NOT_DONE: Record<number, Array<[number, string, string]>> = {
  [-6]: [[9, "issue", "Data lama (Temuan): tali tiang bendera aus, sudah diganti (demo)"]],
  [-5]: [[11, "not_done", "Apel divisi jaga digabung dengan apel malam (demo)"]],
  [-3]: [[4, "not_done", "Ditunda karena hujan deras; dilaksanakan pukul 09.30 (demo)"]],
  [-1]: [[10, "not_done", "Hujan deras; diganti apel singkat di geladak (demo)"]],
};
/** Randu Komandan untuk hari −6…−2 (hari −1 sengaja belum, agar notifikasi tampil). */
const REVIEWS: Array<{ d: number; by: string; note: string | null }> = [
  { d: -6, by: ACC.komandan, note: null },
  { d: -5, by: ACC.komandan, note: "Apel divisi jaga tetap dilaksanakan terpisah dari apel malam. (demo)" },
  { d: -4, by: ACC.kabuzen, note: null },
  { d: -3, by: ACC.komandan, note: "Pemeriksaan alat teknis wajib dijadwal ulang bila cuaca buruk, catat jam pelaksanaannya. (demo)" },
  { d: -2, by: ACC.komandan, note: null },
];

/** Templat yang juga ditulis ke tabel private.demo_* oleh gen-seed.ts untuk demo_ensure_today(). */
export function demoTemplates() {
  const roster = ROSTER_OFFICERS.map((o, i) => {
    const [rank] = ROLES[o.personnel], nco = ROSTER_NCO[i], msg = ROSTER_MESSENGER[i];
    return {
      idx: i, personnel_id: uid(T.personnel, o.personnel + 1), officer_profile_id: o.account,
      duty_officer: rankName(rank, personName(o.personnel)), duty_officer_nrp: nrpOf(o.personnel), duty_division: `Divisi ${DIVISIONS[i]}`,
      duty_nco: rankName(ROLES[nco][0], personName(nco)), duty_messenger: rankName(ROLES[msg][0], personName(msg)), duty_attire: ATTIRE[i],
      ...ORDER_META,
    };
  });
  const dayLogs = (variant: number) => {
    const dk = D_KHUSUS[((variant % D_KHUSUS.length) + D_KHUSUS.length) % D_KHUSUS.length];
    return [
      { category: "A. SITUASI", activity_time: null as string | null, title: "Posisi", description: ORDER_META.situation },
      { category: "A. SITUASI", activity_time: null, title: "Tingkat kesiagaan", description: ORDER_META.readiness_level },
      { category: "B. TUGAS POKOK", activity_time: null, title: "Tugas Pokok", description: ORDER_META.main_task },
      ...DEMO_SECTION_C.map(([t, a]) => ({ category: "C. UMUM", activity_time: `${t}:00` as string | null, title: a, description: "" })),
      ...(["OPS", "SIN", "EKA", "LOG"] as const).map(dep => ({ category: "D. KHUSUS", activity_time: null as string | null, title: dep, description: "Kegiatan:\n" + dk[dep].map(x => `• ${x}`).join("\n") })),
      ...F_LAIN.map(x => ({ category: "F. LAIN-LAIN", activity_time: null as string | null, title: x, description: "" })),
    ];
  };
  return { roster, sectionC: DEMO_SECTION_C.map(([t, a], i) => ({ seq: i + 1, scheduled_time: `${t}:00`, activity_text: a })), dayLogs };
}

/** Membangun seluruh dataset demo relatif terhadap nowMs (hari ini = tanggal WIB dari nowMs). */
export function buildDemoDataset(nowMs: number): Record<string, DemoRow[]> {
  const today0 = wibDayStart(nowMs);
  const day = (off: number) => wibDateKey(today0 + off * DAY);
  /** Waktu WIB pada hari relatif; tidak pernah melewati nowMs. */
  const at = (off: number, hhmm: string, plusMin = 0) => {
    const [h, m] = hhmm.split(":").map(Number);
    return new Date(Math.min(today0 + off * DAY + ((h * 60 + m + plusMin) * 60000), nowMs)).toISOString();
  };
  const tpl = demoTemplates();
  const rosterFor = (key: string) => tpl.roster[((dayNumber(key) % tpl.roster.length) + tpl.roster.length) % tpl.roster.length];

  /* unit, departemen, akun */
  const units: DemoRow[] = [{ id: DEMO_UNIT_ID, code: "DEMO-644", name: "KRI ALAMANG-644 (demo)", unit_type: "ship", is_active: true, created_at: at(-120, "08:00") }];
  const departments: DemoRow[] = [["OPS", "Operasi", "Departemen Operasi (demo)"], ["SIN", "Mesin", "Departemen Mesin (demo)"], ["EKA", "Elektronika", "Departemen Elektronika (demo)"], ["LOG", "Logistik", "Departemen Logistik (demo)"]]
    .map(([code, name, description]) => ({ unit_id: DEMO_UNIT_ID, code, name, description, is_active: true, created_at: at(-120, "08:00") }));
  const profiles: DemoRow[] = ACCOUNTS.map((a, i) => ({
    id: uid(0, a.n), full_name: a.full_name, rank_title: a.rank_title, unit_id: DEMO_UNIT_ID, role: a.role, is_active: true,
    created_at: at(i === 0 ? -90 : -60, "08:00", i), updated_at: at(-30, "09:00", i), department_code: a.department_code,
    is_department_head: a.is_department_head, can_access_class_v: a.stock_classes.includes("V"), stock_classes: [...a.stock_classes],
  }));

  /* personel */
  const monthStart = day(0).slice(0, 8) + "01";
  const personnel: DemoRow[] = ROLES.map(([rank, pos, dep], i) => ({
    id: uid(T.personnel, i + 1), unit_id: DEMO_UNIT_ID, roster_period: monthStart, sequence_no: i + 1, full_name: personName(i),
    birth_place: null, birth_date: null, rank_title: rank, nrp: nrpOf(i), tmt_entry: String(2005 + (i * 3) % 17), tmt_last_promotion: String(2021 + i % 5),
    position: pos, education_general: i < 6 ? "S1 (demo)" : "SMA/SMK (demo)", education_military: eduMilitary(rank), education_professional: null,
    remarks: null, source_label: "Daftar Nominatif (demo)", created_at: at(-120, "08:00", i), updated_at: at(-3, "10:00", i), department_code: dep,
    /* Komandan (indeks 0) = data asli: hanya pangkat, nama dan jabatan yang diberikan pemilik; sisanya kosong ("—"). */
    ...(i === 0 ? { nrp: null, tmt_entry: null, tmt_last_promotion: null, education_general: null, education_military: null, source_label: "Data Komandan (asli)" } : {}),
  }));

  /* stok: saldo awal → mutasi kronologis → saldo akhir (sama seperti trigger apply_stock_movement_balance) */
  const items: DemoRow[] = ITEMS.map((d, i) => {
    const g = STOCK_GROUPS.find(x => x.id === d.group)!;
    const row: DemoRow = {
      id: uid(T.inventory, i + 1), unit_id: DEMO_UNIT_ID, item_code: d.code, item_name: d.name, category: d.category ?? g.defaultCategory,
      unit_of_measure: d.uom, minimum_stock: d.min, is_active: true, created_at: at(-80, "08:00", i), updated_at: at(-14, "08:00", i),
      brand: null, caliber: null, caliber_unit: null, ammo_type: null, lot_no: null, manufacture_year: null, country_of_origin: null, unit_price: null,
      capacity_liters: d.capacity ?? null, initial_quantity: d.ready + (d.unready ?? 0), stock_ready: d.ready, stock_unready: d.unready ?? 0,
      secondary_caliber: null, supply_class: d.cls ?? g.supplyClass, department_code: d.dept, ...(d.extra || {}),
    };
    if (groupOf(row) !== d.group) throw new Error(`dataset demo: ${d.code} tidak masuk kelompok ${d.group}`);
    return row;
  });
  const itemByCode = (code: string) => { const r = items.find(x => x.item_code === code); if (!r) throw new Error("dataset demo: barang " + code); return r; };
  const isTank = (r: DemoRow) => r.category === "BBM" || r.category === "Air Tawar";
  const stock_movements: DemoRow[] = MOVES.map((m, i) => {
    const it = itemByCode(m.item), tank = isTank(it), cond = tank ? "not_applicable" : (m.cond ?? "ready");
    const field = cond === "unready" ? "stock_unready" : "stock_ready", next = Number(it[field]) + (m.type === "inbound" ? m.qty : -m.qty);
    if (next < 0 || (tank && it.capacity_liters != null && next > Number(it.capacity_liters))) throw new Error("dataset demo: saldo tidak valid pada " + m.ref);
    it[field] = next; it.updated_at = at(m.d, m.t);
    return {
      id: uid(T.movement, i + 1), unit_id: DEMO_UNIT_ID, item_id: it.id, movement_type: m.type, quantity: m.qty, movement_date: day(m.d),
      reference_no: m.ref, notes: m.notes, recorded_by: m.by, created_at: at(m.d, m.t), condition_status: cond, movement_purpose: m.purpose,
      approved_by: null, approved_at: null,
    };
  });

  /* aset & laporan kerusakan */
  const assetDefs = [...DEMO_3D_PARTS.map(([id, n, cat, loc, dep]) => ["3D-" + id.toUpperCase(), n, cat, loc, dep] as const), ...OTHER_ASSETS];
  const maintenance_assets: DemoRow[] = assetDefs.map(([code, name, cat, loc, dep], i) => ({
    id: uid(T.asset, i + 1), unit_id: DEMO_UNIT_ID, asset_code: code, asset_name: name, category: cat, location_label: loc,
    condition_label: CONDITION[code] ?? "Baik", is_active: true, created_at: at(-200, "08:00", i), updated_at: at(-10, "08:00", i), department_code: dep,
  }));
  const assetByCode = (code: string) => { const r = maintenance_assets.find(a => a.asset_code === code); if (!r) throw new Error("dataset demo: aset " + code); return r; };
  const maintenance_records: DemoRow[] = FAULTS.map((f, i) => {
    const a = assetByCode(f.code), tag = f.code.startsWith("3D-") ? `[${f.code}] ` : "";
    if (f.code in CONDITION) a.updated_at = at(f.d, f.t, 1);
    return {
      id: uid(T.maint, i + 1), unit_id: DEMO_UNIT_ID, asset_id: a.id, report_date: day(f.d), issue_description: `${tag}${a.asset_name} — ${PRIO_TXT[f.prio]}: ${f.text}`,
      action_taken: f.action ?? null, status: f.status, reported_by: f.by, assigned_to: f.assigned ?? null,
      completed_at: f.status === "completed" && f.doneD != null ? at(f.doneD, "14:00") : null, created_at: at(f.d, f.t),
      updated_at: at(f.doneD ?? f.d, f.doneD != null ? "14:00" : f.t), department_code: a.department_code,
    };
  });

  /* PHST 7 hari: order + 12 butir Bagian C + Randu + log A/B/C/D/F */
  const phst_daily_orders: DemoRow[] = [], phst_checklist_items: DemoRow[] = [], phst_commander_reviews: DemoRow[] = [], activity_logs: DemoRow[] = [];
  const daily_watch_assignments: DemoRow[] = [], daily_watch_reports: DemoRow[] = [];
  let logSeq = 0;
  for (let d = -6; d <= 0; d++) {
    const key = day(d), r = rosterFor(key), order: DemoRow = {
      id: uid(T.order, d + 7), unit_id: DEMO_UNIT_ID, activity_date: key, duty_officer: r.duty_officer, duty_officer_nrp: r.duty_officer_nrp,
      duty_division: r.duty_division, duty_nco: r.duty_nco, duty_messenger: r.duty_messenger, duty_attire: r.duty_attire, situation: r.situation,
      readiness_level: r.readiness_level, main_task: r.main_task, source_file: r.source_file, source_verified: true, created_by: DEMO_USER_ID,
      created_at: at(d - 1, "16:00"), updated_at: at(d - 1, "16:00"),
    };
    phst_daily_orders.push(order);
    const misses = NOT_DONE[d] || [];
    tpl.sectionC.forEach((c, i) => {
      const marked = d < 0 || i < 4, miss = misses.find(x => x[0] === c.seq);
      phst_checklist_items.push({
        id: uid(T.check, (d + 7) * 100 + c.seq), unit_id: DEMO_UNIT_ID, daily_order_id: order.id, sequence_no: c.seq, scheduled_time: c.scheduled_time,
        activity_text: c.activity_text, result: !marked ? "pending" : miss ? miss[1] : "completed", checked_by: marked ? r.officer_profile_id : null,
        checked_at: marked ? at(d, c.scheduled_time.slice(0, 5), 5 + (i % 4) * 4) : null, execution_notes: miss ? miss[2] : "", created_at: order.created_at,
      });
    });
    const rv = REVIEWS.find(x => x.d === d);
    if (rv) {
      const who = profiles.find(p => p.id === rv.by)!;
      phst_commander_reviews.push({
        id: uid(T.review, d + 7), unit_id: DEMO_UNIT_ID, daily_order_id: order.id, duty_date: key, reviewed_by: rv.by,
        reviewed_by_name: rankName(who.rank_title, who.full_name), reviewed_at: at(d + 1, "08:15", d + 7), commander_note: rv.note, created_at: at(d + 1, "08:15", d + 7),
      });
    }
    tpl.dayLogs(dayNumber(key)).forEach(l => activity_logs.push({
      id: uid(T.log, ++logSeq), unit_id: DEMO_UNIT_ID, activity_date: key, activity_time: l.activity_time, title: l.title, description: l.description,
      category: l.category, status: "draft", created_by: DEMO_USER_ID, verified_by: null, verified_at: null, created_at: at(d - 1, "16:01", logSeq % 50),
      updated_at: at(d - 1, "16:01", logSeq % 50), department_code: l.category === "D. KHUSUS" ? l.title : null,
    }));
    /* serah terima Perwira Jaga (nama/pangkat/NRP diisi seperti trigger fill_watch_officer_identity) */
    const prev = rosterFor(day(d - 1)), oldP = personnel.find(p => p.id === prev.personnel_id)!, newP = personnel.find(p => p.id === r.personnel_id)!;
    const asg: DemoRow = {
      id: uid(T.assignment, d + 7), unit_id: DEMO_UNIT_ID, duty_date: key, duty_role: "Perwira Jaga", selected_by: r.officer_profile_id, created_at: at(d, "07:05"),
      watch_type: "Jaga Darat", old_watch_personnel_id: oldP.id, new_watch_personnel_id: newP.id, old_watch_name: oldP.full_name, old_watch_rank: oldP.rank_title,
      old_watch_nrp: oldP.nrp, new_watch_name: newP.full_name, new_watch_rank: newP.rank_title, new_watch_nrp: newP.nrp,
      handover_notes: "Serah terima jaga berjalan lancar; inventaris pos jaga lengkap (demo)",
    };
    daily_watch_assignments.push(asg);
    if (d < 0) {
      const approved = d < -1;
      daily_watch_reports.push({
        id: uid(T.report, d + 7), unit_id: DEMO_UNIT_ID, duty_date: key, assignment_id: asg.id,
        report_data: {
          watch_assignment: { duty_role: asg.duty_role, watch_type: asg.watch_type, old_watch_name: asg.old_watch_name, old_watch_rank: asg.old_watch_rank, old_watch_nrp: asg.old_watch_nrp,
            new_watch_name: asg.new_watch_name, new_watch_rank: asg.new_watch_rank, new_watch_nrp: asg.new_watch_nrp, handover_notes: asg.handover_notes },
          activity_logs: activity_logs.filter(l => l.activity_date === key && l.category !== "C. UMUM").map(l => ({ activity_time: l.activity_time, title: l.title, description: l.description, category: l.category })),
          checklists: [],
        },
        additional_notes: approved ? "" : "Mohon pemeriksaan Komandan (demo)", created_by: r.officer_profile_id, status: approved ? "approved" : "submitted",
        approval_text: approved ? "APPROVED" : null, approved_by: approved ? ACC.komandan : null, approved_at: approved ? at(d + 1, "09:00") : null,
        created_at: at(d + 1, "08:00"), updated_at: at(d + 1, approved ? "09:00" : "08:00"), department_code: null,
      });
    }
  }

  /* papan Jaga Laut: kemarin dan hari ini */
  const sea_watch_rotations: DemoRow[] = [];
  [-1, 0].forEach((d, k) => {
    const key = day(d), shift = dayNumber(key) % 3;
    ["PH-MH", "PT-DH", "SH-LM"].forEach((w, i) => sea_watch_rotations.push({
      id: uid(T.rotation, k * 3 + i + 1), unit_id: DEMO_UNIT_ID, duty_date: key, watch_code: w, division: DIVISIONS[(i + shift) % 3],
      set_by: rosterFor(key).officer_profile_id, created_at: at(d, "06:30"), updated_at: at(d, "06:30"),
    }));
  });

  return {
    units, departments, profiles, personnel, inventory_items: items, stock_movements, maintenance_assets, maintenance_records,
    phst_daily_orders, phst_checklist_items, phst_commander_reviews, activity_logs, sea_watch_rotations, daily_watch_assignments, daily_watch_reports,
    checklists: [], checklist_items: [], checklist_runs: [], checklist_responses: [], phst_templates: [], phst_schedule_items: [],
    phst_execution_records: [], phst_verifications: [], audit_logs: [],
  };
}

/* =====================================================================================
   Pusat Arsip (demo): aturan bersama untuk proxy /api/demo (server), mesin offline demo/data.ts
   (browser) dan uji supabase/demo/test-archive.ts. Murni TypeScript (tanpa DOM/Node API).
   Demo saja: unggahan pengunjung maks. 4 MB, hanya PDF/Word/Excel/JPG/PNG (MIME + ekstensi + magic
   bytes), path '<DEMO_UNIT_ID>/<uuid>/<nama aman>', terhapus otomatis setelah 24 jam. Dokumen contoh
   (is_seed) berupa file statis /demo-docs/*.pdf dan tidak dapat dihapus.
   ===================================================================================== */
export const DEMO_ARCHIVE_BUCKET = "arsip-kapal";
export const DEMO_ARCHIVE_MAX_BYTES = 4 * 1024 * 1024;
export const DEMO_ARCHIVE_TTL_MS = 24 * 3600e3;
/** Unggahan per IP (proxy) atau per tab (offline) per jam. */
export const DEMO_ARCHIVE_UPLOADS_PER_HOUR = 20;
/** Batas global file pengunjung di bucket demo (dan total ukurannya, agar kuota Storage demo aman). */
export const DEMO_ARCHIVE_MAX_FILES = 300;
export const DEMO_ARCHIVE_MAX_TOTAL_BYTES = 750 * 1024 * 1024;
/** Masa berlaku tautan file bertanda (detik). */
export const DEMO_ARCHIVE_LINK_TTL_S = 60;
/** Ekstensi → MIME baku (satu-satunya jenis yang diterima di demo). */
export const DEMO_ARCHIVE_MIME: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};
/** Jenis yang boleh tampil di tab baru (selain itu selalu diunduh). */
export const DEMO_ARCHIVE_INLINE_EXT = ["pdf", "jpg", "jpeg", "png"];
export const DEMO_ARCHIVE_CATEGORIES = ["surat_masuk", "surat_keluar", "nota_dinas", "surat_perintah", "telegram",
  "laporan_kerusakan", "surat_pengajuan", "laporan", "phst_logbook", "lain_lain"] as const;
export const DEMO_ARCHIVE_CLASSIFICATIONS = ["biasa", "terbatas", "rahasia"] as const;
export const DEMO_ARCHIVE_MSG = {
  empty: "File kosong tidak dapat diunggah.",
  size: "Ukuran file melebihi batas demo 4 MB.",
  type: "Jenis file tidak diizinkan di demo (hanya PDF, Word, Excel, JPG, PNG).",
  mime: "Jenis file tidak sesuai dengan ekstensinya.",
  magic: "Isi file tidak sesuai dengan jenisnya (bukan PDF, Word, Excel, JPG atau PNG yang valid).",
  path: "Lokasi file arsip tidak valid.",
  budget: "Batas unggahan demo untuk perangkat ini tercapai (20 file per jam). Coba lagi nanti.",
  full: "Kapasitas arsip demo sedang penuh. Coba lagi setelah unggahan lama terhapus otomatis (24 jam).",
  exists: "File dengan lokasi yang sama sudah ada.",
  upsert: "File arsip tidak dapat ditimpa di demo.",
  missingFile: "File belum terunggah; unggah file sebelum menyimpan dokumen.",
  seed: "Dokumen contoh tidak dapat dihapus di demo.",
  notFound: "Dokumen tidak ditemukan atau sudah terhapus.",
  expired: "Tautan dokumen sudah kedaluwarsa. Buka lagi dari Pusat Arsip.",
  badLink: "Tautan dokumen tidak valid.",
  static: "Dokumen contoh dibuka langsung dari aplikasi.",
  bucket: "Dokumen tidak tersedia di demo.",
} as const;

const ARCHIVE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ARCHIVE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
/** storage_path dokumen contoh: file statis di src/public/demo-docs. */
export const DEMO_ARCHIVE_STATIC_RE = /^static:\/demo-docs\/[a-z0-9][a-z0-9-]{0,80}\.pdf$/;
const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** Ekstensi huruf kecil setelah titik terakhir ("" bila tidak ada). */
export function demoArchiveExt(name: string): string {
  const base = String(name).split("/").pop() || "";
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}
/** MIME baku untuk ekstensi yang diizinkan, atau null. */
export function demoArchiveMimeFor(name: string): string | null {
  const ext = demoArchiveExt(name);
  return /^[a-z]{3,4}$/.test(ext) && hasOwn(DEMO_ARCHIVE_MIME, ext) ? DEMO_ARCHIVE_MIME[ext] : null;
}
/** Path unggahan pengunjung: '<DEMO_UNIT_ID>/<uuid>/<nama aman berakhiran ekstensi yang diizinkan>'. */
export function demoArchivePathOk(path: unknown): path is string {
  if (typeof path !== "string" || path.length > 200) return false;
  const parts = path.split("/");
  if (parts.length !== 3 || parts[0] !== DEMO_UNIT_ID || !ARCHIVE_UUID_RE.test(parts[1])) return false;
  const name = parts[2];
  return ARCHIVE_NAME_RE.test(name) && !name.includes("..") && demoArchiveMimeFor(name) !== null;
}
/** MIME yang dikirim harus sama dengan MIME baku ekstensinya (alias JPEG lama diterima). */
export function demoArchiveMimeOk(name: string, mime: unknown): boolean {
  const want = demoArchiveMimeFor(name);
  if (!want || typeof mime !== "string") return false;
  const m = mime.split(";")[0].trim().toLowerCase();
  return m === want || (want === "image/jpeg" && (m === "image/jpg" || m === "image/pjpeg"));
}
const SIG: Record<string, number[]> = {
  pdf: [0x25, 0x50, 0x44, 0x46, 0x2d],                         // %PDF-
  png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],       // \x89PNG\r\n\x1a\n
  jpg: [0xff, 0xd8, 0xff], jpeg: [0xff, 0xd8, 0xff],
  docx: [0x50, 0x4b, 0x03, 0x04], xlsx: [0x50, 0x4b, 0x03, 0x04],               // ZIP (OOXML)
  doc: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], xls: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], // OLE2
};
/** Jumlah byte awal yang perlu dibaca untuk memeriksa magic bytes. */
export const DEMO_ARCHIVE_MAGIC_LEN = 8;
export function demoArchiveMagicOk(name: string, head: Uint8Array): boolean {
  const ext = demoArchiveExt(name);
  const sig = hasOwn(SIG, ext) ? SIG[ext] : null;
  return !!sig && head.length >= sig.length && sig.every((b, i) => head[i] === b);
}
/** Pemeriksaan file unggahan demo. Mengembalikan pesan penolakan (Bahasa Indonesia) atau null. */
export function demoArchiveCheckFile(f: { path: unknown; mime: unknown; size: number; head: Uint8Array }): string | null {
  if (typeof f.path !== "string") return DEMO_ARCHIVE_MSG.path;
  const name = f.path.split("/").pop() || "";
  if (!demoArchivePathOk(f.path)) return demoArchiveMimeFor(name) === null && /^[^/]+\/[^/]+\/[^/]+$/.test(f.path) ? DEMO_ARCHIVE_MSG.type : DEMO_ARCHIVE_MSG.path;
  if (!Number.isInteger(f.size) || f.size <= 0) return DEMO_ARCHIVE_MSG.empty;
  if (f.size > DEMO_ARCHIVE_MAX_BYTES) return DEMO_ARCHIVE_MSG.size;
  if (!demoArchiveMimeOk(name, f.mime)) return DEMO_ARCHIVE_MSG.mime;
  if (!demoArchiveMagicOk(name, f.head)) return DEMO_ARCHIVE_MSG.magic;
  return null;
}

/* Kolom yang boleh dikirim saat menyimpan baris arsip pengunjung (setelah normalisasi proxy). */
const ARCHIVE_ROW_KEYS = new Set(["unit_id", "title", "category", "doc_number", "doc_date", "department_code", "classification",
  "description", "storage_path", "file_name", "mime_type", "size_bytes", "uploaded_by"]);
const optStr = (v: unknown, max: number) => v === undefined || v === null || (typeof v === "string" && v.length <= max);
function validDate(v: unknown): boolean {
  if (v === undefined || v === null || v === "") return true;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(v + "T00:00:00Z");
  return !isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
}
/** Pemeriksaan baris archive_documents dari pengunjung demo. Pesan penolakan atau null. */
export function demoArchiveCheckRow(row: Record<string, unknown>): string | null {
  for (const k of Object.keys(row)) if (!ARCHIVE_ROW_KEYS.has(k)) return `Kolom "${k.slice(0, 40)}" tidak dapat disimpan pada arsip demo.`;
  if (row.unit_id !== DEMO_UNIT_ID) return "Dokumen arsip hanya dapat disimpan pada unit demo.";
  if (row.uploaded_by !== DEMO_USER_ID) return "Dokumen arsip demo selalu atas nama KABUZEN.";
  const title = typeof row.title === "string" ? row.title.trim() : "";
  if (title.length < 1 || title.length > 200) return "Judul dokumen wajib diisi (maks. 200 karakter).";
  if (typeof row.category !== "string" || !(DEMO_ARCHIVE_CATEGORIES as readonly string[]).includes(row.category)) return "Kategori dokumen tidak valid.";
  if (!optStr(row.doc_number, 100)) return "Nomor surat maksimal 100 karakter.";
  if (!validDate(row.doc_date)) return "Tanggal dokumen tidak valid.";
  if (!(row.department_code === undefined || row.department_code === null || row.department_code === ""
    || (typeof row.department_code === "string" && ["OPS", "SIN", "EKA", "LOG"].includes(row.department_code)))) return "Departemen tidak valid.";
  if (!(row.classification === undefined || (typeof row.classification === "string" && (DEMO_ARCHIVE_CLASSIFICATIONS as readonly string[]).includes(row.classification)))) return "Sifat dokumen tidak valid.";
  if (!optStr(row.description, 2000)) return "Keterangan maksimal 2000 karakter.";
  if (!demoArchivePathOk(row.storage_path)) return DEMO_ARCHIVE_MSG.path;
  if (typeof row.file_name !== "string" || !row.file_name.trim() || row.file_name.length > 255 || /[\u0000-\u001f\u007f]/.test(row.file_name)) return "Nama file tidak valid.";
  if (!(row.mime_type === undefined || row.mime_type === null || demoArchiveMimeOk(row.storage_path, row.mime_type))) return DEMO_ARCHIVE_MSG.mime;
  const size = row.size_bytes;
  if (typeof size !== "number" || !Number.isInteger(size) || size <= 0) return DEMO_ARCHIVE_MSG.empty;
  if (size > DEMO_ARCHIVE_MAX_BYTES) return DEMO_ARCHIVE_MSG.size;
  return null;
}

/* >>> ARSIP SEED: dibuat otomatis oleh supabase/demo/gen-demo-docs.mjs; jangan diedit manual. */
export const DEMO_ARCHIVE_SEED: ReadonlyArray<Readonly<DemoRow>> = [
  { id: "6440d3a0-0014-4000-8000-000000000001", unit_id: DEMO_UNIT_ID, title: "Surat Masuk: Pemberitahuan Jadwal Docking Tahunan (demo)", category: "surat_masuk", doc_number: "SM/031/XI/2026-DEMO", doc_date: "2026-11-03", department_code: null, classification: "biasa", description: "Contoh surat masuk dari fasilitas pemeliharaan (fiktif).", storage_path: "static:/demo-docs/surat-masuk-jadwal-docking-demo.pdf", file_name: "surat-masuk-jadwal-docking-demo.pdf", mime_type: "application/pdf", size_bytes: 3438, uploaded_by: DEMO_USER_ID, uploaded_by_name: "KABUZEN", created_at: "2026-11-03T02:12:00.000Z", is_seed: true, expires_at: null },
  { id: "6440d3a0-0014-4000-8000-000000000002", unit_id: DEMO_UNIT_ID, title: "Surat Keluar: Permintaan Dukungan Air Tawar (demo)", category: "surat_keluar", doc_number: "SK/112/XI/2026-DEMO", doc_date: "2026-11-07", department_code: "LOG", classification: "biasa", description: "Contoh surat keluar Departemen Logistik (fiktif).", storage_path: "static:/demo-docs/surat-keluar-dukungan-air-tawar-demo.pdf", file_name: "surat-keluar-dukungan-air-tawar-demo.pdf", mime_type: "application/pdf", size_bytes: 3276, uploaded_by: DEMO_USER_ID, uploaded_by_name: "KABUZEN", created_at: "2026-11-07T03:05:00.000Z", is_seed: true, expires_at: null },
  { id: "6440d3a0-0014-4000-8000-000000000003", unit_id: DEMO_UNIT_ID, title: "Nota Dinas: Pelaksanaan Latihan Peran Kebakaran (demo)", category: "nota_dinas", doc_number: "ND/045/XI/2026-DEMO", doc_date: "2026-11-10", department_code: "OPS", classification: "biasa", description: "Contoh nota dinas Departemen Operasi (fiktif).", storage_path: "static:/demo-docs/nota-dinas-latihan-peran-kebakaran-demo.pdf", file_name: "nota-dinas-latihan-peran-kebakaran-demo.pdf", mime_type: "application/pdf", size_bytes: 3359, uploaded_by: DEMO_USER_ID, uploaded_by_name: "KABUZEN", created_at: "2026-11-10T01:40:00.000Z", is_seed: true, expires_at: null },
  { id: "6440d3a0-0014-4000-8000-000000000004", unit_id: DEMO_UNIT_ID, title: "Laporan Kerusakan: Pompa Pendingin Mesin Induk Kanan (demo)", category: "laporan_kerusakan", doc_number: "LK/019/XI/2026-DEMO", doc_date: "2026-11-14", department_code: "SIN", classification: "biasa", description: "Contoh laporan kerusakan Departemen Mesin (fiktif).", storage_path: "static:/demo-docs/laporan-kerusakan-pompa-pendingin-demo.pdf", file_name: "laporan-kerusakan-pompa-pendingin-demo.pdf", mime_type: "application/pdf", size_bytes: 3409, uploaded_by: DEMO_USER_ID, uploaded_by_name: "KABUZEN", created_at: "2026-11-14T07:25:00.000Z", is_seed: true, expires_at: null },
  { id: "6440d3a0-0014-4000-8000-000000000005", unit_id: DEMO_UNIT_ID, title: "Surat Pengajuan: Suku Cadang Radio VHF (demo)", category: "surat_pengajuan", doc_number: "SP/027/XI/2026-DEMO", doc_date: "2026-11-18", department_code: "EKA", classification: "biasa", description: "Contoh surat pengajuan Departemen Elektronika (fiktif).", storage_path: "static:/demo-docs/surat-pengajuan-suku-cadang-radio-demo.pdf", file_name: "surat-pengajuan-suku-cadang-radio-demo.pdf", mime_type: "application/pdf", size_bytes: 3287, uploaded_by: DEMO_USER_ID, uploaded_by_name: "KABUZEN", created_at: "2026-11-18T04:10:00.000Z", is_seed: true, expires_at: null },
  { id: "6440d3a0-0014-4000-8000-000000000006", unit_id: DEMO_UNIT_ID, title: "Telegram: Perubahan Jadwal Patroli (demo)", category: "telegram", doc_number: "TG/0088/XI/2026-DEMO", doc_date: "2026-11-21", department_code: "OPS", classification: "terbatas", description: "Contoh telegram dengan sifat Terbatas (fiktif).", storage_path: "static:/demo-docs/telegram-perubahan-jadwal-patroli-demo.pdf", file_name: "telegram-perubahan-jadwal-patroli-demo.pdf", mime_type: "application/pdf", size_bytes: 3112, uploaded_by: DEMO_USER_ID, uploaded_by_name: "KABUZEN", created_at: "2026-11-21T09:45:00.000Z", is_seed: true, expires_at: null },
  { id: "6440d3a0-0014-4000-8000-000000000007", unit_id: DEMO_UNIT_ID, title: "Laporan Bulanan Logistik Oktober 2026 (demo)", category: "laporan", doc_number: "LAP/010/XI/2026-DEMO", doc_date: "2026-11-02", department_code: "LOG", classification: "biasa", description: "Contoh laporan bulanan Departemen Logistik (fiktif).", storage_path: "static:/demo-docs/laporan-bulanan-logistik-demo.pdf", file_name: "laporan-bulanan-logistik-demo.pdf", mime_type: "application/pdf", size_bytes: 3346, uploaded_by: DEMO_USER_ID, uploaded_by_name: "KABUZEN", created_at: "2026-11-02T06:30:00.000Z", is_seed: true, expires_at: null },
];
/* <<< ARSIP SEED */

/* =====================================================================================
   Versi 2.1.5 (demo): Laporan Kesiapan, Perintah Malam, Pengumuman, Pasang Surut & Arus. (Rencana Bekal Ulang dan
   Rakit Penolong dihapus di Versi 2.1.6 — keputusan pemilik: fitur dan tabelnya tidak dipakai lagi; database demo:
   supabase/demo/v216.sql.) Seluruh isi FIKTIF dan bertanda "(demo)". Tidak ada data sensor onboard yang tersimpan:
   vessel_sensor_readings selalu kosong di demo. Haluan gyro, kedalaman dan cuaca di layar demo berasal dari
   simulasi kalimat NMEA di memori (src/app/nmeaSim.ts, berlabel "SIMULASI NMEA"), tidak pernah disimpan.
   Isi dan aturan sama dengan supabase/demo/v215.sql (public.demo_ensure_v215, versi akhir di v217.sql — Versi 2.1.7:
   laporan contoh hari ini yang diajukan/Diketahui Komandan semuanya "siap", lihat DEMO_READINESS_SIN_SUMMARY):
     - Laporan Kesiapan tingkat departemen kemarin dan hari ini untuk OPS/SIN/EKA/LOG (draf, diajukan, diketahui
       Komandan), ditambah laporan divisi hari ini menurut struktur organisasi (src/app/orgDivisions.ts):
       OPS Senbah + Navkom, SIN MPK + MB, LOG Minlog (draf/diajukan); EKA tanpa divisi;
       snapshot dihitung dari kerusakan terbuka dan stok di bawah minimum (sama dengan trigger snapshot);
     - satu Perintah Malam terbit untuk hari ini + tanda baca tiga awak;
     - tiga pengumuman;
     - pasang surut & arus hari ini dan besok, sumber "Tabel contoh (demo)".
   Akun pelaku memakai akun demo yang sudah ada (Komandan = data asli dari pemilik; tidak diubah).
   ===================================================================================== */
export const DEMO_V215_TABLES = ["readiness_reports", "night_orders", "night_order_acks", "crew_notices", "tide_entries",
  "vessel_sensor_readings"] as const;
export type DemoV215Table = (typeof DEMO_V215_TABLES)[number];

/** Aturan daftar izin bersama untuk proxy /api/demo (route.ts) dan mesin offline (demo/data.ts).
    m: G=GET H=HEAD P=POST U=PATCH D=DELETE. required/optional = kolom pelaku yang dipaksa KABUZEN;
    strip = kolom yang selalu diisi trigger (dibuang dari body POST/PATCH); deleteFilters = filter eq tambahan
    yang boleh menyertai DELETE id=eq.<uuid> (UI mengirim mis. status=eq.draft).
    Versi 2.1.7: patchOnly = satu-satunya kolom yang boleh ada di body PATCH (setelah kolom strip dibuang; kolom lain
    → 400 demoPatchColumnMsg); patchByUnit = PATCH boleh tanpa id=eq.<uuid> karena tabel itu berisi tepat satu baris
    per unit dan unit selalu dipaksa ke unit demo. */
export type DemoV215Spec = {
  m: string; required?: string[]; optional?: string[]; strip?: string[]; maxRows?: number; deleteFilters?: string[]; updatedAt?: boolean;
  patchOnly?: string[]; patchByUnit?: boolean;
};
export const DEMO_V215_SPECS: Readonly<Record<DemoV215Table, DemoV215Spec>> = {
  readiness_reports: {
    m: "GHPUD", required: ["created_by"], deleteFilters: ["status"], updatedAt: true,
    strip: ["snapshot", "created_by_name", "created_at", "updated_at", "submitted_by", "submitted_by_name", "submitted_at",
      "acknowledged_by", "acknowledged_by_name", "acknowledged_at", "is_seed"],
  },
  night_orders: {
    m: "GHPUD", required: ["created_by"], optional: ["issued_by"], deleteFilters: ["status"], updatedAt: true,
    strip: ["created_by_name", "created_at", "updated_at", "issued_at", "issued_by_name", "is_seed"],
  },
  night_order_acks: { m: "GHP", required: ["user_id"], strip: ["user_name", "acknowledged_at", "is_seed"] },
  crew_notices: { m: "GHPD", required: ["posted_by"], strip: ["posted_by_name", "created_at", "is_seed"] },
  tide_entries: { m: "GHPD", required: ["created_by"], maxRows: 200, strip: ["created_by_name", "created_at", "is_seed"] },
  /* hanya baca dan selalu kosong di demo; tidak ada penulisan dan fungsi ingest tidak pernah dibuka */
  vessel_sensor_readings: { m: "GH" },
};
/** Pesan bersama (mesin offline dan trigger database demo). */
export const DEMO_V215_MSG = { seed: "Data contoh tidak dapat dihapus di demo." } as const;

/* 0x19–0x1b dipakai Rencana Bekal Ulang / baris rencana / Rakit Penolong sampai Versi 2.1.5 (dihapus); jangan dipakai ulang. */
const T215 = { readiness: 0x15, night: 0x16, ack: 0x17, notice: 0x18, tide: 0x1c };
const nameOf = (rows: DemoRow[] | undefined, id: string | null | undefined): string | null => {
  const p = (rows || []).find(x => x.id === id);
  return p ? rankName(p.rank_title, String(p.full_name ?? "")) || null : null;
};
const num215 = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** Snapshot Laporan Kesiapan saat diajukan — sama dengan private.snapshot_readiness_report (produksi) dan versi demo:
    kerusakan terbuka (reported/in_progress, dibuat paling lambat takenAt) menurut departemen aset (bila kosong: departemen laporan), dan barang
    aktif departemen dengan minimum_stock > 0 dan stok siap < minimum (kelas V tidak pernah disalin), maks. 20,
    rasio stok/minimum terkecil lebih dulu. */
export function demoReadinessSnapshot(db: Record<string, DemoRow[]>, unitId: string, dept: string, takenAt: string): DemoRow {
  const assets = new Map((db.maintenance_assets || []).map(a => [a.id, a]));
  const openFaults = (db.maintenance_records || []).filter(r => {
    if (r.unit_id !== unitId || (r.status !== "reported" && r.status !== "in_progress")) return false;
    if (r.created_at && Date.parse(r.created_at) > Date.parse(takenAt)) return false;   // contoh dengan waktu lampau: hanya yang sudah ada saat itu
    const a = r.asset_id ? assets.get(r.asset_id) : undefined;
    return (a && a.department_code != null ? a.department_code : r.department_code) === dept;
  }).length;
  const low = (db.inventory_items || []).filter(i => {
    const min = num215(i.minimum_stock), stock = num215(i.stock_ready);
    return i.unit_id === unitId && i.department_code === dept && i.is_active !== false && min !== null && min > 0
      && stock !== null && stock < min && String(i.supply_class ?? "") !== "V";
  }).map(i => ({ i, ratio: Number(i.stock_ready) / Number(i.minimum_stock) }))
    .sort((a, b) => a.ratio - b.ratio || (String(a.i.item_code ?? "") < String(b.i.item_code ?? "") ? -1 : String(a.i.item_code ?? "") > String(b.i.item_code ?? "") ? 1 : 0));
  return {
    taken_at: takenAt, open_faults: openFaults, low_stock_total: low.length,
    low_stock: low.slice(0, 20).map(({ i }) => ({ item_code: i.item_code ?? null, item_name: i.item_name ?? null, stock: Number(i.stock_ready), min: Number(i.minimum_stock), uom: i.unit_of_measure ?? null })),
  };
}

type DemoAspect = "siap" | "siap_terbatas" | "tidak_siap";
type ReadyDef = {
  d: -1 | 0; dept: "OPS" | "SIN" | "EKA" | "LOG"; status: "draft" | "diajukan" | "diketahui"; p: DemoAspect; m: DemoAspect; l: DemoAspect;
  by: string; t: string; sub?: [string, string]; ack?: [string, string, string | null]; summary: string;
  /** Divisi (ejaan baku src/app/orgDivisions.ts); tanpa = tingkat departemen. */
  division?: string;
};
/** Versi 2.1.7 (keputusan pemilik 30 Nov 2026: "simulasikan bahwa status kapal adalah SIAP"): laporan contoh HARI INI
    yang sudah diajukan atau Diketahui Komandan semuanya "siap" pada ketiga aspek, sehingga "Status Kesiapan Kapal" di
    Dasbor (tingkat terburuk laporan hari ini yang Diketahui Komandan) dan ubin "Kesiapan Kapal" (laporan hari ini yang
    sudah diajukan) sama-sama SIAP. Draf hari ini boleh "siap_terbatas" (rantai divisi → departemen → Komandan tetap
    terlihat), tidak ada yang "tidak_siap". Teks SIN hari ini (ringkasan + Catatan Komandan) diganti karena teks lama
    menyatakan Mesin utama 2 tidak dapat dioperasikan. Sama persis dengan supabase/demo/v217.sql. */
export const DEMO_READINESS_SIN_SUMMARY =
  "Mesin utama 1–3 dan generator siap dioperasikan. Pemeriksaan dudukan dan kopling Mesin utama 2 berlanjut sesuai jadwal perawatan. (demo)";
export const DEMO_READINESS_SIN_NOTE = "Laporkan hasil pemeriksaan dudukan dan kopling Mesin utama 2 kepada Komandan. (demo)";
/** Sama dengan daftar VALUES pada public.demo_ensure_v215 (versi akhir di supabase/demo/v217.sql). */
const READINESS_DEFS: ReadyDef[] = [
  { d: -1, dept: "OPS", status: "diketahui", p: "siap", m: "siap", l: "siap", by: ACC.dimas, t: "07:05", sub: [ACC.dimas, "07:20"], ack: [ACC.komandan, "08:10", null],
    summary: "Personel lengkap. Senjata dan sekoci siap; karat ringan pada dudukan Meriam 30 MM dijadwalkan perawatan. (demo)" },
  { d: -1, dept: "SIN", status: "diketahui", p: "siap", m: "siap", l: "siap", by: ACC.rizky, t: "07:10", sub: [ACC.rizky, "07:25"],
    ack: [ACC.komandan, "08:12", "Lanjutkan perawatan berkala generator sesuai jadwal. (demo)"],
    summary: "Mesin utama 1–3 dan generator siap. Kebocoran kecil Generator 2 sudah diperbaiki. (demo)" },
  { d: -1, dept: "EKA", status: "diketahui", p: "siap", m: "siap", l: "siap", by: ACC.fajar, t: "07:00", sub: [ACC.yoga, "07:30"], ack: [ACC.komandan, "08:14", null],
    summary: "Peralatan navigasi dan komunikasi siap. SATCOM melemah saat cuaca buruk (ditunda, menunggu suku cadang). (demo)" },
  { d: -1, dept: "LOG", status: "diajukan", p: "siap_terbatas", m: "siap", l: "siap_terbatas", by: ACC.bagus, t: "07:15", sub: [ACC.kabuzen, "09:05"],
    summary: "Dua awak logistik sedang cuti. Tangki HSD perlu diisi ulang; bahan makanan cukup. (demo)" },
  { d: 0, dept: "OPS", status: "diajukan", p: "siap", m: "siap", l: "siap", by: ACC.dimas, t: "07:05", sub: [ACC.dimas, "07:20"],
    summary: "Personel lengkap. Meriam 30 MM menunggu perawatan dudukan; senapan mesin dan peluncur roket siap. (demo)" },
  { d: 0, dept: "SIN", status: "diketahui", p: "siap", m: "siap", l: "siap", by: ACC.rizky, t: "07:10", sub: [ACC.rizky, "07:25"],
    ack: [ACC.komandan, "08:15", DEMO_READINESS_SIN_NOTE],
    summary: DEMO_READINESS_SIN_SUMMARY },
  { d: 0, dept: "EKA", status: "draft", p: "siap", m: "siap_terbatas", l: "siap", by: ACC.fajar, t: "07:00",
    summary: "Radar navigasi berkedip pada skala 12 NM; radar kedua siap. (demo)" },
  { d: 0, dept: "LOG", status: "draft", p: "siap_terbatas", m: "siap", l: "siap_terbatas", by: ACC.bagus, t: "07:15",
    summary: "Dua awak logistik sedang cuti. Pengisian ulang HSD sedang dijadwalkan. (demo)" },
  /* laporan divisi hari ini (struktur organisasi tetap; hanya singkatan resmi, tanpa kepanjangan) */
  { d: 0, dept: "OPS", division: "Senbah", status: "diajukan", p: "siap", m: "siap", l: "siap", by: ACC.dimas, t: "06:40", sub: [ACC.dimas, "06:55"],
    summary: "Laporan Divisi Senbah: personel lengkap; satu peralatan divisi menunggu perawatan berkala. (demo)" },
  { d: 0, dept: "OPS", division: "Navkom", status: "draft", p: "siap", m: "siap", l: "siap", by: ACC.dimas, t: "06:45",
    summary: "Laporan Divisi Navkom: personel dan peralatan divisi siap. (demo)" },
  { d: 0, dept: "SIN", division: "MPK", status: "diajukan", p: "siap", m: "siap", l: "siap", by: ACC.rizky, t: "06:50", sub: [ACC.rizky, "07:00"],
    summary: "Laporan Divisi MPK: satu peralatan divisi dalam perbaikan; peralatan cadangan siap dipakai. (demo)" },
  { d: 0, dept: "SIN", division: "MB", status: "draft", p: "siap_terbatas", m: "siap", l: "siap", by: ACC.rizky, t: "06:55",
    summary: "Laporan Divisi MB: satu awak divisi sedang cuti; tugas jaga ditutup awak lain. (demo)" },
  { d: 0, dept: "LOG", division: "Minlog", status: "diajukan", p: "siap", m: "siap", l: "siap", by: ACC.bagus, t: "07:00", sub: [ACC.kabuzen, "07:30"],
    summary: "Laporan Divisi Minlog: bahan makanan cukup; beberapa barang menunggu pengadaan. (demo)" },
];
/* Versi 2.1.7: butir 3 selaras dengan Status Kesiapan Kapal demo SIAP (sebelumnya "Mesin utama 2 dalam perbaikan …").
   Sama persis dengan demo_ensure_v215() dan blok $night$ di supabase/demo/v217.sql. */
export const DEMO_NIGHT_ORDER_BODY = [
  "1. Kapal sandar di dermaga; tali tambat dan ganjal diperiksa setiap 2 jam oleh Bintara Jaga.",
  "2. Perwira Jaga memantau cuaca; bila angin di atas 20 knot, tambah tali tambat dan laporkan kepada Komandan.",
  "3. Mesin utama dan generator siap; menghidupkan atau menguji mesin hanya dengan izin Kadep Mesin dan dilaporkan kepada Perwira Jaga.",
  "4. Bangunkan Komandan bila ada tamu dinas, perintah baru dari pangkalan, atau keadaan darurat.",
  "(Perintah Malam contoh — demo)",
].join("\n");
const NIGHT_ACKS: Array<[string, string]> = [[ACC.dimas, "18:20"], [ACC.rizky, "18:35"], [ACC.bagus, "19:05"]];
const NOTICES: Array<{ n: number; d: number; t: string; by: string; priority: "biasa" | "penting"; title: string; body: string }> = [
  { n: 1, d: -1, t: "16:00", by: ACC.komandan, priority: "penting", title: "Latihan peran kebakaran (demo)",
    body: "Latihan peran kebakaran dilaksanakan pukul 09.00 WIB di geladak utama. Seluruh awak hadir sesuai kartu peran masing-masing. (demo)" },
  { n: 2, d: -2, t: "10:30", by: ACC.rizky, priority: "biasa", title: "Pemeriksaan kesehatan berkala (demo)",
    body: "Pemeriksaan kesehatan berkala di ruang kesehatan pukul 10.00–12.00 WIB, bergiliran per departemen. (demo)" },
  { n: 3, d: 0, t: "08:00", by: ACC.kabuzen, priority: "biasa", title: "Pengisian air tawar (demo)",
    body: "Pengisian air tawar dari darat direncanakan sore ini. Bintara Jaga menyiapkan selang dan mencatat angka sounding sebelum dan sesudah pengisian. (demo)" },
];
export const DEMO_TIDE_STATION = "Dermaga contoh (demo)";
export const DEMO_TIDE_SOURCE = "Tabel contoh (demo) — bukan data pasang surut resmi";
/** Pola pasang surut contoh per tanggal: waktu bergeser 50 menit per hari (siklus 15 hari). Sama dengan v215.sql. */
const TIDE_BASE: Array<{ t: string; kind: "pasang" | "surut" | "arus"; h: number | null; spd: number | null; dir: number | null }> = [
  { t: "03:10", kind: "pasang", h: 1.6, spd: null, dir: null },
  { t: "09:25", kind: "surut", h: 0.4, spd: null, dir: null },
  { t: "12:00", kind: "arus", h: null, spd: 1.2, dir: 45 },
  { t: "15:40", kind: "pasang", h: 1.5, spd: null, dir: null },
  { t: "21:55", kind: "surut", h: 0.5, spd: null, dir: null },
];
export function demoTideRows(dateKey: string): Array<{ entry_time: string; kind: string; height_m: number | null; current_speed_kn: number | null; current_dir_deg: number | null }> {
  const shift = (((dayNumber(dateKey) % 15) + 15) % 15) * 50;
  return TIDE_BASE.map(b => {
    const [h, m] = b.t.split(":").map(Number), mins = (h * 60 + m + shift) % 1440;
    return { entry_time: `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}:00`, kind: b.kind, height_m: b.h, current_speed_kn: b.spd, current_dir_deg: b.dir };
  }).sort((a, b) => (a.entry_time < b.entry_time ? -1 : a.entry_time > b.entry_time ? 1 : 0));
}

/** Dataset demo Versi 2.1.5 untuk mesin offline, relatif terhadap nowMs, memakai dataset dasar (buildDemoDataset)
    untuk nama akun dan snapshot kesiapan. Id tetap: 6440d3a0-0015…0018-… dan 6440d3a0-001c-…. */
export function buildDemoV215Dataset(nowMs: number, base: Record<string, DemoRow[]>): Record<DemoV215Table, DemoRow[]> {
  const today0 = wibDayStart(nowMs);
  const day = (off: number) => wibDateKey(today0 + off * DAY);
  const at = (off: number, hhmm: string, plusMin = 0) => {
    const [h, m] = hhmm.split(":").map(Number);
    return new Date(Math.min(today0 + off * DAY + ((h * 60 + m + plusMin) * 60000), nowMs)).toISOString();
  };
  const P = base.profiles || [];
  const name = (id: string) => nameOf(P, id);

  const readiness_reports: DemoRow[] = READINESS_DEFS.map((r, i) => {
    const created = at(r.d, r.t), submitted = r.sub && r.status !== "draft" ? at(r.d, r.sub[1]) : null;
    const acked = r.ack && r.status === "diketahui" ? at(r.d, r.ack[1]) : null;
    return {
      id: uid(T215.readiness, i + 1), unit_id: DEMO_UNIT_ID, report_date: day(r.d), department_code: r.dept, division: r.division ?? null,
      personel_status: r.p, materiil_status: r.m, logistik_status: r.l, summary: r.summary,
      snapshot: submitted ? demoReadinessSnapshot(base, DEMO_UNIT_ID, r.dept, submitted) : null, status: r.status,
      created_by: r.by, created_by_name: name(r.by), created_at: created, updated_at: acked ?? submitted ?? created,
      submitted_by: submitted ? r.sub![0] : null, submitted_by_name: submitted ? name(r.sub![0]) : null, submitted_at: submitted,
      acknowledged_by: acked ? r.ack![0] : null, acknowledged_by_name: acked ? name(r.ack![0]) : null, acknowledged_at: acked,
      commander_note: acked ? r.ack![2] : null, is_seed: true,
    };
  });

  const orderId = uid(T215.night, 1), issuedAt = at(0, "18:00");
  const night_orders: DemoRow[] = [{
    id: orderId, unit_id: DEMO_UNIT_ID, order_date: day(0), body: DEMO_NIGHT_ORDER_BODY, status: "terbit",
    created_by: ACC.komandan, created_by_name: name(ACC.komandan), created_at: at(0, "17:40"), updated_at: issuedAt,
    issued_at: issuedAt, issued_by: ACC.komandan, issued_by_name: name(ACC.komandan), is_seed: true,
  }];
  const night_order_acks: DemoRow[] = NIGHT_ACKS.map(([who, t], i) => ({
    id: uid(T215.ack, i + 1), order_id: orderId, unit_id: DEMO_UNIT_ID, user_id: who, user_name: name(who), acknowledged_at: at(0, t), is_seed: true,
  }));

  const crew_notices: DemoRow[] = NOTICES.map(n => ({
    id: uid(T215.notice, n.n), unit_id: DEMO_UNIT_ID, title: n.title, body: n.body, priority: n.priority, posted_by: n.by, posted_by_name: name(n.by),
    created_at: at(n.d, n.t), expires_at: null, is_seed: true,
  }));

  const tide_entries: DemoRow[] = [];
  [0, 1].forEach(off => demoTideRows(day(off)).forEach((t, i) => tide_entries.push({
    id: uid(T215.tide, off * 10 + i + 1), unit_id: DEMO_UNIT_ID, station: DEMO_TIDE_STATION, entry_date: day(off), ...t,
    source_ref: DEMO_TIDE_SOURCE, notes: null, created_by: ACC.dimas, created_by_name: name(ACC.dimas), created_at: at(-1, "15:00", i), is_seed: true,
  })));

  return { readiness_reports, night_orders, night_order_acks, crew_notices, tide_entries, vessel_sensor_readings: [] };
}

/* =====================================================================================
   Versi 2.1.7 (demo): Papan Komando — public.command_board, satu baris per unit (keputusan pemilik 30 Nov 2026).
   - Status OPERASI/BINPANG di bawah "Status Kesiapan Kapal": dua baris tetap "OPERASI : <nama operasi>" dan
     "BINPANG", tepat satu yang menyala. Pengaturan komando manual oleh Komandan/Admin, TIDAK diturunkan dari kondisi
     kapal. Nama operasi saat ini dari pemilik: "Laskar Sakti-26".
   - Perintah Khusus: perintah tambahan Komandan (bukan per departemen) yang berlaku terus sampai diubah. Isi contoh
     FIKTIF bertanda "(demo)".
   Kolom, CHECK dan perilaku trigger sama dengan migrasi produksi supabase/migrations/20261130150000_v217_command_board.sql
   (database demo: supabase/demo/v217.sql; isi contoh identik dengan public.demo_ensure_v215() di file itu).
   Proxy /api/demo dan mesin offline: GET/HEAD dan PATCH saja (tanpa POST/DELETE); PATCH hanya kolom operation_mode,
   operation_name, special_order (kolom yang diisi trigger dibuang, kolom lain ditolak); unit selalu unit demo; pelaku
   KABUZEN (admin) sehingga pengunjung dapat mencoba tombol "Ubah".
   ===================================================================================== */
export const DEMO_V217_TABLES = ["command_board"] as const;
export type DemoV217Table = (typeof DEMO_V217_TABLES)[number];
/** Kolom yang selalu diisi trigger guard_command_board (nilai dari klien diabaikan) — dibuang dari body PATCH. */
const COMMAND_BOARD_TRIGGER_COLUMNS = [
  "mode_updated_by", "mode_updated_by_name", "mode_updated_at", "special_order_updated_by", "special_order_updated_by_name",
  "special_order_updated_at", "created_at", "updated_at",
];
export const DEMO_V217_SPECS: Readonly<Record<DemoV217Table, DemoV215Spec>> = {
  command_board: { m: "GHU", strip: COMMAND_BOARD_TRIGGER_COLUMNS, patchOnly: ["operation_mode", "operation_name", "special_order"], patchByUnit: true },
};
/** Pesan bila body PATCH memuat kolom di luar patchOnly (proxy dan mesin offline). */
export const demoPatchColumnMsg = (column: string) => `Kolom "${String(column).slice(0, 40)}" tidak dapat diubah di demo.`;
/** Pesan trigger guard_command_board (sama dengan migrasi produksi; dipakai mesin offline). */
export const DEMO_COMMAND_BOARD_MSG = {
  signIn: "Papan Komando memerlukan akun yang sedang masuk.",
  role: "Status operasi dan Perintah Khusus hanya dapat diubah oleh Komandan atau Admin.",
  ownUnit: "Papan Komando hanya dapat diisi untuk unit Anda sendiri.",
  notOwnUnit: "Papan Komando ini bukan milik unit Anda.",
  mode: "Pilih status OPERASI atau BINPANG.",
  nameRequired: "Nama operasi wajib diisi bila status OPERASI.",
  nameLength: "Nama operasi maksimal 120 karakter.",
  orderLength: "Perintah Khusus maksimal 4000 karakter.",
} as const;
/** Nama operasi saat ini — dari pemilik (30 Nov 2026), sama dengan seed migrasi produksi. */
export const DEMO_OPERATION_NAME = "Laskar Sakti-26";
/** Perintah Khusus contoh (FIKTIF). Sama persis dengan supabase/demo/v217.sql. */
export const DEMO_SPECIAL_ORDER =
  "Tingkatkan pengamatan di alur pelayaran dan laporkan setiap kontak kapal yang tidak dikenal kepada Perwira Jaga dan Komandan. "
  + "Disiplin komunikasi radio tetap berlaku sampai perintah ini diubah. (demo)";
/** Id tetap baris papan unit demo (0x15–0x1c dipakai tabel 2.1.5; 0x19–0x1b tidak dipakai ulang). */
export const DEMO_COMMAND_BOARD_ID = uid(0x1d, 1);

/** Dataset demo Versi 2.1.7 untuk mesin offline: papan unit demo diatur akun Komandan demo kemarin (status 08.00 WIB,
    Perintah Khusus 08.30 WIB), sama dengan public.demo_ensure_v215() di supabase/demo/v217.sql. */
export function buildDemoV217Dataset(nowMs: number, base: Record<string, DemoRow[]>): Record<DemoV217Table, DemoRow[]> {
  const today0 = wibDayStart(nowMs);
  const at = (off: number, hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number);
    return new Date(Math.min(today0 + off * DAY + (h * 60 + m) * 60000, nowMs)).toISOString();
  };
  const kmdName = nameOf(base.profiles, ACC.komandan);
  const kmd = kmdName ? ACC.komandan : null;
  const modeAt = at(-1, "08:00"), orderAt = at(-1, "08:30");
  return {
    command_board: [{
      id: DEMO_COMMAND_BOARD_ID, unit_id: DEMO_UNIT_ID, operation_mode: "operasi", operation_name: DEMO_OPERATION_NAME,
      special_order: DEMO_SPECIAL_ORDER, mode_updated_by: kmd, mode_updated_by_name: kmdName, mode_updated_at: modeAt,
      special_order_updated_by: kmd, special_order_updated_by_name: kmdName, special_order_updated_at: orderAt,
      created_at: modeAt, updated_at: orderAt,
    }],
  };
}

/* =====================================================================================
   Versi 2.1.8 (demo): ubah nama akun dan pangkat — RPC public.admin_update_account_identity(p_profile_id, p_full_name,
   p_rank_title). Pemilik (30 Nov 2026): "Di web maupun di aplikasi, nama akun dan pangkat dapat di edit oleh admin, kalau
   di web oleh user yang aktif pakai web nya". Di web demo pengguna aktif = KABUZEN (admin di data demo), jadi RPC yang
   sama berlaku lewat proxy /api/demo (database demo: supabase/demo/v218.sql) dan mesin offline (?demo=local); data demo
   bersama seperti ubahan demo lain. Aturan, urutan pemeriksaan, SQLSTATE dan pesan sama dengan migrasi produksi
   supabase/migrations/20261130160000_v218_account_identity.sql:
     42501 bukan Admin aktif (dengan unit) → P0002 akun bukan di unit yang sama → 22023 nama (2–120 karakter setelah
     dirapikan) → 22023 pangkat (≤ 60; kosong → null). Hanya full_name, rank_title, updated_at yang berubah.
   Proxy dan mesin offline juga memeriksa BENTUK argumen (demoAccountIdentityArgsError) sebelum aturan di atas.
   ===================================================================================== */
export const DEMO_ACCOUNT_IDENTITY_RPC = "admin_update_account_identity";
export const DEMO_ACCOUNT_IDENTITY_ARGS = ["p_profile_id", "p_full_name", "p_rank_title"] as const;
/** Pesan fungsi database (sama persis di migrasi produksi, supabase/demo/v218.sql dan mesin offline). */
export const DEMO_ACCOUNT_IDENTITY_MSG = {
  role: "Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.",
  notFound: "Akun tidak ditemukan di satuan ini.",
  name: "Nama akun wajib diisi (2–120 karakter).",
  rank: "Pangkat maksimal 60 karakter.",
} as const;
/** Pesan bentuk argumen (proxy dan mesin offline; tidak pernah sampai ke database). */
export const DEMO_ACCOUNT_IDENTITY_ARGS_MSG = {
  keys: "Argumen fungsi tidak sesuai.",
  shape: "Argumen ubah nama dan pangkat tidak valid.",
} as const;
/** \s pada regexp PostgreSQL di database ALNAV (UTF8, en_US.UTF-8; diperiksa di produksi 30 Nov 2026): spasi, tab, LF,
    VT, FF, CR, U+0085, U+00A0, U+1680, U+2000–U+200A, U+2028, U+2029, U+202F, U+205F, U+3000 — BUKAN U+FEFF. */
const PG_SPACE_RUN = /[\t\n\v\f\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/g;
/** btrim(regexp_replace(coalesce(v, ''), '\s+', ' ', 'g')) — rangkaian spasi menjadi satu, spasi tepi dibuang. */
export function demoNormalizeIdentityText(v: string | null | undefined): string {
  return String(v ?? "").replace(PG_SPACE_RUN, " ").replace(/^ +| +$/g, "");
}
/** char_length PostgreSQL (titik kode, bukan unit UTF-16). */
const cpLength = (s: string) => Array.from(s).length;
const IDENTITY_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Bentuk argumen: objek dengan TEPAT tiga argumen (kunci lain/kurang → PGRST202 seperti PostgREST);
    p_profile_id = uuid (teks) atau null; p_full_name dan p_rank_title = teks atau null (angka/boolean/objek ditolak).
    Mengembalikan null bila sesuai, atau { code, message } untuk HTTP 400. */
export function demoAccountIdentityArgsError(args: unknown): { code: string; message: string } | null {
  if (!args || typeof args !== "object" || Array.isArray(args)) return { code: "PGRST202", message: DEMO_ACCOUNT_IDENTITY_ARGS_MSG.keys };
  const a = args as Record<string, unknown>, keys = Object.keys(a);
  const names: readonly string[] = DEMO_ACCOUNT_IDENTITY_ARGS;
  if (keys.length !== names.length || keys.some(k => !names.includes(k))) return { code: "PGRST202", message: DEMO_ACCOUNT_IDENTITY_ARGS_MSG.keys };
  const id = a.p_profile_id;
  if (id !== null && !(typeof id === "string" && IDENTITY_UUID_RE.test(id))) return { code: "22023", message: DEMO_ACCOUNT_IDENTITY_ARGS_MSG.shape };
  if (![a.p_full_name, a.p_rank_title].every(v => v === null || typeof v === "string")) return { code: "22023", message: DEMO_ACCOUNT_IDENTITY_ARGS_MSG.shape };
  return null;
}

/** Normalisasi + validasi isi seperti fungsi database (setelah pemeriksaan pemanggil dan akun tujuan). */
export function demoAccountIdentityValues(fullName: string | null | undefined, rankTitle: string | null | undefined):
  { ok: true; full_name: string; rank_title: string | null } | { ok: false; code: "22023"; message: string } {
  const full_name = demoNormalizeIdentityText(fullName);
  const rank_title = demoNormalizeIdentityText(rankTitle) || null;
  const n = cpLength(full_name);
  if (n < 2 || n > 120) return { ok: false, code: "22023", message: DEMO_ACCOUNT_IDENTITY_MSG.name };
  if (rank_title !== null && cpLength(rank_title) > 60) return { ok: false, code: "22023", message: DEMO_ACCOUNT_IDENTITY_MSG.rank };
  return { ok: true, full_name, rank_title };
}
