"""Make site/body.bin, the 3D body of the website. Needed only to change the model.

    git clone --depth 1 https://github.com/makehumancommunity/makehuman
    python tools/build_body.py makehuman

The mesh, its shape targets and its bone weights are MakeHuman assets, released
as CC0. The starting body is the MakeHuman macro body (adult, average muscle,
weight halfway to its maximum) with the circumferences closest to the tape data.
"""
import itertools, json, struct, sys
from pathlib import Path
import numpy as np
R=sys.argv[1].rstrip('/')+'/makehuman/data/'; T=R+'targets/'
V=[];F=[];g=None;G={}
for l in open(R+'3dobjs/base.obj'):
    p=l.split()
    if not p: continue
    if p[0]=='v': V.append([float(x) for x in p[1:4]])
    elif p[0]=='g': g=p[1]
    elif p[0]=='f': G.setdefault(g,[]).append([int(x.split('/')[0])-1 for x in p[1:]])
V=np.array(V)
def target(n):
    d=np.zeros_like(V)
    for l in open(T+n+'.target'):
        if l[0]=='#' or not l.strip(): continue
        i,x,y,z=l.split(); d[int(i)]=[float(x),float(y),float(z)]
    return d
body=sorted({i for f in G['body'] for i in f})
def macro(gender,muscle,weight,height=0,race=(1/3,1/3,1/3)):
    def tri(x,lo,hi): return {lo:max(0,-x),'average':1-abs(x),hi:max(0,x)}
    v=V.copy()
    for s,w in (('male',gender),('female',1-gender)):
        if not w: continue
        for r,c in zip(('caucasian','asian','african'),race): v+=w*c*target(f'macrodetails/{r}-{s}-young')
        for (m,a),(q,b) in itertools.product(tri(muscle,'min','max').items(),tri(weight,'min','max').items()):
            if a*b*w: v+=a*b*w*target(f'macrodetails/universal-{s}-young-{m}muscle-{q}weight')
            if a*b*w and height: v+=a*b*w*abs(height)*target(f'macrodetails/height/{s}-young-{m}muscle-{q}weight-'+('max' if height>0 else 'min')+'height')
    return v

ANGLE=24                                  # arms lowered from the model's pose, degrees
assert body[-1]==13379
# Eyes are separate parts: keep them, blank as on a statue.
eyes=sorted({i for g in ('helper-l-eye','helper-r-eye') for f in G[g] for i in f}); N0=13380
order=list(range(N0))+eyes
base=macro(1,.5,.5)
sk=json.load(open(R+'rigs/default.mhskel')); W=json.load(open(R+'rigs/default_weights.mhw'))['weights']
bones=sk['bones']
def desc(b):
    out={b}; ch=True
    while ch:
        n={k for k,v in bones.items() if v['parent'] in out}-out; ch=bool(n); out|=n
    return out
def weight(bs):
    w=np.zeros(len(V))
    for b in bs:
        for i,x in W.get(b,[]): w[i]+=x
    return w
armL,armR=weight(desc('upperarm01.L')),weight(desc('upperarm01.R'))
allw=weight(bones); allw[allw==0]=1; armL/=allw; armR/=allw
def joint(v,n): return v[sk['joints'][n]].mean(0)
def rot(a):
    c,s=np.cos(a),np.sin(a); return np.array([[c,-s,0],[s,c,0],[0,0,1]])
pl,pr=joint(base,'upperarm01.L____head'),joint(base,'upperarm01.R____head')
side=1 if pl[0]>0 else -1
RL,RR=rot(np.radians(-ANGLE*side)),rot(np.radians(ANGLE*side))
def pose(v): return v+armL[:,None]*((v-pl)@RL.T+pl-v)+armR[:,None]*((v-pr)@RR.T+pr-v)
def posed(d): return pose(base+d)-pose(base)
v=pose(base)
# neighbours for smoothing
nb=[set() for _ in range(N0)]
for f in G['body']:
    for a,b in zip(f,f[1:]+f[:1]): nb[a].add(b); nb[b].add(a)
