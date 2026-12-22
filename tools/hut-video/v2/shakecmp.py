import subprocess, sys, os, numpy as np
sys.argv=[sys.argv[0]]
import stab
V="video-v2.mp4"; SRC="../src.mp4"
def seg(path,a,b,out):
    subprocess.run(["ffmpeg","-v","error","-y","-i",path,"-vf",f"trim=start_frame={a}:end_frame={b},setpts=PTS-STARTPTS","-an","-c:v","libx264","-crf","10","-preset","ultrafast","-pix_fmt","yuv420p",out],check=True); return out
# (label, T range in v2, source range)  -- source range only where the clip is the same material at the same speed
rows=[("A2a ship approach",0,56,0,56),("A1 ship",56,99,56,99),("A2b ship",99,179,99,179),("B hull pan 644",179,346,179,346),
      ("D+GAR+G detail block",346,434,None,None),("HI CO + montage",434,606,434,606),
      ("N2 gun (slow)",606,646,966,982),("N4 MG (slow)",646,686,1003,1019),("K RIB (slow)",696,803,775,852),("P drone (slow)",821,913,1073,1116),
      ("J1 mall queue",971,1013,612,656),("J2 lobby",1013,1058,656,703),("J3 hall",1058,1125,703,772),
      ("Ramadan / rest (copied)",1125,2118,1125,2118)]
print(f"{'segment':26s} {'source px':>10s} {'v2 px':>8s}  (RMS high-passed camera shake, px @1280x720)")
for lab,ta,tb,sa,sb in rows:
    v=stab.shake_metric(seg(V,ta,tb,"tmp_v.mkv"))[0]
    s=stab.shake_metric(seg(SRC,sa,sb,"tmp_s.mkv"))[0] if sa is not None else float("nan")
    print(f"{lab:26s} {s:10.1f} {v:8.1f}",flush=True)
