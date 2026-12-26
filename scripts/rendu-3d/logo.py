# Logo du site (public/logo.svg) et ses formes pour les pièces 3D (logo.json).
import math, os
ICI=os.path.dirname(os.path.abspath(__file__))
from shapely.geometry import Polygon, Point, box, LineString
from shapely.ops import unary_union
from shapely import affinity as A
def rr(x0,y0,x1,y1,r): return box(x0+r,y0+r,x1-r,y1-r).buffer(r, quad_segs=12)
def cle(L=30, l=5.2, R=7.2, m=5.4):
    """Clé plate : tête ronde ouverte vers le haut (y<0), manche vers le bas."""
    tete=Point(0,0).buffer(R,quad_segs=20)
    fente=box(-m/2,-R*2,m/2,-.2).union(Polygon([(-m/2,-.2),(m/2,-.2),(m/2-1.3,1.7),(-m/2+1.3,1.7)]))
    return tete.difference(fente).union(box(-l/2,R*.55,l/2,L))
ecran=rr(2,6,62,48.5,3.4)
pied=unary_union([Polygon([(25.5,48),(38.5,48),(41,54.2),(23,54.2)]),Polygon([(17.5,54),(46.5,54),(49.5,59),(14.5,59)]).buffer(-.8).buffer(.8,quad_segs=6)])
corps=ecran.union(pied)
# Courbe en S qui coupe l'écran en deux
import numpy as np
def bez(p,n=60):
    p=np.array(p,float); t=np.linspace(0,1,n)[:,None]; return (1-t)**3*p[0]+3*(1-t)**2*t*p[1]+3*(1-t)*t*t*p[2]+t**3*p[3]
c=bez([(47.5,2),(42.5,23),(21.5,31.5),(16.5,52)])
def ruban(c,l0,l1):
    d=np.gradient(c,axis=0); n=np.c_[-d[:,1],d[:,0]]/np.linalg.norm(d,axis=1)[:,None]; t=np.linspace(0,1,len(c)); w=(l0+(l1-l0)*np.sin(np.pi*t))[:,None]/2
    return Polygon(np.r_[c+n*w,(c-n*w)[::-1]]).buffer(0)
courbe=ruban(c,2.6,3.6)
k1=A.translate(A.rotate(cle(),135,origin=(0,0)),20.6,22.8)      # tête vers le bas à droite, manche en haut à gauche
k2=A.translate(A.rotate(cle(),-45,origin=(0,0)),43.6,32.6)
bleu=corps.difference(courbe.intersection(box(0,0,64,49)))
cles=unary_union([k1,k2]).intersection(ecran.buffer(-0.0))
bleu=bleu.difference(cles)
def d(g):
    o=''
    for p in (g.geoms if hasattr(g,'geoms') else [g]):
        for r in [p.exterior,*p.interiors]:
            q=list(r.simplify(.03).coords)[:-1]; o+='M'+'L'.join('%g %g'%(round(x,2),round(y,2)) for x,y in q)+'Z'
    return o
svg=lambda b,w,fond='': f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">{fond}<path fill="{b}" fill-rule="evenodd" d="{d(bleu)}"/><path fill="{w}" d="{d(cles)}"/></svg>'
open(ICI+'/../../public/logo.svg','w').write(svg('#2F6FFF','#fff'))
import json
def anneaux(g): return [[[list(map(lambda v:round(v,2),q)) for q in p.exterior.coords],*[[list(map(lambda v:round(v,2),q)) for q in r.coords] for r in p.interiors]] for p in (g.geoms if hasattr(g,'geoms') else [g])]
json.dump(dict(ecran=anneaux(bleu),cles=anneaux(cles)),open(ICI+'/logo.json','w'))
