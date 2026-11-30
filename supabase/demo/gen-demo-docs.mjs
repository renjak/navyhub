/* Generator dokumen contoh Pusat Arsip untuk web demo ALNAV DMS (Versi 2.1.4).
   Jalankan dari root repo:  node supabase/demo/gen-demo-docs.mjs
   Tanpa unduhan, tanpa jaringan, tanpa rahasia. Hasil deterministik (menjalankan ulang menghasilkan
   byte yang sama). Menulis:
     1. src/public/demo-docs/<nama>.pdf  — PDF 1.4 kecil, hanya teks, berbahasa Indonesia, setiap file
        bertanda "DOKUMEN DEMO — FIKTIF" (isi, nama, nomor dan tanggal tidak berasal dari dokumen asli);
     2. blok seed di supabase/demo/archive.sql      (antara "-- >>> ARSIP SEED" dan "-- <<< ARSIP SEED");
     3. blok seed di src/app/demo/dataset.ts         (antara "/* >>> ARSIP SEED" dan "/* <<< ARSIP SEED").
   Baris seed memakai storage_path 'static:/demo-docs/<nama>.pdf' (is_seed = true, tidak kedaluwarsa,
   tidak dapat dihapus di demo). */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
const OUT_DIR = join(repo, "src/public/demo-docs");
const SQL_FILE = join(here, "archive.sql");
const TS_FILE = join(repo, "src/app/demo/dataset.ts");

const DEMO_UNIT_ID = "6440d3a0-0000-4000-8000-000000000644";
const DEMO_USER_ID = "6440d3a0-0000-4000-8000-0000000000a1";
const MARK = "DOKUMEN DEMO — FIKTIF";
const UNIT = "KRI ALAMANG-644";
const BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const tanggal = d => { const [y, m, day] = d.split("-").map(Number); return `${day} ${BULAN[m - 1]} ${y}`; };
const SIFAT = { biasa: "Biasa", terbatas: "Terbatas", rahasia: "Rahasia" };

