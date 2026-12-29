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
crotch=ramp(Y,-1.2,-.7)*ramp(-Y,-.9,-.4)*ramp(-np.abs(X),-.6,-.35)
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
    away[:,0]*=np.where(away[:,0]*sign<0,.65,1)          # less towards the other leg
    fade=smoothstep((t+.32)/.42)*(1-smoothstep((t-.22)/.66))*smoothstep(X*sign/.12)*torso
    for q,z in (('+',1),('-',-1)): put(f'thigh_{s_}{q}',away*(fade*z*.12)[:,None])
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
soft=build(.0,1.,[('stomach/stomach-tone-decr',1.),('buttocks/buttocks-volume-incr',.4),('torso/torso-muscle-pectoral-decr',.6)]
           +limb('upperarm','fat-incr')+limb('upperarm','muscle-decr')+limb('upperleg','fat-incr')+limb('upperleg','muscle-decr')+limb('lowerarm','fat-incr')+limb('lowerleg','fat-incr'))
hard=build(1.,.25,[('stomach/stomach-tone-incr',1.),('torso/torso-muscle-pectoral-incr',.7),('torso/torso-muscle-dorsi-incr',.6)]
           +limb('upperarm','muscle-incr')+limb('upperarm-shoulder','muscle-incr')+limb('upperleg','muscle-incr')+limb('lowerarm','muscle-incr')+limb('lowerleg','muscle-incr'))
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
masks={'fat_belly':(1-legs)*(1-arms).clip(0,1),'fat_arm':arms*hands,'fat_thigh':legs*feet}
# Where fat may show. The upper back, the top of the shoulders and the knees hold little of it in men,
# and nothing measured holds them in place there, so the soft body changes them less.
h=P_all[:,1]; behind=ramp(-(Z-.1),0,.5)
knee=(J('lowerleg01.L____head')[1]-floor)*K
calm=(1-.75*np.exp(-((h-knee-4)/9)**2)*(1-arms).clip(0,1))*(1-.85*ramp(h,128,142))*(1-.7*behind*ramp(h,104,116))
# Fat on the chest: the difference between two breast shapes of the MakeHuman assets, small and low on the
# front of the chest, made to fit the same tape as the rest.
def cup(k): return target(f'breast/female-young-averagemuscle-maxweight-{k}cup-minfirmness')
gland=cup('max')-cup('min')
q=pose(base+gland*.42); q=(q-[0,floor,0])*K
bust=(same_tape(q)-here)*(1-arms).clip(0,1)[:,None]
morph['breast+']=(bust*keep[:,None])[order]; morph['breast-']=morph['breast+']*0
print('breast',{n:round(float(around(here+bust,rings[n])-around(here,rings[n])),1) for n in rings},'forward cm',round(float((cm(gland*.42)[:,2]).max()),1),'at',h[np.argmax(gland[:,2])].round())
for sign_,q in (('+',soft),('-',hard)):
    d=same_tape(q)-here
    if sign_=='+': d*=calm[:,None]
    for n,w_ in masks.items(): morph[n+sign_]=(d*(w_*keep)[:,None])[order]
    print(sign_,{n:round(float(around(here+d,rings[n])-around(here,rings[n])),1) for n in rings})
tri=[]
new={v:i for i,v in enumerate(order)}
for f in G['body']+G['helper-l-eye']+G['helper-r-eye']:
    f=[new[i] for i in f]
    tri+=[f[0],f[1],f[2]]+([f[0],f[2],f[3]] if len(f)==4 else [])
# File: JSON header, then the arrays. Positions are in 1/100 cm.
blob=b''; head={'vertices':N,'unit':.01}
def add(a):
    global blob
    blob+=b'\0'*(-len(blob)%4); o=len(blob); blob+=a.tobytes(); return [o,a.size]
head['position']=add(np.round(P*100).astype('<i2')); head['index']=add(np.array(tri,dtype='<u2'))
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
head['eyes']=N-len(eyes)
head['morphs']={}
for k,d in morph.items():
    i=np.flatnonzero(np.abs(d).max(1)>=.02); head['morphs'][k]={'at':add(i.astype('<u2')),'by':add(np.round(d[i]*100).astype('<i2'))}
head['rings']={k:[[int(a),int(b),round(float(t),3)] for a,b,t in r] for k,r in rings.items()}
j=json.dumps(head,separators=(',',':')).encode(); j+=b' '*(-(len(j)+4)%4)
out=Path(__file__).parent.parent/'site'/'body.bin'
open(out,'wb').write(struct.pack('<I',len(j))+j+blob)