def smooth(v,w,n):
    v=v.copy(); ids=np.flatnonzero(w[:N0]>0)
    for _ in range(n):
        m=np.array([v[list(nb[i])].mean(0) for i in ids]); v[ids]+=(m-v[ids])*w[ids,None]*.6
    return v
X,Y,Z=v.T
def ramp(a,lo,hi): return np.clip((a-lo)/(hi-lo),0,1)
# A mannequin's face: features smoothed away, head kept.
face=ramp(Y,7.35,7.7)*ramp(Z,.35,.7)*ramp(-np.abs(X),-.72,-.6)
v=smooth(v,face,2)
torso=(1-armL-armR).clip(0,1)
chest=ramp(Y,3.6,3.9)*ramp(-Y,-5.2,-4.8)*ramp(Z,.8,1.2)*torso
v=smooth(v,chest,6)
crotch=ramp(Y,-1.2,-.7)*ramp(-Y,-.9,-.4)*ramp(-np.abs(X),-.6,-.35)*ramp(Z,-.35,.1)   # the front only: behind, the two sides of the seat must keep their form
v=smooth(v,crotch,12)
K=178/np.ptp(v[body][:,1])/10*10          # to cm: dm*10*k
floor=v[body][:,1].min(); K=178/np.ptp(v[body][:,1])
def cm(a): return a*K
N=len(order)
P_all=cm(v-[0,floor,0]); P=P_all[order]
arms=armL+armR
ab_y=1.55; axis=np.array([0,0,.35])
fall=np.exp(-((Y-ab_y)/.62)**2)*torso
dab=np.zeros_like(v); dab[:,0]=v[:,0]*fall*.08; dab[:,2]=(v[:,2]-axis[2])*fall*np.where(v[:,2]>axis[2],.26,.05)
morph={}
def put(n,d,mask=None):
    d=(cm(d) if mask is None else cm(d)*mask[:,None])[order]
    morph[n]=d
L,Rr=ramp(X,-.05,.05),ramp(-X,-.05,.05)
for k in ('neck','bust','waist','hips'):
    for s,t in (('+','incr'),('-','decr')): put({'bust':'chest'}.get(k,k)+s,posed(target(f'measure/measure-{k}-circ-{t}')))
for k,n in (('upperarm','arm'),('calf','calf')):
    for s,t in (('+','incr'),('-','decr')):
        d=posed(target(f'measure/measure-{k}-circ-{t}'))
        put(n+'_left'+s,d,L); put(n+'_right'+s,d,Rr)
put('abdomen+',dab); put('abdomen-',-dab)
hh_y=1.12                                            # high hip: under the abdomen, over the buttocks
f_=np.exp(-((Y-hh_y)/.30)**2)*torso; dhh=np.zeros_like(v); dhh[:,0]=v[:,0]*f_*.1; dhh[:,2]=(v[:,2]-.25)*f_*.1
put('high_hip+',dhh); put('high_hip-',-dhh)
J=lambda n: joint(pose(base),n)
# Thighs grow around the bone, most from just under the hip to the middle, and
# fade out at the knee, so the widest part is where the tape goes.
def smoothstep(x): x=np.clip(x,0,1); return x*x*(3-2*x)
for s_,k,sign in (('left','L',1),('right','R',-1)):
    c,d=J(f'upperleg01.{k}____head'),J(f'lowerleg01.{k}____head')
    t=((v-c)@(d-c))/((d-c)@(d-c)); away=v-(c+t[:,None]*(d-c)); away[:,1]=0
    fade=smoothstep((t+.32)/.42)*(1-.72*smoothstep((t-.22)/.75))*(1-smoothstep((t-.95)/.4))*smoothstep(X*sign/.12)*torso
    for q,z,k in (('+',1,.65),('-',-1,.15)):             # less towards the other leg
        a=away.copy(); a[:,0]*=np.where(a[:,0]*sign<0,k,1); put(f'thigh_{s_}{q}',a*(fade*z*.12)[:,None])
