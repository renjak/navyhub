"use client";
import {useCallback,useEffect,useMemo,useRef,useState,useSyncExternalStore} from "react";
import {createClient,type User} from "@supabase/supabase-js";
import JagaDarat from "./JagaDarat";
import AdminAccess from "./AdminAccess";
import {AccountIdentityDialog} from "./AccountIdentity";
import JagaLaut from "./JagaLaut";
import StockWorkspace from "./StockWorkspace";
import StockEditors,{type StockEditorMode,type NewItemDraft,conditionFor} from "./StockEditors";
import {dateId,friendlyError,nfId,todayWib} from "./displayId";
import MaintenanceWorkspace from "./MaintenanceWorkspace";
import MaintenanceEditors,{newFaultDraft,newAssetDraft,updateMaintenanceStatus as updateFaultStatus} from "./MaintenanceEditors";
import KomandanRandu,{useKomandanQueue} from "./KomandanRandu";
import DailyWatchArchive from "./DailyWatchArchive";
import ArchiveCenter from "./ArchiveCenter";
import {PersonnelPanel} from "./PersonnelEditor";
import NightOrders,{NightOrderStatus} from "./NightOrders";
import KondisiTeknisTabs from "./KondisiTeknisTabs";
import {NavRuntimeProvider,NavRunningChips,useNav} from "./NavRuntime";
import IntroSplash from "./intro/IntroSplash";
import DashboardHome from "./DashboardHome";
import {IdleGuard} from "./Security";
import LogoLoader3D from "./LogoLoader3D";
import dynamic from "next/dynamic";
import {IS_WEB_DEMO,openRealSignIn} from "./demo/mode";
import {demoFetch,demoAuthStorage,getDemoStatus,subscribeDemoStatus,DEMO_BANNER_TEXT} from "./demo/data";
const VesselModel3D=dynamic(()=>import("./VesselModel3D"),{ssr:false,loading:()=><div className="dg-3d-loading">Memuat model 3D…</div>});
/* Browser tab = KABUZEN web demo: fictional data in the shared demo database (same-origin /api/demo proxy,
  in-browser fallback when it is offline), never the production database. Native app and installed PWA = the real, login-protected database. */
const sb=IS_WEB_DEMO
 ?createClient("https://demo.supabase.co","demo-public-key",{global:{fetch:demoFetch},auth:{storage:demoAuthStorage("sb-demo-auth-token"),persistSession:true,autoRefreshToken:false,detectSessionInUrl:false}})
 :createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
/* PDF reader is only needed for PHST import: load it on demand instead of with the app. */
let pdfjsPromise:Promise<typeof import("pdfjs-dist/legacy/build/pdf.mjs")>|null=null;
function loadPdfjs(){if(!pdfjsPromise)pdfjsPromise=import("pdfjs-dist/legacy/build/pdf.mjs").then(m=>{m.GlobalWorkerOptions.workerSrc=new URL("pdfjs-dist/legacy/build/pdf.worker.mjs",import.meta.url).toString();return m});return pdfjsPromise}
/* title = sidebar label (English per owner decision, except "Kondisi Teknis"; 2.1.7: "PHST Logbook" → "Logbook");
  nameId = Indonesian name for the breadcrumb; label/desc = Indonesian hero text. Ids and tables never change. */
