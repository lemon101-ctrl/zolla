"""PvP policy learned from scratch: PPO self-play in a vectorised simulation of Minecraft melee/bow combat (20 tps).
Randomised rules (1.8 / 1.9+), weapons, armour, shields, healing, latency and arena size."""
import torch,torch.nn as nn,torch.nn.functional as F,time,sys,json,struct,pathlib,math,copy,random
import numpy as np
H=pathlib.Path(__file__).parent; OUT=H.parent/'model'; dev='cuda'
OBS=38; HEADS=[3,3,2,2,2,4]  # forward(back,none,fwd) strafe(l,none,r) jump sprint attack use(none,shield,bow,eat)
class Env:
    def __init__(s,n):
        s.n=n; z=lambda *a:torch.zeros(n,2,*a,device=dev)
        s.p=z(3); s.v=z(3); s.gr=z(); s.hp=z(); s.cd=z(); s.inv=z(); s.use=z().long(); s.ut=z(); s.shd=z(); s.eat=z(); s.arr=z(); s.spr=z(); s.fall=z()
        s.dmg=z(); s.spd=z(); s.armor=z(); s.axe=z(); s.shield=z(); s.hasbow=z(); s.lag=z().long(); s.maskhp=z()
        s.old=torch.zeros(n,device=dev); s.size=torch.zeros(n,device=dev); s.t=torch.zeros(n,device=dev)
        s.buf=torch.zeros(8,n,2,10,device=dev); s.bi=0; s.reset(torch.ones(n,dtype=torch.bool,device=dev))
    def reset(s,m):
        k=int(m.sum()); 
        if not k: return
        R=lambda *a:torch.rand(k,*a,device=dev)
        old=(R()<.4).float(); s.old[m]=old; s.size[m]=torch.where(R()<.35,3+R()*5,12+R()*20)
        an=R()*6.283; d=(2+R()*8).minimum(s.size[m]*.8); p=torch.zeros(k,2,3,device=dev)
        p[:,0,0]=an.cos()*d/2; p[:,0,2]=an.sin()*d/2; p[:,1]=-p[:,0]; s.p[m]=p; s.v[m]=0; s.gr[m]=1
        s.hp[m]=torch.where(R(2)<.75,torch.full((k,2),20.,device=dev),6+R(2)*14)
        for a in(s.cd,s.inv,s.ut,s.shd,s.spr,s.fall): a[m]=0
        s.use[m]=0; s.eat[m]=torch.where(R(2)<.5,torch.zeros(k,2,device=dev),(R(2)*5).floor()); s.arr[m]=torch.where(R(2)<.6,torch.zeros(k,2,device=dev),(R(2)*16).floor())
        o=old[:,None]; ax=(R(2)<.3).float()*(1-o); s.axe[m]=ax
        tier=(R(2)*4).floor(); s.dmg[m]=torch.where(ax>0,9.+tier*.25,4+tier)+o*0; s.spd[m]=torch.where(ax>0,20.,12.5*torch.ones_like(ax)); 
        sim=R()<.6; ar=.2+R(2)*.8; ar[sim,1]=ar[sim,0]; s.armor[m]=ar
        s.shield[m]=(R(2)<.45).float()*(1-o); s.hasbow[m]=(s.arr[m]>0).float(); s.lag[m]=(R(2)*5).long(); s.maskhp[m]=(R(2)<.3).float(); s.t[m]=0
        s.buf[:,m]=s.state()[m]
    def state(s):
        return torch.cat([s.p,s.v,s.gr[...,None],s.hp[...,None],((s.use==1)&(s.ut>=5)).float()[...,None],(s.use>1).float()[...,None]],-1)
    def obs(s):
        idx=torch.arange(s.n,device=dev); o=[]
        for i in(0,1):
            j=1-i; e=s.buf[(s.bi-s.lag[:,i])%8,idx,j]; d=e[:,:3]-s.p[:,i]; h=d[:,[0,2]].norm(dim=1).clamp(min=1e-3); f=d[:,[0,2]]/h[:,None]; r=torch.stack([-f[:,1],f[:,0]],1)
            v=s.v[:,i][:,[0,2]]; ev=e[:,[3,5]]; pos=s.p[:,i][:,[0,2]]
            def edge(q):  # distance to arena border along q
                t=torch.where(q.abs()<1e-4,torch.full_like(q,99.),(q.sign()*s.size[:,None]-pos)/torch.where(q.abs()<1e-4,torch.ones_like(q),q)); return t.min(1).values.clamp(0,8)/8
            u=F.one_hot(s.use[:,i],4).float(); ehp=torch.where(s.maskhp[:,i]>0,torch.full_like(h,-1.),e[:,7]/20)
            o.append(torch.stack([(h/8).clamp(max=3),((h-3)).clamp(-1,1),d[:,1]/3,(v*f).sum(1)*4,(v*r).sum(1)*4,s.v[:,i,1]*2,(ev*f).sum(1)*4,(ev*r).sum(1)*4,e[:,4]*2,s.gr[:,i],e[:,6],s.hp[:,i]/20,ehp,
              (s.cd[:,i]/s.spd[:,i]).clamp(max=1),s.inv[:,i]/10,s.inv[:,j]/10,s.old,s.axe[:,i],s.axe[:,j],s.shield[:,i],s.shield[:,j],e[:,8],e[:,9],s.shd[:,i]/100,s.eat[:,i].clamp(max=4)/4,(s.arr[:,i]/8).clamp(max=1),s.ut[:,i]/32,
              s.dmg[:,i]*s.armor[:,j]/10,s.dmg[:,j]*s.armor[:,i]/10,s.spr[:,i],edge(f),edge(-f),edge(r),edge(-r)],1))
            o[-1]=torch.cat([o[-1],u],1)
        return torch.stack(o,1)
    def step(s,a):
        n=s.n; s.t+=1; idx=torch.arange(n,device=dev); d=s.p.flip(1)-s.p; h=d[...,[0,2]].norm(dim=-1).clamp(min=1e-3); f=d[...,[0,2]]/h[...,None]; r=torch.stack([-f[...,1],f[...,0]],-1)
        fw=a[...,0].float()-1; st=a[...,1].float()-1; use=a[...,5].clone()
        use=torch.where((use==1)&((s.shield==0)|(s.shd>0)),0,use); use=torch.where((use==2)&(s.arr<=0),0,use); use=torch.where((use==3)&(s.eat<=0),0,use)
        rel=(s.use==2)&(use!=2)&(s.ut>=8); chg=((s.ut/20)**2+s.ut/10).div(3).clamp(max=1)
        s.ut=torch.where(use==s.use,s.ut+1,torch.zeros_like(s.ut))*(use>0); s.use=use; slow=torch.where(use>0,.2,1.)
        eaten=(use==3)&(s.ut>=32); s.hp=torch.where(eaten,(s.hp+8).clamp(max=24),s.hp); s.eat-=eaten.float(); s.ut=torch.where(eaten,0.,s.ut)
        s.spr=((a[...,3]==1)&(fw>0)&(use==0)).float()*1.
        # movement
        L=(fw**2+st**2).sqrt().clamp(min=1); w=(f*fw[...,None]+r*st[...,None])/L[...,None]*slow[...,None]*.98
        jump=(a[...,2]==1)&(s.gr>0); acc=torch.where(s.gr>0,.1*(1+.3*s.spr),.02*(1+.3*s.spr)); s.v[...,1]=torch.where(jump,.42,s.v[...,1])
        s.v[...,[0,2]]+=w*acc[...,None]+f*(.2*(jump&(s.spr>0)).float())[...,None]
        s.p+=s.v; s.fall=torch.where((s.gr==0)&(s.v[...,1]<0),1.,0.)
        fr=torch.where((s.gr>0)&~jump,.546,.91); s.v[...,[0,2]]*=fr[...,None]; s.v[...,1]=(s.v[...,1]-.08)*.98
        out=(s.p[...,[0,2]].abs().max(-1).values>s.size[:,None]); land=(s.p[...,1]<=0)&~out&(s.p[...,1]>-1.); s.p[...,1]=torch.where(land,0.,s.p[...,1]); s.v[...,1]=torch.where(land,-.0784,s.v[...,1]); s.gr=land.float()
        # attacks
        d=s.p.flip(1)-s.p; h2=d[...,[0,2]].norm(dim=-1); reach=((h2-.3).clamp(min=0)**2+d[...,1].abs().sub(1.).clamp(min=0)**2).sqrt()
        sw=(a[...,4]==1)&(use==0); ch=torch.where(s.old[:,None]>0,1.,((s.cd+.5)/s.spd).clamp(max=1)); hit=sw&(reach<=3)&(torch.rand_like(h2)<.93)
        crit=(s.fall>0)&(ch>.9)&((s.spr==0)|(s.old[:,None]>0)); dm=s.dmg*(.2+.8*ch**2)*torch.where(crit,1.5,1.)
        bl=((s.use==1)&(s.ut>=5)).flip(1); invt=s.inv.flip(1)>0; ok=hit&~invt; blocked=ok&bl; land_=ok&~bl
        arrow=rel&(torch.rand_like(h2)<torch.exp(-(h2/45)-(s.v.flip(1)[...,[0,2]].norm(dim=-1)*h2/14))); s.arr-=rel.float(); ab=arrow&~bl&~invt
        real=torch.where(land_,dm,0.)*s.armor.flip(1)+torch.where(ab&~land_,chg*9,0.)*s.armor.flip(1)
        took=real.flip(1); s.hp-=took; s.shd=torch.where((blocked&(s.axe>0)).flip(1),100.,(s.shd-1).clamp(min=0)); 
        kb=(land_|ab); spk=(kb&land_&(s.spr>0)&(ch>.9)).float(); f=d[...,[0,2]]/h2.clamp(min=1e-3)[...,None]
        kr=kb.flip(1); dirr=f.flip(1); sp=spk.flip(1)
        s.v[...,[0,2]]=torch.where(kr[...,None],s.v[...,[0,2]]/2+dirr*(.4+.5*sp)[...,None],s.v[...,[0,2]])
        up=(s.gr>0)|(s.old[:,None]>0); s.v[...,1]=torch.where(kr&up,(s.v[...,1]/2+.4).clamp(max=.4)+.1*sp,s.v[...,1]); s.gr=torch.where(kr&up,0.,s.gr)
        s.v[...,[0,2]]*=torch.where(spk>0,.6,1.)[...,None]
        s.inv=torch.where(kr,10.,(s.inv-1).clamp(min=0)); s.cd=torch.where(sw,0.,s.cd+1)
        fell=s.p[...,1]<-3; dead=(s.hp<=0)|fell; lost=dead.float(); win=lost.flip(1)
        waste=(sw&~hit).float()*.002
        rew=(real-took)/20+ (win-lost) -waste - .0005 + eaten.float()*.05*(s.hp<=20).float()
        done=dead.any(1)|(s.t>=1200); s.bi=(s.bi+1)%8; s.buf[s.bi]=s.state(); res=(win-lost)*done[:,None]; s.reset(done); return rew,done,res
