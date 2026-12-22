#!/usr/bin/env python3
"""HUT KRI Alamang-644 narration: generate several TTS takes per paragraph (plain text, no director template: the template makes the
current TTS model ad-lib), check each by transcription + duration, keep metadata for picking. Usage: vo.py gen [seg ...]"""
import sys, os, re, json, time, base64, wave, difflib, urllib.error, concurrent.futures as cf
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, "..", "lms-video", "vo"))
import say, prosody
WORK = os.environ.get("HUT_WORK", os.path.join(HERE, "work")); TK = os.path.join(WORK, "takes"); os.makedirs(TK, exist_ok=True)
MODEL = "gemini-3.8-flash-tts"; VOICE = os.environ.get("HUT_VOICE", "Zephyr")
P_SHOUT = "Dengan suara lantang, tegas, dan penuh semangat seperti komando, serukan persis teks berikut tanpa menambah kata apa pun:\n\n"
# id: (TTS text, expected text for the check, takes: list of variant names)
SEGS = {
 "s1": ("Diresmikan dua puluh Desember dua ribu tiga belas di Batam, ka-er-i Alamang enam empat empat lahir dari karya anak bangsa. Mengambil nama pedang pusaka Sulawesi Selatan, simbol kedaulatan dan kewibawaan, kapal cepat rudal ini tangguh menjaga samudra.", None, ["plain"] * 4),
 "s2": ("Di balik ketegasan, ada kehangatan: nonton bareng di bioskop saat sandar di Belawan.", None, ["plain"] * 4),
 "s3": ("Ketangguhan ditempa lewat Uji Glagaspur Tingkat Satu dan Dua, peran tempur bahaya udara, hingga presisi penembakan meriam tiga puluh dan dua belas koma tujuh milimeter.", None, ["plain"] * 4),
 "s4": ("Senja turun di geladak. Kekhidmatan menyambut bulan suci Ramadan dua ribu dua puluh enam terasa dalam doa dan santap bersama.", None, ["plain"] * 4),
 "s5": ("Denyut kekeluargaan prajurit terus hidup. Satu kapal, satu keluarga.", None, ["plain"] * 4),
 "s6": ("Kepedulian itu menjangkau para nelayan. Uluran tangan bakti sosial menyapa mereka langsung di tengah laut.", None, ["plain"] * 4),
 "s7": ("Tiga belas tahun membelah ombak, selalu siaga di garis depan.", None, ["plain"] * 4),
 "s8": ("Semua berpadu dalam satu pengabdian. Dirgahayu, ka-er-i Alamang enam empat empat!", None, ["plain"] * 4),
 "s9": ("Cepat! Serang! Berani!", None, ["plain", "plain", "shout", "shout"]),
 "s10": ("Jalesveva Jayamahe!", None, ["plain", "plain", "shout", "shout"]),
 "s9u": ("CEPAT! SERANG! BERANI!", None, ["plain"] * 3),
 "s9x": ("Cepat! Serang! Berani!!!", None, ["plain"] * 2),
 "s10u": ("JALESVEVA JAYAMAHE!", None, ["plain"] * 3),
 "s10x": ("Jalesveva Jayamahe!!!", None, ["plain"] * 2),
 "s10d": ("Jalesveva... Jayamahe!", None, ["plain"] * 2),
 "s9p": ("Cepat. Serang. Berani.", None, ["plain"] * 3),
 "s9e": ("Cepat... Serang... Berani...", None, ["plain"] * 2),
 "s9c": ("Cepat, serang, berani.", None, ["plain"] * 2),
 "s10p": ("Jalesveva Jayamahe.", None, ["plain"] * 2),
 "s10a": ("Jalesveva Jayamahé!", None, ["plain"] * 2),
 "s10b": ("Jalesveva Jayamahe!", None, ["plain"] * 2),
 "s10c": ("Jalesveva Jayamahe!!", None, ["plain"] * 1),
}
def norm(s):
    s = s.lower()
    s = re.sub(r"\bka[\s-]*er[\s-]*i\b|\bkari\b|\bkarei\b|\bk\.?r\.?i\.?\b", "kri", s)
    s = re.sub(r"[^a-z0-9 ]+", " ", s.replace("-", " "))
    return re.sub(r"\s+", " ", s).strip()
