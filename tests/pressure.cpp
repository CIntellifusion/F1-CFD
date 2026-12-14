// Isolate V-cycle convergence on the same zero-guess initial car projection.
// No time integration, local patch smoothing, or last-step refinement.
#ifdef BASELINE
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wreturn-type"
#define main old_main
#include "../src/solver_v1.cpp"
#undef main
#pragma GCC diagnostic pop
constexpr auto name="v1";
#else
#define WIND_LIBRARY
#include "../src/solver.cpp"
constexpr auto name="v2";
#endif
int main(int argc,char** argv){
    const int m=argc>1?std::atoi(argv[1]):24;
    if(m<4||m>32||m%4)return 1;
    const double stop=1e-5;
    Flow f(m,50.f,false);
    for(int z=1;z<=f.nz;z++)for(int y=1;y<=f.ny;y++) f.u[f.idx(0,y,z)]=f.U;
    f.each([&](int i){f.b[i]=f.u[i-1]-f.u[i];});
    std::puts("scheme,m,cycle,rms_residual_over_U,max_residual_over_U");
    std::vector<double> sum(f.nz),peak(f.nz);
    std::vector<int> count(f.nz);
    for(int s=0;s<=512;s++){
        if(s)f.cycle();
        slices(f.nz,[&](int z){
            double ss=0,largest=0;
            int n=0;
            for(int y=1;y<=f.ny;y++)for(int x=1;x<=f.nx;x++){
                int i=f.idx(x,y,z);
                if(f.solid[i])continue;
                double r=f.residual(i);
                ss+=r*r; n++;
                largest=std::max(largest,std::abs(r));
            }
            sum[z-1]=ss;peak[z-1]=largest;count[z-1]=n;
        });
        double e=0,mx=0;int n=0;
        for(int z=0;z<f.nz;z++){
            e+=sum[z];mx=std::max(mx,peak[z]);n+=count[z];
        }
        e=std::sqrt(e/n)/f.U;mx/=f.U;
        std::printf("%s,%d,%d,%.10g,%.10g\n",name,m,s,e,mx);
        if(!std::isfinite(e))return 2;
        if(e<=stop && mx<=3.e-5)return 0;
    }
    return 3;
}
