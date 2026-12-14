#pragma once
// Embedded static walls on the original MAC grid. The conserved face field is
// volume flux / h^2, F=A*u. Each pressure cell has exactly one shared F per side.
// Include after solver.cpp. No changes to Flow's regular kernels or multigrid.
#include "wall_stress.h"
#include <stdexcept>
namespace eb {
using Vec=std::array<float,3>;
struct Patch{int i; float next;};
struct Wall{int i,type; Vec n;float S;};
struct Apertures {
    Flow &f;
    int D[3];
    std::array<Field,3> A;
    Field *G[3],*F[3],*last[3],*E[3];
    std::array<std::vector<Patch>,3> patch;
    std::vector<Wall> walls;
    float road;
    int cut=0;
    double frontal=0;
    float minA=1;
    static constexpr float massFloor=.5f;
    static float gain(float a){return a/std::max(a,massFloor);}
    explicit Apertures(Flow &flow,float Uwall):f(flow),D{1,f.j,f.k},
        G{&f.ax,&f.ay,&f.az},F{&f.u,&f.v,&f.w},
        last{&f.un,&f.vn,&f.wn},E{&f.eu,&f.ev,&f.ew},road(Uwall){
        for(auto& a:A)a.assign(f.size,1);
    }
    // Input distance in metres. Evaluate the same shape on every shared face.
    template<class Shape>void build(int x0,int x1,int y1,int z1,const Shape &shape,int sub){
        int samples=sub*sub;
        slices(z1+1,[&](int zz){
            int z=zz-1;
            for(int y=0;y<=y1;y++)for(int x=x0;x<=x1;x++){
                int i=f.idx(x,y,z);
                for(int d=0;d<3;d++){
                    if((y==0&&d!=1)||(z==0&&d!=2))continue;
                    int open=0;
                    for(int b=0;b<sub;b++)for(int c=0;c<sub;c++){
                        double B=(b+.5)/sub-1,C=(c+.5)/sub-1;
                        double X=x+(d==0?0:B),Y=y+(d==1?0:(d==0?B:C)),Z=z+(d==2?0:C);
                        open+=!shape.inside(X,Y,Z);
                    }
                    A[d][i]=open*8<samples?0.f:float(open)/samples;
                }
            }
        });
        for(int z=1;z<=f.nz;z++)for(int y=1;y<=f.ny;y++)for(int x=1;x<=f.nx;x++){
            int i=f.idx(x,y,z);Vec n{};
            float s2=0,open=0;
            for(int d=0;d<3;d++){
                float a=A[d][i-D[d]],b=A[d][i];
                n[d]=a-b;s2+=n[d]*n[d];open+=a+b;
            }
            f.solid[i]=open==0;
            if(s2>0){
                float s=std::sqrt(s2);
                int type=shape.kind(x-.5,y-.5,z-.5);
                if(type==1)frontal+=std::max(0.f,n[0]);
                for(float &q:n)q/=s;
                walls.push_back({i,type,n,s});
            }
            if(y==1 && A[1][i-f.j]>0)walls.push_back({i,0,{0,1,0},A[1][i-f.j]});
        }
        for(int z=1;z<=f.nz;z++)for(int x=1;x<=f.nx;x++)
            A[1][f.idx(x,0,z)]=A[1][f.idx(x,f.ny,z)]=0;
        for(int y=1;y<=f.ny;y++)for(int x=1;x<=f.nx;x++)
            A[2][f.idx(x,y,0)]=A[2][f.idx(x,y,f.nz)]=0;
        for(int d=0;d<3;d++){
            Field &g=*G[d];
            for(int z=1;z<=f.nz;z++)for(int y=1;y<=f.ny;y++)for(int x=1;x<=f.nx;x++){
                int i=f.idx(x,y,z);float a=A[d][i];
                g[i]=a*gain(a);(*F[d])[i]=d==0?a*f.U:0.f;
                if(!a)continue;
                if(a<1){cut++;minA=std::min(a,minA);}
                // Ignore untouched external top and side slabs.
                if(x<x0-1||x>x1+1||y>y1+1||z>z1+1)continue;
                bool changed=a!=1;
                for(int h:D)changed|=A[d][i+h]!=1||A[d][i-h]!=1;
                if(changed)patch[d].push_back({i,0});
            }
        }
        f.setup();
    }
    // Slip continuation for outer ghost fluxes, with road stress handled below.
    void boundaries(){
        f.boundaries();
        for(int z=1;z<=f.nz;z++)for(int x=1;x<=f.nx;x++){
            int i=f.idx(x,0,z);
            f.eu[i]=f.eu[i+f.j];f.ew[i]=f.ew[i+f.j];
        }
    }
    float velocity(int d,int i)const{float a=A[d][i];return a?(*E[d])[i]/a:0;}
    // Compute affected predictor rows before the optimized bulk update swaps arrays.
    // Consistent mass interpolation in both momentum and continuity.
    std::array<double,2> momentum(){
        float alpha=f.step==0?1.f:.5f+f.beta;
        float hist=(1-alpha)/alpha,lambda=f.dt/(f.h*alpha),nu=f.nu/f.h;
        for(int d=0;d<3;d++){
            int r=D[d];
            for(auto &p:patch[d]){
                int i=p.i;float a=A[d][i],u=(*E[d])[i]/a,sum=0;
                for(int l=0;l<3;l++)for(int sign:{-1,1}){
                    int h=D[l],m=i+sign*h,left=sign>0?i:m;
                    float B=A[d][m],w=velocity(d,m),du=u-w;
                    float transport=.5f*sign*((*E[l])[left]+(*E[l])[left+r]);
                    sum+=.5f*transport*(u+w)+std::min(a,B)*(nu+.08f*std::abs(du))*du;
                }
                float v=(*F[d])[i];
                p.next=v+hist*((*last[d])[i]-v)-lambda*gain(a)*sum;
            }
        }
        f.momentum();
        for(int d=0;d<3;d++)for(auto p:patch[d])(*F[d])[p.i]=p.next;
        // Reconstruct wall-relative velocity using normalized open areas. Project
        // onto the local tangent and spread the traction with transpose weights.
        wall3::Law law(nu);
        std::array<double,2> shear{};
        for(auto &w:walls){
            Vec v{},inv{};float normal=0,sq=0;
            int i=w.i;
            for(int d=0;d<3;d++){
                int j=i-D[d];float a=A[d][i]+A[d][j];
                inv[d]=a?1/a:0;
                v[d]=a?((*E[d])[i]+(*E[d])[j])*inv[d]-(d==0&&!w.type?road:0):0;
                normal+=v[d]*w.n[d];
            }
            for(int d=0;d<3;d++){v[d]-=normal*w.n[d];sq+=v[d]*v[d];}
            float c=w.S*law.coefficient(std::sqrt(sq));
            for(int d=0;d<3;d++){
                int j=i-D[d];float t=-lambda*c*v[d]*inv[d];
                (*F[d])[i]+=t*(*G[d])[i];
                (*F[d])[j]+=t*(*G[d])[j];
            }
            if(w.type&&inv[0])shear[w.type-1]+=c*v[0];
        }
        return shear;
    }
    std::array<double,2> pressure(double factor)const{
        std::array<double,2> r{};
        for(auto &w:walls)if(w.type)r[w.type-1]+=double(f.q[w.i])*(A[0][w.i-1]-A[0][w.i]);
        for(auto &x:r)x*=factor*f.h*f.alpha/f.pressureDt;
        return r;
    }
    double identity(double factor)const{
        double s=0;
        for(int z=1;z<=f.nz;z++)for(int y=1;y<=f.ny;y++){
            int m=f.idx(1,y,z);
            s+=f.q[m];
            for(int i=m;i<m+f.nx;i++)s-=double(A[0][i])*(double(f.q[i])-f.q[i+1]);
        }
        auto p=pressure(factor);
        return s*factor*f.h*f.alpha/f.pressureDt-p[0]-p[1];
    }
};
}
