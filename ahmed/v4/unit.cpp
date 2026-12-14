// Tests use a mesh-independent reference nose triangulation and invariant identities.
#define main archived_case_main
#include "../src/benchmark.cpp"
#undef main
#include "../../src/aperture.h"
#include "shape.h"
#include <random>
int main()try{
    Case f(.015,1.5e-5,25,.30);
    Ahmed body(f);eb::Apertures w(f,0);body.install(w);
    mt19937 rng(44);uniform_real_distribution<double> rnd(0,1);
    for(int s=0;s<240;s++){
        double y=G+rnd(rng)*H,z=rnd(rng)*W*.5;
        check(abs(body.front(y,z)-body.raw.front(z,y))<1e-10,"spatial index vs original nose");
    }
    check(w.cut>1000 && abs(w.frontal*2*f.dx*f.dx-W*H)<.001,"projected area");
    int slantFaces=0;
    for(auto &t:w.walls){
        double n2=0;for(float v:t.n)n2+=v*v;
        check(abs(n2-1)<2.e-6 && t.S>0,"invalid wall normal");
        slantFaces+=(t.n[0]<-.15&&t.n[1]<-.15&&t.i%f.j>f.nx/2-12);
    }
    check(slantFaces>50,"slant not represented");
    // Uniform pressure gives zero drag on both body and supports.
    f.pressureDt=f.dt;
    fill(f.q.begin(),f.q.end(),1.f);
    for(double p:w.pressure(f.dragScale()))check(abs(p)<1.e-10,"pressure gauge dependence");
    fill(f.q.begin(),f.q.end(),0.f);
    // Use a compact-pressure field and an independent velocity test vector.
    for(int z=1;z<=f.nz;z++)for(int y=1;y<=f.ny;y++)for(int x=2;x<f.nx;x++)
        f.q[f.idx(x,y,z)]=rnd(rng)-.5;
    double pressureWork=0,fluxWork=0,kinetic=0;
    for(int z=1;z<=f.nz;z++)for(int y=1;y<=f.ny;y++)for(int x=1;x<=f.nx;x++){
        int i=f.idx(x,y,z);
        for(int d=0;d<3;d++){
            int j=i+w.D[d];
            double a=w.A[d][i],m=max(a,.5),g=(*w.G[d])[i];
            check(a>=0 && a<=1 && abs(g-a*a/m)<1.e-7,"invalid projection conductance");
            double v=sin(.017*(i+259*d));
            double dp=double(f.q[i])-f.q[j];
            (*w.E[d])[i]=a*v;
            pressureWork+=v*a*dp;
            kinetic+=m*pow(a*dp/m,2)-g*dp*dp;
        }
    }
    for(int z=1;z<=f.nz;z++)for(int y=1;y<=f.ny;y++)for(int x=1;x<=f.nx;x++){
        int i=f.idx(x,y,z);
        double div=0;
        for(int d=0;d<3;d++)div+=double((*w.E[d])[i])-(*w.E[d])[i-w.D[d]];
        fluxWork+=f.q[i]*div;
    }
    check(abs(pressureWork-fluxWork)<1.e-4 && abs(kinetic)<1.e-6,"pressure work");
    check(abs(w.identity(f.dragScale()))<1.e-9,"load vs pressure sum");
    printf("PASS indexed geometry, %d cut faces, %d slant normals, pressure gauge, adjoint residual %.3g\n",w.cut,slantFaces,pressureWork-fluxWork);
    f.project(0);
    for(int step=0;step<20;step++){
        w.boundaries();w.momentum();f.project(f.step);
    }
    double e=0,closed=0;int nc=0;
    for(int z=1;z<=f.nz;z++)for(int y=1;y<=f.ny;y++)for(int x=1;x<=f.nx;x++){
        int i=f.idx(x,y,z);double div=0;bool cut=false;
        for(int d=0;d<3;d++){
            int j=i-w.D[d];float a=w.A[d][i];
            if(!a)closed+=abs((*w.F[d])[i]);
            cut|=(a>0&&a<1)||(w.A[d][j]>0&&w.A[d][j]<1);
            div+=double((*w.F[d])[i])-(*w.F[d])[j];
        }
        if(cut){e+=div*div;nc++;}
    }
    double rms=sqrt(e/nc)/U0;
    check(rms<1.e-4 && closed==0,"cut continuity or impermeability");
    printf("PASS %d cells adjacent to partial faces RMS %.3g, closed-face flux %.3g\n",nc,rms,closed);
}catch(exception& e){fprintf(stderr,"%s\n",e.what());return 1;}
