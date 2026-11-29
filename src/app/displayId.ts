/* Label tampilan Bahasa Indonesia untuk nilai kode yang tersimpan di database.
   Nilai tersimpan tidak pernah diubah (filter, RLS, CHECK dan riwayat tetap utuh);
   hanya tampilan yang diterjemahkan. Pengecualian bahasa (tetap Inggris): label menu
   samping, sapaan pengguna ("Good morning, …"), "Welcome KABUZEN" dan "Welcome aboard". */

const STATUS: Record<string, string> = {
  // laporan / umum
  draft: "Draf", submitted: "Diajukan", verified: "Diverifikasi", approved: "Disetujui", done: "Selesai",
  planned: "Direncanakan", cancelled: "Dibatalkan", recorded: "Tercatat",
  // kerusakan / kondisi teknis
  reported: "Dilaporkan", in_progress: "Dikerjakan", completed: "Selesai", deferred: "Ditunda",
  // stok
  inbound: "Masuk", outbound: "Keluar", adjustment: "Penyesuaian", ready: "Siap", unready: "Tidak siap", not_applicable: "—",
};

/** Status umum (laporan, kerusakan, stok). Nilai tak dikenal dikembalikan apa adanya. */
export function statusLabel(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  const s = String(v).trim();
  return STATUS[s] ?? STATUS[s.toLowerCase()] ?? s;
}

/** Hasil ceklis Bagian C. "issue" (data lama "Temuan") ditampilkan sebagai Tidak Terlaksana. */
export function checklistResultLabel(v: unknown): string {
  const s = String(v ?? "").trim();
  if (s === "completed" || s === "pass" || s === "done") return "Terlaksana";
  if (s === "not_done" || s === "issue" || s === "fail") return "Tidak Terlaksana";
  return "Belum ditandai";
}
export const isChecklistMarked = (v: unknown) => !!v && String(v) !== "pending";
export const isChecklistDone = (v: unknown) => ["completed", "pass", "done"].includes(String(v ?? ""));

/** Kondisi aset (teks bebas di DB, bawaan "Baik"). Urutan keparahan untuk tampilan dan perbandingan. */
export const CONDITIONS = ["Baik", "Perlu Perhatian", "Rusak Ringan", "Rusak Berat"] as const;
export function conditionRank(v: unknown): number {
  const s = String(v ?? "").trim().toLowerCase();
  const i = CONDITIONS.findIndex(c => c.toLowerCase() === s);
  return i < 0 ? 0 : i;
}
export function conditionLabel(v: unknown): string {
  const s = String(v ?? "").trim();
  if (!s) return "—";
  const hit = CONDITIONS.find(c => c.toLowerCase() === s.toLowerCase());
  if (hit) return hit;
  const eng: Record<string, string> = { good: "Baik", "needs attention": "Perlu Perhatian", "minor damage": "Rusak Ringan", "major damage": "Rusak Berat" };
  return eng[s.toLowerCase()] ?? s;
}

/** Prioritas laporan kerusakan → kondisi aset minimal setelah laporan. */
export const PRIORITIES = [
  { id: "rendah", label: "Rendah", condition: "Perlu Perhatian" },
  { id: "sedang", label: "Sedang", condition: "Rusak Ringan" },
  { id: "tinggi", label: "Tinggi", condition: "Rusak Berat" },
] as const;

/** Kode keperluan mutasi stok (CHECK stock_movements_purpose_check). */
export const PURPOSES = [
  { code: "PENERIMAAN", label: "Penerimaan" },
  { code: "OPS", label: "Operasi (OPS)" },
  { code: "LAT", label: "Latihan (LAT)" },
  { code: "DIK", label: "Pendidikan (DIK)" },
  { code: "PUS", label: "PUS" },
  { code: "PENYESUAIAN", label: "Penyesuaian saldo" },
] as const;
export function purposeLabel(v: unknown): string {
  const s = String(v ?? "").trim();
  if (!s) return "—";
  return PURPOSES.find(p => p.code === s)?.label ?? legacyText(s);
}