for q,t in (('+','incr'),('-','decr')): put('shoulders'+q,posed(target(f'measure/measure-shoulder-dist-{t}')))
# Rings the tape follows: where a plane through c, square to n, cuts the skin.
def cut(c,n,mask):
    n=np.array(n,float); h=(v-np.array(c))@n; out={}
    for f in G['body']:
        for a,b in zip(f,f[1:]+f[:1]):
            a,b=min(a,b),max(a,b)
            if mask[a] and mask[b] and h[a]*h[b]<0: out[(a,b)]=h[a]/(h[a]-h[b])
    return [(a,b,t) for (a,b),t in out.items()]
trunk=arms<.4; up=[0,1,0]
rings={'neck':cut([0,6.71,.32],[0,1,.5],trunk),'chest':cut([0,4.3,0],up,trunk),'waist':cut([0,2.34,0],up,trunk),
       'abdomen':cut([0,ab_y,0],up,trunk),'high_hip':cut([0,hh_y,0],up,trunk),'hips':cut([0,.7,0],up,trunk),'shoulders':cut([0,5.4,0],up,arms<2)}
for s_,k,arm_,q in (('left','L',armL,X>0),('right','R',armR,X<0)):
    a,b,c,d=J(f'upperarm01.{k}____head'),J(f'lowerarm01.{k}____head'),J(f'upperleg01.{k}____head'),J(f'lowerleg01.{k}____head')
    e=J(f'foot.{k}____head')
    rings['arm_'+s_]=cut(a+(b-a)*.52,b-a,arm_>.5)
    rings['thigh_'+s_]=cut(c+(d-c)*.27,d-c,q&trunk)
    rings['calf_'+s_]=cut(d+(e-d)*.28,e-d,q&trunk)
# Fat and muscle at the same tape values. Two extreme bodies are made, one with
# much fat and one lean and muscular. Each is then scaled across, level by
# level, until every tape site is as long as on the starting body. What is left
# is only the form: soft and round, or flat with visible muscles. The change is
# cut into trunk, arms and legs, so that each caliper value moves its own part.
def build(m,w,extra):
    b=macro(1,m,w)
    for n,k in extra: b=b+k*target(n)
    b=pose(b); f=b[body][:,1].min(); return (b-[0,f,0])*178/np.ptp(b[body][:,1])
def limb(part,kind): return [(f'armslegs/{a}-{part}-{kind}',1.) for a in 'lr']
here=build(.5,.5,[])
soft=build(.0,1.,[('stomach/stomach-tone-decr',.8),('buttocks/buttocks-volume-incr',.4),('torso/torso-muscle-pectoral-decr',.6)]
           +limb('upperarm','fat-incr')+limb('upperarm','muscle-decr')+limb('upperleg','fat-incr')+limb('upperleg','muscle-decr')+limb('lowerarm','fat-incr')+limb('lowerleg','fat-incr'))
hard=build(1.,.35,[('stomach/stomach-tone-incr',.8),('torso/torso-muscle-pectoral-incr',.5),('torso/torso-muscle-dorsi-incr',.35)]
           +[(n,k*.5) for n,k in limb('upperarm','muscle-incr')+limb('upperarm-shoulder','muscle-incr')+limb('upperleg','muscle-incr')+limb('lowerarm','muscle-incr')+limb('lowerleg','muscle-incr')])
thin=build(.0,.0,[('stomach/stomach-tone-incr',.3)])
def around(q,ring):
    p=np.array([q[a]*(1-t)+q[b]*t for a,b,t in ring]); p=p[np.lexsort((p[:,2],p[:,0]))]
    def half(l):
        o=[]
        for c in l:
            while len(o)>1 and (o[-1][0]-o[-2][0])*(c[2]-o[-2][2])-(o[-1][2]-o[-2][2])*(c[0]-o[-2][0])<=0: o.pop()
            o.append(c)
        return o[:-1]
    h=np.array(half(p)+half(p[::-1])); return np.linalg.norm(h-np.roll(h,-1,0),axis=1).sum()
