import sys, fitz
pdf,pg,out=sys.argv[1],int(sys.argv[2]),sys.argv[3]
x0,y0,x1,y1=map(float,sys.argv[4:8]); dpi=int(sys.argv[8])
d=fitz.open(pdf); p=d[pg-1]; r=p.rect
clip=fitz.Rect(r.x0+x0*r.width,r.y0+y0*r.height,r.x0+x1*r.width,r.y0+y1*r.height)
p.get_pixmap(dpi=dpi,clip=clip).save(out)
