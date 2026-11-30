import sys, fitz, numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter1d, maximum_filter, binary_opening
from scipy.signal import fftconvolve
# heads.py pdf page out dpi x0 y0 x1 y1 clef  -> detects staff (first 5-line staff found), noteheads, labels them
pdf,pg,out,dpi=sys.argv[1],int(sys.argv[2]),sys.argv[3],int(sys.argv[4])
x0,y0,x1,y1=map(float,sys.argv[5:9]); clef=sys.argv[9]
thr_fill=float(sys.argv[10]) if len(sys.argv)>10 else 0.78
d=fitz.open(pdf); p=d[pg-1]; r=p.rect
clip=fitz.Rect(r.x0+x0*r.width,r.y0+y0*r.height,r.x0+x1*r.width,r.y0+y1*r.height)
pm=p.get_pixmap(dpi=dpi,clip=clip)
im=Image.frombytes('RGB',(pm.width,pm.height),pm.samples)
g=np.asarray(im.convert('L')).astype(float); H,W=g.shape
bg=np.percentile(g,60); dark=(g<bg*0.66)
nwin=9; xs=np.linspace(W*0.06,W*0.94,nwin).astype(int); wd=int(W*0.035)
wins=[dark[:,max(0,x-wd):x+wd].sum(axis=1).astype(float) for x in xs]
mp=gaussian_filter1d(np.sort(np.array(wins),axis=0)[2],1.2)
pk=[i for i in range(2,H-2) if mp[i]>=mp[i-1] and mp[i]>mp[i+1] and mp[i]>0.5*wd]
pk2=[]
for i in pk:
    if pk2 and i-pk2[-1]<8:
        if mp[i]>mp[pk2[-1]]: pk2[-1]=i
    else: pk2.append(i)
best=[]
for a in range(len(pk2)):
    for b in range(a+1,len(pk2)):
        s=pk2[b]-pk2[a]
        if s<30 or s>120: continue
        seq=[pk2[a],pk2[b]]; cur=pk2[b]
        while len(seq)<5:
            nxt=[v for v in pk2 if abs(v-(cur+s))<0.1*s]
            if not nxt: break
            cur=nxt[0]; seq.append(cur)
        if len(seq)==5: best.append(seq)
st=sorted(best)[0] if best else None
if st is None: print('no staff'); sys.exit()
spc=(st[4]-st[0])/4
tr=[]
for yl in st:
    pts=[]
    for x,w in zip(xs,wins):
        lo=int(max(0,yl-0.3*spc)); hi=int(min(H,yl+0.3*spc)); seg=w[lo:hi]
        if seg.max()>0.4*wd*2: pts.append((x,lo+int(np.argmax(seg))))
    tr.append(pts)
fits=[np.polyfit(*zip(*pts),1) if len(pts)>=3 else np.array([0.0,st[k]]) for k,pts in enumerate(tr)]
def ystep(s,x):
    yt=fits[0][0]*x+fits[0][1]; yb=fits[4][0]*x+fits[4][1]
    return yb+(yt-yb)*(s/8.0)
D0=18 if clef=='bass' else 30
LET='CDEFGAB'
def name(s):
    D=D0+s; return LET[D%7]+str(D//7)
# head template: ellipse w=1.2spc h=0.82spc tilted 20deg
a=0.6*spc; b=0.41*spc; th=np.deg2rad(-22)
R=int(a)+3; yy,xx=np.mgrid[-R:R+1,-R:R+1]
xr=xx*np.cos(th)+yy*np.sin(th); yr=-xx*np.sin(th)+yy*np.cos(th)
tpl=((xr/a)**2+(yr/b)**2<=1).astype(float)
# also remove staff lines & stems conceptually: use opening to isolate blobs thicker than lines
k=int(0.28*spc)
yy2,xx2=np.mgrid[-k:k+1,-k:k+1]; disk=(xx2**2+yy2**2<=k*k)
op=binary_opening(dark,structure=disk)
f=fftconvolve(op.astype(float),tpl[::-1,::-1],mode='same')/tpl.sum()
# local maxima
mx=maximum_filter(f,size=(int(0.5*spc),int(0.5*spc)))
cand=np.argwhere((f==mx)&(f>thr_fill))
dets=[(int(c[1]),int(c[0]),f[c[0],c[1]]) for c in cand]
# nms
dets.sort(key=lambda t:-t[2]); keep=[]
for x,y,s in dets:
    if all(abs(x-kx)>0.45*spc or abs(y-ky)>0.42*spc for kx,ky,_ in keep): keep.append((x,y,s))
keep.sort()
dr=ImageDraw.Draw(im,'RGBA')
try: font=ImageFont.truetype('arial.ttf',int(spc*0.5))
except: font=ImageFont.load_default()
res=[]
for x,y,s in keep:
    stp=round(( (ystep(0,x)-y)/(ystep(0,x)-ystep(8,x)) )*8)
    res.append((x,stp,name(stp),round(s,2)))
    dr.ellipse([x-6,y-6,x+6,y+6],outline=(255,0,0,255),width=2)
    dr.text((x+int(0.5*spc),y-int(0.3*spc)),name(stp),fill=(0,0,255,255),font=font)
# draw staff lines labels at left
im.save(out)
print('spc',round(spc,1),'staff',st)
for rr in res: print(rr)
