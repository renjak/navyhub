#!/usr/bin/env python3
"""Find stretches where the picture holds still: the fraction of pixels that change by more than 10 grey levels over 1 s
(film grain is only 2-3 levels). A moving camera, cursor, typing or callout keeps it above ~0.4 %; a frozen title card
sits near 0.04 %. Usage: motion.py VIDEO OUT.npy   -> lists stretches of >= 2 s below 0.4 %."""
import numpy as np, subprocess, sys
src, out = sys.argv[1], sys.argv[2]; W, H, FPS, LAG = 480, 270, 4, 4
p = subprocess.Popen(["ffmpeg","-v","error","-i",src,"-vf",f"fps={FPS},scale={W}:{H},format=gray","-f","rawvideo","-"],stdout=subprocess.PIPE)
frames=[]
while True:
    b=p.stdout.read(W*H)
    if len(b)<W*H: break
    frames.append(np.frombuffer(b,np.uint8).astype(np.int16))
F=np.array(frames); n=len(F)
# visible change over 1 s: fraction of pixels that changed by more than 10 grey levels (grain is ~2-3 levels)
frac=np.array([ (np.abs(F[i+LAG]-F[i])>10).mean() for i in range(n-LAG)])
np.save(out, frac)
print("seconds", n/FPS)
thr=0.004; run=0; start=0; rows=[]
for i,x in enumerate(frac):
    if x<thr:
        if run==0: start=i
        run+=1
    else:
        if run>=int(2.0*FPS): rows.append((start/FPS,(start+run)/FPS,frac[start:start+run].mean()))
        run=0
if run>=int(2.0*FPS): rows.append((start/FPS,(start+run)/FPS,frac[start:start+run].mean()))
for a,b,m in rows: print(f"  still {a:6.1f}-{b:6.1f} s ({b-a:4.1f} s)  changed-pixel fraction {m*100:.3f} %")
print("percentiles of changed fraction p5/p25/p50/p75:", (np.percentile(frac,[5,25,50,75])*100).round(2), "%")
