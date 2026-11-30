/* Urutan personel otomatis (Versi 2.1.4): pangkat tertinggi di atas.
   Modul murni tanpa React/DOM agar dapat diuji langsung dengan Node (src/app/rankOrder.test.mjs).
   - Urutan: pangkat (Laksamana … Kld) → TMT pangkat terlama → TMT masuk terlama → nama.
   - Pangkat yang tidak dikenali berada di bawah dan urutan relatifnya dipertahankan (sort stabil).
   - Nomor urut tersimpan (sequence_no) tidak pernah diubah; "No." di tampilan = posisi pada urutan ini.
   Hanya sintaks TypeScript yang dapat dihapus (tanpa enum/namespace) supaya `node` dapat memuatnya langsung. */

/** Pangkat TNI AL dari tertinggi ke terendah (indeks 0 = tertinggi). */
export const RANK_ORDER = [
  "Laksamana", "Laksdya", "Laksda", "Laksma", "Kolonel", "Letkol", "Mayor", "Kapten", "Lettu", "Letda",
  "Peltu", "Pelda", "Serma", "Serka", "Sertu", "Serda", "Kopka", "Koptu", "Kopda", "Klk", "Kls", "Kld",
] as const;
export type RankName = (typeof RANK_ORDER)[number];

/* Awalan huruf (tanpa spasi/tanda baca, huruf besar) → pangkat. Bentuk panjang lebih dulu supaya
   "LAKSAMANA PERTAMA" tidak terbaca sebagai "LAKSAMANA". Pencocokan memakai awalan sehingga akhiran korps
   ("LAUT (P)", "NAV", "AMO") dan spasi yang hilang ("KAPTEN LAUT(P)", "SERDANAV") tetap dikenali. */
const PREFIXES: Array<[string, RankName]> = [
  ["LAKSAMANAPERTAMA", "Laksma"], ["LAKSAMANAMUDA", "Laksda"], ["LAKSAMANAMADYA", "Laksdya"], ["LAKSAMANA", "Laksamana"],
  ["LAKSDYA", "Laksdya"], ["LAKSDA", "Laksda"], ["LAKSMA", "Laksma"],
  ["KOLONEL", "Kolonel"], ["LETNANKOLONEL", "Letkol"], ["LETKOL", "Letkol"], ["MAYOR", "Mayor"], ["KAPTEN", "Kapten"],
  ["LETNANSATU", "Lettu"], ["LETTU", "Lettu"], ["LETNANDUA", "Letda"], ["LETDA", "Letda"],
  ["PEMBANTULETNANSATU", "Peltu"], ["PELTU", "Peltu"], ["PEMBANTULETNANDUA", "Pelda"], ["PELDA", "Pelda"],
  ["SERSANMAYOR", "Serma"], ["SERMA", "Serma"], ["SERSANKEPALA", "Serka"], ["SERKA", "Serka"],
  ["SERSANSATU", "Sertu"], ["SERTU", "Sertu"], ["SERSANDUA", "Serda"], ["SERDA", "Serda"],
  ["KOPRALKEPALA", "Kopka"], ["KOPKA", "Kopka"], ["KOPRALSATU", "Koptu"], ["KOPTU", "Koptu"], ["KOPRALDUA", "Kopda"], ["KOPDA", "Kopda"],
  ["KELASIKEPALA", "Klk"], ["KLK", "Klk"], ["KELASISATU", "Kls"], ["KLS", "Kls"], ["KELASIDUA", "Kld"], ["KLD", "Kld"],
];

/** Pangkat yang dikenali dari teks bebas ("KAPTEN LAUT(P)" → "Kapten"), atau null bila tidak dikenali. */
export function parseRank(rank: unknown): RankName | null {
  const words = String(rank ?? "").toUpperCase().replace(/[^A-Z]+/g, " ").trim();
  if (!words) return null;
  /* pangkat matra lain ("Mayor Jenderal", "Marsekal …") bukan pangkat Laksamana/Perwira menengah TNI AL */
  if (/\b(JENDERAL|JENDRAL|MARSEKAL|MARSDYA|MARSDA|MARSMA)\b/.test(words)) return null;
  const compact = words.replace(/ /g, "");
  for (const [prefix, name] of PREFIXES) if (compact.startsWith(prefix)) return name;
  return null;
}

/** Indeks senioritas pangkat: 0 = Laksamana; pangkat tidak dikenal = RANK_ORDER.length (paling bawah). */
export function rankIndex(rank: unknown): number {
  const r = parseRank(rank);
  return r ? RANK_ORDER.indexOf(r) : RANK_ORDER.length;
}

