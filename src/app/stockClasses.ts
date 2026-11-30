/* Kelas pasokan (kompatibilitas). Tampilan stok kini memakai kelompok di stockGroups.ts; berkas ini
   dipertahankan agar impor lama tetap berfungsi. Kode kelas (I, III, IV, V, VIII, IX) tetap kunci
   tersimpan untuk RLS dan profiles.stock_classes, tetapi label tampilnya Bahasa Indonesia tanpa kata "Class".
   defaultCategory tidak pernah "BBM"/"Air Tawar": kedua kategori itu khusus tangki utama (trigger saldo). */
type RowData=Record<string,any>;
export type StockClass={id:string;title:string;name:string;description:string;defaultCategory:string;subgroups:string[]};
export const stockClasses:StockClass[]=[
 {id:"I",title:"BAHAN MAKANAN & AIR TAWAR",name:"Air Tawar & Bahan Makanan",description:"Air tawar, bahan basah dan bahan kering",defaultCategory:"Bahan Kering",subgroups:["Air Tawar","Bahan Basah","Bahan Kering"]},
 {id:"III",title:"BAHAN BAKAR",name:"Bahan Bakar",description:"HSD tangki utama, oli dan bahan bakar skoci",defaultCategory:"Bahan Bakar",subgroups:["HSD · BBM utama","Bahan bakar skoci","Oli dan pelumas"]},
 {id:"IV",title:"SUKU CADANG (PENGENDALIAN KERUSAKAN)",name:"Pengendalian Kerusakan",description:"Perlengkapan pemadam, penanggulangan kebocoran dan perbaikan darurat (ditampilkan di Suku Cadang)",defaultCategory:"Suku Cadang",subgroups:["Pemadam kebakaran","Bahan perbaikan darurat","Penanggulangan kebocoran"]},
 {id:"V",title:"AMUNISI",name:"Amunisi",description:"Amunisi dan bahan peledak — akses terbatas",defaultCategory:"Amunisi",subgroups:["Persediaan terbatas dan rekonsiliasi"]},
 {id:"VIII",title:"MEDIS",name:"Medis",description:"Obat-obatan dan perlengkapan kesehatan",defaultCategory:"Medis",subgroups:["Obat-obatan","P3K dan perawatan luka","Bahan habis pakai medis"]},
 {id:"IX",title:"SUKU CADANG",name:"Suku Cadang",description:"Suku cadang mesin, listrik, elektronika dan geladak",defaultCategory:"Suku Cadang",subgroups:["Mesin","Listrik dan elektronika","Tali dan perlengkapan geladak","Cat dan bahan pemeliharaan"]}
];
export function itemBelongsToStockClass(item:RowData,classId:string){
 if(item.supply_class)return String(item.supply_class)===classId;
 const c=String(item.category||"").toLowerCase().trim();
 if(classId==="I")return c.startsWith("air tawar")||c.startsWith("bahan basah")||c.startsWith("bahan kering")||["class i · subsistence","subsistence","provisions"].includes(c)||c.startsWith("class i -");
 if(classId==="III")return c==="bbm"||c==="hsd"||c.startsWith("bahan bakar")||["class iii · fuel","fuel"].includes(c)||c.startsWith("class iii -");
 if(classId==="IV")return c.includes("damage control")||c.includes("pengendalian kerusakan")||c.startsWith("class iv");
 if(classId==="V")return c.includes("amunisi")||c.includes("ammunition")||/\bclass v\b/.test(c);
 if(classId==="VIII")return c.includes("medis")||c.includes("medical stores")||c.startsWith("class viii");
 if(classId==="IX")return c.includes("suku cadang")||c.includes("spare parts")||c.startsWith("class ix");
 return false;
}
