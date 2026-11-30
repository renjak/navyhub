#!/usr/bin/env python3
# Builds the 60 s 16:9 cut from captured clips + motion graphics. Usage: assemble.py [voice.mp3] [music.mp3]
import subprocess, sys, os
FPS=24; X=0.45  # crossfade seconds
# (source, start-in-clip, duration, kind, lower-third key, lower-third window)
SEG=[('clips/mg-h-open.mp4',0,4.0,'mg',None),
 ('clips/desk-dash.mp4',0.2,8.0,'app','dash'),
 ('clips/desk-s3d.mp4',0.2,4.0,'app','s3d'),
 ('clips/desk-deck.mp4',0.2,4.0,'app',None),
 ('clips/desk-tele.mp4',0.3,7.0,'app','tele'),
 ('clips/mobile-fault.mp4',0.3,7.0,'phone','fault'),
 ('clips/desk-tank.mp4',0.3,6.0,'app','tank'),
 ('clips/desk-darat.mp4',0.2,3.5,'app','log'),
 ('clips/desk-laut.mp4',0.2,2.5,'app',None),
 ('clips/desk-crew.mp4',0.2,2.5,'app','acc'),
 ('clips/desk-admin.mp4',0.6,2.5,'app',None),
 ('clips/mg-h-access.mp4',0,4.0,'mg',None),
 ('clips/mg-h-end.mp4',0,5.0,'mg',None)]
inputs=[]; parts=[]; n=0
def inp(*a): 
    global n; inputs.extend(a); n+=1; return n-1
for i,(src,ss,dur,kind,lt) in enumerate(SEG):
    d=dur+(X if 0<i<len(SEG)-1 else X/2)
    v=inp('-ss',str(ss),'-t',str(d+0.2),'-i',src)
    chain=f'[{v}:v]'
    if kind=='app': chain+='delogo=x=14:y=1016:w=50:h=50,'
    if kind=='phone': chain+='delogo=x=32:y=1804:w=80:h=80,'
    if kind in('app','phone'): chain+='minterpolate=fps=24:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1,'
    chain+=f'tpad=stop_mode=clone:stop_duration=2,fps={FPS},trim=duration={d},setpts=PTS-STARTPTS'
    if kind=='phone':
        bg=inp('-loop','1','-t',str(d),'-i','mg/backdrop-h.png'); ph=inp('-loop','1','-t',str(d),'-i','mg/phone.png')
        chain+=f',scale=518:920[s{i}];[{bg}:v]scale=1920:1080,fps={FPS}[b{i}];[b{i}][s{i}]overlay=(W-w)/2:(H-h)/2[c{i}];[c{i}][{ph}:v]overlay=(W-w)/2:(H-h)/2'
    else:
        chain+=',scale=1920:1080:flags=lanczos,setsar=1'
    if kind in('app','phone'):
        sim=inp('-loop','1','-t',str(d),'-i','mg/sim-h.png'); chain+=f'[p{i}];[p{i}][{sim}:v]overlay=0:0'
    if lt:
        L=inp('-loop','1','-t',str(d),'-i',f'mg/ltg-h-{lt}.png'); a,b=0.35,min(d-0.5,3.6)
        chain+=f'[q{i}];[{L}:v]format=rgba,fade=in:st={a}:d=0.45:alpha=1,fade=out:st={b}:d=0.45:alpha=1[l{i}];[q{i}][l{i}]overlay=0:0'
    chain+=f',format=yuv420p[v{i}]'; parts.append(chain)
# crossfade chain
off=0; cur='v0'; durs=[SEG[0][2]+X/2]+[s[2]+X for s in SEG[1:-1]]+[SEG[-1][2]+X/2]
acc=durs[0]
for i in range(1,len(SEG)):
    off=acc-X; nxt=f'x{i}'; parts.append(f'[{cur}][v{i}]xfade=transition=fade:duration={X}:offset={off:.3f}[{nxt}]'); cur=nxt; acc=off+durs[i]
fc=';'.join(parts); out=sys.argv[3] if len(sys.argv)>3 else 'out/ALNAV-DMS-promo-60s-16x9.mp4'
args=['ffmpeg','-y','-loglevel','error']+inputs
amap=[]
voice=sys.argv[1] if len(sys.argv)>1 and sys.argv[1]!='-' else None; music=sys.argv[2] if len(sys.argv)>2 and sys.argv[2]!='-' else None
if voice or music:
    ai=[]; 
    if voice: vi=inp('-i',voice); args=['ffmpeg','-y','-loglevel','error']+inputs; ai.append(f'[{vi}:a]adelay=4200|4200,volume=1.0[vo]')
    if music: mi=inp('-i',music); args=['ffmpeg','-y','-loglevel','error']+inputs; ai.append(f'[{mi}:a]atrim=0:{acc:.2f},afade=in:d=1.5,afade=out:st={acc-2.5:.2f}:d=2.5,volume=0.22[mu]')
    if voice and music: ai.append('[mu][vo]sidechaincompress=threshold=0.05:ratio=6:attack=20:release=400[duck];[duck][vo]amix=inputs=2:normalize=0[aout]')
    elif voice: ai.append('[vo]anull[aout]')
    else: ai.append('[mu]anull[aout]')
    fc+=';'+';'.join(ai); amap=['-map','[aout]','-c:a','aac','-b:a','192k']
args+=['-filter_complex',fc,'-map',f'[{cur}]']+amap+['-c:v','libx264','-preset','medium','-crf','18','-pix_fmt','yuv420p','-r',str(FPS),'-t',f'{acc:.2f}','-movflags','+faststart',out]
print('total seconds',round(acc,2)); subprocess.run(args,check=True); print('wrote',out)
