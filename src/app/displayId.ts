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
/** Lintang/bujur derajat-menit dengan koma desimal id-ID, lebar menit tetap: "6°06,206′ S".
    Menit dibulatkan `dp` digit (60′ dibawa ke derajat); spasi tak terputus menjaga arah tetap bersama angkanya. */
export function latLonDm(v: unknown, pos: string, neg: string, dp = 3): string {
  const x = v === null || v === undefined || v === "" ? NaN : Number(v);
  if (!Number.isFinite(x)) return "—";
  const a = Math.abs(x), f = 10 ** dp;
  let d = Math.floor(a), m = Math.round((a - d) * 60 * f) / f;
  if (m >= 60) { d += 1; m = 0; }
  const mm = m.toFixed(dp).padStart(dp > 0 ? dp + 3 : 2, "0").replace(".", ",");
  return `${d}°${mm}′\u00a0${x < 0 ? neg : pos}`;
}
/** Lintang/bujur derajat-menit-detik dengan arah Indonesia (Dasbor 2.1.7): "05°52′14″ LS", "106°48′36″ BT".
    pos/neg = "LU"/"LS" atau "BT"/"BB"; detik dibulatkan (60″ dibawa ke menit, 60′ ke derajat); kosong → "—". */
export function latLonDms(v: unknown, pos: string, neg: string): string {
  const x = v === null || v === undefined || v === "" ? NaN : Number(v);
  if (!Number.isFinite(x)) return "—";
  let total = Math.round(Math.abs(x) * 3600);
  const d = Math.floor(total / 3600); total -= d * 3600;
  const m = Math.floor(total / 60), s = total - m * 60;
  const p2 = (n: number) => String(n).padStart(2, "0");
  return `${p2(d)}°${p2(m)}′${p2(s)}″ ${x < 0 ? neg : pos}`;
}
/* Pesan galat untuk layar. Pesan dari trigger/RPC database (P0001) dan dari kode aplikasi sudah berbahasa
   Indonesia dan ditampilkan apa adanya; galat jaringan browser ("Failed to fetch"), PostgREST/Postgres
   (RLS, unique, FK, CHECK) dan pustaka (pdf.js, Edge Function) yang berbahasa Inggris diganti teks Indonesia. */
const NET_ERR = /failed to fetch|networkerror|network ?error|load failed|network request failed|fetch failed|failed to send a request|internet connection appears to be offline|err_internet_disconnected|err_network/i;
const ID_WORDS = /\b(tidak|gagal|belum|sudah|yang|untuk|dengan|harus|silakan|coba|periksa|kesalahan|ditolak|melebihi|batas|hanya|akun|sesi|tersedia|ditemukan|diizinkan|dapat|terkunci|ceklis|kapasitas|saldo|transaksi|jumlah|barang|aset|kondisi|tanggal|wajib|dokumen|berkas|terlalu|permintaan|koneksi|data demo|isian)\b/i;
const EN_WORDS = /\b(the|is|are|was|were|been|not|of|for|to|with|without|from|by|and|or|cannot|could|unable|failed|failure|invalid|error|unexpected|violates|denied|request|function|column|relation|value|exist|exists|does|found|missing|already|must|only|row|table|key|duplicate|unknown|returned|internal|network|permission|policy|constraint|syntax|undefined|object|property|reading)\b/i;
export const NET_ERROR_TEXT = "Koneksi ke server gagal. Periksa jaringan lalu coba lagi.";
export function friendlyError(e: unknown, fallback = "Terjadi kesalahan yang tidak dikenal."): string {
  if (e === null || e === undefined || e === "") return fallback;
  const o = (typeof e === "object" ? e : {}) as { code?: unknown; message?: unknown; name?: unknown; status?: unknown; error?: unknown };
  const code = String(o.code ?? "").trim();
  const m = String(typeof e === "string" ? e : o.message ?? (typeof o.error === "string" ? o.error : "")).trim();
  const name = String(o.name ?? "");
  if (code === "P0001" && m) return m;
  if (NET_ERR.test(m) || name === "FunctionsFetchError") return NET_ERROR_TEXT;
  if (name === "AbortError" || name === "TimeoutError" || code === "57014" || /\btimed? ?out\b|\btimeout\b/i.test(m)) return "Server tidak merespons tepat waktu. Coba lagi.";
  if (m && ID_WORDS.test(m)) return m;
  if (code === "42501" || /row-level security|permission denied|insufficient privilege|not allowed|forbidden/i.test(m)) return "Akun ini tidak memiliki izin untuk tindakan ini.";
  if (code === "PGRST301" || code === "PGRST303" || /\bjwt\b|refresh token|not authenticated|auth session missing|invalid claim/i.test(m)) return "Sesi berakhir. Silakan masuk kembali.";
  if (code === "23505" || /duplicate key/i.test(m)) return "Data yang sama sudah tersimpan.";
  if (code === "23503" || /foreign key/i.test(m)) return "Data rujukan tidak ditemukan atau masih dipakai data lain.";
  if (code === "23514" || /check constraint/i.test(m)) return "Nilai ditolak aturan database. Periksa kembali isian.";
  if (code === "23502" || /null value in column/i.test(m)) return "Ada isian wajib yang masih kosong.";
  if (code === "22P02" || code === "22007" || code === "22008" || code === "22003" || /invalid input syntax|out of range/i.test(m)) return "Format atau nilai isian tidak valid.";
  if (code === "PGRST205" || code === "42P01" || code === "PGRST202" || code === "42883" || /could not find the (table|function)/i.test(m)) return "Fitur ini belum aktif di database ini.";
  if (code === "PGRST116") return "Data tidak ditemukan.";
  if (o.status === 429 || /rate limit|too many requests/i.test(m)) return "Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.";
  if (name === "FunctionsHttpError" || name === "FunctionsRelayError" || /edge function/i.test(m)) return "Layanan server menolak permintaan. Coba lagi atau hubungi Admin.";
  if (m && !EN_WORDS.test(m)) return m;
  return fallback + (code ? ` (kode ${code})` : "");
}
/** Tanggal hari ini (WIB) sebagai kunci YYYY-MM-DD. */
export const todayWib = (offsetDays = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date(Date.now() + offsetDays * 864e5));