class Pi(nn.Module):
    def __init__(s,h=192):
        super().__init__(); s.a=nn.Linear(OBS,h); s.b=nn.Linear(h,h); s.o=nn.Linear(h,sum(HEADS)); s.va=nn.Linear(OBS,256); s.vb=nn.Linear(256,256); s.vo=nn.Linear(256,1); nn.init.orthogonal_(s.o.weight,.01); nn.init.zeros_(s.o.bias)
    def logits(s,x): return s.o(torch.tanh(s.b(torch.tanh(s.a(x)))))
    def value(s,x): return s.vo(torch.tanh(s.vb(torch.tanh(s.va(x))))).squeeze(-1)
def sample(lg,a=None):
    lp=0;ent=0;out=[]
    for i,l in enumerate(lg.split(HEADS,-1)):
        l=F.log_softmax(l,-1); x=a[...,i] if a is not None else (l-torch.log(-torch.log(torch.rand_like(l).clamp(1e-9,1-1e-7)))).argmax(-1)
        out.append(x); lp=lp+l.gather(-1,x[...,None]).squeeze(-1); ent=ent-(l.exp()*l).sum(-1)
    return torch.stack(out,-1),lp,ent
def script(o):
    """Baseline: a competent human-style script. Chase, strafe, sprint, hit on full charge, block, heal when safe."""
    n=o.shape[0]; dist=o[:,0]*8; a=torch.ones(n,6,dtype=torch.long,device=dev); a[:,0]=torch.where(dist>2.2,2,1); a[:,1]=torch.where(torch.rand(n,device=dev)<.5,0,2)
    old=o[:,16]>0; a[:,2]=((dist<4)&(torch.rand(n,device=dev)<.15)&~old).long(); a[:,3]=1; a[:,4]=((dist<3.2)&((o[:,13]>=.95)|old)).long()
    heal=(o[:,11]<.4)&(o[:,24]>0); a[:,5]=torch.where(heal,3,torch.where((dist>9)&(o[:,25]>0)&(o[:,26]*32<20),2,torch.where((o[:,19]>0)&(o[:,13]<.6)&(dist<4),1,0))); a[:,0]=torch.where(heal,0,a[:,0]); return a
