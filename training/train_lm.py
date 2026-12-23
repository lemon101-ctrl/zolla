"""Character-level causal transformer trained from random init. No pretrained weights."""
import json,random,math,time,sys,struct,pathlib,multiprocessing as mp
import numpy as np, torch, torch.nn as nn, torch.nn.functional as F
import gen
H=pathlib.Path(__file__).parent; OUT=H.parent/'model'
D,L,NH,MAX=256,6,8,384
CHARS='\0\2\3\4\5'+''.join(chr(c) for c in range(32,127))+'àèéìíòóùúáñüöäßâêîôûçœëïÀÈÉÌÒÙÁÍÓÚÑÜÖÄÇÊ¿¡’…'
ID={c:i for i,c in enumerate(CHARS)}
enc=lambda s:[ID.get(c,ID['?']) for c in s]
def chunk(a):
    seed,n=a; gen.set_extra(json.load(open(H/'extra_names.json',encoding='utf8'))); r=random.Random(seed); o=[]
    for _ in range(n):
        l,u,act,rep=gen.sample(r); p=enc('\2'+u+'\3'); t=enc(act+'\4'+rep+'\5')
        if len(p)+len(t)<=MAX: o.append((np.array(p+t,np.uint8),len(p)))
    return o
class Block(nn.Module):
    def __init__(s):
        super().__init__(); s.n1=nn.RMSNorm(D,eps=1e-5); s.n2=nn.RMSNorm(D,eps=1e-5)
        s.qkv=nn.Linear(D,3*D,bias=False); s.o=nn.Linear(D,D,bias=False); s.a=nn.Linear(D,4*D,bias=False); s.b=nn.Linear(4*D,D,bias=False)
    def forward(s,x,cs):
        B,T,_=x.shape; q,k,v=[z.view(B,T,NH,D//NH).transpose(1,2) for z in s.qkv(s.n1(x)).chunk(3,-1)]
        c,si=cs
        def rot(z): a,b=z.chunk(2,-1); return torch.cat([a*c-b*si,a*si+b*c],-1)
        y=F.scaled_dot_product_attention(rot(q),rot(k),v,is_causal=True).transpose(1,2).reshape(B,T,D)
        x=x+s.o(y); return x+s.b(F.relu(s.a(s.n2(x))))
class LM(nn.Module):
    def __init__(s):
        super().__init__(); s.e=nn.Embedding(len(CHARS),D); s.bl=nn.ModuleList(Block() for _ in range(L)); s.n=nn.RMSNorm(D,eps=1e-5)
        for p in s.parameters():
            if p.dim()>1: nn.init.normal_(p,std=.02)
        h=D//NH//2; f=10000**(-torch.arange(h)/h); t=torch.arange(MAX)[:,None]*f; s.register_buffer('c',t.cos()); s.register_buffer('s',t.sin())
    def forward(s,x):
        T=x.shape[1]; cs=(s.c[:T],s.s[:T]); x=s.e(x)
        for b in s.bl: x=b(x,cs)
        return F.linear(s.n(x),s.e.weight)
@torch.no_grad()
def generate(m,us):
    m.eval(); out=[]
    for u in us:
        x=torch.tensor([enc('\2'+u+'\3')],device='cuda'); n=x.shape[1]
        while x.shape[1]<MAX:
            t=m(x)[0,-1].argmax(); x=torch.cat([x,t.view(1,1)],1)
            if t==ID['\5']: break
        out.append(''.join(CHARS[i] for i in x[0,n:].tolist()))
    m.train(); return out
def evaluate(m,show=False):
    ht=sum((json.load(open(H/f,encoding='utf8')) for f in ('handtest.json','handtest2.json')),[]); ok=0; bad=[]
    for (l,u,w),g in zip(ht,generate(m,[h[1] for h in ht])):
        got=';'.join(a.split('|')[0] for a in g.split('\4')[0].split(';'))
        if got==w: ok+=1
        else: bad.append((u,w,g.replace('\4',' => ').strip('\5')))
        if show: print(u,'=>',g.replace('\4',' => ').strip('\5'))
    r=random.Random(999); S=[gen.sample(r) for _ in range(150)]; ex=sum(g.split('\4')[0]==s[2] for g,s in zip(generate(m,[s[1] for s in S]),S))
    return ok/len(ht),ex/150,bad
def export(m):
    hdr={'d':D,'l':L,'h':NH,'max':MAX,'chars':CHARS,'tensors':[]}; blobs=[]; off=0
    for k,v in m.state_dict().items():
        if k in('c','s'): continue
        a=v.detach().float().cpu().numpy().astype(np.float16); hdr['tensors'].append([k,list(a.shape),off]); blobs.append(a.tobytes()); off+=a.nbytes
    j=json.dumps(hdr).encode(); j+=b' '*((-len(j)-4)%4)
    (OUT/'lm.bin').write_bytes(struct.pack('<I',len(j))+j+b''.join(blobs)); print('exported',off/1e6,'MB')
if __name__=='__main__':
    N=int(sys.argv[1]) if len(sys.argv)>1 else 24000; t0=time.time()
    json.dump(gen.LEX,open(OUT/'lexicon.json','w',encoding='utf8'),ensure_ascii=False)
    with mp.Pool(7) as p: data=[x for c in p.imap_unordered(chunk,[(1000+i,20000) for i in range(60)]) for x in c]
    print('samples',len(data),'gen s',int(time.time()-t0),flush=True)
    lens=np.array([len(d[0]) for d in data]); order=np.argsort(lens,kind='stable'); BS=256; batches=[order[i:i+BS] for i in range(0,len(order)-BS,BS)]
    torch.manual_seed(0); torch.set_float32_matmul_precision('high'); m=LM().cuda(); print('params',sum(p.numel() for p in m.parameters())/1e6)
    opt=torch.optim.AdamW(m.parameters(),1e-3,betas=(.9,.98),weight_decay=.05); R=random.Random(0); best=0
    for st in range(1,N+1):
        for g in opt.param_groups: g['lr']=1e-3*min(1,st/500)*(.02+.98*.5*(1+math.cos(math.pi*st/N)))
        b=[data[i] for i in R.choice(batches)]; T=max(len(x) for x,_ in b); X=np.zeros((len(b),T),np.int64); Y=np.full((len(b),T),-100)
        for i,(x,pl) in enumerate(b): X[i,:len(x)]=x; Y[i,pl-1:len(x)-1]=x[pl:]
        X=torch.from_numpy(X).cuda(non_blocking=True); Y=torch.from_numpy(Y).cuda(non_blocking=True)
        with torch.autocast('cuda',torch.float16 if False else torch.bfloat16): loss=F.cross_entropy(m(X).float().flatten(0,1),Y.flatten(),ignore_index=-100)
        opt.zero_grad(); loss.backward(); nn.utils.clip_grad_norm_(m.parameters(),1.); opt.step()
        if st%200==0: print(st,round(loss.item(),4),int(time.time()-t0),'s',flush=True)
        if st%5000==0 or st==N: h,e,bad=evaluate(m); print('EVAL hand',h,'synthetic-exact',e,flush=True); export(m); torch.save(m.state_dict(),H/'lm.pt')
    print(json.dumps(bad,ensure_ascii=False,indent=0))
