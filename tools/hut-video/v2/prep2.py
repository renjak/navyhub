#!/usr/bin/env python3
"""Prepare every re-timed / stabilised clip of the HUT v2 edit. Frame numbers are source frames [a, b)."""
import subprocess, sys, os, json, concurrent.futures as cf
import os as _os
WORK = _os.environ.get("HUT_WORK", _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "..", "work")); WORK = _os.path.abspath(WORK)
EDIT = _os.path.join(WORK, "edit")
os.makedirs(os.path.join(EDIT, "clips"), exist_ok=True); os.chdir(EDIT)
SRC = "../src.mp4"; FPS = 615000 / 20503; FPSS = "615000/20503"
# name: (a, b, out_frames, stabilise_smoothing or 0)
CLIPS = {
 "A2a": (0, 56, 56, 30), "A1": (56, 99, 43, 30), "A2b": (99, 179, 80, 30), "B": (179, 346, 167, 30),
 "D":   (356, 382, 44, 15),
 "G":   (420, 433, 32, 0),
 "N2":  (966, 982, 40, 0), "N4": (1003, 1019, 40, 0), "N3": (984, 1000, 16, 0),
 "K":   (775, 852, 107, 10), "O1": (1022, 1045, 30, 0), "P": (1073, 1116, 92, 0),
 "L":   (856, 890, 41, 15), "O2": (1048, 1070, 29, 15),
 "J1": (613, 655, 42, 15), "J2": (657, 702, 45, 15), "J3": (704, 771, 67, 15),
}
def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode: print("FAILED:", " ".join(cmd)[:250]); print(r.stderr[-700:]); raise SystemExit(1)
def count(p):
    r = subprocess.run(["ffprobe", "-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", p], capture_output=True, text=True)
    return int(r.stdout.strip())
def do(item):
    name, (a, b, n_out, smooth) = item
    final = f"clips/{name}.mkv"
    if os.path.exists(final): return name, "cached"
    raw = f"clips/{name}_raw.mkv"
    run(["ffmpeg", "-v", "error", "-y", "-i", SRC, "-vf", f"trim=start_frame={a}:end_frame={b},setpts=PTS-STARTPTS", "-an", "-c:v", "libx264", "-crf", "8", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-r", FPSS, raw])
    cur = raw
    if smooth:
        trf = f"clips/{name}.trf"; st = f"clips/{name}_stab.mkv"
        run(["ffmpeg", "-v", "error", "-y", "-i", raw, "-vf", f"vidstabdetect=shakiness=8:accuracy=15:stepsize=6:mincontrast=0.2:result={trf}", "-f", "null", "-"])
        run(["ffmpeg", "-v", "error", "-y", "-i", raw, "-vf", f"vidstabtransform=input={trf}:smoothing={smooth}:zoom=0:optzoom=1:interpol=bicubic:crop=black,unsharp=5:5:0.6:3:3:0.0", "-an", "-c:v", "libx264", "-crf", "8", "-preset", "veryfast", "-pix_fmt", "yuv420p", st])
        cur = st
    n_src = b - a
    if n_out == n_src:
        os.replace(cur, final) if cur == raw else run(["ffmpeg", "-v", "error", "-y", "-i", cur, "-c", "copy", final])
    else:
        for pad in (4, 6, 9):
            f = (n_out + pad) / n_src
            run(["ffmpeg", "-v", "error", "-y", "-i", cur, "-vf", f"setpts=PTS*{f:.6f},minterpolate=fps={FPSS}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1", "-frames:v", str(n_out), "-an", "-c:v", "libx264", "-crf", "9", "-preset", "veryfast", "-pix_fmt", "yuv420p", final])
            n = count(final)
            if n == n_out: break
            print(name, "pad", pad, "gave", n, "frames, retry", flush=True)
        assert count(final) == n_out, (name, count(final), n_out)
    return name, "ok"
if __name__ == "__main__":
    only = sys.argv[1:]
    items = [(k, v) for k, v in CLIPS.items() if not only or k in only]
    with cf.ThreadPoolExecutor(3) as ex:
        for name, st in ex.map(do, items): print(name, st, flush=True)
