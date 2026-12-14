// Run using 'make -f v3/Makefile test' in ahmed/.
#define WIND_LIBRARY
#include "../../src/solver.cpp"
#include "../../src/wall_stress.h"
#include <stdexcept>
using namespace wall3;
static void require(bool yes,const char* msg){if(!yes)throw std::runtime_error(msg);}
static bool close(double a,double b,double tol=4.e-6){
    return std::abs(a-b)<tol*std::max(1.,std::abs(b));
}
// Independently integrate the piecewise wall profile numerically at given q;
// invert the resulting cell average using the production constitutive relation.
static void lawTest(){
    for(float d:{.015f,.012f,.010f}){
        const double s=1.5e-5/d;
        Law law(s);
        for(double q:{0.,.01,1.,11.8,11.81,11.82,50.,500.,2000.,5000.}){
            double sum=0;int N=65536;
            for(int i=0;i<N;i++){
                double t=q*(i+.5)/N;
                sum+=std::min(t,8.3*std::pow(t,1./7));
            }
            double M=sum*s*q/N;
            require(close(M*law.coefficient(M),q*q*s*s),"inversion of cell integral");
        }
    }
    require(close(40*Law(.0015f).coefficient(40),3.9103562),"wall stress in SI");
    puts("PASS wall law: numerical quadrature, transition, SI scaling");
}
static void floorTest(){
    for(float direction:{-1.f,0.f,1.f}){
        Flow f(4,40,true,.3f);f.nu=1.5e-5;
        // Use a uniform tangential state and stationary ground. The reflected
        // wall term is the only nonzero momentum divergence at this interior site.
        Walls wall(f);
        std::fill(f.u.begin(),f.u.end(),40.f*direction);
        f.restart();f.boundaries();
        for(int z=1;z<=f.nz;z++)for(int x=1;x<=f.nx;x++)
            f.eu[f.idx(x,0,z)]=-f.eu[f.idx(x,1,z)];
        f.momentum();wall.apply(f);
        int i=f.idx(10,1,10);
        double tau=40.*Law(f.nu/f.h).coefficient(40.f);
        require(std::abs(f.u[i]-direction*(40.-f.dt/f.h*tau))<1.e-5,"floor stress or sign");
    }
    Flow f(4,50,true,.3f); f.nu=1.5e-5;Walls wall(f,f.U);
    f.project(0);
    for(int i=1;i<=8;i++){f.predict();wall.apply(f);f.project(i);}
    f.each([&](int i){require(f.u[i]==50&&f.v[i]==0&&f.w[i]==0&&f.q[i]==0,"moving floor");});
    puts("PASS wall reversal, rest, and moving-road empty tunnel");
}
static void operatorTest(){
    Flow f(8,40,false,.3f);f.nu=1.5e-5;Walls wall(f);
    Field* e[]={&f.eu,&f.ev,&f.ew};
    Field* u[]={&f.u,&f.v,&f.w};
    Field* a[]={&f.ax,&f.ay,&f.az};
    int d[]={1,f.j,f.k};float s=f.nu/f.h;
    // A manufactured velocity tests all three directions, signs and stair edges.
    f.each([&](int i){
        for(int l=0;l<3;l++)(*e[l])[i]=(*a[l])[i]*20*std::sin(0.173*i+1.5*l);
    });
    f.alpha=.66f;
    // Apply just the legacy boundary terms, constructed independently by a
    // six-neighbour traversal. With the sparse correction only wall stress remains.
    float r=f.dt/(f.alpha*f.h);
    for(int z=1;z<=f.nz;z++)for(int y=1;y<=f.ny;y++)for(int x=1;x<=f.nx;x++){
        int i=f.idx(x,y,z);
        for(int l=0;l<3;l++){
            float T=(*e[l])[i],loss=0;
            if((*a[l])[i]){
                for(int n=0;n<3;n++)for(int sign:{-1,1}){
                    int p=i+sign*d[n];
                    if(f.solid[p]||f.solid[p+d[l]])loss+=T*((l==n?0:s)+.08f*std::abs(T));
                }
                if(y==1&&l!=1)loss+=T*(2*s+.32f*std::abs(T));
            }
            (*u[l])[i]=-r*loss;
        }
    }
    auto body=wall.apply(f);
    double power=0,exact=0,Fx=0,road=0;
    for(int z=1;z<=f.nz;z++)for(int y=1;y<=f.ny;y++)for(int x=1;x<=f.nx;x++){
        int i=f.idx(x,y,z);
        for(int l=0;l<3;l++){
            power+=double((*e[l])[i])*(*u[l])[i]/r;
            require((*a[l])[i]||(*u[l])[i]==0,"blocked velocity changed");
        }
        Fx-=(*u[0])[i]/r;
        if(f.solid[i])continue;
        for(int n=0;n<3;n++)for(int sign:{-1,1}){
            bool ground=n==1&&sign==-1&&y==1;
            if(!ground&&!f.solid[i+d[n]*sign])continue;
            double v2=0,vx=0;
            for(int l=0;l<3;l++)if(l!=n){
                double v=((*e[l])[i]+(*e[l])[i-d[l]])/std::max(1.f,(*a[l])[i]+(*a[l])[i-d[l]]);
                v2+=v*v;if(l==0)vx=v;
            }
            double c=Law(s).coefficient(std::sqrt(v2));
            exact-=c*v2;if(ground)road+=c*vx;
        }
    }
    require(close(power,exact,2.e-5)&&power<0,"wall work");
    require(std::abs(Fx-road-body[0])<.001,"impulse and reported stress disagree");
    printf("PASS discrete power %.8g vs %.8g, force mismatch %.3g\n",power,exact,Fx-road-body[0]);
}
int main(){lawTest();floorTest();operatorTest();}