/** Kategori tersimpan → nama tampil (kategori lain ditampilkan apa adanya). */
export function categoryLabel(v: unknown): string {
  const s = String(v ?? "").trim();
  const map: Record<string, string> = { BBM: "Bahan Bakar (HSD)", "Bahan Bakar Skoci": "Bahan Bakar Skoci", "Air Tawar": "Air Tawar (tangki)" };
  return map[s] ?? s;
}

/** Departemen: OPS → DEPOPS. Kode tersimpan tetap OPS/SIN/EKA/LOG. */
export function depLabel(code: unknown): string {
  const c = String(code ?? "").trim().toUpperCase();
  return c ? (c.startsWith("DEP") ? c : "DEP" + c) : "";
}

/* Teks berbahasa Inggris yang ditulis aplikasi ke database sejak 26 Nov 2026 (versi UI Inggris).
   Baris itu tidak boleh diubah massal; tampilannya dikembalikan ke Bahasa Indonesia di sini. */
const LEGACY: Array<[RegExp, string]> = [
  [/Admin device location; not onboard GPS/g, "Lokasi perangkat Admin; bukan GPS kapal"],
  [/Stock adjustment by Admin via Dashboard/g, "Penyesuaian stok oleh Admin melalui Dashboard"],
  [/Rescue boat fuel balance adjustment by Admin/g, "Penyesuaian saldo bahan bakar skoci oleh Admin"],
  [/Rescue boat fuel litre adjustment/g, "Penyesuaian jumlah liter bahan bakar skoci"],
  [/Tank sounding via the 3D module/g, "Hasil sounding tangki melalui Modul 3D"],
  [/Balance adjustment fresh water/g, "Penyesuaian saldo Air Tawar"],
  [/Balance adjustment /g, "Penyesuaian saldo "],
  [/Finding requires follow-up\./g, "Temuan perlu ditindaklanjuti."],
  [/High priority:/g, "Prioritas tinggi:"], [/Medium priority:/g, "Prioritas sedang:"], [/Low priority:/g, "Prioritas rendah:"],
  [/ — High:/g, " — Prioritas tinggi:"], [/ — Medium:/g, " — Prioritas sedang:"], [/ — Low:/g, " — Prioritas rendah:"],
  [/Bow gun/gi, "Meriam 30 MM"],
  [/^Activities:/gm, "Kegiatan:"], [/Risk management:/g, "Manajemen risiko:"],
];
/** Mengembalikan teks app-generated berbahasa Inggris (data lama) ke Bahasa Indonesia; teks pengguna dibiarkan. */
export function legacyText(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  for (const [re, rep] of LEGACY) s = s.replace(re, rep);
  return s;
}

/* Format tampilan Indonesia. Kunci tanggal (YYYY-MM-DD) tetap memakai en-CA di kode masing-masing. */
export const nfId = (n: unknown, max = 0) => { const x = Number(n); return Number.isFinite(x) ? x.toLocaleString("id-ID", { maximumFractionDigits: max }) : "—"; };
export const qtyUnit = (n: unknown, unit: unknown) => { const q = nfId(n, 2); return q === "—" ? "—" : `${q} ${String(unit ?? "").trim()}`.trim(); };
export function dateId(v: unknown, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }): string {
  if (!v) return "—";
  const d = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v + "T00:00:00+07:00") : new Date(String(v));
  return isNaN(d.getTime()) ? "—" : new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", ...opts }).format(d);
}
export const timeId = (v: unknown) => dateId(v, { hour: "2-digit", minute: "2-digit", hour12: false });
export const dateTimeId = (v: unknown) => dateId(v, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
/** Tanggal hari ini (WIB) sebagai kunci YYYY-MM-DD. */
export const todayWib = (offsetDays = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date(Date.now() + offsetDays * 864e5));