def middle(q,ring): return np.mean([q[a]*(1-t)+q[b]*t for a,b,t in ring],0)
SITES=['neck','chest','waist','abdomen','high_hip','hips']
def ease(x,xs,ys):                                  # smooth steps between the sites
    xs,ys=np.array(xs),np.array(ys); x=np.clip(x,xs[0],xs[-1]); i=np.clip(np.searchsorted(xs,x)-1,0,len(xs)-2)
    u=(x-xs[i])/(xs[i+1]-xs[i]); u=u*u*(3-2*u); return ys[i]*(1-u)+ys[i+1]*u
wide=cm(posed(target('measure/measure-shoulder-dist-incr'))); wide/=np.abs(wide).max()
def same_tape(q):
    q=q.copy()
    for _ in range(25):
        lev=sorted((middle(q,rings[n])[1],around(here,rings[n])/around(q,rings[n]),middle(q,rings[n])[2]) for n in SITES)
        ys=[a[0] for a in lev]; k=ease(q[:,1],ys,[a[1] for a in lev]); z=ease(q[:,1],ys,[a[2] for a in lev])
        w=(1-arms).clip(0,1)*np.clip((q[:,1]-ys[0]+14)/12,0,1)
        q[:,0]+=q[:,0]*(k-1)*w; q[:,2]+=(q[:,2]-z)*(k-1)*w
        for s_,arm_ in (('left',armL),('right',armR)):
            g=rings['arm_'+s_]; m=middle(q,g); k=around(here,g)/around(q,g); near=np.exp(-((q[:,1]-m[1])/16)**2)*np.clip(arm_*1.5-.25,0,1)
            q[:,0]+=(q[:,0]-m[0])*(k-1)*near; q[:,2]+=(q[:,2]-m[2])*(k-1)*near
            side_=(X>0) if s_=='left' else (X<0)
            t_,c_=rings['thigh_'+s_],rings['calf_'+s_]; mt,mc=middle(q,t_),middle(q,c_)
            kt,kc=around(here,t_)/around(q,t_),around(here,c_)/around(q,c_)
            u=np.clip((q[:,1]-mc[1])/(mt[1]-mc[1]),0,1); cx,cz=mc[0]+(mt[0]-mc[0])*u,mc[2]+(mt[2]-mc[2])*u
            legw=np.clip((mt[1]+7-q[:,1])/9,0,1)*np.clip((q[:,1]-10)/12,0,1)*side_*(1-arms).clip(0,1); k=kc+(kt-kc)*(u*u*(3-2*u))
            q[:,0]+=(q[:,0]-cx)*(k-1)*legw; q[:,2]+=(q[:,2]-cz)*(k-1)*legw
        q+=(around(here,rings['shoulders'])/around(q,rings['shoulders'])-1)*20*wide
    return q
keep=(1-ramp(Y,6.5,7.2))*(1-crotch)                  # the head stays the same person
hands=1-np.clip((np.abs(X)-3.4)/.5,0,1)*arms; feet=ramp(P_all[:,1],8,16)
legs=(1-smoothstep((P_all[:,1]-78)/16))*(1-arms).clip(0,1)
round_=build(.5,1.,[])-here; round_-=round_[(h_:=P_all[:,1])>176].mean(0); gaunt=build(.5,.0,[])-here; gaunt-=gaunt[h_>176].mean(0)
masks={'fat_belly':(1-legs)*(1-arms).clip(0,1),'fat_arm':arms*hands,'fat_thigh':legs*feet}
# Where fat may show. The upper back, the top of the shoulders and the knees hold little of it in men,
# and nothing measured holds them in place there, so the soft body changes them less.
h=P_all[:,1]; behind=ramp(-(Z-.1),0,.5)
knee=(J('lowerleg01.L____head')[1]-floor)*K
calm=(1-.75*np.exp(-((h-knee-4)/9)**2)*(1-arms).clip(0,1))*(1-.85*ramp(h,128,142))*(1-.7*behind*ramp(h,104,116))
# Even out a change over the skin, so that no crease or edge of a single shape target stays.
ea=np.array([(i,j) for i in range(N0) for j in nb[i]]); deg=np.bincount(ea[:,0],minlength=N0).clip(1)[:,None]
def even(d,n):
    d=d.copy()
    for _ in range(n):
        m=np.zeros((N0,3))
        for c in range(3): m[:,c]=np.bincount(ea[:,0],d[ea[:,1],c],minlength=N0)
        d[:N0]+=.5*(m/deg-d[:N0])
    return d
