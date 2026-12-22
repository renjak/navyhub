import sys, os, json, base64, random, subprocess, re
sys.path.insert(0, "/home/user/navyhub/tools/lms-video/vo")
import say
WORK = os.path.abspath(os.environ.get("HUT_WORK", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "work"))); os.makedirs(os.path.join(WORK, "pick"), exist_ok=True); os.chdir(WORK)
def mp3(w):
    m = w.replace("takes2/", "pick/").replace(".wav", ".mp3")
    if not os.path.exists(m): subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", w, "-ac", "1", "-b:a", "96k", m], check=True)
    return m
def ask(parts, tries=2):
    for model in ["gemini-3.5-flash", "gemini-2.5-flash"]:
        for _ in range(tries):
            try:
                d = say.post(model, {"contents": [{"parts": parts}], "generationConfig": {"responseMimeType": "application/json", "temperature": 0.2}}, timeout=240)
                txt = " ".join(p.get("text", "") for p in d["candidates"][0]["content"]["parts"])
                return json.loads(re.sub(r"^```json|```$", "", txt.strip()))
            except Exception as e: print("err", model, str(e)[:120])
    return None
def audio_parts(files, seed):
    order = files[:]; random.Random(seed).shuffle(order)
    labels = [chr(65 + i) for i in range(len(order))]; m = dict(zip(labels, order)); parts = []
    for lab, f in m.items():
        parts.append({"text": f"Rekaman {lab}:"}); parts.append({"inlineData": {"mimeType": "audio/mpeg", "data": base64.b64encode(open(mp3(f), "rb").read()).decode()}})
    return m, parts
def review(files, text, seeds, extra=""):
    RUB = """Anda sutradara suara senior untuk film dokumenter resmi TNI Angkatan Laut Indonesia (peringatan hari ulang tahun ke-13 KRI Alamang-644). Berikut @N@ rekaman narator PRIA (suara yang sama) membaca teks yang SAMA, diberi label @LABELS@. Teks: "@TEXT@". @EXTRA@
Dengarkan semuanya dan bandingkan. Skor 1-10 (boleh desimal): resmi (register protokoler/khidmat), elegan (halus, terkendali, tidak berlebihan), berwibawa, alami (intonasi mengalir, tidak robotik/tersendat), tempo (khidmat, tidak tergesa dan tidak berlarut), lafal (kejelasan dan kebenaran pelafalan; turunkan skor bila ada kata salah ucap, terlewat, atau ditambah).
Kembalikan HANYA JSON: {"scores": {"<label>": {"resmi":x,"elegan":x,"berwibawa":x,"alami":x,"tempo":x,"lafal":x,"catatan":"satu kalimat, sebut kata yang salah ucap bila ada"}}, "peringkat": ["<terbaik>", "...", "<terburuk>"]}""".replace("@TEXT@", text).replace("@EXTRA@", extra)
    agg = {}
    for seed in seeds:
        m, parts = audio_parts(files, seed)
        parts.append({"text": RUB.replace("@N@", str(len(files))).replace("@LABELS@", ", ".join(m))})
        j = ask(parts)
        if not j: continue
        print(f"--- seed {seed}")
        for lab, sc in j["scores"].items():
            f = m[lab]; tot = sum(sc[k] for k in ["resmi", "elegan", "berwibawa", "alami", "tempo", "lafal"]) / 6; agg.setdefault(f, []).append(tot)
            print(f"{os.path.basename(f):10s} avg={tot:.2f} resmi={sc['resmi']} elegan={sc['elegan']} wibawa={sc['berwibawa']} alami={sc['alami']} tempo={sc['tempo']} lafal={sc['lafal']} | {sc['catatan']}")
        print("peringkat:", [os.path.basename(m[x]) for x in j["peringkat"]])
    print("RATA-RATA:", sorted(((round(sum(v) / len(v), 2), os.path.basename(k)) for k, v in agg.items()), reverse=True))
def vowel(files, seeds):
    Q = """Berikut {n} rekaman pendek ({labels}) yang masing-masing berisi frasa motto TNI AL "Jalesveva Jayamahe". Pertanyaan: pada suku kata TERAKHIR frasa itu, vokal apa yang benar-benar terdengar? Pilihan: "e" (seperti 'sate'/'he' dalam Jayamahe), "i" (seperti 'api', jadi Jayamahi), atau lainnya. Jawab berdasarkan bunyi yang benar-benar terdengar, JANGAN mengoreksi memakai pengetahuan Anda tentang ejaan motto itu. Kembalikan HANYA JSON: {{"hasil": {{"<label>": {{"vokal_akhir": "e|i|a|o|u|lain", "keyakinan": 0.0-1.0, "fonetis": "tulisan fonetis literal seluruh frasa"}}}}}}"""
    tally = {}
    for seed in seeds:
        m, parts = audio_parts(files, seed); parts.append({"text": Q.format(n=len(files), labels=", ".join(m))})
        j = ask(parts)
        if not j: continue
        for lab, r in j["hasil"].items():
            f = os.path.basename(m[lab]); tally.setdefault(f, []).append((r["vokal_akhir"], r["keyakinan"], r["fonetis"]))
    for f, v in sorted(tally.items()): print(f, v)
if __name__ == "__main__":
    mode = sys.argv[1]
    if mode == "vowel": vowel(sys.argv[2].split(","), [1, 2, 3, 4])
    if mode == "rev": review(sys.argv[3].split(","), sys.argv[2], [11, 12], sys.argv[4] if len(sys.argv) > 4 else "")
