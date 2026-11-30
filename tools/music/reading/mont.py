import sys, fitz
from PIL import Image
# mont.py pdf page out dpi x0,y0,x1,y1 [x0,y0,x1,y1 ...]  (stacked vertically, left-aligned)
pdf,pg,out,dpi=sys.argv[1],int(sys.argv[2]),sys.argv[3],int(sys.argv[4])
d=fitz.open(pdf); p=d[pg-1]; r=p.rect; ims=[]
for a in sys.argv[5:]:
    x0,y0,x1,y1=map(float,a.split(','))
    clip=fitz.Rect(r.x0+x0*r.width,r.y0+y0*r.height,r.x0+x1*r.width,r.y0+y1*r.height)
    pm=p.get_pixmap(dpi=dpi,clip=clip)
    ims.append(Image.frombytes('RGB',(pm.width,pm.height),pm.samples))
W=max(i.width for i in ims); H=sum(i.height+6 for i in ims)
m=Image.new('RGB',(W,H),(255,0,0)); y=0
for i in ims: m.paste(i,(0,y)); y+=i.height+6
m.save(out)
