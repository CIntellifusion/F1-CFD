// Analytic 2-D Taylor-Green vortex extruded in z. The velocity is tangent to
// all six walls; even reflection of tangential velocity gives exact slip BCs.
// This exercises the time integrator, nonlinear flux and pressure correction.
#ifdef BASELINE
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wreturn-type"
#define main old_main
#include "../src/solver_v1.cpp"
#undef main
#pragma GCC diagnostic pop
#else
#define WIND_LIBRARY
#include "../src/solver.cpp"
#endif
constexpr double pi=3.14159265358979323846;
constexpr double wave=pi/.64;
constexpr double amplitude=10.0;

void slip(Flow& f,Field& u,Field& v,Field& w){
    const int j=f.j,k=f.k;
    for(int z=1;z<=f.nz;z++)for(int y=1;y<=f.ny;y++){
        int a=f.idx(0,y,z), b=a+f.nx;
        u[a]=u[b]=0;
        v[a]=v[a+1]; v[b+1]=v[b]; w[a]=w[a+1];w[b+1]=w[b];
    }
    for(int z=1;z<=f.nz;z++)for(int x=1;x<=f.nx;x++){
        int a=f.idx(x,0,z),b=a+f.ny*j;
        v[a]=v[b]=0;
        u[a]=u[a+j];u[b+j]=u[b];w[a]=w[a+j];w[b+j]=w[b];
    }
    for(int y=1;y<=f.ny;y++)for(int x=1;x<=f.nx;x++){
        int a=f.idx(x,y,0),b=a+f.nz*k;
        w[a]=w[b]=0;
        u[a]=u[a+k];u[b+k]=u[b];v[a]=v[a+k];v[b+k]=v[b];
    }
}

void advance(Flow& f,int s){
#ifdef BASELINE
    // Original predictor and projection with closed boundaries instead of the
    // prescribed tunnel inlet and outlet. Use its normal iteration schedule.
    slip(f,f.u,f.v,f.w);
    f.each([&](int i){
        f.un[i]=f.ax[i]*f.update(f.u,i,1);
        f.vn[i]=f.ay[i]*f.update(f.v,i,f.j);
        f.wn[i]=f.az[i]*f.update(f.w,i,f.k);
    });
    f.un.swap(f.u);f.vn.swap(f.v);f.wn.swap(f.w);
    f.each([&](int i){
        f.b[i]=(f.u[i-1]-f.u[i])+(f.v[i-f.j]-f.v[i])+(f.w[i-f.k]-f.w[i]);
    });
    for(int a=0;a<(s==1?16:s<10?3:1);a++)f.cycle();
    f.each([&](int i){
        f.u[i]+=f.ax[i]*(f.q[i]-f.q[i+1]);
        f.v[i]+=f.ay[i]*(f.q[i]-f.q[i+f.j]);
        f.w[i]+=f.az[i]*(f.q[i]-f.q[i+f.k]);
    });
#else
    slip(f,f.eu,f.ev,f.ew);
    f.momentum(); f.solvePressure(s); f.correct(s);
#endif
}
int main(){
    std::puts("scheme,m,h,steps,courant,time,velocity_l2,pressure_l2,velocity_order,pressure_order");
    double lastU=0,lastP=0;
    for(int m:{4,8,16}){
        Flow f(m,amplitude,true);
        const double kh=pi/m;
#ifdef BASELINE
        const char* scheme="v1";
        int steps=4*m;
        double phase=0;
#else
        const char* scheme="v2";
        int steps=3*m;
        f.dt=.36f*f.h/f.U;
        double phase=f.beta;
#endif
        // Exact initial data at the positive MAC faces. The new x-wall
        // changes the pressure graph, so rebuild all aggregated levels.
        for(int z=1;z<=f.nz;z++)for(int y=1;y<=f.ny;y++){
            f.ax[f.idx(f.nx,y,z)]=0;
            for(int x=1;x<=f.nx;x++){
                int i=f.idx(x,y,z);
                f.u[i]=x==f.nx?0:amplitude*std::sin(x*kh)*std::cos((y-.5)*kh);
                f.v[i]=y==f.ny?0:-amplitude*std::cos((x-.5)*kh)*std::sin(y*kh);
            }
        }
        f.setup();
#ifndef BASELINE
        f.restart();
#endif
        for(int s=1;s<=steps;s++)advance(f,s);
        double time=f.dt*steps;
        const double a=amplitude*std::exp(-2*f.nu*wave*wave*time);
        // q approximates pressure at the stage used for the flux evaluation.
        const double p=.25*f.rho*amplitude*amplitude*std::exp(-4*f.nu*wave*wave*(time-(1-phase)*f.dt));
        double avg=0;
        for(int z=1;z<=f.nz;z++)for(int y=1;y<=f.ny;y++)for(int x=1;x<=f.nx;x++)
            avg+=f.sample(f.idx(x,y,z))[3];
        avg/=double(f.nx)*f.ny*f.nz;
        double eu=0,ru=0,ep=0,rp=0;
        for(int z=1;z<=f.nz;z++)for(int y=1;y<=f.ny;y++)for(int x=1;x<=f.nx;x++){
            int i=f.idx(x,y,z);
            double u=a*std::sin(x*kh)*std::cos((y-.5)*kh);
            double v=-a*std::cos((x-.5)*kh)*std::sin(y*kh);
            double exact=p*(std::cos((2*x-1)*kh)+std::cos((2*y-1)*kh));
            double du=f.u[i]-u,dv=f.v[i]-v,dp=f.sample(i)[3]-avg-exact;
            eu+=du*du+dv*dv+double(f.w[i])*f.w[i];ru+=u*u+v*v;
            ep+=dp*dp;rp+=exact*exact;
        }
        double u=std::sqrt(eu/ru),pr=std::sqrt(ep/rp);
        if(!std::isfinite(u+pr))return 2;
        printf("%s,%d,%.7g,%d,%.6g,%.7g,%.9g,%.9g,",scheme,m,f.h,steps,f.dt*f.U/f.h,time,u,pr);
        if(lastU>0)printf("%.5g,%.5g\n",std::log2(lastU/u),std::log2(lastP/pr));
        else puts(",");
        lastU=u;lastP=pr;
    }
}