trunk_=(1-legs)*(1-arms).clip(0,1)
def store(name,d,opposite=None):
    morph[name+'+']=(d*keep[:,None])[order]
    morph[name+'-']=(-d*keep[:,None] if opposite is None else opposite*keep[:,None])[order]
def report(name,d): print(name,{n:round(float(around(here+d,rings[n])-around(here,rings[n])),1) for n in rings if n[-5:]!='right'})
for name,q,rounds in (('fat',soft,5),('muscle',hard,4),('thin',thin,4)):
    d=same_tape(q)-here
    if name=='fat': d*=calm[:,None]
    if name=='thin': d*=(1-.6*ramp(h,128,142))[:,None]
    if name=='muscle': d[:,0]*=np.where((d[:,0]*np.sign(here[:,0])<0)&(h<84),.35,1)   # less towards the other leg
    d=even(d,rounds); report(name,d)
    for n,w_ in masks.items(): morph[n.replace('fat',name)+'+']=(d*(w_*keep)[:,None])[order]
# Fat on the chest: the difference between two breast shapes of the MakeHuman assets, small and low on the
# front of the chest, made to fit the same tape as the rest.
def cup(k): return target(f'breast/female-young-averagemuscle-maxweight-{k}cup-minfirmness')
gland=cup('max')-cup('min')
bust=(same_tape((pose(base+gland*.42)-[0,floor,0])*K)-here)*(1-arms).clip(0,1)[:,None]
bust=even(bust,9)*1.15; morph['breast+']=(bust*keep[:,None])[order]
# Fat over the hips (love handles): out to the sides and a little to the back, just over the waistband, steep below.
cz=float(np.mean([middle(here,rings[n])[2] for n in ('abdomen','high_hip')])); px,pz=here[:,0],here[:,2]-cz
angle=np.degrees(np.arctan2(np.abs(px),pz)); out=np.stack([px,0*px,pz],1)/np.maximum(np.hypot(px,pz),1e-6)[:,None]
def bump(level,down,up,at,wide_): return np.exp(-((h-level)/np.where(h<level,down,up))**2)*np.exp(-((angle-at)/wide_)**2)*trunk_
flank=out*(bump(102.8,6.5,7,102,44)*4.0)[:,None]; flank[:,1]-=bump(101.5,5,7,102,42)*1.6
f_=even(same_tape(here+flank)-here,4)*trunk_[:,None]; report('flank',f_); morph['flank+']=(f_*keep[:,None])[order]
# Soft fat also folds and hangs: a lower roll over the waistband, a crease through the navel with a smaller roll over it, and the same at the sides.
def band(y,up,down,at,wide_): return np.exp(-((h-y)/np.where(h>y,up,down))**2-((angle-at)/wide_)**2)*trunk_
low=band(100.6,5,2.6,0,72); side_=band(102,5,4,118,38)
ax=np.abs(here[:,0])
roll=out*(3.6*band(101.5,5,3.4,0,70)-1.1*band(95.6,1.6,2.4,0,72)-1.1*band(107.4+.014*np.minimum(ax,16)**2,1.6,1.6,0,42)+1.*band(113.5,4,3.5,0,55)
          +2.4*side_-.2*band(96.2,2,2.5,118,38)-.9*band(109.6+.25*(here[:,2]+2).clip(-9,0),1.7,1.7,115,26)+.8*band(114.5,4,3.5,118,32))[:,None]