/* ---------- Pusat Arsip (tabel archive_documents) ----------
   Kode tersimpan sesuai CHECK database; hanya label tampilan yang berbahasa Indonesia. */
export const ARCHIVE_CATEGORIES = [
  { id: "surat_masuk", label: "Surat Masuk" },
  { id: "surat_keluar", label: "Surat Keluar" },
  { id: "nota_dinas", label: "Nota Dinas" },
  { id: "surat_perintah", label: "Surat Perintah" },
  { id: "telegram", label: "Telegram/Radiogram" },
  { id: "laporan_kerusakan", label: "Laporan Kerusakan" },
  { id: "surat_pengajuan", label: "Surat Pengajuan" },
  { id: "laporan", label: "Laporan" },
  { id: "phst_logbook", label: "PHST / Logbook" },
  { id: "lain_lain", label: "Lain-lain" },
] as const;
export type ArchiveCategory = (typeof ARCHIVE_CATEGORIES)[number]["id"];
export function archiveCategoryLabel(v: unknown): string {
  const s = String(v ?? "").trim();
  if (!s) return "—";
  return ARCHIVE_CATEGORIES.find(c => c.id === s)?.label ?? s;
}
/** Sifat dokumen (kerahasiaan). Ditegakkan RLS: biasa = semua akun aktif satuan; terbatas = Admin, Komandan, Perwira;
    rahasia = Admin, Komandan dan pengunggah. */
export const ARCHIVE_CLASSIFICATIONS = [
  { id: "biasa", label: "Biasa" },
  { id: "terbatas", label: "Terbatas" },
  { id: "rahasia", label: "Rahasia" },
] as const;
export type ArchiveClassification = (typeof ARCHIVE_CLASSIFICATIONS)[number]["id"];
export function classificationLabel(v: unknown): string {
  const s = String(v ?? "").trim();
  if (!s) return "—";
  return ARCHIVE_CLASSIFICATIONS.find(c => c.id === s)?.label ?? s;
}
/** Ukuran file dengan koma desimal id-ID: "820 B", "12,4 KB", "3,2 MB". */
export function fileSizeId(bytes: unknown): string {
  const n = bytes === null || bytes === undefined || bytes === "" ? NaN : Number(bytes);
  if (!Number.isFinite(n) || n < 0) return "—";
  if (n < 1024) return `${nfId(n)} B`;
  const units = ["KB", "MB", "GB"];
  let x = n / 1024, i = 0;
  while (x >= 1024 && i < units.length - 1) { x /= 1024; i++; }
  return `${nfId(x, x < 10 ? 1 : 0)} ${units[i]}`;
}
/** Ekstensi file (huruf kecil, tanpa titik); "" bila tidak ada. */
export function fileExt(name: unknown): string {
  const base = String(name ?? "").split(/[\\/]/).pop() || "";
  const dot = base.lastIndexOf(".");
  return dot > 0 && dot < base.length - 1 ? base.slice(dot + 1).toLowerCase() : "";
}
/** Nama file tanpa ekstensi (judul bawaan saat mengunggah). */
export function fileStem(name: unknown): string {
  const base = String(name ?? "").split(/[\\/]/).pop() || "";
  const dot = base.lastIndexOf(".");
  return (dot > 0 ? base.slice(0, dot) : base).trim();
}
/** Nama file aman untuk kunci Storage: huruf Latin tanpa diakritik, angka, titik, minus dan garis bawah;
    karakter lain menjadi "_"; ekstensi dipertahankan; panjang maksimal `max` (bawaan 120). */
export function safeFileName(name: unknown, max = 120): string {
  const base = (String(name ?? "").split(/[\\/]/).pop() || "").normalize("NFKD").replace(/[̀-ͯ]/g, "");
  const dot = base.lastIndexOf(".");
  const clean = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/[._-]{2,}/g, m => m[0]).replace(/^[._-]+|[._-]+$/g, "");
  const ext = dot > 0 ? clean(base.slice(dot + 1)).replace(/[._-]/g, "").slice(0, 10).toLowerCase() : "";
  const room = Math.max(1, max - (ext ? ext.length + 1 : 0));
  const stem = clean(dot > 0 ? base.slice(0, dot) : base).slice(0, room).replace(/[._-]+$/, "") || "dokumen";
  return ext ? `${stem}.${ext}` : stem;
}
