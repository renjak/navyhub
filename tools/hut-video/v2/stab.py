import subprocess, sys, os, json, numpy as np, cv2
import os as _os
WORK = _os.environ.get("HUT_WORK", _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "..", "work")); WORK = _os.path.abspath(WORK)
EDIT = _os.path.join(WORK, "edit")
os.makedirs(os.path.join(EDIT, "clips"), exist_ok=True); os.chdir(EDIT)
SRC="../src.mp4"; FPS=615000/20503
def run(cmd):
    r=subprocess.run(cmd,capture_output=True,text=True)
    if r.returncode: print(" ".join(cmd)[:200]); print(r.stderr[-800:]); raise SystemExit(1)
def cut(name,a,b):
    """frames [a,b) of the source -> lossless-ish intermediate"""
    out=f"clips/{name}_raw.mkv"
    run(["ffmpeg","-v","error","-y","-i",SRC,"-vf",f"trim=start_frame={a}:end_frame={b},setpts=PTS-STARTPTS","-an","-c:v","libx264","-crf","8","-preset","veryfast","-pix_fmt","yuv420p","-r",f"{FPS}",out]); return out
def stabilise(name,a,b,smooth=30,zoom=0,opt=1,shak=8):
    raw=cut(name,a,b); trf=f"clips/{name}.trf"; out=f"clips/{name}_stab.mkv"
    run(["ffmpeg","-v","error","-y","-i",raw,"-vf",f"vidstabdetect=shakiness={shak}:accuracy=15:stepsize=6:mincontrast=0.2:result={trf}","-f","null","-"])
    run(["ffmpeg","-v","error","-y","-i",raw,"-vf",f"vidstabtransform=input={trf}:smoothing={smooth}:zoom={zoom}:optzoom={opt}:interpol=bicubic:crop=black,unsharp=5:5:0.6:3:3:0.0","-c:v","libx264","-crf","8","-preset","veryfast","-pix_fmt","yuv420p",out]); return raw,out
def shake_metric(path):
    cap=cv2.VideoCapture(path); prev=None; V=[]
    feat=dict(maxCorners=300,qualityLevel=0.01,minDistance=12,blockSize=7); lk=dict(winSize=(21,21),maxLevel=3,criteria=(cv2.TERM_CRITERIA_EPS|cv2.TERM_CRITERIA_COUNT,30,0.01))
    while True:
        ok,fr=cap.read()
        if not ok: break
        g=cv2.cvtColor(cv2.resize(fr,(640,360),interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2GRAY)
        if prev is not None:
            p0=cv2.goodFeaturesToTrack(prev,mask=None,**feat)
            if p0 is not None and len(p0)>=15:
                p1,st,_=cv2.calcOpticalFlowPyrLK(prev,g,p0,None,**lk); st=st.reshape(-1)==1
                M,_=cv2.estimateAffinePartial2D(p0[st],p1[st],method=cv2.RANSAC,ransacReprojThreshold=2.0) if st.sum()>=10 else (None,None)
                V.append((M[0,2]*2,M[1,2]*2,np.degrees(np.arctan2(M[1,0],M[0,0]))) if M is not None else (0,0,0))
            else: V.append((0,0,0))
        prev=g
    V=np.array(V); P=np.cumsum(V,axis=0)
    def sm(a,s=6):
        r=int(s*3); x=np.arange(-r,r+1); k=np.exp(-0.5*(x/s)**2); k/=k.sum(); p=np.pad(a,(r,r),mode="edge"); return np.convolve(p,k,mode="valid")
    res=np.stack([P[:,i]-sm(P[:,i]) for i in range(3)],1)
    return float(np.sqrt(np.mean(res[:,0]**2+res[:,1]**2))), float(np.sqrt(np.mean(res[:,2]**2)))
if __name__=="__main__":
    specs=json.loads(sys.argv[1])
    for name,a,b,sm,z,opt in specs:
        raw,out=stabilise(name,a,b,sm,z,opt)
        s0=shake_metric(raw); s1=shake_metric(out)
        print(f"{name:8s} frames {a}-{b} ({(b-a)/FPS:.2f}s) smooth={sm}: shake {s0[0]:.1f}px/{s0[1]:.2f}deg -> {s1[0]:.1f}px/{s1[1]:.2f}deg",flush=True)
