// Transient incompressible finite volumes on staggered Cartesian control volumes.
// No dependency on OpenFOAM. All fields are SI, except q = p*dt/(rho*h).
#include "geometry.h"
#include <vector>
#include <array>
#include <cstdio>
#include <cstdlib>
#include <chrono>
#include <memory>
#include <fstream>
#include <iomanip>
#include <limits>
#include <string>
#ifdef __APPLE__
#include <dispatch/dispatch.h>
#endif
using Field=std::vector<float>;
template<class F> void slices(int n, F func){
    if(n<12){ for(int k=1;k<=n;k++) func(k); return; }
#ifdef __APPLE__
    dispatch_apply_f(n,dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),&func,
        [](void* f,size_t k){ (*static_cast<F*>(f))(int(k)+1); });
#else
    #pragma omp parallel for schedule(static)
    for(int k=1;k<=n;k++)func(k);
#endif
}
struct Grid {
    int nx,ny,nz,j,k,size;
    Grid(int x,int y,int z):nx(x),ny(y),nz(z),j(x+2),k(j*(y+2)),size(k*(z+2)){}
    int idx(int x,int y,int z)const{return x+j*y+k*z;}
    template<class F> void each(F f)const{
        slices(nz,[&](int z){ for(int y=1;y<=ny;y++){
            int m=idx(1,y,z);
            for(int i=m;i<m+nx;i++) f(i);
        }});
    }
};
// A q = b: A is the negative discrete Laplacian with face conductances.
// Cell aggregation restricts the residual by summation. Coarse corrections
// are piecewise constant, mildly damped. Blocked faces have zero coupling.
struct Poisson : Grid {
    Field ax,ay,az,inv,q,tmp,b;
    std::unique_ptr<Poisson> coarse;
    Poisson(int x,int y,int z):Grid(x,y,z),ax(size),ay(size),az(size),inv(size),q(size),tmp(size),b(size){}
    template<class F> void blocks(F f){
        Poisson &c=*coarse;
        slices(c.nz,[&](int z){
            for(int y=1;y<=c.ny;y++)for(int x=1;x<=c.nx;x++)
                f(idx(2*x-1,2*y-1,2*z-1),c.idx(x,y,z));
        });
    }
    void setup(){
        each([&](int i){
            float sum=ax[i]+ay[i]+az[i]+ax[i-1]+ay[i-j]+az[i-k];
            inv[i]=sum>0?.8f/sum:0;
        });
        if(nz<8 || nx%2 || ny%2 || nz%2)return;
        coarse=std::make_unique<Poisson>(nx/2,ny/2,nz/2);
        auto &c=*coarse;
        blocks([&](int i,int p) {
            c.ax[p]=.5f*(ax[i+1]+ax[i+1+j]+ax[i+1+k]+ax[i+1+j+k]);
            c.ay[p]=.5f*(ay[i+j]+ay[i+j+1]+ay[i+j+k]+ay[i+j+1+k]);
            c.az[p]=.5f*(az[i+k]+az[i+k+1]+az[i+k+j]+az[i+k+j+1]);
        });
        c.setup();
    }
    inline float residual(int i)const{
        float v=q[i];
        return b[i]+ax[i]*(q[i+1]-v)+ax[i-1]*(q[i-1]-v)
                   +ay[i]*(q[i+j]-v)+ay[i-j]*(q[i-j]-v)
                   +az[i]*(q[i+k]-v)+az[i-k]*(q[i-k]-v);
    }
    void smooth(int times){
        for(int s=0;s<times;s++){
            each([&](int i){tmp[i]=q[i]+inv[i]*residual(i);});
            q.swap(tmp);
        }
    }
    void cycle(){
        if(!coarse){ smooth(48);return; }
        smooth(3);
        each([&](int i){tmp[i]=residual(i);});
        auto &c=*coarse;
        blocks([&](int i,int p){
            c.q[p]=0.f;
            c.b[p]=tmp[i]+tmp[i+1]+tmp[i+j]+tmp[i+j+1]+
                   tmp[i+k]+tmp[i+k+1]+tmp[i+k+j]+tmp[i+k+j+1];
        });
        c.cycle();
        blocks([&](int i,int p){
            float d=.85f*c.q[p];
            q[i]+=d; q[i+1]+=d; q[i+j]+=d; q[i+j+1]+=d;
            q[i+k]+=d; q[i+k+1]+=d; q[i+k+j]+=d; q[i+k+j+1]+=d;
        });
        smooth(3);
    }
};
struct Flow : Poisson {
    float h,xmin,U,rho=1.225f,nu=.025f,dt;
    Field solid,u,v,w,un,vn,wn;
    bool empty;
    Flow(int m,float speed,bool test):Poisson(22*m,5*m,5*m),h(.64f/m),xmin(-5.12f),U(speed),
      dt(.27f*h/U),solid(size),u(size),v(size),w(size),un(size),vn(size),wn(size),empty(test){
        for(int z=1;z<=nz;z++)for(int y=1;y<=ny;y++)for(int x=1;x<=nx;x++)
            solid[idx(x,y,z)]=!empty && car(xmin+(x-.5f)*h,(y-.5f)*h,(z-.5f)*h);
        for(int z=1;z<=nz;z++)for(int y=1;y<=ny;y++)for(int x=1;x<=nx;x++){
            int i=idx(x,y,z);
            ax[i]=!solid[i]&&!solid[i+1];
            ay[i]=y<ny&&!solid[i]&&!solid[i+j];
            az[i]=z<nz&&!solid[i]&&!solid[i+k];
            u[i]=U*ax[i];
        }
        setup();
    }
    void boundaries(){
        for(int z=1;z<=nz;z++)for(int y=1;y<=ny;y++){
            int a=idx(0,y,z),f=a+nx;
            u[a]=U; v[a]=w[a]=0;
            u[f+1]=u[f];v[f+1]=v[f];w[f+1]=w[f];
        }
        for(int z=1;z<=nz;z++)for(int x=1;x<=nx;x++){
            int a=idx(x,0,z),f=a+ny*j;
            // Reflected tangential ghost values impose a moving road.
            u[a]=2*U-u[a+j]; w[a]=-w[a+j];
            u[f+j]=u[f]; w[f+j]=w[f];
        }
        for(int y=1;y<=ny;y++)for(int x=1;x<=nx;x++){
            int a=idx(x,y,0),f=a+nz*k;
            u[a]=u[a+k];v[a]=v[a+k];
            u[f+k]=u[f];v[f+k]=v[f];
        }
    }
    // Blended upwind/central convective flux and centred viscous flux.
    inline float flux(float a,float b,float speed)const{
        return .5f*(speed*(a+b)+.64f*std::abs(speed)*(a-b))+(nu/h)*(a-b);
    }
    inline float update(const Field& f,int i,int d)const{
        float a=f[i];
        float sum=flux(a,f[i+1],.5f*(u[i]+u[i+d]))-flux(f[i-1],a,.5f*(u[i-1]+u[i-1+d]))
                + flux(a,f[i+j],.5f*(v[i]+v[i+d]))-flux(f[i-j],a,.5f*(v[i-j]+v[i-j+d]))
                + flux(a,f[i+k],.5f*(w[i]+w[i+d]))-flux(f[i-k],a,.5f*(w[i-k]+w[i-k+d]));
        return a-(dt/h)*sum;
    }
    void predict(){
        boundaries();
        each([&](int i){
            un[i]=ax[i]*update(u,i,1);
            vn[i]=ay[i]*update(v,i,j);
            wn[i]=az[i]*update(w,i,k);
        });
        u.swap(un);v.swap(vn);w.swap(wn);
    }
    void project(int s){
        // Extrapolate outgoing flux and remove its bulk imbalance before
        // pressure correction. q has a zero reference in the outlet ghost layer.
        double tot=0;
        for(int z=1;z<=nz;z++)for(int y=1;y<=ny;y++)tot+=u[idx(nx-1,y,z)];
        float shift=U-tot/(ny*nz);
        for(int z=1;z<=nz;z++)for(int y=1;y<=ny;y++){
            int i=idx(0,y,z);
            u[i]=U; u[i+nx]=u[i+nx-1]+shift;
        }
        each([&](int i){b[i]=(u[i-1]-u[i])+(v[i-j]-v[i])+(w[i-k]-w[i]);});
        if(s==0 || s==1) std::fill(q.begin(),q.end(),0.f);
        int cycles=s==0?32:s==1?16:s<10?3:1;
        for(int a=0;a<cycles;a++)cycle();
        each([&](int i){
            u[i]+=ax[i]*(q[i]-q[i+1]);
            v[i]+=ay[i]*(q[i]-q[i+j]);
            w[i]+=az[i]*(q[i]-q[i+k]);
        });
    }
    std::array<float,4> sample(int i,float sign=1)const{
        return {.5f*(u[i]+u[i-1]),.5f*(v[i]+v[i-j]),sign*.5f*(w[i]+w[i-k]),
            solid[i]?std::numeric_limits<float>::quiet_NaN():q[i]*(rho*h/dt)};
    }
    void report(int s,std::ofstream& csv){
        double e=0,peak=0,flow=0,maxdiv=0;int n=0;
        for(int z=1;z<=nz;z++)for(int y=1;y<=ny;y++){
            flow+=u[idx(nx,y,z)];
            for(int x=1;x<=nx;x++){
                int i=idx(x,y,z);
                if(solid[i])continue;
                double d=std::abs((u[i]-u[i-1])+(v[i]-v[i-j])+(w[i]-w[i-k]))/U;
                maxdiv=std::max(maxdiv,d);
                e+=d*d;n++;
                auto a=sample(i);
                peak=std::max<double>(peak,square(a[0])+square(a[1])+square(a[2]));
            }
        }
        double err=std::abs(flow/(ny*nz*U)-1);
        peak=std::sqrt(peak); e=std::sqrt(e/n);
        printf("%5d  t=%.5fs  rms(div*h/U)=%.3g  max=%.3g  Qerr=%.3g  peak=%.2f\n",s,s*dt,e,maxdiv,err,peak);
        fflush(stdout);
        csv<<s<<","<<s*dt<<","<<e<<","<<maxdiv<<","<<err<<","<<peak<<std::endl;
        if(!std::isfinite(e)||peak>4*U)std::exit(2);
    }
    void save(const std::string& dir,int s){
        std::ofstream desc(dir+"/field.json");
        desc<<std::setprecision(9)<<"{\n  \"nx\":"<<nx<<",\"ny\":"<<ny<<",\"nz\":"<<nz*2<<",\"h\":"<<h
            <<",\"origin\":["<<xmin<<",0,"<<-h*nz<<"],\n  \"Uin\":"<<U<<",\"rho\":"<<rho
            <<",\"nuEff\":"<<nu<<",\"dt\":"<<dt<<",\"steps\":"<<s<<",\"time\":"<<s*dt
            <<",\"empty\":"<<(empty?"true":"false")<<"\n}\n";
        std::ofstream out(dir+"/field.bin",std::ios::binary);
        for(int z=1-nz;z<=nz;z++)for(int y=1;y<=ny;y++)for(int x=1;x<=nx;x++){
            auto a=sample(idx(x,y,z<=0?1-z:z),z<=0?-1:1);
            out.write(reinterpret_cast<char*>(a.data()),16);
        }
        if(!out||!desc)std::exit(3);
    }
};
int main(int argc,char** argv){
    int m=argc>1?std::atoi(argv[1]):24;
    int steps=argc>2?std::atoi(argv[2]):3000;
    float speed=argc>3?std::atof(argv[3]):50;
    std::string dir=argc>4?argv[4]:"data";
    bool empty=argc>5 && std::string(argv[5])=="empty";
    if(m<4||m>32||m%4||steps<1||!(speed>=10 && speed<=100))return 1;
    std::ofstream csv(dir+"/residuals.csv");
    if(!csv)return 3;
    csv<<"step,t_s,rms_div_h_over_U,max_div_h_over_U,relative_flow_error,peak_ms\n";
    Flow f(m,speed,empty);
    auto start=std::chrono::steady_clock::now();
    for(int s=0;s<=steps;s++){
        if(s)f.predict();
        f.project(s);
        if(s<3 || s%50==0 || s==steps)f.report(s,csv);
    }
    f.save(dir,steps);
    printf("Runtime %.2f s\n",std::chrono::duration<double>(std::chrono::steady_clock::now()-start).count());
}