@torch.no_grad()
def match(pi,opp,n=3000,steps=1200):
    e=Env(n); w=torch.zeros(n,device=dev); fin=torch.zeros(n,dtype=torch.bool,device=dev); old=e.old.clone(); small=e.size<9
    for _ in range(steps+1):
        o=e.obs(); a0=sample(pi.logits(o[:,0]))[0]; a1=script(o[:,1]) if opp is None else sample(opp.logits(o[:,1]))[0]
        _,d,r=e.step(torch.stack([a0,a1],1)); w=torch.where(d&~fin,r[:,0],w); fin|=d
    W=lambda m:round(float(((w[m]>0).float()).mean()),3); al=torch.ones_like(small)
    return {'win':W(al),'loss':round(float((w<0).float().mean()),3),'win_1.8':W(old>0),'win_1.9+':W(old==0),'win_small_arena':W(small)}
def export(pi):
    t=[]; 
    hdr={'obs':OBS,'heads':HEADS,'tensors':[]}; off=0
    for k in('a','b','o'):
        for q in('weight','bias'):
            a=getattr(getattr(pi,k),q).detach().cpu().numpy().astype(np.float32); hdr['tensors'].append([k+'.'+q,list(a.shape),off]); t.append(a.tobytes()); off+=a.nbytes
    j=json.dumps(hdr).encode(); j+=b' '*((-len(j)-4)%4); (OUT/'pvp.bin').write_bytes(struct.pack('<I',len(j))+j+b''.join(t))
    x=torch.randn(4,OBS,device=dev); json.dump({'x':x.tolist(),'y':pi.logits(x).tolist()},open(OUT/'pvp_parity.json','w'))