hang=band(101.5,5,3.9,0,60); roll[:,1]-=6.6*hang*(1-.22*band(99.2,1.8,1.8,0,34))+2.4*side_
roll=even(roll,2); report('roll',roll); morph['roll+']=(roll*keep[:,None])[order]
# Where a longer tape goes. A site has its plain change, and two others: as fat and as muscle.
def level(n): return middle(here,rings[n])[1]
def grow(n,up,down,parts,trunk_=trunk_): return out*(sum(k*np.exp(-((h-level(n)-dy)/np.where(h<level(n)+dy,down,up))**2)*np.exp(-((angle-at)/w)**2) for at,w,k,dy in parts)*trunk_)[:,None]
# Fat grows as a layer: outward along the skin, thickest where men store it. Two fields, belly with flanks, and seat with hips.
Q=np.array([f if len(f)==4 else f+[f[0]] for f in G['body']])
skin_=np.zeros((N0,3)); cr=np.cross(here[Q[:,2]]-here[Q[:,0]],here[Q[:,3]]-here[Q[:,1]])
for c in range(4): np.add.at(skin_,Q[:,c],cr)
if (skin_*out[:N0]).sum()<0: skin_=-skin_
skin_/=np.maximum(np.linalg.norm(skin_,axis=1,keepdims=True),1e-9)
skin_=even(np.concatenate([skin_,np.zeros((len(here)-N0,3))]),10); skin_/=np.maximum(np.linalg.norm(skin_,axis=1,keepdims=True),1e-9)
ax,az=np.abs(here[:,0]),here[:,2]
def spot_(x,y,z,sx,up,down,sz): return np.exp(-((ax-x)/sx)**2-((h-y)/np.where(h>y,up,down))**2-((az-z)/sz)**2)
def zone(y,up,down,at,wide_): return np.exp(-((h-y)/np.where(h>y,up,down))**2-((angle-at)/wide_)**2)
trunkarm=(1-arms).clip(0,1)[:,None]
inner=1-(1-smoothstep((ax-4)/7))*(1-smoothstep((h-84)/8))          # not between the legs
def layer(t,n=5): return even(skin_*(t*inner)[:,None]*trunkarm,n)
paunch=cm(posed(target('stomach/stomach-pregnant-incr')))
belly_=.105*even(paunch,6)*trunkarm+layer(1.5*zone(107,17,15,0,62)+.55*zone(115,6.5,9,0,48)+2.0*zone(104.5,14,9,106,46)+.55*zone(118,8,7,98,46)+.75*zone(107,18,9,180,42),5)
belly_[:,1]-=.12*zone(103,9,8,0,60)*trunkarm[:,0]
store('gain_belly',belly_)
cleft=1-.8*np.exp(-(here[:,0]/2.4)**2)*(here[:,2]<0)
# The seat: on each side a dome with a clear lower edge (the fold over the thigh), widest at the level of the hip tape.
def dome(x,y,left,right,up,down,p): r=np.hypot((ax-x)/np.where(ax<x,left,right),(h-y)/np.where(h>y,up,down)); return (1-r**2).clip(0,1)**p*(here[:,2]<0)
seat_=np.zeros_like(here); cheek=dome(6.4,90.3,6.4,10.6,13,8.2,.65)
seat_[:,2]=-2.15*cheek; seat_[:,0]=np.sign(here[:,0])*.35*cheek*(ax-6)/4
close_=np.zeros_like(here); close_[:N0,0]=(-here[:,0]*.16*np.exp(-(ax/7)**2-((h-82)/np.where(h>82,3,5))**2)*trunkarm[:,0])[:N0]
seat_=even(seat_*trunkarm,2)+even(skin_*(.8*spot_(7.5,80,-8,6,4,6,8)*trunkarm[:,0])[:,None],3)+.3*even(cm(posed(target('buttocks/buttocks-volume-incr'))),1)*trunkarm*(here[:,2]<0)[:,None]+even(close_,2)+layer(2.3*zone(90,13,15,95,48)+.5*zone(95,6,7,0,55)+.7*zone(97,10,9,135,45)*cleft,4)
store('gain_seat',seat_,-even(seat_,14))     # less of it leaves no step on the thigh
# Fat also fills the grooves of a lean body: the middle line under the navel, the small of the back, the top of the cleft.
flat=np.concatenate([here[:N0],here[N0:]]); flat=even(flat,40)-here
fill=np.exp(-((h-98)/np.where(h>98,6.5,5.5))**2-(here[:,0]/5.5)**2)*(here[:,2]>0)+np.clip(np.exp(-((h-107)/6)**2-(here[:,0]/14)**2)+np.exp(-((h-99)/5)**2-(here[:,0]/4)**2),0,1)*(here[:,2]<0)
store('fill',even(flat*(fill*trunkarm[:,0])[:,None],2))
print('gain peaks',np.linalg.norm(belly_,axis=1).max(),np.linalg.norm(seat_,axis=1).max())
trunkarm=(1-arms).clip(0,1)[:,None]
# Muscle grows as between the average and the muscular MakeHuman body, over the whole region and not in one bulge.
power=(build(1.,.5,[])-here); power[:,1]*=.3; power[:,2]*=np.where((power[:,2]<0)&(h>105),.5,1)
store('chest_muscle',.45*even(power,10)*trunkarm*np.exp(-((h-level('chest')-2)/20)**2)[:,None]+even(grow('chest',16,14,[(35,40,.8,3),(110,45,1.7,3),(165,40,.9,6)]),6)*trunkarm)
store('chest_fat',.2*even((pose(base+gland*.42)-pose(base))*K,5)*trunkarm+layer(1.1*zone(125,13,20,40,45)+1.2*zone(122,14,18,110,45)+.6*zone(124,15,20,180,45),6))
store('shoulders_muscle',even(power,8)*(np.exp(-((h-level('shoulders'))/13)**2)*(1-ramp(np.abs(here[:,0]),32,40)))[:,None]+.6*even(wide,30))
biceps=build(.5,.5,limb('upperarm','muscle-incr')+[(a,.6*b) for a,b in limb('upperarm-shoulder','muscle-incr')]+limb('lowerarm','muscle-incr'))-here
for n,w_ in (('arm',arms*hands),('thigh',legs*ramp(h,knee-14,knee+4)),('calf',legs*feet*(1-ramp(h,knee-6,knee+8)))):
    d=(even(power,10) if n!='arm' else .5*even(power,5)+even(biceps,3))*w_[:,None]
    if n=='thigh':                                   # front and back of the thigh, long towards the knee
        full=np.zeros_like(here)
        for s_ in ('left','right'):
            t_=np.zeros_like(here); t_[order]=morph[f'thigh_{s_}+']; full+=t_
        d=.35*d+even(full*[.8,1,1.25],6)
    for s_,m_ in (('left',L),('right',Rr)): store(f'{n}_{s_}_muscle',d*m_[:,None])
