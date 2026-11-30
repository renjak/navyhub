/* Uji unit urutan personel (Versi 2.1.5). Tanpa jaringan, tanpa Supabase, tanpa rahasia.
   Jalankan dari root repo:  node src/app/rankOrder.test.mjs
   (Node ≥ 22.18 memuat .ts langsung; Node lebih lama: node --experimental-strip-types src/app/rankOrder.test.mjs)
   Keluar dengan kode 1 bila ada yang gagal. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { RANK_ORDER, parseRank, rankIndex, parseTmt, tmtLabel, comparePersonnel, sortPersonnel } from "./rankOrder.ts";

test("pangkat dari teks bebas (huruf besar/kecil, akhiran korps, spasi hilang)", () => {
  const cases = [
    ["KAPTEN LAUT(P)", "Kapten"], ["LETKOL LAUT (P)", "Letkol"], ["SERDA NAV", "Serda"], ["KLS AMO", "Kls"],
    ["KLD ETA", "Kld"], ["KLK TLG", "Klk"], ["SERKA RKG", "Serka"], ["SERTU SAA", "Sertu"], ["Mayor Laut (P)", "Mayor"],
    ["LETDA LAUT(P)", "Letda"], ["letda laut (e)", "Letda"], ["Lettu Laut (P)", "Lettu"], ["Peltu Mes", "Peltu"], ["Pelda Nav", "Pelda"],
    ["Serma Ekl", "Serma"], ["SERDANAV", "Serda"], ["KAPTENLAUT(P)", "Kapten"], ["  kopka  ", "Kopka"], ["Koptu Bah", "Koptu"], ["Kopda Ttu", "Kopda"],
    ["Kolonel Laut (P)", "Kolonel"], ["Laksma TNI", "Laksma"], ["Laksda TNI", "Laksda"], ["Laksdya TNI", "Laksdya"], ["Laksamana TNI", "Laksamana"],
    ["Laksamana Pertama TNI", "Laksma"], ["Laksamana Muda TNI", "Laksda"], ["Laksamana Madya TNI", "Laksdya"],
    ["Letnan Kolonel Laut (P)", "Letkol"], ["Letnan Satu", "Lettu"], ["Letnan Dua", "Letda"], ["Pembantu Letnan Satu", "Peltu"],
    ["Pembantu Letnan Dua", "Pelda"], ["Sersan Mayor", "Serma"], ["Sersan Kepala", "Serka"], ["Sersan Satu", "Sertu"], ["Sersan Dua", "Serda"],
    ["Kopral Kepala", "Kopka"], ["Kopral Satu", "Koptu"], ["Kopral Dua", "Kopda"], ["Kelasi Kepala", "Klk"], ["Kelasi Satu", "Kls"], ["Kelasi Dua", "Kld"],
    ["Letkol Laut (P) Rudi", "Letkol"],
  ];
  for (const [input, want] of cases) assert.equal(parseRank(input), want, input);
});

test("pangkat tidak dikenal → null dan indeks paling bawah", () => {
  for (const v of [null, undefined, "", "   ", "PNS", "Mayor Jenderal TNI", "Marsekal Pertama", "Praka", "(P)", "Bintara"]) {
    assert.equal(parseRank(v), null, String(v));
    assert.equal(rankIndex(v), RANK_ORDER.length, String(v));
  }
});

test("urutan pangkat sesuai daftar (Laksamana tertinggi, Kld terendah)", () => {
  const order = ["Laksamana", "Laksdya", "Laksda", "Laksma", "Kolonel", "Letkol", "Mayor", "Kapten", "Lettu", "Letda",
    "Peltu", "Pelda", "Serma", "Serka", "Sertu", "Serda", "Kopka", "Koptu", "Kopda", "Klk", "Kls", "Kld"];
  assert.deepEqual([...RANK_ORDER], order);
  for (let i = 1; i < order.length; i++) assert.ok(rankIndex(order[i - 1]) < rankIndex(order[i]), order[i - 1] + " > " + order[i]);
});

test("TMT: format tersimpan dan format umum", () => {
  assert.equal(parseTmt("010420"), 20200401);     // DDMMYY (format data produksi)
  assert.equal(parseTmt("311206"), 20061231);
  assert.equal(parseTmt("010175"), 19750101);     // 51–99 → 1900-an
  assert.equal(parseTmt("01042020"), 20200401);   // DDMMYYYY
  assert.equal(parseTmt("2021"), 20210000);       // tahun saja (data demo)
  assert.equal(parseTmt("2020-04-01"), 20200401);
  assert.equal(parseTmt("1/4/2020"), 20200401);
  assert.equal(parseTmt("01.04.20"), 20200401);
  assert.equal(parseTmt("1 Okt 2020"), 20201001);
  assert.equal(parseTmt("1 Oktober 2020"), 20201001);
  assert.equal(parseTmt("Okt 2020"), 20201000);
  assert.equal(parseTmt("Agustus 2019"), 20190800);
  for (const v of [null, undefined, "", "abc", "991399", "320120", "1/13/2020", "Foo 2020", "12345"]) assert.equal(parseTmt(v), null, String(v));
  assert.equal(tmtLabel("010420"), "1 Apr 2020");
  assert.equal(tmtLabel("2021"), "2021");
  assert.equal(tmtLabel("Okt 2020"), "Okt 2020");
  assert.equal(tmtLabel("xx"), "");
});

test("pembanding: pangkat → TMT pangkat terlama → TMT masuk terlama → nama", () => {
  const a = { rank_title: "SERDA NAV", full_name: "B", tmt_last_promotion: "010420", tmt_entry: "010110" };
  const b = { rank_title: "Serda Kom", full_name: "A", tmt_last_promotion: "010421", tmt_entry: "010109" };
  assert.ok(comparePersonnel(a, b) < 0, "TMT pangkat lebih lama lebih senior");
  const c = { ...b, tmt_last_promotion: "010420" };
  assert.ok(comparePersonnel(a, c) > 0, "TMT pangkat sama: TMT masuk lebih lama lebih senior");
  const d = { ...a, full_name: "A" }, e = { ...a, full_name: "B" };
  assert.ok(comparePersonnel(d, e) < 0, "semua sama: nama");
  const noTmt = { rank_title: "Serda", full_name: "A" };
  assert.ok(comparePersonnel(a, noTmt) < 0, "TMT kosong di bawah TMT terbaca");
  assert.ok(comparePersonnel({ rank_title: "Kld" }, { rank_title: "Kapten" }) > 0);
});

test("sortPersonnel: stabil, pangkat tak dikenal di bawah dengan urutan semula, masukan tidak berubah", () => {
  const rows = [
    { id: 1, rank_title: "KLD ETA", full_name: "Kld Satu" },
    { id: 2, rank_title: "PNS", full_name: "Zed" },
    { id: 3, rank_title: "KAPTEN LAUT(P)", full_name: "Kapten" },
    { id: 4, rank_title: null, full_name: "Anon" },
    { id: 5, rank_title: "LETKOL LAUT (P)", full_name: "Komandan" },
    { id: 6, rank_title: "SERDA NAV", full_name: "Serda B", tmt_last_promotion: "010422", tmt_entry: "010115" },
    { id: 7, rank_title: "Serda Kom", full_name: "Serda A", tmt_last_promotion: "010422", tmt_entry: "010114" },
    { id: 8, rank_title: "KLS AMO", full_name: "Kls" },
    { id: 9, rank_title: "Mayor Laut (P)", full_name: "Mayor" },
    { id: 10, rank_title: "", full_name: "Kosong" },
  ];
  const copy = JSON.parse(JSON.stringify(rows));
  const sorted = sortPersonnel(rows).map(r => r.id);
  assert.deepEqual(sorted, [5, 9, 3, 7, 6, 8, 1, 2, 4, 10]);
  assert.deepEqual(rows, copy, "array masukan tidak diubah");
  assert.deepEqual(sortPersonnel([]), []);
});

test("produksi: semua pangkat yang tercatat dikenali", () => {
  const prod = ["SERDA NAV", "KLS AMO", "SERDA KOM", "SERDA LIS", "KLS MER", "KLD ETA", "KLS ETA", "LETDA LAUT (P)", "LETDA LAUT (E)",
    "KAPTEN LAUT(P)", "LETDA LAUT (T)", "SERDA TTG", "LETDA LAUT(P)", "KLD TTU", "SERTU SAA", "KLD NAV", "SERDA EKL", "KAPTEN LAUT (T)",
    "KLS MES", "KLK TLG", "KLS LIS", "KLS TLG", "SERKA RKG", "KLD TTG", "KLK TTG", "LETKOL LAUT (P)", "SERDA BAH", "MAYOR LAUT (P)",
    "SERTU MES", "KLS RDL", "SERDA EKO"];
  for (const r of prod) assert.notEqual(parseRank(r), null, r);
});
