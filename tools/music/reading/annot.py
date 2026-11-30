import sys, fitz, numpy as np, itertools
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter1d
# annot.py pdf page out dpi x0 y0 x1 y1 clefs(top->bottom comma list: bass|treble)
pdf,pg,out,dpi=sys.argv[1],int(sys.argv[2]),sys.argv[3],int(sys.argv[4])
x0,y0,x1,y1=map(float,sys.argv[5:9]); clefs=sys.argv[9].split(',')
d=fitz.open(pdf); p=d[pg-1]; r=p.rect
clip=fitz.Rect(r.x0+x0*r.width,r.y0+y0*r.height,r.x0+x1*r.width,r.y0+y1*r.height)
pm=p.get_pixmap(dpi=dpi,clip=clip)
im=Image.frombytes('RGB',(pm.width,pm.height),pm.samples)
g=np.asarray(im.convert('L')).astype(float)
W=g.shape[1]; H=g.shape[0]
bg=np.percentile(g,60); dark=g<bg*0.66
nwin=9; xs=np.linspace(W*0.06,W*0.94,nwin).astype(int); wd=int(W*0.035)
wins=[dark[:,max(0,x-wd):x+wd].sum(axis=1).astype(float) for x in xs]
# robust line profile: the 3rd smallest across windows
mp=np.sort(np.array(wins),axis=0)[2]
mp=gaussian_filter1d(mp,1.2)
# local maxima
pk=[i for i in range(2,H-2) if mp[i]>=mp[i-1] and mp[i]>mp[i+1] and mp[i]>0.5*wd*2*0.5]
# merge close
pk2=[]
for i in pk:
    if pk2 and i-pk2[-1]<8:
        if mp[i]>mp[pk2[-1]]: pk2[-1]=i
    else: pk2.append(i)
best=[]
# find all 5-sets with equal spacing
for a in range(len(pk2)):
    for b in range(a+1,len(pk2)):
        s=pk2[b]-pk2[a]
        if s<30 or s>120: continue
        seq=[pk2[a]]
        for k in range(2,5):
            t=pk2[a]+k*s if False else None
        # extend greedily
        seq=[pk2[a],pk2[b]]; cur=pk2[b]
        while len(seq)<5:
            nxt=[v for v in pk2 if abs(v-(cur+s))<0.1*s]
            if not nxt: break
            cur=nxt[0]; seq.append(cur)
        if len(seq)==5: best.append(seq)
# dedupe
staves=[]
for sq in sorted(best):
    if not any(abs(sq[0]-t[0])<20 for t in staves): staves.append(sq)
print('staves',[[int(v) for v in s] for s in staves],file=sys.stderr)
dr=ImageDraw.Draw(im,'RGBA')
LET='CDEFGAB'
for si,st in enumerate(staves):
    spc=(st[4]-st[0])/4
    try: font=ImageFont.truetype('arial.ttf',int(spc*0.42))
    except: font=ImageFont.load_default()
    clef=clefs[min(si,len(clefs)-1)]
    # per-line tracking across windows
    tr=[]
    for yl in st:
        pts=[]
        for x,w in zip(xs,wins):
            lo=int(max(0,yl-0.3*spc)); hi=int(min(H,yl+0.3*spc))
            seg=w[lo:hi]
            if seg.max()>0.4*wd*2: pts.append((x,lo+int(np.argmax(seg))))
        tr.append(pts)
    fits=[]
    for k,pts in enumerate(tr):
        if len(pts)>=3:
            a=np.array(pts); fits.append(np.polyfit(a[:,0],a[:,1],1))
        else: fits.append(np.array([0.0,st[k]]))
    def ystep(s,x):
        yt=fits[0][0]*x+fits[0][1]; yb=fits[4][0]*x+fits[4][1]
        return yb+(yt-yb)*(s/8.0)   # s=0 bottom line
    D0=18 if clef=='bass' else 30
    for s in range(-5,14):
        D=D0+s; name=LET[D%7]+str(D//7)
        for xl in (6,W-int(spc*1.3)):
            yy=ystep(s,xl+spc*0.4)
            dr.text((xl,yy-spc*0.25),name,fill=(200,0,0,255) if s%2==0 else (0,120,0,255),font=font)
        if s%2==1 and 0<s<8: col=(0,170,0,230); wdth=2
        elif s%2==0 and (s<0 or s>8): col=(230,0,0,230); wdth=2
        elif s%2==1: col=(0,170,0,130); wdth=1
        else: continue
        pts=[(x,ystep(s,x)) for x in range(0,W,max(1,W//60))]
        for a,b in zip(pts[::2],pts[1::2]): dr.line([a,b],fill=col,width=wdth)
im.save(out)