# Wider shoulders take the sides of the chest with them, so that no gap opens under the arms.
for q in '+-':
    full=np.zeros_like(here); full[order]=morph['shoulders'+q]; morph['shoulders'+q]=even(full,30)[order]
    full=np.zeros_like(here); full[order]=morph['chest'+q]; morph['chest'+q]=even(full,15)[order]
for q,d in (('fat',round_),('thin',gaunt)): morph[q+'_face+']=(even(d,2)*(ramp(h,150,157)*(1-ramp(h,170,176)))[:,None])[order]
tri=[]
new={v:i for i,v in enumerate(order)}
faces=[]
for f in G['body']+G['helper-l-eye']+G['helper-r-eye']:
    f=[new[i] for i in f]; faces+=f if len(f)==4 else f+[f[0]]
    tri+=[f[0],f[1],f[2]]+([f[0],f[2],f[3]] if len(f)==4 else [])
# File: JSON header, then the arrays. Positions are in 1/100 cm.
blob=b''; head={'vertices':N,'unit':.01}
def add(a):
    global blob
    blob+=b'\0'*(-len(blob)%4); o=len(blob); blob+=a.tobytes(); return [o,a.size]
head['position']=add(np.round(P*100).astype('<i2')); head['faces']=add(np.array(faces,dtype='<u2'))
head['arm']=add(np.round(arms[order]*255).astype('u1'))
# How open each point is to light from around: points hidden from many sides are darker.
rng=np.random.default_rng(1); T3=np.array(tri).reshape(-1,3); area=np.linalg.norm(np.cross(P[T3[:,1]]-P[T3[:,0]],P[T3[:,2]]-P[T3[:,0]]),axis=1)
f=rng.choice(len(T3),600000,p=area/area.sum()); u=rng.random((600000,2)); u=np.where(u.sum(1,keepdims=True)>1,1-u,u)
S=P[T3[f,0]]+u[:,:1]*(P[T3[f,1]]-P[T3[f,0]])+u[:,1:]*(P[T3[f,2]]-P[T3[f,0]])
nrm=np.zeros_like(P)
for c in range(3): np.add.at(nrm,T3[:,c],np.cross(P[T3[:,1]]-P[T3[:,0]],P[T3[:,2]]-P[T3[:,0]]))
nrm/=np.maximum(np.linalg.norm(nrm,axis=1,keepdims=True),1e-9)
seen=np.zeros(N); total=np.zeros(N)
for g_ in range(160):
    z=1-2*(g_+.5)/160; a=g_*2.39996; w=np.array([np.sqrt(1-z*z)*np.cos(a),z,np.sqrt(1-z*z)*np.sin(a)])
    e1=np.cross(w,[0,0,1] if abs(w[2])<.9 else [1,0,0]); e1/=np.linalg.norm(e1); e2=np.cross(w,e1)
    grid=np.full((220,220),-1e9); at=lambda p:(((p@e1)/1.1+110).astype(int)%220,((p@e2+(-(e2[1])*89))/1.1+110).astype(int)%220)
    np.maximum.at(grid,at(S),S@w); q=P+nrm*1.; cosine=np.maximum(nrm@w,0)
    seen+=cosine*(q@w>grid[at(q)]-1.2); total+=cosine
