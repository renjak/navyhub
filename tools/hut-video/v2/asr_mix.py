import sys, os, json, base64, subprocess, re
sys.path.insert(0, "/home/user/navyhub/tools/lms-video/vo")
import say
WORK = os.path.abspath(os.environ.get("HUT_WORK", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "work"))); os.makedirs(os.path.join(WORK, "pick"), exist_ok=True); os.chdir(WORK)
src = sys.argv[1]
for name, a, b in [("buka", 0, 19.5), ("tengah", 19.5, 66.5), ("tutup", 66.5, 82.012)]:
    out = f"pick/mix_{name}.mp3"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(a), "-t", str(b - a), "-i", src, "-vn", "-ac", "1", "-b:a", "96k", out], check=True)
    parts = [{"inlineData": {"mimeType": "audio/mpeg", "data": base64.b64encode(open(out, "rb").read()).decode()}},
             {"text": "Ini potongan audio film (musik latar + mungkin suara narator pria). Tuliskan HANYA kata-kata yang diucapkan narator pria, persis seperti terdengar, dalam bahasa Indonesia (tanpa musik/efek). Bila tidak ada ucapan narator, tulis 'TIDAK ADA'. Setelah itu jawab apakah musik latar mengganggu kejelasan ucapan. Kembalikan JSON: {\"transkrip\": \"...\", \"ada_narator\": true/false, \"musik_mengganggu\": \"tidak|sedikit|ya\", \"catatan\": \"...\"}"}]
    d = say.post("gemini-3.5-flash", {"contents": [{"parts": parts}], "generationConfig": {"responseMimeType": "application/json", "temperature": 0.1}}, timeout=240)
    t = " ".join(p.get("text", "") for p in d["candidates"][0]["content"]["parts"])
    print(name, f"({a}-{b}s):", re.sub(r"\s+", " ", t.strip())[:700])