if __name__=='__main__':
    U=int(sys.argv[1]); N=16384; T=32; torch.manual_seed(0); pi=Pi().to(dev); (H/'pvp.pt').exists() and pi.load_state_dict(torch.load(H/'pvp.pt')); opt=torch.optim.Adam(pi.parameters(),3e-4,eps=1e-5); env=Env(N); league=[]; t0=time.time(); g,lam=.995,.95
    print('random policy vs script',match(pi,None),flush=True)
    for u in range(1,U+1):
        for q in opt.param_groups: q['lr']=4e-4*(1-u/U)+2e-5
        # 60% mirror self-play, 25% past selves, 15% script. Only learner-controlled seats are trained on.
        ns=int(N*.60); nl=int(N*.25) if league else 0; opp=copy.deepcopy(random.choice(league)) if league else None; mask=torch.ones(N,2,device=dev); mask[ns:,1]=0
        B=[[] for _ in range(6)]
        with torch.no_grad():
            for _ in range(T):
                o=env.obs(); a,lp,_=sample(pi.logits(o)); v=pi.value(o)
                if opp is not None: a[ns:ns+nl,1]=sample(opp.logits(o[ns:ns+nl,1]))[0]
                a[ns+nl:,1]=script(o[ns+nl:,1]); r,d,_=env.step(a)
                for b,x in zip(B,(o,a,lp,v,r,d.float()[:,None].expand(-1,2))): b.append(x)
            O,A,LP,V,Rw,Dn=[torch.stack(b) for b in B]; nv=pi.value(env.obs()); adv=torch.zeros_like(V); la=0
            for t in range(T-1,-1,-1):
                nx=nv if t==T-1 else V[t+1]; la=Rw[t]+g*nx*(1-Dn[t])-V[t]+g*lam*(1-Dn[t])*la; adv[t]=la
            ret=adv+V; k=mask.bool()[None].expand(T,-1,-1); O,A,LP,adv,ret=O[k],A[k],LP[k],adv[k],ret[k]
        for _ in range(3):
            for ix in torch.randperm(len(O),device=dev).split(32768):
                _,lp,en=sample(pi.logits(O[ix]),A[ix]); ad=adv[ix]; ad=(ad-ad.mean())/(ad.std()+1e-8); ra=(lp-LP[ix]).exp()
                loss=-torch.min(ra*ad,ra.clamp(.8,1.2)*ad).mean()+.5*F.mse_loss(pi.value(O[ix]),ret[ix])-.006*en.mean()
                opt.zero_grad(); loss.backward(); nn.utils.clip_grad_norm_(pi.parameters(),.5); opt.step()
        if u%25==0: league.append(copy.deepcopy(pi)); league=league[-12:]
        if u%50==0 or u==U: print(u,int(time.time()-t0),'s ent',round(en.mean().item(),2),'vs script',match(pi,None),'vs oldest',match(pi,league[0])['win'],flush=True); export(pi); torch.save(pi.state_dict(),H/'pvp.pt')