/* ---------- isi dokumen (semua fiktif) ---------- */
const DOCS = [
  {
    file: "surat-masuk-jadwal-docking-demo.pdf", category: "surat_masuk", heading: "SURAT MASUK",
    title: "Surat Masuk: Pemberitahuan Jadwal Docking Tahunan", perihal: "Pemberitahuan jadwal docking tahunan",
    number: "SM/031/XI/2026", date: "2026-11-03", dept: null, sifat: "biasa", at: "2026-11-03T09:12:00+07:00",
    desc: "Contoh surat masuk dari fasilitas pemeliharaan.",
    from: "Fasilitas Pemeliharaan Kapal", to: `Komandan ${UNIT}`,
    body: [
      "Dengan hormat, bersama ini diberitahukan bahwa docking tahunan direncanakan pada pekan kedua bulan depan selama 14 hari kalender.",
      "Mohon menyiapkan daftar pekerjaan, data jam putar mesin induk dan mesin bantu, serta rencana pengosongan tangki sesuai prosedur keselamatan.",
      "Konfirmasi kesiapan dikirim paling lambat 7 hari sebelum pelaksanaan. Perubahan jadwal akan diberitahukan dengan surat tersendiri.",
    ],
  },
  {
    file: "surat-keluar-dukungan-air-tawar-demo.pdf", category: "surat_keluar", heading: "SURAT KELUAR",
    title: "Surat Keluar: Permintaan Dukungan Air Tawar", perihal: "Permintaan dukungan air tawar",
    number: "SK/112/XI/2026", date: "2026-11-07", dept: "LOG", sifat: "biasa", at: "2026-11-07T10:05:00+07:00",
    desc: "Contoh surat keluar Departemen Logistik.",
    from: `Komandan ${UNIT}`, to: "Kepala Dermaga Pangkalan",
    body: [
      "Dengan hormat, untuk mendukung kesiapan pelayaran, kapal memerlukan pengisian air tawar sebanyak 20 ton di dermaga.",
      "Pengisian diharapkan dapat dilaksanakan pada pagi hari setelah apel, dengan petugas Departemen Logistik sebagai penanggung jawab di kapal.",
      "Atas perhatian dan dukungannya diucapkan terima kasih.",
    ],
  },
  {
    file: "nota-dinas-latihan-peran-kebakaran-demo.pdf", category: "nota_dinas", heading: "NOTA DINAS",
    title: "Nota Dinas: Pelaksanaan Latihan Peran Kebakaran", perihal: "Pelaksanaan latihan peran kebakaran",
    number: "ND/045/XI/2026", date: "2026-11-10", dept: "OPS", sifat: "biasa", at: "2026-11-10T08:40:00+07:00",
    desc: "Contoh nota dinas Departemen Operasi.",
    from: "Kepala Departemen Operasi", to: `Komandan ${UNIT}`,
    body: [
      "Dilaporkan bahwa latihan peran kebakaran direncanakan pada hari Kamis pukul 09.00 dengan skenario kebakaran di kompartemen mesin bantu.",
      "Seluruh regu pemadam melaksanakan pemeriksaan alat pernapasan, selang dan pompa portabel sehari sebelumnya, lalu melaporkan hasilnya kepada Perwira Jaga.",
      "Evaluasi latihan disampaikan secara tertulis paling lambat dua hari setelah pelaksanaan.",
    ],
  },
  {
    file: "laporan-kerusakan-pompa-pendingin-demo.pdf", category: "laporan_kerusakan", heading: "LAPORAN KERUSAKAN",
    title: "Laporan Kerusakan: Pompa Pendingin Mesin Induk Kanan", perihal: "Kerusakan pompa pendingin mesin induk kanan",
    number: "LK/019/XI/2026", date: "2026-11-14", dept: "SIN", sifat: "biasa", at: "2026-11-14T14:25:00+07:00",
    desc: "Contoh laporan kerusakan Departemen Mesin.",
    from: "Kepala Departemen Mesin", to: `Komandan ${UNIT}`,
    body: [
      "Gejala: tekanan air pendingin mesin induk kanan turun dan terdengar bunyi tidak normal pada pompa saat putaran tinggi.",
      "Tindakan sementara: putaran mesin dibatasi, pompa cadangan disiapkan, dan suhu dipantau setiap jam oleh juru motor jaga.",
      "Kebutuhan: satu set seal mekanis dan bantalan pompa. Perkiraan perbaikan dua hari kerja setelah suku cadang tersedia.",
    ],
  },
  {
    file: "surat-pengajuan-suku-cadang-radio-demo.pdf", category: "surat_pengajuan", heading: "SURAT PENGAJUAN",
    title: "Surat Pengajuan: Suku Cadang Radio VHF", perihal: "Pengajuan suku cadang radio VHF",
    number: "SP/027/XI/2026", date: "2026-11-18", dept: "EKA", sifat: "biasa", at: "2026-11-18T11:10:00+07:00",
    desc: "Contoh surat pengajuan Departemen Elektronika.",
    from: "Kepala Departemen Elektronika", to: `Komandan ${UNIT}`,
    body: [
      "Diajukan permintaan suku cadang untuk radio VHF anjungan: satu unit handset, dua sekering cadangan dan satu kabel antena.",
      "Kondisi saat ini: radio masih dapat dipakai dengan handset cadangan, namun handset utama sering terputus saat digunakan.",
      "Mohon persetujuan agar pengadaan dapat diproses melalui Departemen Logistik.",
    ],
  },
  {
    file: "telegram-perubahan-jadwal-patroli-demo.pdf", category: "telegram", heading: "TELEGRAM / RADIOGRAM",
    title: "Telegram: Perubahan Jadwal Patroli", perihal: "Perubahan jadwal patroli",
    number: "TG/0088/XI/2026", date: "2026-11-21", dept: "OPS", sifat: "terbatas", at: "2026-11-21T16:45:00+07:00",
    desc: "Contoh telegram dengan sifat Terbatas.",
    from: "Pusat Komando", to: UNIT,
    body: [
      "Jadwal patroli kapal diundur 24 jam karena perkiraan cuaca buruk di area operasi.",
      "Kesiapan tetap dipertahankan. Laporan kesiapan dikirim pada pukul 07.00 sebelum keberangkatan.",
      "Telegram ini hanya contoh untuk demo aplikasi.",
    ],
  },
  {
    file: "laporan-bulanan-logistik-demo.pdf", category: "laporan", heading: "LAPORAN",
    title: "Laporan Bulanan Logistik Oktober 2026", perihal: "Laporan bulanan logistik",
    number: "LAP/010/XI/2026", date: "2026-11-02", dept: "LOG", sifat: "biasa", at: "2026-11-02T13:30:00+07:00",
    desc: "Contoh laporan bulanan Departemen Logistik.",
    from: "Kepala Departemen Logistik", to: `Komandan ${UNIT}`,
    body: [
      "Ringkasan: penerimaan bahan makanan, pelumas dan suku cadang berjalan sesuai rencana; tidak ada selisih stok pada pemeriksaan akhir bulan.",
      "Pemakaian bahan bakar dan air tawar tercatat pada aplikasi dan sesuai dengan catatan harian di kapal.",
      "Rencana bulan depan: pengisian ulang perbekalan sebelum docking dan pemeriksaan masa berlaku amunisi latihan.",
    ],
  },
  {
    /* 2.1.9 (pemilik: "pada Archive tambahkan satu contoh doc fiktif yang sifatnya rahasia"). */
    file: "nota-dinas-rencana-latihan-pengamanan-pangkalan.pdf", category: "nota_dinas", heading: "NOTA DINAS",
    title: "Nota Dinas: Rencana Latihan Pengamanan Pangkalan", perihal: "Rencana latihan pengamanan pangkalan",
    number: "ND/R-007/XI/2026", date: "2026-11-24", dept: "OPS", sifat: "rahasia", at: "2026-11-24T10:20:00+07:00",
    desc: "Contoh nota dinas dengan sifat Rahasia.",
    from: "Kepala Departemen Operasi", to: `Komandan ${UNIT}`,
    body: [
      "Departemen Operasi merencanakan latihan pengamanan pangkalan pada pekan pertama Desember 2026: penjagaan dermaga, pemeriksaan akses masuk dan prosedur siaga.",
      "Jadwal rinci, pembagian pos dan sandi latihan disampaikan langsung kepada para Kepala Departemen dan tidak dicantumkan dalam nota ini.",
      "Nota ini hanya contoh untuk demo aplikasi.",
    ],
  },
];