def tts_take(text, variant, out):
    t = (P_SHOUT + text) if variant == "shout" else text
    body = {"contents": [{"parts": [{"text": t}]}], "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": VOICE}}}}}
    for k in range(6):
        try:
            d = say.post(MODEL, body, timeout=150); break
        except urllib.error.HTTPError as e:
            if e.code == 429: time.sleep(8 * (k + 1)); continue
            return None, f"HTTP {e.code}"
        except Exception as e:
            time.sleep(3)
    else: return None, "failed"
    part = d["candidates"][0]["content"]["parts"][0]["inlineData"]; pcm = base64.b64decode(part["data"]); rate = 24000
    if "rate=" in part.get("mimeType", ""): rate = int(part["mimeType"].split("rate=")[1].split(";")[0])
    pcm = say.clean_pcm(pcm, rate)
    with wave.open(out, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes(pcm)
    return len(pcm) / 2 / rate, None
def asr(path):
    data = base64.b64encode(open(path, "rb").read()).decode()
    body = {"contents": [{"parts": [{"inlineData": {"mimeType": "audio/wav", "data": data}},
        {"text": "Transkripsikan ucapan dalam audio ini kata demi kata, persis seperti yang diucapkan, dalam bahasa apa pun yang diucapkan. Tulis angka dengan huruf (kata). Singkatan yang dieja per huruf tulis sebagai huruf besar tanpa spasi. Tulis hanya transkripnya, tanpa penanda waktu."}]}]}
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
    sid, n, variant = job; text = SEGS[sid][0]; out = f"{TK}/{sid}-{n}.wav"; meta = f"{TK}/{sid}-{n}.json"
    if os.path.exists(meta): return json.load(open(meta))
    dur, err = tts_take(text, variant, out)
    if err: r = {"seg": sid, "take": n, "variant": variant, "error": err}; json.dump(r, open(meta, "w")); return r
    heard = asr(out); e, h = norm(text), norm(heard)
    ratio = difflib.SequenceMatcher(None, e.replace(" ", ""), h.replace(" ", "")).ratio()
    ex = max(0, len(h.replace(" ", "")) - len(e.replace(" ", "")))
    st = prosody.stats(out) or {}
    r = {"seg": sid, "take": n, "variant": variant, "dur": round(dur, 2), "chars": len(text), "cps": round(len(text) / dur, 1), "heard": heard, "ratio": round(ratio, 3), "extra_chars": ex,
         "f0": round(st.get("f0", 0)), "st_range": round(st.get("st_range", 0), 1), "ok": ratio >= 0.93 and ex <= 4}
    json.dump(r, open(meta, "w"), ensure_ascii=False); return r
if __name__ == "__main__":
    segs = sys.argv[2:] or list(SEGS)
    jobs = [(s, n + 1, v) for s in segs for n, v in enumerate(SEGS[s][2])]
    print(len(jobs), "takes,", VOICE, MODEL, flush=True)
    with cf.ThreadPoolExecutor(3) as ex:
        for r in ex.map(one, jobs):
            if "error" in r: print(f"{r['seg']}-{r['take']} ERROR {r['error']}", flush=True)
            else: print(f"{r['seg']}-{r['take']} {r['variant']:5s} {r['dur']:5.1f}s {r['cps']:4.1f} c/s ratio={r['ratio']:.2f} extra={r['extra_chars']:2d} F0={r['f0']} rng={r['st_range']:4.1f}st {'OK ' if r['ok'] else 'BAD'} | {r['heard'][:90]}", flush=True)