ao=seen/np.maximum(total,1e-9)
for _ in range(2):                                  # even out the noise
    m=np.zeros(N); c_=np.zeros(N)
    for a_ in range(3):
        for b_ in range(3): np.add.at(m,T3[:,a_],ao[T3[:,b_]]); np.add.at(c_,T3[:,a_],1)
    ao=m/np.maximum(c_,1)
head['open']=add(np.round(ao*255).astype('u1'))
nip=int(np.argmax(np.where((X>0)&(Y>3.5)&(Y<5),gland[:,2],-9)))
head['nipple']=[round(float(x),2) for x in P_all[nip]]; print('nipple',head['nipple'])
head['eyes']=N-len(eyes)
head['morphs']={}
for k,d in morph.items():
    i=np.flatnonzero(np.abs(d).max(1)>=.02); head['morphs'][k]={'at':add(i.astype('<u2')),'by':add(np.round(d[i]*100).astype('<i2'))}
head['rings']={k:[[int(a),int(b),round(float(t),3)] for a,b,t in r] for k,r in rings.items()}
j=json.dumps(head,separators=(',',':')).encode(); j+=b' '*(-(len(j)+4)%4)
out=Path(__file__).parent.parent/'site'/'body.bin'
open(out,'wb').write(struct.pack('<I',len(j))+j+blob)
