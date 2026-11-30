/* Struktur organisasi KRI ALAMANG-644 (keputusan pemilik, 30 Nov 2026).
   Tetap 4 departemen: OPS, SIN, EKA, LOG. Divisi:
     OPS → Senbah, Navkom
     SIN → MPK, MB
     LOG → Minlog
     EKA → belum ada divisi (laporan hanya tingkat departemen)
   Hanya singkatan resmi yang dipakai; kepanjangan tidak dikarang.
   Database (CHECK pada readiness_reports.division) dan demo memakai daftar yang sama — ubah keduanya bersamaan. */

export type DepartmentCode = "OPS" | "SIN" | "EKA" | "LOG";

export const DEPARTMENT_DIVISIONS: Readonly<Record<DepartmentCode, readonly string[]>> = {
  OPS: ["Senbah", "Navkom"],
  SIN: ["MPK", "MB"],
  EKA: [],
  LOG: ["Minlog"],
};

const isDept = (v: unknown): v is DepartmentCode => v === "OPS" || v === "SIN" || v === "EKA" || v === "LOG";

/** Daftar divisi milik departemen (kosong bila departemen tidak dikenal atau belum punya divisi). */
export function divisionsFor(dept: string | null | undefined): readonly string[] {
  return isDept(dept) ? DEPARTMENT_DIVISIONS[dept] : [];
}

/** Ejaan baku divisi (tanpa membedakan huruf besar/kecil), atau null bila bukan divisi departemen tersebut. */
export function canonicalDivision(dept: string | null | undefined, division: string | null | undefined): string | null {
  const d = String(division ?? "").trim().toLowerCase();
  if (!d) return null;
  return divisionsFor(dept).find(x => x.toLowerCase() === d) ?? null;
}

/** true bila kosong (tingkat departemen) atau divisi yang sah untuk departemen tersebut. */
export function isValidDivision(dept: string | null | undefined, division: string | null | undefined): boolean {
  const d = String(division ?? "").trim();
  return d === "" || canonicalDivision(dept, d) !== null;
}