const menu=[
{id:"Dashboard",title:"Dashboard",nameId:"Dasbor",label:"DASBOR",desc:"Pusat kendali · beranda",icon:"⌂"},
{id:"NAVYLOG",title:"Logbook",nameId:"Logbook",label:"LOGBOOK",desc:"Jurnal kegiatan, jaga & serah terima · Komandan Randu",icon:"▤",table:"activity_logs"},
{id:"NAVYSTOCK",title:"Stock",nameId:"Stok & Logistik",label:"STOK & LOGISTIK",desc:"Persediaan, bahan bakar, air tawar & amunisi",icon:"▣",table:"inventory_items"},
{id:"NAVYCREW",title:"Personnel",nameId:"Personel",label:"PERSONEL",desc:"Personel & jadwal jaga",icon:"♙",table:"personnel"},
{id:"NAVYMAINT",title:"Kondisi Teknis",nameId:"Kondisi Teknis",label:"KONDISI TEKNIS",desc:"Kondisi aset, kerusakan & pemeliharaan",icon:"⚙",table:"maintenance_assets"},
{id:"NAVYDOCS",title:"Archive",nameId:"Arsip",label:"ARSIP",desc:"Dokumen & arsip serah terima",icon:"▧",table:"daily_watch_reports"},
{id:"ADMINISTRATION",title:"Administration",nameId:"Administrasi",label:"ADMINISTRASI",desc:"Akun, departemen & hak akses",icon:"⚿"},
];
const menuGroups=[
 {label:"Operations",ids:["Dashboard","NAVYLOG"]},
 {label:"Logistics & personnel",ids:["NAVYSTOCK","NAVYCREW"]},
 {label:"Engineering & archive",ids:["NAVYMAINT","NAVYDOCS","ADMINISTRATION"]},
];
const navIconPaths:Record<string,React.ReactNode>={
 Dashboard:<><rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/></>,
 NAVYNAV:<><circle cx="12" cy="12" r="9"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M15.5 8.5l-2 5-5 2 2-5z"/></>,
 NAVY3D:<><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/></>,
 NAVYLOG:<><path d="M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3z"/><path d="M5 17a3 3 0 013-3h11M9 8h6"/></>,
 NAVYSTOCK:<><path d="M3 7l9-4 9 4-9 4z"/><path d="M3 7v10l9 4 9-4V7M12 11v10"/></>,
 NAVYCREW:<><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 7M18 14.5a6 6 0 013.5 5.5"/></>,
 NAVYMAINT:<><path d="M14.5 6.5a4 4 0 005 5L13 18a2.1 2.1 0 01-3-3z"/><path d="M9 15l-5 5"/></>,
 NAVYDOCS:<><rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v10h14V9M10 13h4"/></>,
 ADMINISTRATION:<><path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/></>,
};
function NavIcon({id}:{id:string}){return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{navIconPaths[id]}</svg>}
/* account-card role line; Admin shows none (2.1.6, owner) */
const roleNames:Record<string,string>={commander:"Commander",officer:"Officer",operator:"Operator",viewer:"Viewer · read only"};
type Profile={id:string;full_name:string;rank_title:string|null;unit_id:string|null;role:string;is_active:boolean;department_code:string|null;is_department_head:boolean;can_access_class_v:boolean;stock_classes?:string[]|null};
type RowData=Record<string,any>;
/* stable empty list: Personel receives rows only once they were loaded from the personnel table */
const NO_ROWS:RowData[]=[];
type ImportedPlan={activity_date:string;activity_time:string|null;title:string;description:string;category:string};
const phstSectionOrder=["A. SITUASI","B. TUGAS POKOK","C. UMUM","D. KHUSUS","F. LAIN-LAIN"];
const departmentOrder=["OPS","SIN","EKA","LOG"] as const;
function normalizeDepartment(value:string):typeof departmentOrder[number]|null{const v=value.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim();if(/\bOPS\b|DEPOPS|OPERASI/.test(v))return "OPS";if(/\bSIN\b|DEPSIN|MESIN/.test(v))return "SIN";if(/\bEKA\b|DEPEKA|ELEKTRONIK/.test(v))return "EKA";if(/\bLOG\b|DEPLOG|LOGISTIK/.test(v))return "LOG";return null;}
const monthMap:Record<string,string>={januari:"01",februari:"02",maret:"03",april:"04",mei:"05",juni:"06",juli:"07",agustus:"08",september:"09",oktober:"10",november:"11",desember:"12"};
async function readPdfText(file:File):Promise<string[]>{
 const data=new Uint8Array(await file.arrayBuffer());
 const pdfjsLib=await loadPdfjs();const task=pdfjsLib.getDocument({data});
 const pdf=await task.promise;const lines:string[]=[];
 for(let pageNo=1;pageNo<=pdf.numPages;pageNo++){
  const page=await pdf.getPage(pageNo);const content=await page.getTextContent();
  const items=content.items.filter((x:any)=>typeof x.str==="string"&&x.str.trim()).map((x:any)=>({text:x.str.trim(),y:Math.round(x.transform?.[5]||0)}));
  const rows=new Map<number,string[]>();
  for(const item of items){const arr=rows.get(item.y)||[];arr.push(item.text);rows.set(item.y,arr)}
  const sorted=[...rows.entries()].sort((a,b)=>b[0]-a[0]);
  for(const [,parts] of sorted){const line=parts.join(" ").replace(/\\s+/g," ").trim();if(line)lines.push(line)}
 }
 if(!lines.length)throw new Error("Teks PDF tidak ditemukan. Jika PDF berupa hasil scan, diperlukan OCR.");
 return lines;
}
async function readDocxText(file:File):Promise<string[]>{
 const bytes=await file.arrayBuffer(),view=new DataView(bytes);let eocd=-1;
 for(let i=bytes.byteLength-22;i>=Math.max(0,bytes.byteLength-65558);i--){if(view.getUint32(i,true)===0x06054b50){eocd=i;break}}
 if(eocd<0)throw new Error("File bukan DOCX yang valid.");
 const count=view.getUint16(eocd+10,true),central=view.getUint32(eocd+16,true);let off=central,xml="";
 for(let n=0;n<count;n++){if(view.getUint32(off,true)!==0x02014b50)break;const method=view.getUint16(off+10,true),size=view.getUint32(off+20,true),nl=view.getUint16(off+28,true),el=view.getUint16(off+30,true),cl=view.getUint16(off+32,true),local=view.getUint32(off+42,true),name=new TextDecoder().decode(new Uint8Array(bytes,off+46,nl));if(name==="word/document.xml"){const ln=view.getUint16(local+26,true),le=view.getUint16(local+28,true),start=local+30+ln+le,compressed=bytes.slice(start,start+size);if(method===0)xml=new TextDecoder().decode(compressed);else if(method===8){const ds=new DecompressionStream("deflate-raw");xml=await new Response(new Blob([compressed]).stream().pipeThrough(ds)).text()}else throw new Error("Format kompresi DOCX tidak didukung.");break}off+=46+nl+el+cl}
 if(!xml)throw new Error("Isi dokumen Word tidak ditemukan.");
 const doc=new DOMParser().parseFromString(xml,"application/xml");const body=doc.getElementsByTagName("w:body")[0];if(!body)throw new Error("Struktur dokumen Word tidak terbaca.");
 const out:string[]=[];for(const node of Array.from(body.children)){if(node.localName==="p")out.push(Array.from(node.getElementsByTagName("w:t")).map(x=>x.textContent||"").join(""));else if(node.localName==="tbl"){for(const tr of Array.from(node.getElementsByTagName("w:tr"))){out.push(Array.from(tr.getElementsByTagName("w:tc")).map(tc=>Array.from(tc.getElementsByTagName("w:t")).map(x=>x.textContent||"").join(" ")).join(" | "))}}}
 return out.map(s=>s.replace(/\s+/g," ").trim()).filter(Boolean)
}
function parsePhstHeader(lines:string[]):Record<string,string>{
 const out:Record<string,string>={};
 const keys:[string,RegExp][]=[
 ["Perwira Jaga",/Perwira\s+jaga\s*:?\s*(.+)/i],
 ["Divisi Jaga",/Divisi\s+jaga\s*:?\s*(.+)/i],
 ["Bintara Jaga",/Bintara\s+jaga\s*:?\s*(.+)/i],
 ["Caraka",/Caraka\s*:?\s*(.+)/i],
 ["Tenue Jaga",/Tenue\s+jaga\s*:?\s*(.+)/i]
 ];
 for(const raw of lines){const line=raw.replace(/\s+/g," ").trim();for(const [key,re] of keys){const m=line.match(re);if(m&&!out[key])out[key]=m[1].trim()}}
 return out;
}
function parsePhstDailyMeta(lines:string[]):Array<{activity_date:string;meta:Record<string,string>}>{
 const out:Array<{activity_date:string;meta:Record<string,string>}>=[];let date="",meta:Record<string,string>={},inHeader=false;
 const flush=()=>{if(date&&Object.keys(meta).length)out.push({activity_date:date,meta:{...meta}})};
 for(const raw of lines){
  const line=raw.replace(/\s+/g," ").trim();if(!line)continue;
  const dm=line.match(/(?:Hari\s*\/\s*tanggal\s*:?\s*)?(Senin|Selasa|Rabu|Kamis|Jumat|Sabtu|Minggu)?\s*,?\s*(\d{1,2})\s+(Januari|Februari|Maret|April|Mei|Juni|Juli|Agustus|September|Oktober|November|Desember)\s+(\d{4})/i);
  if(dm){flush();date=dm[4]+"-"+monthMap[dm[3].toLowerCase()]+"-"+dm[2].padStart(2,"0");meta={};inHeader=true;continue}
  if(!date||!inHeader)continue;
  if(/^A\.\s*SITUASI/i.test(line)){inHeader=false;continue}
  const labels:[string,RegExp][]=[["Perwira Jaga",/Perwira\s+jaga\s*:?\s*(.+)/i],["Divisi Jaga",/Divisi\s+jaga\s*:?\s*(.+)/i],["Bintara Jaga",/Bintara\s+jaga\s*:?\s*(.+)/i],["Caraka",/Caraka\s*:?\s*(.+)/i],["Tenue Jaga",/Tenue\s+jaga\s*:?\s*(.+)/i]];
  for(const [key,re] of labels){const m=line.match(re);if(m)meta[key]=m[1].trim()}
 }
 flush();return out;
}
function parsePhstLines(lines:string[]):ImportedPlan[]{
 const out:ImportedPlan[]=[];let date="";let section="";let inGeneral=false;
 const push=(category:string,title:string,description="",time:string|null=null)=>{if(date&&title.trim())out.push({activity_date:date,activity_time:time,title:title.trim(),description:description.trim(),category})};
 for(const raw of lines){
  const line=raw.replace(/\s+/g," ").trim();if(!line)continue;
  const dm=line.match(/(?:Hari\s*\/\s*tanggal\s*:?\s*)?(Senin|Selasa|Rabu|Kamis|Jumat|Sabtu|Minggu)?\s*,?\s*(\d{1,2})\s+(Januari|Februari|Maret|April|Mei|Juni|Juli|Agustus|September|Oktober|November|Desember)\s+(\d{4})/i);
  if(dm){date=dm[4]+"-"+monthMap[dm[3].toLowerCase()]+"-"+dm[2].padStart(2,"0");section="";inGeneral=false;continue}
  if(!date)continue;
  if(/^A\.\s*SITUASI/i.test(line)){section="A. SITUASI";inGeneral=false;continue}
  if(/^B\.\s*TUGAS\s+POKOK/i.test(line)){section="B. TUGAS POKOK";inGeneral=false;const val=line.replace(/^B\.\s*TUGAS\s+POKOK\s*:?/i,"").trim();if(val)push(section,"Tugas Pokok",val);continue}
  if(/^C\.\s*UMUM/i.test(line)){section="C. UMUM";inGeneral=true;continue}
  if(/^D\.\s*KHUSUS/i.test(line)){section="D. KHUSUS";inGeneral=false;continue}
  if(/^(?:E|F)\.\s*LAIN/i.test(line)){section="F. LAIN-LAIN";inGeneral=false;continue}
  if(section==="A. SITUASI"){
   const m=line.match(/^[a-b]\.?\s*([^:|]+?)\s*:\s*(.+)$/i);
   if(m)push(section,m[1].replace(/\s+/g," ").trim(),m[2]);
   else if(/\|/.test(line)){const cells=line.split("|").map(x=>x.trim()).filter(Boolean);if(cells.length>=2)push(section,cells[0],cells.slice(1).join(" "))}
   continue;
  }
  if(section==="B. TUGAS POKOK"){
   const val=line.replace(/^B\.\s*TUGAS\s+POKOK\s*:?/i,"").replace(/^:\s*/,"").trim();
   if(val)push(section,"Tugas Pokok",val);continue;
  }
  if(section==="C. UMUM"){
   const clean=line.replace(/^[-•–]\s*/,"").trim();
   const tm=clean.match(/^(\d{1,2})[.:](\d{2})\s*:\s*(.+)$/);
   if(tm)push(section,tm[3], "",tm[1].padStart(2,"0")+":"+tm[2]);
   continue;
  }
  if(section==="D. KHUSUS"){
   if(/^N\s*O\s*\|/i.test(line)||/DEPARTEMEN.*KEGIATAN/i.test(line)||/^NO\s*\|/i.test(line))continue;
   if(/^\d+\s*\|/.test(line)){
    const cells=line.split("|").map(x=>x.trim());
    if(cells.length>=3){
     const dept=normalizeDepartment(cells[1].replace(/^\d+\s*/,"").trim());
     if(!dept)continue;
     const activities=(cells[2]||"").split(/\s+-\s+/).map(x=>x.replace(/^[-•]\s*/,"").trim()).filter(Boolean);
     const risk=(cells[3]||"").trim();
     push(section,dept,["Kegiatan:",...activities.map(x=>"• "+x),risk?"Manajemen risiko: "+risk:""].filter(Boolean).join("\n"));
    }
   }
   continue;
  }
  if(/^a\.?\s*n\.?\s*Komandan|^Komandan\s+KRI|^Palaksa\b|^Mengetahui\b/i.test(line)){section="";continue}
  if(section==="F. LAIN-LAIN"){
   const m=line.match(/^[a-z]\.?\s*(.+)$/i);const val=(m?m[1]:line).replace(/^[-•–]\s*/,"").trim();
   if(val)push(section,val);
  }
 }
 return out;
}
const round2=(n:number)=>Math.round(n*100)/100;
function LogShip3D({sb,unitId,userId,role,canAccessClassV,modes}:{sb:any;unitId:string;userId:string;role:string;canAccessClassV:boolean;modes:Array<"jaga"|"putar-ulang"|"latihan">}){const nav=useNav();return <VesselModel3D supabase={sb} unitId={unitId} userId={userId} role={role} canAccessClassV={canAccessClassV} modes={modes} nav={{gps:nav.gps,sim:null}} className="dg-3d"/>}
export default function Home(){
 const [user,setUser]=useState<User|null>(null),[profile,setProfile]=useState<Profile|null>(null),[loading,setLoading]=useState(true),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[module,setModule]=useState("Dashboard"),[rows,setRows]=useState<RowData[]>([]),[rowsTable,setRowsTable]=useState(""),[movements,setMovements]=useState<RowData[]>([]),[search,setSearch]=useState(""),[notice,setNotice]=useState("");
 const [supplyDraft,setSupplyDraft]=useState<RowData|null>(null),[supplySaving,setSupplySaving]=useState(false);
 const [skiffFuelDraft,setSkiffFuelDraft]=useState<RowData|null>(null),[skiffFuelSaving,setSkiffFuelSaving]=useState(false);
 const [maintenanceRows,setMaintenanceRows]=useState<RowData[]>([]),[maintenanceDraft,setMaintenanceDraft]=useState<RowData|null>(null);
 const [assetDraft,setAssetDraft]=useState<RowData|null>(null),[maintSection,setMaintSection]=useState("ALL");
 const [stockEditor,setStockEditor]=useState<{mode:StockEditorMode;itemId?:string;draft?:NewItemDraft}|null>(null);
 const [expandedStockClass,setExpandedStockClass]=useState<string|null>("bahan_bakar");
 const [docPlans,setDocPlans]=useState<ImportedPlan[]>([]);
 const [docMeta,setDocMeta]=useState<Record<string,string>>({});
 const [docDailyMeta,setDocDailyMeta]=useState<Array<{activity_date:string;meta:Record<string,string>}>>([]);
 const [docName,setDocName]=useState("");
 const [docBusy,setDocBusy]=useState(false);
 const refreshProfile=useCallback(async(u:User)=>{const {data,error}=await sb.from("profiles").select("id,full_name,rank_title,unit_id,role,is_active,department_code,is_department_head,can_access_class_v,stock_classes").eq("id",u.id).maybeSingle();if(error)throw error;setProfile(data as Profile|null)},[]);
 /* 2.1.8: after the Admin changes the name/rank of the signed-in account (sidebar account card or Administration),
    reload the profile so the sidebar name and the Dashboard greeting update at once. If the reload fails the saved
    values are shown directly (the database already stored them). identityRev reloads the Administration list. */
 const [identityOpen,setIdentityOpen]=useState(false),[identityRev,setIdentityRev]=useState(0);
 const applyIdentity=useCallback(async(id:string,fullName:string,rankTitle:string|null)=>{if(!user||id!==user.id)return;
  try{await refreshProfile(user)}catch{setProfile(p=>p&&p.id===id?{...p,full_name:fullName,rank_title:rankTitle}:p)}},[user,refreshProfile]);
 useEffect(()=>{let alive=true;const t0=performance.now();sb.auth.getSession().then(async({data})=>{const u=data.session?.user??null;if(!alive)return;setUser(u);if(u){try{await refreshProfile(u)}catch(e){setError("Gagal memuat profil akun.")}}/* keep the 3D loading mark on screen long enough for one full turn */const wait=Math.max(0,1500-(performance.now()-t0));window.setTimeout(()=>{if(alive)setLoading(false)},wait)});const {data:listener}=sb.auth.onAuthStateChange((_event,session)=>{const u=session?.user??null;setUser(u);if(!u){setProfile(null);setRows([]);setRowsTable("");setMovements([])}else{setTimeout(()=>refreshProfile(u).catch(()=>setError("Gagal memuat profil.")),0)}});return()=>{alive=false;listener.subscription.unsubscribe()}},[refreshProfile]);
 const isViewer=profile?.role==="viewer";
 const isAdmin=profile?.role==="admin";
 const canManage=profile?.role==="admin"||profile?.role==="commander";
 /* 2.2.0 (pemilik): PHST harian diunggah oleh Perwira Jaga Darat yang bertugas sebelumnya → setiap perwira aktif boleh mengunggah (RLS v220). */
 const canUploadPhst=canManage||profile?.role==="officer";
 const canAccessClassV=canManage||profile?.can_access_class_v===true;
 const canOperate=["admin","commander","officer","operator"].includes(profile?.role||"");
 /* Komandan Randu (P1): Komandan dan Admin (web demo: KABUZEN = admin). */
 const canRandu=(profile?.role==="admin"||profile?.role==="commander")&&!isViewer;
 const visibleMenu=useMemo(()=>menu.filter(m=>m.id!=="ADMINISTRATION"||isAdmin),[isAdmin]);
 const selected=menu.find(m=>m.id===module);
 useEffect(()=>{if(!visibleMenu.some(m=>m.id===module))setModule("Dashboard")},[visibleMenu,module]);
 async function handlePhstUpload(e:React.ChangeEvent<HTMLInputElement>){const file=e.target.files?.[0];if(!file)return;setDocBusy(true);setNotice("");setDocName(file.name);try{const ext=file.name.toLowerCase();const lines=ext.endsWith(".docx")?await readDocxText(file):ext.endsWith(".pdf")?await readPdfText(file):(()=>{throw new Error("Gunakan dokumen Word (.docx) atau PDF (.pdf).")})();const parsed=parsePhstLines(lines);if(!parsed.length)throw new Error("Tidak ditemukan bagian A sampai E atau jadwal kegiatan. Periksa format PHST.");const meta=parsePhstHeader(lines);setDocMeta(meta);setDocDailyMeta(parsePhstDailyMeta(lines));if(Object.keys(meta).length)parsed.push({activity_date:parsed[0].activity_date,activity_time:null,title:"Petugas dan kesiapan jaga",description:Object.entries(meta).map(([k,v])=>k+": "+v).join("\n"),category:"PHST META"});setDocPlans(parsed);setNotice("Dokumen berhasil dibaca. Periksa hasil ekstraksi sebelum menyimpan ke Logbook.")}catch(err){setDocPlans([]);setNotice(friendlyError(err,"Dokumen gagal diproses."))}finally{setDocBusy(false);e.target.value=""}}
 async function importPhstPlans(){
  if(!profile?.unit_id||!user||!docPlans.length){setNotice("Pastikan akun, unit, dan dokumen PHST sudah tersedia.");return;}
  setBusy(true);setNotice("");
  const phstCategories=["A. SITUASI","B. TUGAS POKOK","C. UMUM","D. KHUSUS","E. LAIN-LAIN","F. LAIN-LAIN","PHST META"];
  const {data:existingRows,error:readError}=await sb.from("activity_logs").select("activity_date,activity_time,title,description,category").eq("unit_id",profile.unit_id).in("category",phstCategories);
  if(readError){setNotice("Riwayat PHST tidak dapat diverifikasi; tidak ada data yang diubah: "+friendlyError(readError));setBusy(false);return;}
  const canonicalCategory=(value:string)=>value==="E. LAIN-LAIN"?"F. LAIN-LAIN":value;
  const recordKey=(row:any)=>JSON.stringify([row.activity_date,row.activity_time||null,String(row.title||"").trim(),String(row.description||"").trim(),canonicalCategory(String(row.category||""))]);
  const existingKeys=new Set((existingRows||[]).map(recordKey));
  const newPlans=docPlans.filter(plan=>{const key=recordKey(plan);if(existingKeys.has(key))return false;existingKeys.add(key);return true;});
  if(!newPlans.length){setNotice("Seluruh isi PHST sudah tercatat. Tidak ada data yang ditambahkan dan riwayat tetap utuh.");setBusy(false);return;}
  const payload=newPlans.map(p=>({unit_id:profile.unit_id,created_by:user.id,activity_date:p.activity_date,activity_time:p.activity_time,title:p.title,description:p.description,category:canonicalCategory(p.category),status:"draft"}));
  // Import every dated duty roster independently; only C. UMUM rows become the officer checklist.
  // Section C of a day that the Komandan already reviewed is locked in the database: do not re-import it.
  const reviewedDates:string[]=[];
  /* 2.2.0/2.2.1: an officer may not change a day the Komandan has already reviewed. Every date of the document is checked
     once up front (also dates without a duty roster); such a day is skipped completely - no order, no checklist and no
     A/B/D/F log rows - instead of aborting the whole import. If the check itself fails nothing is written.
     Admin/Komandan keep the previous behaviour (order and log rows updated, Section C not re-imported). */
  const lockedSet=new Set<string>();
  if(!canManage){
   const docDates=Array.from(new Set([...docPlans.map(p=>p.activity_date),...docDailyMeta.map(d=>d.activity_date)].filter(Boolean)));
   if(docDates.length){
    const {data:ords,error:ordErr}=await sb.from("phst_daily_orders").select("id,activity_date").eq("unit_id",profile.unit_id).in("activity_date",docDates);
    if(ordErr){setNotice("Status Komandan Randu tidak dapat diperiksa; tidak ada data yang diubah: "+friendlyError(ordErr));setBusy(false);return;}
    const ordIds=(ords||[]).map((o:any)=>o.id);
    if(ordIds.length){
     const {data:rvs,error:rvErr}=await sb.from("phst_commander_reviews").select("daily_order_id").in("daily_order_id",ordIds);
     if(rvErr){setNotice("Status Komandan Randu tidak dapat diperiksa; tidak ada data yang diubah: "+friendlyError(rvErr));setBusy(false);return;}
     const reviewedIds=new Set((rvs||[]).map((r:any)=>r.daily_order_id));
     for(const o of ords||[])if(reviewedIds.has(o.id))lockedSet.add(String(o.activity_date).slice(0,10));
    }
   }
  }
  const lockedDates=Array.from(lockedSet).sort();
  const finalPayload=lockedSet.size?payload.filter(r=>!lockedSet.has(r.activity_date)):payload;
  for(const dailyMeta of docDailyMeta){
   const meta=dailyMeta.meta,officer=meta["Perwira Jaga"]||"";
   const officerNrp=(officer.match(/NRP\s*([\w/.-]+)/i)||[])[1]||null;
   const cleanOfficer=officer.replace(/\s*NRP\s*[\w/.-]+/i,"").trim();
   const dayPlans=docPlans.filter(p=>p.activity_date===dailyMeta.activity_date);const pick=(cat:string,re:RegExp)=>dayPlans.find(p=>p.category===cat&&re.test(p.title))?.description?.trim()||"";
   const brief:Record<string,string>={};const pos=pick("A. SITUASI",/posisi/i),siaga=pick("A. SITUASI",/siaga/i),tugas=pick("B. TUGAS POKOK",/tugas/i);if(pos)brief.situation=pos;if(siaga)brief.readiness_level=siaga;if(tugas)brief.main_task=tugas;
   if(lockedSet.has(dailyMeta.activity_date))continue; // reviewed day, officer upload: nothing of that day is written
   const {data:daily,error:dailyError}=await sb.from("phst_daily_orders").upsert({unit_id:profile.unit_id,activity_date:dailyMeta.activity_date,duty_officer:cleanOfficer,duty_officer_nrp:officerNrp,duty_division:meta["Divisi Jaga"]||"",duty_nco:meta["Bintara Jaga"]||"",duty_messenger:meta["Caraka"]||"",duty_attire:meta["Tenue Jaga"]||"",...brief,source_file:docName,source_verified:true},{onConflict:"unit_id,activity_date"}).select("id").single();
   if(dailyError){setNotice("Data personel PHST "+dailyMeta.activity_date+" gagal disimpan: "+friendlyError(dailyError));setBusy(false);return;}
   const checklist=docPlans.filter(p=>p.activity_date===dailyMeta.activity_date&&p.category==="C. UMUM"&&p.activity_time).map((p,i)=>({unit_id:profile.unit_id,daily_order_id:daily.id,sequence_no:i+1,scheduled_time:p.activity_time,activity_text:p.title}));
   if(checklist.length){const {data:reviewed}=await sb.from("phst_commander_reviews").select("id").eq("daily_order_id",daily.id).maybeSingle();
   if(reviewed)reviewedDates.push(dailyMeta.activity_date);else{const {error:checkError}=await sb.from("phst_checklist_items").upsert(checklist,{onConflict:"daily_order_id,sequence_no"});
   if(checkError){setNotice("Ceklis Bagian C "+dailyMeta.activity_date+" gagal disimpan: "+friendlyError(checkError));setBusy(false);return;}}}
  }
  const {error:insertError}=finalPayload.length?await sb.from("activity_logs").insert(finalPayload):{error:null};
  if(insertError){setNotice("PHST gagal disimpan. Riwayat lama tetap aman: "+friendlyError(insertError));}
  else{
   const reviewedNote=reviewedDates.map(d=>" PHST "+dateId(d)+": sudah di-Randu Komandan — ceklis Bagian C tidak diimpor ulang.").join("");
   const lockedNote=lockedDates.map(d=>" PHST "+dateId(d)+": sudah di-Randu Komandan — data hari itu tidak diubah.").join("");
   setDocPlans([]);setDocMeta({});setDocDailyMeta([]);setDocName("");setLogRefresh(n=>n+1);randuQueue.reload();
   const wroteDay=docDailyMeta.some(d=>!lockedSet.has(d.activity_date));
   await loadModule((finalPayload.length||wroteDay?"PHST berhasil disimpan tanpa menghapus riwayat. "+finalPayload.length+" data baru ditambahkan; "+(docPlans.length-newPlans.length)+" data identik dilewati.":"Tidak ada data yang diubah.")+reviewedNote+lockedNote);
  }
  setBusy(false);
 }
 /* msg: result text of the action that triggered the reload (kept visible; load errors are appended).
    rowsTable records which table `rows` came from, so a module never draws rows left over from the previous one
    while its own request is in flight; loadSeq drops the result of an older request that finishes after a newer one. */
 const loadSeq=useRef(0);
 const loadModule=useCallback(async(msg?:string)=>{if(!selected?.table||!profile?.unit_id)return;const seq=++loadSeq.current;setBusy(true);setNotice(msg||"");const notes:string[]=msg?[msg]:[];
  /* personnel: managers also read TMT (seniority order, PersonnelEditor/rankOrder); the directory RPC has no private columns. */
  let q:any=selected.table==="personnel"?(canManage?sb.from("personnel").select("id,unit_id,roster_period,sequence_no,full_name,rank_title,nrp,position,department_code,tmt_entry,tmt_last_promotion,created_at,updated_at").eq("unit_id",profile.unit_id)
   :sb.rpc("personnel_directory").select("id,unit_id,roster_period,sequence_no,full_name,rank_title,nrp,position,department_code,created_at,updated_at")).limit(500):sb.from(selected.table).select("*").eq("unit_id",profile.unit_id).limit(500);
  /* Class V rows are hidden by RLS ("restrict inventory reads by stock class"); no client filter, it also dropped rows without supply_class. */
  if(selected.table==="personnel")q=q.order("sequence_no",{ascending:true});else if(selected.table==="inventory_items")q=q.order("item_name",{ascending:true});else q=q.order("created_at",{ascending:false});
  const {data,error}=await q;if(seq!==loadSeq.current)return;if(error){notes.push("Data tidak dapat dimuat: "+friendlyError(error));setRows([])}else setRows((data||[]) as RowData[]);setRowsTable(selected.table);
  if(module==="NAVYSTOCK"){const {data:m,error:me}=await sb.from("stock_movements").select("*").eq("unit_id",profile.unit_id).order("movement_date",{ascending:false}).order("created_at",{ascending:false}).limit(100);if(seq!==loadSeq.current)return;setMovements((m||[]) as RowData[]);
   if(me)notes.push("Riwayat transaksi tidak dapat dimuat: "+friendlyError(me))}else setMovements([]);
  if(module==="NAVYMAINT"){const {data:m,error:me}=await sb.from("maintenance_records").select("*").eq("unit_id",profile.unit_id).order("report_date",{ascending:false}).limit(200);if(seq!==loadSeq.current)return;setMaintenanceRows((m||[]) as RowData[]);
   if(me)notes.push("Riwayat kerusakan belum dapat dimuat: "+friendlyError(me))}else setMaintenanceRows([]);
  setNotice(notes.join(" "));setBusy(false)},[selected,profile?.unit_id,module,canManage]);
 useEffect(()=>{if(user&&profile?.unit_id&&profile.is_active)loadModule()},[user,profile,loadModule]);
 async function saveSkiffFuelData(){
  if(!isAdmin||!profile?.unit_id||!user||!skiffFuelDraft?.id){setNotice("Data BBM skoci tidak tersedia atau akun bukan Admin.");return}
  const fail=(m:string)=>setSkiffFuelDraft((v:any)=>v?{...v,_err:m}:v);
  const unitId=profile.unit_id,itemId=skiffFuelDraft.id,shown=Number(skiffFuelDraft.stock_ready_current||0),target=Number(skiffFuelDraft.target_stock);
  if(String(skiffFuelDraft.target_stock??"").trim()===""||!Number.isFinite(target)||target<0){fail("Isi BBM skoci harus berupa angka nol liter atau lebih.");return}
  setSkiffFuelSaving(true);setNotice("");
  try{
   /* The litres entered are an absolute reading: the adjustment is computed from the balance stored now,
      not the one loaded with the page (another account may have recorded movements since). */
   const {data:cur,error:readError}=await sb.from("inventory_items").select("stock_ready").eq("id",itemId).eq("unit_id",unitId).single();
   if(readError||!cur){fail("Saldo terkini tidak dapat dibaca, jadi tidak ada perubahan yang disimpan: "+friendlyError(readError,"data BBM skoci tidak ditemukan."));return}
   const stored=Number(cur.stock_ready||0),delta=round2(target-stored);
   if(delta===0){setSkiffFuelDraft(null);await loadModule("Tidak ada perubahan: BBM skoci sudah "+nfId(stored,2)+" liter.");return}
   const {error}=await sb.from("stock_movements").insert({unit_id:unitId,item_id:itemId,movement_type:delta>0?"inbound":"outbound",quantity:Math.abs(delta),
    movement_date:todayWib(),condition_status:conditionFor(skiffFuelDraft),movement_purpose:"PENYESUAIAN",notes:"Penyesuaian saldo BBM skoci oleh Admin",recorded_by:user.id});
   if(error){fail("Penyesuaian liter gagal: "+friendlyError(error));return}
   const {data:after}=await sb.from("inventory_items").select("stock_ready").eq("id",itemId).eq("unit_id",unitId).maybeSingle();
   const bal=after?Number(after.stock_ready??target):target;
   setSkiffFuelDraft(null);
   await loadModule("BBM skoci kini "+nfId(bal,2)+" liter."+(Math.abs(stored-shown)>=0.005?" Saldo tersimpan sudah berubah sejak formulir dibuka ("+nfId(stored,2)+" liter), jadi penyesuaian dihitung dari saldo terbaru.":"")+" Penyesuaian saldo tercatat di riwayat transaksi.")}
  catch(error:any){fail(friendlyError(error,"Perubahan BBM skoci gagal disimpan."))}finally{setSkiffFuelSaving(false)}
  }
 async function saveSupplyData(){
  if(!isAdmin||!profile?.unit_id||!user||!supplyDraft){setNotice("Hanya Admin yang dapat mengubah data Air Tawar dan HSD.");return}
  const fail=(m:string)=>setSupplyDraft((v:any)=>v?{...v,_err:m}:v);
  const label=supplyDraft.category==="Air Tawar"?"Air Tawar":"HSD";
  const unitId=profile.unit_id,itemId=supplyDraft.id;
  const shown=Number(supplyDraft.stock_ready_current||0),target=Number(supplyDraft.target_stock),capacity=Number(supplyDraft.capacity_liters);
  if(String(supplyDraft.target_stock??"").trim()===""||!Number.isFinite(target)||target<0||!Number.isFinite(capacity)||capacity<=0){fail("Isi tangki harus nol liter atau lebih dan kapasitas harus lebih dari nol.");return}
  if(target>capacity){fail("Isi tangki tidak boleh melebihi kapasitas tangki.");return}
  setSupplySaving(true);setNotice("");
  try{
   /* An absolute tank reading: the adjustment is computed from the balance stored now (another account may have
      recorded movements since the modal opened). The balance trigger checks the STORED capacity, so a larger
      capacity is saved before the movement and a smaller one after it. */
   const {data:cur,error:readError}=await sb.from("inventory_items").select("stock_ready,capacity_liters").eq("id",itemId).eq("unit_id",unitId).single();
   if(readError||!cur)throw new Error("Saldo terkini tidak dapat dibaca, jadi tidak ada perubahan yang disimpan: "+friendlyError(readError,"data tangki tidak ditemukan."));
   const stored=Number(cur.stock_ready||0),storedCap=cur.capacity_liters==null?null:Number(cur.capacity_liters);
   const delta=round2(target-stored),capChanged=storedCap===null||Math.abs(storedCap-capacity)>=0.005,raiseFirst=capChanged&&(storedCap===null||capacity>storedCap);
   const saveCapacity=async(afterMovement:boolean)=>{const {error}=await sb.from("inventory_items").update({capacity_liters:capacity,updated_at:new Date().toISOString()}).eq("id",itemId).eq("unit_id",unitId);
    if(error)throw new Error((afterMovement&&delta!==0?"Saldo tercatat, tetapi pembaruan kapasitas gagal: ":"Pembaruan kapasitas gagal: ")+friendlyError(error))};
   if(raiseFirst)await saveCapacity(false);
   if(delta!==0){
    const {error}=await sb.from("stock_movements").insert({unit_id:unitId,item_id:itemId,movement_type:delta>0?"inbound":"outbound",quantity:Math.abs(delta),
     movement_date:todayWib(),condition_status:"not_applicable",movement_purpose:"PENYESUAIAN",notes:"Penyesuaian saldo "+label+" oleh Admin",recorded_by:user.id});
    if(error)throw new Error((raiseFirst?"Kapasitas sudah diperbarui menjadi "+nfId(capacity,2)+" liter, tetapi penyesuaian saldo gagal: ":"Penyesuaian saldo gagal: ")+friendlyError(error));
    }
   if(capChanged&&!raiseFirst)await saveCapacity(true);
   const {data,error:refreshError}=await sb.from("inventory_items").select("id,item_name,category,capacity_liters,stock_ready,stock_unready,unit_of_measure").eq("unit_id",unitId).eq("is_active",true).in("category",["Air Tawar","BBM"]);
   const row=((data||[]) as RowData[]).find(r=>r.id===itemId);
   const bal=row?Number(row.stock_ready??target):target,capNow=row&&row.capacity_liters!=null?Number(row.capacity_liters):capacity;
   const msg=delta===0&&!capChanged?"Tidak ada perubahan: "+label+" sudah "+nfId(stored,2)+" liter dari kapasitas "+nfId(capacity,2)+" liter."
    :label+" diperbarui: isi "+nfId(bal,2)+" liter dari kapasitas "+nfId(capNow,2)+" liter."+(delta!==0?" Penyesuaian saldo tercatat di riwayat transaksi.":"")
     +(Math.abs(stored-shown)>=0.005?" Saldo tersimpan sudah berubah sejak formulir dibuka ("+nfId(stored,2)+" liter), jadi penyesuaian dihitung dari saldo terbaru.":"");
   setSupplyDraft(null);
   if(refreshError){setNotice("Data tersimpan, tetapi tampilan belum dapat diperbarui: "+friendlyError(refreshError));return}
   if(module==="NAVYSTOCK")await loadModule(msg);else setNotice(msg);
  }catch(error:any){fail(friendlyError(error,"Perubahan data gagal disimpan."))}
  finally{setSupplySaving(false)}
  }
 async function login(e:React.FormEvent){e.preventDefault();setBusy(true);setError("");const {error}=await sb.auth.signInWithPassword({email:email.trim(),password});if(error)setError("Gagal masuk. Periksa email/kata sandi atau hubungi administrator.");setBusy(false)}
 const [clock,setClock]=useState<Date|null>(null);
 useEffect(()=>{setClock(new Date());const t=setInterval(()=>setClock(new Date()),20000);return()=>clearInterval(t)},[]);
 /* Jaga Darat date lives here so it survives the Paga ⇄ Komandan switch and the Jaga Darat/Laut/Arsip tabs;
    it starts again at today (WIB) when the logbook is opened from another module. */
 const [darDate,setDarDate]=useState(()=>todayWib()),[komandanFocus,setKomandanFocus]=useState<string|null>(null);
 const moduleRef=useRef(module);moduleRef.current=module;
 const openModule=useCallback((id:string)=>{if(id==="NAVYLOG"&&moduleRef.current!=="NAVYLOG")setDarDate(todayWib());setModule(id);setSearch("");setNotice("");setStockEditor(null);window.scrollTo({top:0})},[]);
 const tf=(o:Intl.DateTimeFormatOptions)=>clock?new Intl.DateTimeFormat("id-ID",o).format(clock):"—";
 const clockWib=tf({timeZone:"Asia/Jakarta",hour:"2-digit",minute:"2-digit",hour12:false}),clockUtc=tf({timeZone:"UTC",hour:"2-digit",minute:"2-digit",hour12:false}),clockDate=tf({timeZone:"Asia/Jakarta",weekday:"short",day:"numeric",month:"short",year:"numeric"});
 const envName=process.env.NEXT_PUBLIC_VERCEL_ENV||"";
 const cleanName=profile?.full_name&&profile.full_name.toLowerCase()!==String(profile.role).toLowerCase()?profile.full_name:"";
 const displayName=cleanName||(profile?.role?profile.role.charAt(0).toUpperCase()+profile.role.slice(1):"Pengguna");
 const greetName=cleanName?(profile?.rank_title?profile.rank_title+" ":"")+cleanName.split(" ")[0]:displayName;
 const initials=displayName.split(/\s+/).map(w=>w[0]).join("").slice(0,2).toUpperCase();
 /* 2.1.6 (owner): the account card shows no role line for Admin. */
 const roleLabel=profile?.role==="admin"?"":roleNames[profile?.role||""]||profile?.role||"";
 const [logTab,setLogTab]=useState<"darat"|"laut"|"malam"|"arsip">("darat"),[logRefresh,setLogRefresh]=useState(0);
 /* Logbook view (P1): Paga = Jaga Darat/Laut/Perintah Malam/Arsip; Komandan = Komandan Randu review + Perintah Malam status (admin/commander only). */
 const [logView,setLogView]=useState<"paga"|"komandan">("paga");
 const randuQueue=useKomandanQueue(sb,profile?.unit_id,canRandu);
 const randuCount=canRandu?randuQueue.pending.length:0;
 /* orderId: open that PHST day (Jaga Darat "Buka tampilan Komandan"); none = first day waiting for Randu (chip, tile). */
 const openKomandanAt=(orderId:string|null)=>{openModule("NAVYLOG");setKomandanFocus(orderId);setLogView("komandan")};
 const openKomandan=()=>openKomandanAt(null);
 /* Web demo: shared demo database ("online") or in-browser fallback ("offline"). */
 const demoStatus=useSyncExternalStore(subscribeDemoStatus,getDemoStatus,()=>"online" as const);
 const [focusPart,setFocusPart]=useState<string|undefined>(undefined);
 const pickAssetRoom=useCallback((name:string)=>{setAssetDraft((d:any)=>d?{...d,location_label:name}:newAssetDraft(maintSection,name));setNotice("Lokasi aset diisi: "+name+". Lengkapi kode dan nama aset pada formulir.")},[maintSection]);
 /* The 3D loading mark stays mounted as an overlay and fades out over the next screen (opening globe,
    login or dashboard) instead of being cut away. Same element in every branch, so it never restarts. */
 const [loaderPhase,setLoaderPhase]=useState<"on"|"leaving"|"off">("on");
 useEffect(()=>{if(!loading)setLoaderPhase(p=>p==="on"?"leaving":p)},[loading]);
 useEffect(()=>{if(loaderPhase!=="leaving")return;const t=window.setTimeout(()=>setLoaderPhase("off"),950);return()=>window.clearTimeout(t)},[loaderPhase]);
 const withLoader=(content:React.ReactNode)=><>{content}{loaderPhase!=="off"&&<LogoLoader3D label="MEMUAT SISTEM" overlay leaving={loaderPhase==="leaving"}/>}</>;
 if(loading)return withLoader(null);
 if(!user)return withLoader(<main className="login"><section className="loginbox"><img className="alnav-brand-logo alnav-login-logo" src="/branding/alnav-dms-logo.jpg" alt="Logo resmi ALNAV DMS"/>
<img className="dg-login-ship" src="/images/kri-alamang-644-side.png" alt="Gambar garis KRI ALAMANG-644"/><small><span lang="en">Welcome aboard</span> · SISTEM MANAJEMEN KAPAL</small><h1>ALNAV DMS</h1><p>
Administrasi kapal dan logbook operasional terpadu</p><div className="ship">KRI ALAMANG-644 <span>● AKSES AMAN</span></div><form onSubmit={login}><label htmlFor="login-email">Email akun terdaftar</label>
<input id="login-email" type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/><label htmlFor="login-password">Kata sandi</label><input id="login-password" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/>
{error&&<div className="error" role="alert">{error}</div>}<button disabled={busy}>{busy?"Memeriksa…":"Masuk ke ALNAV DMS"}</button></form><footer>Akses terbatas untuk pengguna yang berwenang.</footer></section></main>);
 if(!profile?.unit_id||!profile.is_active)return withLoader(<main className="login"><section className="loginbox">
<img className="alnav-brand-logo alnav-login-logo" src="/branding/alnav-dms-logo.jpg" alt="Logo resmi ALNAV DMS"/><small>AKSES AKUN</small><h1>ALNAV DMS</h1><p>Akun berhasil masuk,
tetapi belum diaktifkan atau belum ditautkan ke unit.</p><button onClick={()=>sb.auth.signOut({scope:"local"})}>Keluar</button></section></main>);
 const unitId=profile.unit_id;
return withLoader(<NavRuntimeProvider supabase={sb} unitId={profile.unit_id} isAdmin={isAdmin&&!IS_WEB_DEMO} autoSim={IS_WEB_DEMO} autoMaster={isAdmin&&!IS_WEB_DEMO}><IntroSplash/>{!IS_WEB_DEMO&&<IdleGuard sb={sb} email={user.email||""}/>}<div className="dg-app">
<aside className="dg-glass dg-side">
<div className="dg-logo"><img src="/branding/alnav-dms-logo.jpg" alt="Logo resmi ALNAV DMS — Alamang Naval Data Management System"/></div>
<button type="button" className="dg-ship" onClick={()=>openModule("Dashboard")}><b className="dg-h">KRI ALAMANG-644</b><small>
{!IS_WEB_DEMO&&envName==="preview"?"Pratinjau · bukan produksi":"Satuan Kapal Cepat · Koarmada I"}</small>
</button>
<nav className="dg-nav" aria-label="Modul">{menuGroups.map(g=><div key={g.label} className="dg-nav-group"><div className="dg-nav-label" lang="en">{g.label}</div>{g.ids.filter(id=>visibleMenu.some(m=>m.id===id)).map(id=>{const m=menu.find(x=>x.id===id)!;return <button type="button" key={id} aria-current={module===id?"page":undefined} onClick={()=>openModule(id)}><NavIcon id={id}/><span lang={m.title===m.nameId?undefined:"en"}>{m.title}</span>{id==="NAVYLOG"&&randuCount>0&&<><span className="dg-randu-badge" aria-hidden="true">{randuCount}</span><span className="dg-sr">, {randuCount} logbook menunggu Komandan Randu</span></>}</button>})}</div>)}</nav>
<div className="dg-user">
{/* 2.1.8 (owner): only the Admin edits the account name/rank here (web demo: the active web user, KABUZEN = admin). */}
{isAdmin?<button type="button" className="dg-user-edit" aria-haspopup="dialog" aria-label={"Ubah nama & pangkat · "+displayName} title="Ubah nama & pangkat" onClick={()=>setIdentityOpen(true)}>
<span className="dg-avatar" aria-hidden="true">{initials}</span>
<span className="dg-user-text"><b>{displayName}</b>{roleLabel&&<small lang="en">{roleLabel}</small>}</span>
<svg className="dg-user-edit-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 00-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>
</button>:<>
<div className="dg-avatar" aria-hidden="true">{initials}</div>
<div className="dg-user-text"><b>{displayName}</b>{roleLabel&&<small lang="en">{roleLabel}</small>}</div>
</>}
<button type="button" className="dg-icon-btn" aria-label={IS_WEB_DEMO?"Masuk ke aplikasi resmi":"Keluar"} title={IS_WEB_DEMO?"Demo · masuk ke aplikasi resmi":"Keluar"} onClick={()=>IS_WEB_DEMO?openRealSignIn():sb.auth.signOut({scope:"local"})}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 16l-4-4 4-4M6 12h10"/></svg></button>
</div>
</aside>
{identityOpen&&isAdmin&&<AccountIdentityDialog sb={sb} profileId={profile.id} fullName={profile.full_name} rankTitle={profile.rank_title} onClose={()=>setIdentityOpen(false)}
onSaved={async(n,r)=>{await applyIdentity(profile.id,n,r);setIdentityRev(v=>v+1)}}/>}
<main className="dg-main">
<header className="dg-glass dg-header">
<div className="dg-crumb">KRI ALAMANG-644 <span aria-hidden="true">›</span> <b>{selected?.nameId||"Dasbor"}</b></div>
<div className="dg-header-tools">
<NavRunningChips hideSim={module==="Dashboard"}/>
{module!=="Dashboard"&&<div className="dg-clock"><b>{clockWib} WIB · {clockUtc} UTC</b><small>{clockDate}</small></div>}
{canRandu&&randuCount>0&&<button type="button" className="dg-btn dg-btn-accent dg-randu-chip" onClick={openKomandan} aria-label={"Komandan Randu: "+randuCount+" logbook menunggu pemeriksaan Komandan"}>Komandan Randu · {randuCount}</button>}
</div>
</header>
<div className="dg-content">
{IS_WEB_DEMO&&<div className={"dg-glass dg-viewer dg-demo-banner"+(demoStatus==="offline"?" is-offline":"")} role="status" aria-live="polite"><b>DEMO</b>{module!=="Dashboard"&&<span>{DEMO_BANNER_TEXT[demoStatus]}</span>}</div>}
{isViewer&&<div className="dg-glass dg-viewer"><b>Mode Peninjau · hanya baca</b><span>Anda dapat memantau informasi kapal, tetapi tidak dapat mengubah atau menghapus data.</span></div>}
{module==="Dashboard"&&<DashboardHome supabase={sb} unitId={unitId} userId={user.id} role={profile.role} greetingName={greetName} canAccessClassV={canAccessClassV}
onOpen={(id,partId)=>{setFocusPart(partId);openModule(id)}} komandanPending={randuCount} onOpenKomandan={openKomandan} viewer={isViewer}/>}
{isAdmin&&supplyDraft&&<div className="supply-modal" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!supplySaving)setSupplyDraft(null)}}>
<section className="supply-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="supply-editor-title"><header><div><small>KONTROL ADMIN · BEKAL KAPAL</small><h3 id="supply-editor-title">
Perbarui {supplyDraft.category==="Air Tawar"?"Air Tawar":"Bahan Bakar (HSD)"}</h3><p>Perubahan isi dicatat sebagai transaksi penyesuaian saldo agar riwayat persediaan tetap terlacak.</p></div>
<button type="button" aria-label="Tutup" disabled={supplySaving} onClick={()=>setSupplyDraft(null)}>×</button></header><div className="supply-modal-grid"><label>
Isi tersedia (liter)<input type="number" min="0" step="any" inputMode="decimal" value={supplyDraft.target_stock??""} onChange={e=>setSupplyDraft((v:any)=>({...v,target_stock:e.target.value,_err:""}))}/><small>
Saldo saat ini: {nfId(supplyDraft.stock_ready_current||0,2)} liter</small></label><label>
Kapasitas tangki (liter)<input type="number" min="0" step="any" inputMode="decimal" value={supplyDraft.capacity_liters??""} onChange={e=>setSupplyDraft((v:any)=>({...v,capacity_liters:e.target.value,_err:""}))}/></label></div>
{supplyDraft._err&&<p className="dg-err" role="alert">{supplyDraft._err}</p>}
<footer><button className="outline" type="button" disabled={supplySaving} onClick={()=>setSupplyDraft(null)}>Batal</button><button type="button" disabled={supplySaving} onClick={saveSupplyData}>
{supplySaving?"Menyimpan…":"Simpan perubahan"}</button></footer></section></div>}
{module!=="Dashboard" && <div className="module-view">
{module==="NAVYCREW"&&<section className="module-hero">
<div>
<small>MODUL OPERASIONAL</small>
<h1>{selected?.label||module}</h1>
<p>{selected?.desc||"Manajemen operasional"}</p>
</div>

<div className="record-count">{selected?.table?rows.length:"—"}<small>DATA</small>
</div>

</section>
}
{module==="NAVYLOG"&&<div className="dg-logbook">
{canRandu&&<div role="group" aria-label="Tampilan logbook" className="dg-seg dg-log-view">{([["paga","Paga"],["komandan","Komandan"]] as const).map(([k,l])=><button type="button" key={k} aria-pressed={logView===k} onClick={()=>{if(k==="komandan"&&logView!=="komandan")setKomandanFocus(null);setLogView(k)}}>
{l}{k==="komandan"&&randuCount>0&&<><span className="dg-randu-badge" aria-hidden="true">{randuCount}</span><span className="dg-sr">, {randuCount} logbook menunggu Komandan Randu</span></>}</button>)}</div>}
{notice&&<p className="dg-note dg-notice" role="status">{notice}</p>}
{canRandu&&logView==="komandan"?<><NightOrderStatus supabase={sb} unitId={unitId} onOpen={()=>{setLogView("paga");setLogTab("malam")}}/>
<KomandanRandu supabase={sb} unitId={unitId} userId={user.id} role={profile.role} canRandu={canRandu} viewer={isViewer} queue={randuQueue} initialOrderId={komandanFocus} onReviewed={()=>setLogRefresh(n=>n+1)}/></>:<>
<div role="group" aria-label="Jenis jaga" className="dg-seg dg-log-mode">{([["darat","Jaga Darat"],["laut","Jaga Laut"],["malam","Perintah Malam"],["arsip","Arsip Logbook"]] as const).map(([k,l])=>
<button type="button" key={k} aria-pressed={logTab===k} onClick={()=>setLogTab(k)}>{l}</button>)}</div>
{logTab==="darat"&&<JagaDarat supabase={sb} unitId={unitId} userId={user.id} canUpload={canUploadPhst} canOperate={canOperate} viewer={isViewer} refreshKey={logRefresh} preview={{file:docName,
busy:docBusy,saving:busy,plans:docPlans,days:docDailyMeta}} onFile={handlePhstUpload} onImport={importPhstPlans} onCancelPreview={()=>{setDocPlans([]);setDocMeta({});setDocDailyMeta([]);
setDocName("")}} onChange={randuQueue.reload} date={darDate} onDateChange={setDarDate} onOpenKomandan={canRandu?openKomandanAt:undefined}/>}
{logTab==="laut"&&<JagaLaut supabase={sb} unitId={unitId} userId={user.id} role={profile.role} viewer={isViewer} replay={<LogShip3D sb={sb} unitId={unitId} userId={user.id} role={profile.role} canAccessClassV={canAccessClassV} modes={["putar-ulang","latihan"]}/>}/>}
{logTab==="malam"&&<NightOrders supabase={sb} unitId={unitId} userId={user.id} role={profile.role} viewer={isViewer}/>}
{logTab==="arsip"&&<DailyWatchArchive supabase={sb} unitId={unitId} userId={user.id} role={profile.role} viewer={isViewer} title="Arsip Logbook"/>}
</>}
</div>}
{selected?.table && <>
{module==="NAVYDOCS"&&<ArchiveCenter supabase={sb} unitId={unitId} userId={user.id} role={profile.role} departmentCode={profile.department_code} viewer={isViewer}/>}
{/* Stok & Logistik: hanya StockWorkspace (2.1.6: Rencana Bekal Ulang dihapus atas keputusan pemilik, termasuk tabelnya di database). */}
{module==="NAVYSTOCK"&&<StockWorkspace rows={rows} movements={movements} busy={busy} search={search} setSearch={setSearch} canOperate={canOperate} canManage={canManage} allowedClasses={profile.stock_classes||undefined}
canAccessClassV={canAccessClassV} departmentCode={profile.department_code} supabase={sb} canAdjustTanks={isAdmin} selectedClass={expandedStockClass} setSelectedClass={setExpandedStockClass} onReload={()=>void loadModule()} notice={notice}
onNewMovement={itemId=>setStockEditor({mode:"movement",itemId})} onNewItem={d=>setStockEditor({mode:"item",draft:d})} onEditItem={r=>setStockEditor({mode:"edit",itemId:r.id})}
 onEditSupply={item=>{const cur=Number(item.stock_ready||0);setSupplyDraft({...item,target_stock:String(cur),stock_ready_current:cur})}}
 onEditSkiff={item=>{const cur=Number(item.stock_ready||0);setSkiffFuelDraft({...item,target_stock:String(cur),stock_ready_current:cur})}}
tank3d={<section className="dg-glass dg-card dg-3d-section"><div className="dg-card-head"><div><div className="dg-eyebrow">Model 3D · Bahan Bakar &amp; Air Tawar</div><h2 className="dg-h dg-card-title">
Tangki bahan bakar &amp; air tawar</h2><div className="dg-sub">Isi tangki berasal dari persediaan HSD dan Air Tawar. {isAdmin?"Masukkan hasil sounding untuk memperbarui saldo.":"Hanya Admin yang dapat memperbarui hasil sounding."} Posisi tangki pada model bersifat skematis.</div></div></div>
<VesselModel3D supabase={sb} unitId={unitId} userId={user.id} role={profile.role} canAccessClassV={canAccessClassV} modes={["tangki"]} onDataChange={()=>void loadModule()} className="dg-3d"/></section>}
editors={<>{stockEditor&&<StockEditors supabase={sb} profile={profile} userId={user.id} items={rows} canManage={canManage} canAccessClassV={canAccessClassV} mode={stockEditor.mode} itemId={stockEditor.itemId} draft={stockEditor.draft}
onClose={()=>setStockEditor(null)} onSaved={msg=>{setStockEditor(null);void loadModule(msg)}}/>}
{isAdmin&&skiffFuelDraft&&<div className="dg-modal" role="dialog" aria-modal="true" aria-labelledby="skiff-editor-title"><section className="dg-modal-card dg-editor"><h3 id="skiff-editor-title">Isi BBM skoci</h3>
<p>Dicatat dalam liter aktual sebagai penyesuaian saldo. BBM skoci tidak memiliki persentase kapasitas atau batang level.</p><div className="editor-grid"><label>BBM skoci (liter)<input type="number" min="0" step="any" inputMode="decimal"
value={skiffFuelDraft.target_stock??""} onChange={e=>setSkiffFuelDraft((v:any)=>({...v,target_stock:e.target.value,_err:""}))}/><small>Saldo saat ini: {nfId(skiffFuelDraft.stock_ready_current||0,2)} liter</small></label></div>
{skiffFuelDraft._err&&<p className="dg-err" role="alert">{skiffFuelDraft._err}</p>}
<div className="editor-actions"><button className="outline" type="button" onClick={()=>setSkiffFuelDraft(null)} disabled={skiffFuelSaving}>Batal</button><button type="button" onClick={saveSkiffFuelData} disabled={skiffFuelSaving}>
{skiffFuelSaving?"Menyimpan…":"Simpan liter"}</button></div></section></div>}</>}/>}
{/* Kondisi Teknis: tab Kerusakan & Aset (MaintenanceWorkspace, tidak diubah) + Laporan Kesiapan (2.1.6: Rakit Penolong dihapus atas keputusan pemilik, termasuk tabelnya di database). */}
{module==="NAVYMAINT"&&<KondisiTeknisTabs supabase={sb} unitId={unitId} userId={user.id} role={profile.role} departmentCode={profile.department_code} isDepartmentHead={profile.is_department_head} viewer={isViewer} maint={<MaintenanceWorkspace assets={rows} faults={maintenanceRows} busy={busy} section={maintSection as any} setSection={s=>{setMaintSection(s);
setSearch("")}} search={search} setSearch={setSearch} canOperate={canOperate} canManage={canManage} onReload={()=>void loadModule()} notice={notice}
onReportFault={()=>setMaintenanceDraft(newFaultDraft())}
onAddAsset={()=>setAssetDraft(newAssetDraft(maintSection))}
onEditAsset={r=>setAssetDraft({...r})} onStatus={async(r,st)=>{const res=await updateFaultStatus({supabase:sb,unitId,role:profile.role,row:r,status:st});if(res.ok)await loadModule(res.message);else setNotice(res.message)}}
 onShowOnShip={partId=>{setFocusPart(partId);window.setTimeout(()=>document.getElementById("maint-3d")?.scrollIntoView({behavior:"smooth",block:"start"}),60)}}
ship3d={<section id="maint-3d" className="dg-glass dg-card dg-3d-section"><div className="dg-card-head"><div><div className="dg-eyebrow">Model 3D · kerusakan &amp; denah geladak</div>
<h2 className="dg-h dg-card-title">Tandai kerusakan di kapal</h2><div className="dg-sub">Pilih bagian kapal untuk melaporkan kerusakan atau mengubah statusnya. Kondisi aset di Daftar aset naik otomatis sesuai prioritas. {canManage?"Di tampilan Geladak, pilih ruangan untuk mengisi lokasi aset.":""}</div></div></div><VesselModel3D supabase={sb} unitId={unitId} userId={user.id} role={profile.role} canAccessClassV={canAccessClassV} modes={["kerusakan","geladak"]}
key={"maint3d-"+(focusPart||"")} initialPart={focusPart} onDataChange={loadModule} onRoomPick={canManage?pickAssetRoom:undefined} roomPickLabel="Gunakan sebagai lokasi aset" className="dg-3d"/></section>}
editors={<MaintenanceEditors supabase={sb} unitId={unitId} userId={user.id} role={profile.role} assets={rows} section={maintSection} faultDraft={maintenanceDraft} setFaultDraft={setMaintenanceDraft}
assetDraft={assetDraft} setAssetDraft={setAssetDraft} onSaved={msg=>loadModule(msg)}/>}/>}/>}
{/* Personel (2.1.4): urut pangkat otomatis + dialog Tambah/Ubah semua kolom (NRP, Periode, TMT, data pribadi) untuk Admin/Komandan; akun lain membaca direktori. */}
{module==="NAVYCREW"&&<PersonnelPanel supabase={sb} unitId={unitId} rows={rowsTable==="personnel"?rows:NO_ROWS} loaded={rowsTable==="personnel"} busy={busy} canManage={canManage&&!isViewer} search={search} setSearch={setSearch} notice={notice}
sourceNote={IS_WEB_DEMO?(demoStatus==="offline"?"Hanya tersimpan sementara di browser ini":"Tersimpan bersama untuk semua pengunjung"):"Data langsung dari Supabase · dilindungi RLS"}
onReload={msg=>loadModule(msg)}/>}

</>}
{module==="ADMINISTRATION"&&isAdmin&&<AdminAccess sb={sb} meId={profile.id} unitId={profile.unit_id} refreshKey={identityRev} onIdentityChange={applyIdentity}/>}
{!selected?.table&&module!=="ADMINISTRATION" && <section className="panel coming">
<div className="coming-icon">◇</div>

<small>FONDASI MODUL</small>
<h3>{selected?.nameId||module} belum terhubung ke database operasional</h3>
<p>Modul ini belum memiliki tabel khusus dalam skema Supabase yang telah diaudit. Tidak ada data contoh yang ditampilkan. Struktur data, alur kerja, dan hak akses harus ditetapkan sebelum modul diaktifkan.</p>
<span className="glass-chip">TANPA DATA CONTOH · AMAN SEJAK RANCANGAN</span>
</section>
}</div>
}
</div>
</main>
</div></NavRuntimeProvider>);

}
