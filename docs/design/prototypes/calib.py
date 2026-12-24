"""Design spike: recover known actuator parameters of a SYNTHETIC SO101 from quantised position logs."""
import sys, json, time, numpy as np, mujoco as mj
from scipy.optimize import least_squares
from scipy.stats import t as tdist
XML='so101/arm.xml'; J=['shoulder_pan','shoulder_lift','elbow_flex','wrist_flex','wrist_roll']; JI=int(sys.argv[1]) if len(sys.argv)>1 else 1
LOG=0.01; COUNT=2*np.pi/4096
STOCK=dict(kp=998.22,damping=0.60+2.731,friction=0.052,delay=0.0)
TRUE=dict(kp=18.2,damping=1.26,friction=0.20,delay=0.030)
def model(p,payload=0.0):
    m=mj.MjModel.from_xml_path(XML); m.opt.timestep=0.002; m.opt.integrator=mj.mjtIntegrator.mjINT_IMPLICITFAST
    for i in range(m.nu):
        m.actuator_gainprm[i,0]=p['kp']; m.actuator_biasprm[i,1]=-p['kp']; m.actuator_biasprm[i,2]=0
        m.actuator_forcerange[i]=[-2.94,2.94]
    m.dof_damping[:]=p['damping']; m.dof_frictionloss[:]=p['friction']; m.dof_armature[:]=0.028
    if payload: b=m.body('gripper').id; m.body_mass[b]+=payload
    return m
def sim(p,cmd,payload=0.0,pose=None):
    m=model(p,payload); d=mj.MjData(m); q0=np.array(pose if pose is not None else np.zeros(m.nu)); d.qpos[:m.nu]=q0
    n=len(cmd); sub=round(LOG/m.opt.timestep); out=np.empty(n); T=np.arange(n)*LOG
    # settle at the first command so the run starts from rest, as the real arm would
    d.ctrl[:]=q0; d.ctrl[JI]=cmd[0]
    for _ in range(750): mj.mj_step(m,d)
    for k in range(n):
        out[k]=d.qpos[JI]
        for s in range(sub):
            d.ctrl[JI]=np.interp(k*LOG+s*m.opt.timestep-p['delay'],T,cmd)   # linear between commands; smooth in delay
            mj.mj_step(m,d)
    return out
def ramp(x,n=100): w=np.ones(len(x)); r=.5-.5*np.cos(np.pi*np.arange(n)/n); w[:n]=r; w[-n:]=r[::-1]; return x*w
def traj(kind,seed=0,T=12.0):
    t=np.arange(round(T/LOG))*LOG; r=np.random.default_rng(seed)
    if kind=='triangle': x=np.radians(15)*(2/np.pi)*np.arcsin(np.sin(2*np.pi*.125*t))
    if kind=='holds': lv=np.radians([0,8,16,8,0,-8,-16,-8,0,0]); k=np.minimum((t/T*10).astype(int),9); x=lv[k]; x=np.convolve(np.pad(x,(25,25),'edge'),np.hanning(51)/np.hanning(51).sum(),'valid')[:len(t)]
    if kind=='multisine': x=sum(np.radians(a)*np.sin(2*np.pi*f*t+r.uniform(0,6.28)) for a,f in zip((8,5,2.5,1.2),(.1,.3,.7,1.3)))
    if kind=='chirp': x=np.radians(7)*np.sin(2*np.pi*(.1*t+.05*t**2/2*1.0))
    return ramp(x)
def record(cmd,seed,payload=0,pose=None,extra=None):
    r=np.random.default_rng(seed); q=sim(TRUE|(extra or {}),cmd,payload,pose)+np.radians(1.0)      # 1 deg homing offset
    return np.round((q+r.normal(0,COUNT/3,len(q)))/COUNT)*COUNT