/* ---------- PDF 1.4 minimal (Helvetica, WinAnsiEncoding) ---------- */
const WIN = { "—": "\\227", "–": "\\226", "·": "\\267" };
function pdfText(s) {
  let out = "";
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (ch === "\\" || ch === "(" || ch === ")") out += "\\" + ch;
    else if (WIN[ch]) out += WIN[ch];
    else if (c >= 32 && c < 127) out += ch;
    else throw new Error(`Karakter di luar WinAnsi pada teks PDF: ${JSON.stringify(ch)}`);
  }
  return out;
}
function wrap(text, max) {
  const words = text.split(/\s+/), lines = [];
  let cur = "";
  for (const w of words) {
    if (cur && (cur + " " + w).length > max) { lines.push(cur); cur = w; } else cur = cur ? cur + " " + w : w;
  }
  if (cur) lines.push(cur);
  return lines;
}
function pageContent(d) {
  const ops = [];
  const text = (x, y, font, size, s, gray = 0) => ops.push(`${gray.toFixed(2)} g BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${pdfText(s)}) Tj ET`);
  // watermark diagonal (abu-abu muda)
  ops.push(`q 0.90 g BT /F2 54 Tf 0.7071 0.7071 -0.7071 0.7071 170 62 Tm (${pdfText("DEMO — FIKTIF")}) Tj ET Q`);
  // pita penanda atas
  ops.push("0.70 0.10 0.12 rg 56 800 483 22 re f");
  ops.push(`1 g BT /F2 11 Tf 1 0 0 1 66 807 Tm (${pdfText(MARK + " · tidak berlaku sebagai dokumen dinas")}) Tj ET`);
  let y = 770;
  text(56, y, "F2", 10, `ARSIP DEMO ALNAV DMS · ${UNIT}`, 0.25); y -= 30;
  text(56, y, "F2", 15, d.heading); y -= 22;
  for (const l of wrap(d.title, 70)) { text(56, y, "F2", 12, l); y -= 17; }
  y -= 8;
  const meta = [["Nomor", d.number], ["Tanggal", tanggal(d.date)], ["Sifat", SIFAT[d.sifat]], ["Perihal", d.perihal], ["Dari", d.from], ["Kepada", d.to]];
  for (const [k, v] of meta) { text(56, y, "F1", 10.5, k); text(130, y, "F1", 10.5, ": " + v); y -= 15; }
  y -= 12;
  for (const p of d.body) {
    for (const l of wrap(p, 88)) { text(56, y, "F1", 10.5, l); y -= 15; }
    y -= 8;
  }
  y -= 14;
  text(330, y, "F1", 10.5, "Pejabat penandatangan"); y -= 46;
  text(330, y, "F1", 10.5, "(tanpa tanda tangan - contoh)"); y -= 40;
  for (const l of wrap("Catatan: dokumen ini dibuat otomatis untuk demonstrasi aplikasi ALNAV DMS. Isi, nama, nomor dan tanggal tidak berasal dari dokumen asli.", 92)) {
    text(56, y, "F1", 9, l, 0.3); y -= 12;
  }
  if (y < 70) throw new Error(`Isi ${d.file} terlalu panjang untuk satu halaman.`);
  // penanda bawah
  ops.push("0.70 0.10 0.12 rg 56 40 483 1.2 re f");
  text(56, 26, "F2", 9, MARK, 0.35);
  return ops.join("\n") + "\n";
}
function buildPdf(d) {
  const content = pageContent(d);
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}endstream`,
    `<< /Title (${pdfText(d.title)}) /Subject (${pdfText(MARK)}) /Keywords (${pdfText("demo, fiktif, ALNAV DMS")}) /Producer (ALNAV DMS gen-demo-docs) /Creator (ALNAV DMS gen-demo-docs) >>`,
  ];
  let out = "%PDF-1.4\n%âãÏÓ\n";
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(out, "latin1")); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map(o => String(o).padStart(10, "0") + " 00000 n \n").join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/* ---------- tulis PDF ---------- */
mkdirSync(OUT_DIR, { recursive: true });
const rows = DOCS.map((d, i) => {
  const buf = buildPdf(d);
  if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("header PDF");
  if (buf.length > 64 * 1024) throw new Error(`${d.file} terlalu besar`);
  writeFileSync(join(OUT_DIR, d.file), buf);
  return {
    id: `6440d3a0-0014-4000-8000-${(i + 1).toString(16).padStart(12, "0")}`,
    title: d.title, category: d.category, doc_number: d.number, doc_date: d.date, department_code: d.dept,
    classification: d.sifat, description: d.desc, storage_path: `static:/demo-docs/${d.file}`, file_name: d.file,
    mime_type: "application/pdf", size_bytes: buf.length, uploaded_by_name: "KABUZEN", created_at: new Date(d.at).toISOString(),
  };
});

/* ---------- blok seed SQL ---------- */
const q = v => (v === null ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const COLS = ["id", "unit_id", "title", "category", "doc_number", "doc_date", "department_code", "classification", "description",
  "storage_path", "file_name", "mime_type", "size_bytes", "uploaded_by", "uploaded_by_name", "created_at", "is_seed", "expires_at"];
const sqlBlock = [
  "-- >>> ARSIP SEED (dibuat otomatis oleh supabase/demo/gen-demo-docs.mjs; jangan diedit manual)",
  `insert into public.archive_documents (${COLS.join(", ")}) values`,
  rows.map(r => `  (${[q(r.id), q(DEMO_UNIT_ID), q(r.title), q(r.category), q(r.doc_number), q(r.doc_date), q(r.department_code),
    q(r.classification), q(r.description), q(r.storage_path), q(r.file_name), q(r.mime_type), r.size_bytes, q(DEMO_USER_ID),
    q(r.uploaded_by_name), q(r.created_at), "true", "null"].join(", ")})`).join(",\n"),
  "on conflict do nothing;",
  "-- <<< ARSIP SEED",
].join("\n");

/* ---------- blok seed TypeScript ---------- */
const js = v => (v === null ? "null" : JSON.stringify(v));
const tsBlock = [
  "/* >>> ARSIP SEED: dibuat otomatis oleh supabase/demo/gen-demo-docs.mjs; jangan diedit manual. */",
  "export const DEMO_ARCHIVE_SEED: ReadonlyArray<Readonly<DemoRow>> = [",
  ...rows.map(r => `  { id: ${js(r.id)}, unit_id: DEMO_UNIT_ID, title: ${js(r.title)}, category: ${js(r.category)}, doc_number: ${js(r.doc_number)}, doc_date: ${js(r.doc_date)}, department_code: ${js(r.department_code)}, classification: ${js(r.classification)}, description: ${js(r.description)}, storage_path: ${js(r.storage_path)}, file_name: ${js(r.file_name)}, mime_type: ${js(r.mime_type)}, size_bytes: ${r.size_bytes}, uploaded_by: DEMO_USER_ID, uploaded_by_name: ${js(r.uploaded_by_name)}, created_at: ${js(r.created_at)}, is_seed: true, expires_at: null },`),
  "];",
  "/* <<< ARSIP SEED */",
].join("\n");

function replaceBlock(file, start, end, block) {
  const src = readFileSync(file, "utf8");
  const a = src.indexOf(start), b = src.indexOf(end);
  if (a < 0 || b < a) throw new Error(`Penanda blok seed tidak ditemukan di ${file}`);
  const lineEnd = src.indexOf("\n", b);
  const next = src.slice(0, a) + block + src.slice(lineEnd < 0 ? src.length : lineEnd);
  if (next !== src) writeFileSync(file, next);
}
replaceBlock(SQL_FILE, "-- >>> ARSIP SEED", "-- <<< ARSIP SEED", sqlBlock);
replaceBlock(TS_FILE, "/* >>> ARSIP SEED", "/* <<< ARSIP SEED", tsBlock);

for (const r of rows) console.log(`${r.file_name}  ${r.size_bytes} byte`);
console.log(`OK: ${rows.length} PDF di src/public/demo-docs, blok seed di archive.sql dan dataset.ts diperbarui.`);
