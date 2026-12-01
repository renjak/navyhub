#!/usr/bin/env python3
"""Voice samples with the energetic style (owner: "kurang semangat"). Usage: samples2.py OUTDIR VOICE..."""
import sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import say
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
TXT = ("Halaman pertama adalah Dasbor. Di bagian atas tampil Status Kesiapan Kapal, status operasi, dan Perintah Khusus "
       "Komandan. Kartu Cuaca mengambil data bé-em-ka-gé sesuai posisi kapal, lengkap dengan jarak pandang.")
for i, v in enumerate(sys.argv[2:]):
    if i: time.sleep(22)
    print("==", v, flush=True)
    say.say(v, TXT, os.path.join(out, f"energik-{v}.wav"), tries=3)