KEYS=['kp','damping','friction','delay','offset']; SC=np.array([20,1,.2,.02,.02]); LO=np.array([3,.05,0,0,-.1]); HI=np.array([80,5,1,.15,.1])
def resid(x,runs,fixed=None):
    p=dict(zip(KEYS,x*SC)); return np.concatenate([sim(p,c,pl,po)+p['offset']-y for c,y,pl,po in runs])
def fit(runs,x0): return least_squares(resid,x0/SC,bounds=(LO/SC,HI/SC),args=(runs,),diff_step=1e-2,xtol=1e-5,ftol=1e-6,max_nfev=25)
def rms(e): return float(np.degrees(np.sqrt(np.mean(e**2))))
def main():
    t0=time.time(); Z=[0]*6; P=.1
    train=[(c,record(c,i,pl),pl,None) for i,(c,pl) in enumerate([(traj('triangle'),0),(traj('holds'),0),(traj('multisine',1),0),(traj('holds'),P),(traj('triangle'),P)])]
    pose2=[.3,.35,-.4,.3,0,0]; 
    def shifted(c): return c+pose2[JI]
    held=[(shifted(traj('multisine',9)),0,pose2),(shifted(traj('chirp')),0,pose2)]; held=[(c,record(c,50+i,pl,po),pl,po) for i,(c,pl,po) in enumerate(held)]
    starts=[np.array([12,.8,.1,.01,0]),np.array([45,2.5,.4,.05,0])]
    fits=[fit(train,s) for s in starts]; best=min(fits,key=lambda f:f.cost); x=best.x*SC
    # per-trajectory refits give the spread, instead of trusting autocorrelated residuals
    nr=len(best.fun); s2=2*best.cost/(nr-5); cov=np.linalg.inv(best.jac.T@best.jac)*s2; ci=1.96*np.sqrt(np.diag(cov))*SC; corr=cov/np.sqrt(np.outer(np.diag(cov),np.diag(cov)))
    # leave-one-trajectory-out
    loo=np.array([fit([r for i,r in enumerate(train) if i!=k],x).x*SC for k in range(len(train))])
    def base(runs):   # delay+offset only: measured = command(t-delay)+offset
        def r(z): return np.concatenate([np.interp(np.arange(len(c))*LOG-z[0],np.arange(len(c))*LOG,c)+z[1]-y for c,y,_,_ in runs])
        return least_squares(r,[.08,0],x_scale=[.05,.02],diff_step=1e-3)
    b=base(train).x; T=lambda c:np.arange(len(c))*LOG
    ev={}
    for name,runs in(('train',train),('held_out',held)):
        ev[name]=dict(stock=rms(np.concatenate([sim(STOCK,c,pl,po)-y for c,y,pl,po in runs])),
          delay_offset=rms(np.concatenate([np.interp(T(c)-b[0],T(c),c)+b[1]-y for c,y,_,_ in runs])), fitted=rms(resid(x/SC,runs)))
    out=dict(joint=J[JI],true={**TRUE,'offset':float(np.radians(1))},fit=dict(zip(KEYS,x.tolist())),ci95_naive=dict(zip(KEYS,ci.tolist())),
      loo_min=dict(zip(KEYS,loo.min(0).tolist())),loo_max=dict(zip(KEYS,loo.max(0).tolist())),corr=np.round(corr,3).tolist(),starts=[(f.x*SC).tolist() for f in fits],cost=[float(f.cost) for f in fits],
      baseline=dict(delay=float(b[0]),offset=float(b[1])),rms_deg=ev,peak_cmd_deg_s=max(float(np.degrees(np.abs(np.diff(c)).max()/LOG)) for c,*_ in train+held),seconds=round(time.time()-t0,1))
    json.dump(out,open(f'calib_{J[JI]}.json','w'),indent=1); print(json.dumps(out))
    c,y,pl,po=held[0]; np.savez(f'calib_{J[JI]}.npz',t=T(c),cmd=c,real=y,stock=sim(STOCK,c,pl,po),fit=sim(dict(zip(KEYS,x)),c,pl,po)+x[4])
if __name__=='__main__': main()