const MONTHS: Record<string, number> = {
  JAN: 1, JANUARI: 1, JANUARY: 1, FEB: 2, PEB: 2, FEBRUARI: 2, FEBRUARY: 2, MAR: 3, MARET: 3, MARCH: 3,
  APR: 4, APRIL: 4, MEI: 5, MAY: 5, JUN: 6, JUNI: 6, JUNE: 6, JUL: 7, JULI: 7, JULY: 7,
  AGU: 8, AGT: 8, AGS: 8, AGUSTUS: 8, AUG: 8, AUGUST: 8, SEP: 9, SEPT: 9, SEPTEMBER: 9,
  OKT: 10, OKTOBER: 10, OCT: 10, OCTOBER: 10, NOV: 11, NOP: 11, NOVEMBER: 11, NOPEMBER: 11,
  DES: 12, DESEMBER: 12, DEC: 12, DECEMBER: 12,
};
/** Tahun 2 digit: 00–50 → 2000-an, 51–99 → 1900-an (tetap, agar hasil urutan tidak bergantung jam). */
const year2 = (yy: number) => (yy <= 50 ? 2000 + yy : 1900 + yy);
const valid = (y: number, m: number, d: number) => y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 0 && d <= 31;
const key = (y: number, m: number, d: number) => (valid(y, m, d) ? y * 10000 + m * 100 + d : null);

/**
 * TMT (tersimpan sebagai teks, mis. "010420" = 1 Apr 2020) → angka urut YYYYMMDD, atau null bila tidak terbaca.
 * Format yang dikenali: DDMMYY, DDMMYYYY, YYYY, YYYY-MM-DD, D/M/YY(YY) (pemisah / . - spasi), "1 Okt 2020", "Okt 2020".
 * Bila hanya bulan/tahun diketahui, hari dianggap 0 (lebih dulu dari tanggal mana pun pada bulan itu).
 */
export function parseTmt(v: unknown): number | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{2})(\d{2})(\d{2})$/))) return key(year2(+m[3]), +m[2], +m[1]);
  if ((m = s.match(/^(\d{2})(\d{2})(\d{4})$/))) return key(+m[3], +m[2], +m[1]);
  if ((m = s.match(/^(\d{4})$/))) { const y = +m[1]; return y >= 1900 && y <= 2100 ? y * 10000 : null; }
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return key(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{2}|\d{4})$/))) return key(m[3].length === 2 ? year2(+m[3]) : +m[3], +m[2], +m[1]);
  if ((m = s.match(/^(?:(\d{1,2})[\s.\-/]+)?([A-Za-z]+)\.?[\s.\-/]+(\d{2}|\d{4})$/))) {
    const mon = MONTHS[m[2].toUpperCase()];
    if (!mon) return null;
    return key(m[3].length === 2 ? year2(+m[3]) : +m[3], mon, m[1] ? +m[1] : 0);
  }
  return null;
}

const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
/** TMT terbaca untuk keterangan ("010420" → "1 Apr 2020"); "" bila tidak terbaca. Nilai tersimpan tidak diubah. */
export function tmtLabel(v: unknown): string {
  const k = parseTmt(v);
  if (k === null) return "";
  const y = Math.floor(k / 10000), mo = Math.floor(k / 100) % 100, d = k % 100;
  if (!mo) return String(y);
  return (d ? d + " " : "") + BULAN[mo - 1] + " " + y;
}

export type PersonLike = {
  rank_title?: string | null; full_name?: string | null;
  tmt_last_promotion?: string | null; tmt_entry?: string | null;
};
/* nilai kosong/tidak terbaca berada setelah yang terbaca */
const cmpKey = (a: number | null, b: number | null) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a - b);
const collator = typeof Intl !== "undefined" ? new Intl.Collator("id", { sensitivity: "base", numeric: true }) : null;
const cmpName = (a: unknown, b: unknown) => {
  const x = String(a ?? "").trim(), y = String(b ?? "").trim();
  return collator ? collator.compare(x, y) : x < y ? -1 : x > y ? 1 : 0;
};

/** Pembanding senioritas: pangkat tertinggi, TMT pangkat terlama, TMT masuk terlama, lalu nama. */
export function comparePersonnel(a: PersonLike, b: PersonLike): number {
  const ra = rankIndex(a.rank_title), rb = rankIndex(b.rank_title);
  if (ra !== rb) return ra - rb;
  if (ra === RANK_ORDER.length) return 0; // keduanya tidak dikenal: pertahankan urutan semula
  return cmpKey(parseTmt(a.tmt_last_promotion), parseTmt(b.tmt_last_promotion))
    || cmpKey(parseTmt(a.tmt_entry), parseTmt(b.tmt_entry))
    || cmpName(a.full_name, b.full_name);
}

/** Salinan baris yang diurutkan menurut senioritas (stabil; array masukan tidak diubah). */
export function sortPersonnel<T extends PersonLike>(rows: readonly T[]): T[] {
  return rows.map((r, i) => [r, i] as const).sort((x, y) => comparePersonnel(x[0], y[0]) || x[1] - y[1]).map(x => x[0]);
}
