import cv2, numpy as np, sys, json
def grab(path,t):
    cap=cv2.VideoCapture(path); fps=cap.get(cv2.CAP_PROP_FPS) or 30
    n=int(cap.get(cv2.CAP_PROP_FRAME_COUNT)); i=min(n-1,max(0,int(round(t*fps)))); cap.set(cv2.CAP_PROP_POS_FRAMES,i); ok,f=cap.read(); cap.release()
    return f if ok else np.zeros((720,1280,3),np.uint8)
def sheet(items,name,cols=4,w=400,h=225):
    rows=(len(items)+cols-1)//cols; img=np.zeros((rows*h,cols*w,3),np.uint8)
    for i,(path,t,label) in enumerate(items):
        f=cv2.resize(grab(path,t),(w,h),interpolation=cv2.INTER_AREA)
        cv2.rectangle(f,(0,0),(w,18),(0,0,0),-1); cv2.putText(f,f"{label} {t:.2f}s",(4,13),cv2.FONT_HERSHEY_SIMPLEX,0.45,(0,255,255),1,cv2.LINE_AA)
        r,c=divmod(i,cols); img[r*h:(r+1)*h,c*w:(c+1)*w]=f
    cv2.imwrite(name,img,[cv2.IMWRITE_JPEG_QUALITY,88])
if __name__=="__main__":
    items=json.loads(sys.argv[2]); sheet([tuple(x) for x in items],sys.argv[1])
