#!/usr/bin/env python3
"""HUT v2 narration: formal script, male voice (Iapetus since v15). Generates takes per paragraph (plain text), checks transcription + pace + F0."""
import sys, os, re, json, time, base64, wave, difflib, urllib.error, concurrent.futures as cf
sys.path.insert(0, "/home/user/navyhub/tools/lms-video/vo")
import say, prosody
WORK = os.path.abspath(os.environ.get("HUT_WORK", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "work"))); TK = os.path.join(WORK, "takes2"); os.makedirs(TK, exist_ok=True)
MODEL = "gemini-3.8-flash-tts"; VOICE = os.environ.get("HUT_VOICE", "Iapetus")
SEGS = {
 "q13": "Melaksanakan berbagai operasi dalam rangka menjaga keamanan dan stabilitas wilayah perairan Indonesia.",
 "r1": "Ka-er-i Alamang enam empat empat merupakan kapal cepat rudal di bawah jajaran Satuan Kapal Cepat Koarmada Satu, dengan tugas pokok melumpuhkan kapal permukaan lawan serta menjaga keamanan laut.",
 "r2": "Ka-er-i Alamang diresmikan di Batam pada tanggal dua puluh Desember dua ribu tiga belas.",
 "r3": "Nama Alamang diambil dari nama pedang pusaka yang berasal dari Bugis Makassar, yang merupakan senjata sakral para raja dan bangsawan serta melambangkan kedaulatan, kemakmuran, dan kewibawaan.",
 "r4": "Guna memelihara kemampuan, profesionalisme serta kesiapsiagaan prajurit, ka-er-i Alamang senantiasa melaksanakan latihan, baik latihan tempur dan latihan perorangan baik pada saat melaksanakan tugas operasi maupun ketika di pangkalan.",
 "r5": "Hingga saat ini ka-er-i Alamang telah melaksanakan berbagai operasi dalam rangka menjaga keamanan maritim dan stabilitas wilayah perairan Indonesia.",
 "r6": "Menindaklanjuti perintah pimpinan, ka-er-i Alamang juga menyelenggarakan kegiatan bakti sosial dan bakti kesehatan sebagai wujud kepedulian TNI Angkatan Laut terhadap masyarakat.",
 "r7": "Di sela-sela operasi dan kegiatan tersebut, pembinaan personel juga tetap dilaksanakan untuk memperkokoh jiwa korsa prajurit.",
 "r8": "Seluruh pelaksanaan tugas tersebut merupakan wujud pengabdian ka-er-i Alamang kepada TNI, bangsa dan negara.",
 "r9": "Selama tiga belas tahun, ka-er-i Alamang tetap setia menjaga samudra Indonesia dengan semboyan Cepat, Serang, Berani.",
 "r10": "Dirgahayu, ka-er-i Alamang enam empat empat.",
 "r11": "Jalesveva Jayamahe.",
 "r4b": "Guna memelihara kemampuan, profesionalisme serta kesiapsiagaan prajurit, ka-er-i Alamang, senantiasa melaksanakan latihan, baik latihan tempur dan latihan perorangan baik pada saat melaksanakan tugas operasi maupun ketika di pangkalan.",
 "r5b": "Hingga saat ini, ka-er-i Alamang, telah melaksanakan berbagai operasi dalam rangka menjaga keamanan maritim dan stabilitas wilayah perairan Indonesia.",
 "r6b": "Menindaklanjuti perintah pimpinan, ka-er-i Alamang, juga menyelenggarakan kegiatan bakti sosial dan bakti kesehatan sebagai wujud kepedulian TNI Angkatan Laut terhadap masyarakat.",
 "r8b": "Seluruh pelaksanaan tugas tersebut merupakan wujud pengabdian ka-er-i Alamang, kepada TNI, bangsa dan negara.",
 "q11": "Selama tiga belas tahun, ka-er-i Alamang setia menjaga samudra.",
 "q12": "Selama, tiga belas tahun, ka-er-i Alamang setia menjaga samudra.",
 "z9": "Ka-er-i Alamang enam empat empat merupakan kapal cepat rudal di bawah jajaran Satuan Kapal Cepat Koarmada Satu, dengan tugas pokok melumpuhkan kapal permukaan lawan serta menjaga keamanan laut.",
 "z10": "Ka-er-i Alamang, enam, empat, empat, merupakan kapal cepat rudal di bawah jajaran Satuan Kapal Cepat Koarmada Satu, dengan tugas pokok melumpuhkan kapal permukaan lawan serta menjaga keamanan laut.",
 "q9": "Dirgahayu, ka-er-i Alamang enam-empat-empat.",
 "q2": "Ka-er-i Alamang diresmikan di Batam pada tanggal dua puluh Desember dua ribu tiga belas, dengan nama pedang pusaka Bugis Makassar.",
 "q3": "Latihan tempur yang bertingkat dan berkelanjutan senantiasa memelihara profesionalisme serta kesiapsiagaan prajurit.",
 "q8": "Selama tiga belas tahun, ka-er-i Alamang setia menjaga samudra.",
 "z1": "Ka-er-i Alamang enam-empat-empat merupakan kapal cepat rudal di bawah jajaran Satuan Kapal Cepat Koarmada Satu, dengan tugas pokok melumpuhkan kapal permukaan lawan serta menjaga keamanan laut.",
 "z3": "Ka-er-i Alamang enam-empat-empat telah melaksanakan berbagai operasi dalam rangka menjaga keamanan dan stabilitas wilayah perairan Indonesia.",
 "z4": "Kesiapan tersebut ditopang oleh latihan tempur yang dilaksanakan secara bertingkat dan berkelanjutan guna memelihara serta meningkatkan profesionalisme dan kesiapsiagaan prajurit dalam menghadapi setiap penugasan.",
 "y1": "Ka-er-i Alamang enam-empat-empat merupakan kapal cepat rudal di bawah jajaran Satuan Kapal Cepat Koarmada Satu, dengan tugas pokok sebagai kekuatan pemukul untuk melumpuhkan kapal permukaan lawan serta menjaga keamanan laut.",
 "x1": "Ka-er-i Alamang enam-empat-empat merupakan kapal cepat rudal di bawah jajaran Satuan Kapal Cepat Koarmada Satu, dengan tugas pokok sebagai kekuatan pemukul untuk melumpuhkan kapal permukaan lawan serta menjaga keamanan laut.",
 "x2": "Ka-er-i Alamang diresmikan di Batam pada tanggal dua puluh Desember dua ribu tiga belas, menyandang nama pedang pusaka Bugis Makassar, lambang kedaulatan dan kewibawaan.",
 "x5": "Ka-er-i Alamang juga menyelenggarakan bakti sosial dan bakti kesehatan sesuai perintah pimpinan, sebagai wujud kepedulian TNI Angkatan Laut terhadap masyarakat.",
 "w3b": "Ka-er-i Alamang telah melaksanakan berbagai operasi dan latihan tempur guna meningkatkan profesionalisme prajurit, serta menegakkan hukum dan menjaga kedaulatan di wilayah perairan Indonesia.",
 "w1": "Ka-er-i Alamang enam-empat-empat merupakan kapal cepat rudal di bawah jajaran Satuan Kapal Cepat Koarmada Satu, dengan tugas pokok sebagai kekuatan pemukul.",
 "w2": "Ka-er-i Alamang diresmikan di Batam pada tanggal dua puluh Desember dua ribu tiga belas, dengan nama pedang pusaka Bugis Makassar yang melambangkan kedaulatan dan kewibawaan.",
 "w3": "Sejak diresmikan, ka-er-i Alamang telah melaksanakan berbagai operasi dan latihan tempur guna meningkatkan profesionalisme prajurit, serta menegakkan hukum dan menjaga kedaulatan di wilayah perairan Indonesia.",
 "w5": "Sesuai perintah pimpinan, ka-er-i Alamang juga menyelenggarakan bakti sosial dan bakti kesehatan sebagai wujud kepedulian TNI Angkatan Laut terhadap masyarakat.",
 "w6": "Di sela-sela operasi dan kegiatan tersebut, pembinaan personel tetap dilaksanakan untuk memperkokoh jiwa korsa prajurit.",
 "w7": "Seluruh pelaksanaan tugas tersebut merupakan wujud pengabdian ka-er-i Alamang kepada bangsa dan negara.",
 "w8": "Selama tiga belas tahun, ka-er-i Alamang senantiasa siaga di garis depan dalam menjaga samudra. Dirgahayu, ka-er-i Alamang enam-empat-empat.",
 "g1": "Kapal ini menegakkan hukum dan menjaga kedaulatan di wilayah laut yurisdiksi nasional.",
 "j1": "Sesuai perintah pimpinan, kegiatan bakti sosial dan bakti kesehatan dilaksanakan sebagai wujud kepedulian TNI Angkatan Laut terhadap masyarakat.",
 "a1": "Ka-er-i Alamang enam-empat-empat diresmikan di Batam pada dua puluh Desember dua ribu tiga belas, menyandang nama pedang pusaka Bugis Makassar, simbol kedaulatan dan kewibawaan.",
 "b1": "Ka-er-i Alamang telah melaksanakan berbagai operasi dan latihan tempur untuk meningkatkan profesionalisme prajurit.",
 "d1": "Di sela-sela operasi dan kegiatan, pembinaan personel tetap dilaksanakan untuk mempererat kebersamaan dan jiwa korsa.",
 "k3": "Diresmikan di Batam pada dua puluh Desember dua ribu tiga belas, ka-er-i Alamang enam-empat-empat menyandang nama pedang pusaka Bugis Makassar, simbol kedaulatan dan kewibawaan.",
 "k1": "Diresmikan di Batam pada dua puluh Desember dua ribu tiga belas, ka-er-i Alamang enam empat empat menyandang nama pedang pusaka Bugis Makassar, simbol kedaulatan dan kewibawaan.",
 "k2": "Diresmikan di Batam pada dua puluh Desember dua ribu tiga belas, ka-er-i Alamang menyandang nama pedang pusaka Bugis Makassar, simbol kedaulatan dan kewibawaan.",
 "h1": "Alamang, pedang pusaka Bugis Makassar, simbol kemakmuran, kedaulatan, dan kewibawaan. Nama itu kini disandang ka-er-i Alamang.",
 "h2": "Alamang, pedang pusaka Bugis Makassar, simbol kedaulatan dan kewibawaan. Nama itu kini disandang ka-er-i Alamang enam empat empat.",
 "q1": "Di sela-sela operasi dan kegiatan, pembinaan personel tetap dilaksanakan: menyambut bulan Ramadan, berdoa dan bersantap bersama, hingga kebersamaan yang mempererat jiwa korsa.",
 "t1": "Alamang, pedang pusaka tanah Bugis dan Makassar, simbol kemakmuran, kedaulatan, dan kewibawaan. Nama itu kini disandang ka-er-i Alamang enam empat empat.",
 "t2": "Ka-er-i Alamang telah melaksanakan berbagai operasi dan latihan tempur, dari penembakan meriam hingga latihan prajurit di geladak.",
 "t3": "Menegakkan hukum di laut melalui penangkapan kapal pelaku aktivitas ilegal.",
 "t4": "Melaksanakan kegiatan bakti sosial sesuai perintah pimpinan, menyapa para nelayan di tengah laut.",
 "s1": "Alamang, pedang pusaka tanah Bugis dan Makassar, simbol kemakmuran, kedaulatan, dan kewibawaan. Dari makna itulah, ka-er-i Alamang enam empat empat menyandang namanya.",
 "s2": "Sesuai perintah pimpinan, bakti sosial dilaksanakan, menyapa masyarakat hingga para nelayan di tengah laut.",
 "s3": "Kesiapan tempur terus diasah melalui berbagai operasi dan latihan tempur, dari penembakan meriam hingga latihan prajurit di geladak.",
 "s4": "Di sela-sela operasi dan kegiatan, pembinaan personel tetap berjalan: menyambut bulan Ramadan, berdoa dan bersantap bersama, serta menonton bersama saat bersandar.",
 "n1": "Dua puluh Desember dua ribu tiga belas, di Batam, ka-er-i Alamang enam empat empat diresmikan. Kapal cepat rudal karya anak bangsa, yang menyandang nama pedang pusaka Sulawesi Selatan, lambang kedaulatan dan kewibawaan.",
 "n2": "Ketangguhan ditempa lewat penembakan meriam tiga puluh dan dua belas koma tujuh milimeter, peran tempur bahaya udara, serta Uji Glagaspur Tingkat Satu dan Dua.",
 "n3": "Di balik ketegasan, terjalin kehangatan: menonton bersama di bioskop saat bersandar di Belawan.",
 "n4": "Senja turun di geladak. Kekhidmatan menyambut bulan suci Ramadan dua ribu dua puluh enam terasa dalam doa dan santap bersama.",
 "n5": "Denyut kekeluargaan prajurit terus hidup. Satu kapal, satu keluarga.",
 "n6": "Kepedulian itu menjangkau para nelayan. Bakti sosial menyapa mereka langsung di tengah laut.",
 "n7": "Selalu siaga di garis depan.",
 "n8": "Tiga belas tahun pengabdian. Dirgahayu, ka-er-i Alamang enam empat empat.",
 "n9": "Cepat, Serang, Berani.",
 "o1": "Hari Ulang Tahun ketiga belas ka-er-i Alamang enam empat empat. Diresmikan di Batam pada dua puluh Desember dua ribu tiga belas, kapal cepat rudal karya anak bangsa ini menyandang nama pedang pusaka Sulawesi Selatan, lambang kedaulatan dan kewibawaan.",
 "c1": "Tiga belas tahun membelah ombak, selalu siaga di garis depan.",
 "c2": "Semua berpadu dalam satu pengabdian. Dirgahayu, ka-er-i Alamang enam empat empat.",
 "m9": "Cepat. Serang. Berani.",
 "m8": "Cepat, serang, berani.",
 "p1": "Diresmikan pada dua puluh Desember dua ribu tiga belas di Batam, ka-er-i Alamang enam empat empat lahir dari karya anak bangsa. Mengambil nama pedang pusaka Sulawesi Selatan, simbol kedaulatan dan kewibawaan, kapal cepat rudal ini tangguh menjaga samudra.",
 "c3": "Tiga belas tahun membelah ombak, selalu siaga di garis depan. Dirgahayu, ka-er-i Alamang enam empat empat.",
 "n10": "Jalesveva Jayamahe.",
}
NT = {"k3": 3, "k1": 3, "k2": 2, "h1": 2, "h2": 2, "q1": 2, "t1": 2, "t2": 2, "t3": 2, "t4": 2, "s1": 3, "s2": 2, "s3": 2, "s4": 2, "n9": 3, "n10": 4, "o1": 7, "c3": 4, "p1": 6}  # takes per segment (default 3)
def norm(s):
    s = s.lower()
    s = re.sub(r"\bka[\s-]*er[\s-]*i\b|\bkari\b|\bkarei\b|\bk\.?r\.?i\.?\b", "kri", s)
    s = re.sub(r"[^a-z0-9 ]+", " ", s.replace("-", " "))
    return re.sub(r"\s+", " ", s).strip()
