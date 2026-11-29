/* Kelompok stok tanpa kelas (tampilan). Setiap kelompok tetap memetakan ke supply_class
   karena RLS (akses per akun, pembatasan Amunisi/Class V) dan profiles.stock_classes
   bekerja per kelas. Kategori tersimpan "BBM" dan "Air Tawar" (tangki utama) tidak boleh
   diganti: trigger saldo apply_stock_movement_balance dan pencarian tangki memakainya. */
type RowData = Record<string, any>;

export type StockGroupId = "bahan_bakar" | "air_tawar" | "bahan_basah" | "bahan_kering" | "amunisi" | "medis" | "suku_cadang";

export type StockGroup = {
  id: StockGroupId;
  label: string;            // nama tampil
  description: string;
  supplyClass: string;      // kelas yang ditulis untuk barang baru di kelompok ini
  defaultCategory: string;  // kategori untuk barang baru (BUKAN "BBM"/"Air Tawar": itu khusus tangki utama)
  units: string[];          // pilihan satuan, yang pertama = bawaan
  restricted?: boolean;     // akses terbatas (Amunisi)
};

export const STOCK_GROUPS: StockGroup[] = [
  { id: "bahan_bakar", label: "Bahan Bakar", description: "HSD tangki utama, oli dan bahan bakar skoci", supplyClass: "III", defaultCategory: "Bahan Bakar", units: ["Liter", "Drum", "Jeriken"] },
  { id: "air_tawar", label: "Air Tawar", description: "Tangki air tawar kapal dan cadangan air", supplyClass: "I", defaultCategory: "Air Tawar Cadangan", units: ["Liter", "Galon"] },
  { id: "bahan_basah", label: "Bahan Basah", description: "Bahan makanan segar: daging, ikan, sayur, telur", supplyClass: "I", defaultCategory: "Bahan Basah", units: ["Kg", "Butir", "Ikat", "Pak"] },
  { id: "bahan_kering", label: "Bahan Kering", description: "Beras, gula, makanan kemasan, air mineral kemasan", supplyClass: "I", defaultCategory: "Bahan Kering", units: ["Kg", "Dus", "Karung", "Pak", "Kaleng"] },
  { id: "amunisi", label: "Amunisi", description: "Amunisi dan bahan peledak — akses terbatas", supplyClass: "V", defaultCategory: "Amunisi", units: ["Butir", "Buah", "Kotak"], restricted: true },
  { id: "medis", label: "Medis", description: "Obat-obatan dan perlengkapan kesehatan", supplyClass: "VIII", defaultCategory: "Medis", units: ["Paket", "Unit", "Strip", "Botol"] },
  { id: "suku_cadang", label: "Suku Cadang", description: "Suku cadang mesin, listrik, elektronika dan geladak", supplyClass: "IX", defaultCategory: "Suku Cadang", units: ["Unit", "Buah", "Set", "Meter"] },
];

export const groupById = (id: string | null | undefined) => STOCK_GROUPS.find(g => g.id === id) || null;

/** Kelompok tampil untuk sebuah barang; null = belum dikelompokkan. */
export function groupOf(item: RowData): StockGroupId | null {
  const cat = String(item?.category ?? "").toLowerCase().trim();
  const cls = String(item?.supply_class ?? "").toUpperCase().trim();
  if (cat === "bbm" || cat.startsWith("bahan bakar") || cls === "III") return "bahan_bakar";
  if (cat.startsWith("air tawar")) return "air_tawar";
  if (cat.startsWith("bahan basah")) return "bahan_basah";
  if (cat.startsWith("bahan kering")) return "bahan_kering";
  if (cls === "V" || cat.includes("amunisi") || cat.includes("ammunition")) return "amunisi";
  if (cls === "VIII" || cat.includes("medis") || cat.includes("medical")) return "medis";
  if (cls === "IX" || cls === "IV" || cat.includes("suku cadang") || cat.includes("spare") || cat.includes("damage control")) return "suku_cadang";
  if (cls === "I") return /basah|segar|dingin|daging|ikan|sayur|telur/.test(cat) ? "bahan_basah" : "bahan_kering";
  return null;
}

/** Tangki utama yang saldonya diatur trigger (kategori tersimpan persis "BBM" / "Air Tawar"). */
export const isMainTank = (item: RowData) => ["BBM", "Air Tawar"].includes(String(item?.category ?? ""));

/* Akses per akun (Administration) tetap per kelas di database; ditampilkan sebagai kelompok. */
export type AccessChip = { id: string; label: string; classes: string[] };
export const ACCESS_CHIPS: AccessChip[] = [
  { id: "bahan_bakar", label: "Bahan Bakar", classes: ["III"] },
  { id: "logistik", label: "Air Tawar & Bahan Makanan", classes: ["I"] },
  { id: "amunisi", label: "Amunisi", classes: ["V"] },
  { id: "medis", label: "Medis", classes: ["VIII"] },
  { id: "suku_cadang", label: "Suku Cadang", classes: ["IX", "IV"] },
];
/** Kelompok yang boleh dilihat akun dengan daftar kelas tertentu. */
export const groupsForClasses = (classes: string[]) => STOCK_GROUPS.filter(g => classes.includes(g.supplyClass));