def tts_take(text, out):
    body = {"contents": [{"parts": [{"text": text}]}], "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": VOICE}}}}}
    for k in range(6):
        try:
            d = say.post(MODEL, body, timeout=150); break
        except urllib.error.HTTPError as e:
            if e.code == 429: time.sleep(8 * (k + 1)); continue
            return None, f"HTTP {e.code}"
        except Exception as e: time.sleep(3)
    else: return None, "failed"
    part = d["candidates"][0]["content"]["parts"][0]["inlineData"]; pcm = base64.b64decode(part["data"]); rate = 24000
    if "rate=" in part.get("mimeType", ""): rate = int(part["mimeType"].split("rate=")[1].split(";")[0])
    pcm = say.clean_pcm(pcm, rate)
    with wave.open(out, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes(pcm)
    return len(pcm) / 2 / rate, None
def asr(path):
    data = base64.b64encode(open(path, "rb").read()).decode()
    body = {"contents": [{"parts": [{"inlineData": {"mimeType": "audio/wav", "data": data}},
        {"text": "Transkripsikan ucapan dalam audio ini kata demi kata, persis seperti yang diucapkan. Tulis angka dengan huruf (kata). Singkatan yang dieja per huruf tulis sebagai huruf besar tanpa spasi. Tulis hanya transkripnya, tanpa penanda waktu."}]}]}
    for k in range(5):
        try:
            d = say.post("gemini-3.5-flash", body, timeout=120)
            return " ".join(p.get("text", "") for p in d["candidates"][0]["content"]["parts"]).strip()
        except urllib.error.HTTPError as e:
            if e.code == 429: time.sleep(5 * (k + 1)); continue
            return f"[HTTP {e.code}]"
        except Exception: time.sleep(2)
    return "[failed]"
def one(job):
    sid, n = job; text = SEGS[sid]; out = f"{TK}/{sid}-{n}.wav"; meta = f"{TK}/{sid}-{n}.json"
    if os.path.exists(meta): return json.load(open(meta))
    dur, err = tts_take(text, out)
    if err: r = {"seg": sid, "take": n, "error": err}; json.dump(r, open(meta, "w")); return r
    heard = asr(out); e, h = norm(text), norm(heard)
    ratio = difflib.SequenceMatcher(None, e.replace(" ", ""), h.replace(" ", "")).ratio()
    ex = max(0, len(h.replace(" ", "")) - len(e.replace(" ", "")))
    st = prosody.stats(out) or {}
    r = {"seg": sid, "take": n, "dur": round(dur, 2), "chars": len(text), "cps": round(len(text) / dur, 1), "heard": heard, "ratio": round(ratio, 3), "extra_chars": ex,
         "f0": round(st.get("f0", 0)), "st_range": round(st.get("st_range", 0), 1), "ok": ratio >= 0.93 and ex <= 4}
    json.dump(r, open(meta, "w"), ensure_ascii=False); return r
if __name__ == "__main__":
    segs = sys.argv[2:] or list(SEGS)
    jobs = [(s, n + 1) for s in segs for n in range(NT.get(s, 3))]
    print(len(jobs), "takes,", VOICE, MODEL, flush=True)
    with cf.ThreadPoolExecutor(3) as ex:
        for r in ex.map(one, jobs):
            if "error" in r: print(f"{r['seg']}-{r['take']} ERROR {r['error']}", flush=True)
            else: print(f"{r['seg']}-{r['take']} {r['dur']:5.1f}s {r['cps']:4.1f} c/s ratio={r['ratio']:.2f} extra={r['extra_chars']:2d} F0={r['f0']} rng={r['st_range']:4.1f}st {'OK ' if r['ok'] else 'BAD'} | {r['heard'][:110]}", flush=True)
