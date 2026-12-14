// A spatial consistency test of the production staggered momentum operators.
// Compile and run both variants from the repository root with make verify.
#ifdef ABC_V1
// Rename the archived main without modifying the frozen baseline. Falling
// off the end is legal for main, but warns for this unused renamed function.
#if defined(__GNUC__)
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wreturn-type"
#endif
#define main legacy_main
#include "../src/solver_v1.cpp"
#undef main
#if defined(__GNUC__)
#pragma GCC diagnostic pop
#endif
#else
#define WIND_LIBRARY
#include "../src/solver.cpp"
#endif

namespace {
// On a 2π-periodic velocity cube use a translating, decaying ABC field.
//   V(t) = B + t G,  r = x - t B - (t²/2) G
//   u = V + F,  F = exp(-νt) (A sin rz + C cos ry,
//                             B' sin rx + A cos rz,
//                             C sin ry + B' cos rx).
// curl F = F, ΔF = -F, div F = 0. The pressure p/ρ = -|F|²/2 - G·x
// includes an imposed constant gradient to accelerate the mean velocity.
// We compare R = -(u·∇)u + νΔu against the numerical momentum RHS alone.
// This isolates spatial truncation error from pressure and time integration.
constexpr double t = 0.37;
constexpr double B[] = {1.1, -0.63, 0.39}, G[] = {0.2, 0.17, -0.11};
constexpr double V[] = {B[0]+t*G[0], B[1]+t*G[1], B[2]+t*G[2]};
constexpr double coeff[] = {0.57, 0.41, 0.73}; // B', C, A
constexpr int tile = 16;
struct Wave { double s, c; };

// The continuum field is sampled analytically, including halo points.
// Each velocity component is constant along its own axis, so the discrete
// face divergence of this input is zero to machine precision as well.
std::array<double,3> velocity(Wave x, Wave y, Wave z) {
    return {V[0]+z.s+y.c, V[1]+x.s+z.c, V[2]+y.s+x.c};
}

double relative_error(Flow& flow, int n) {
    const double h = 2.0*std::acos(-1.0)/n;
    flow.h = float(h);
    flow.dt = flow.h; // dt/h=1 to recover the V1 flux difference, no time march
    std::vector<Wave> basis[3];
    for(int d=0;d<3;d++) {
        double a = coeff[d]*std::exp(-flow.nu*t);
        for(int k=-1;k<=2*n+1;k++) {
            double r = k*h*.5-t*B[d]-.5*t*t*G[d];
            basis[d].push_back({a*std::sin(r),a*std::cos(r)});
        }
    }
#ifdef ABC_V1
    Field& u=flow.u; Field& v=flow.v; Field& w=flow.w;
    auto rhs=[&](const Field& f,int i,int d) {
        return (double(flow.update(f,i,d))-f[i])/flow.dt;
    };
#else
    Field& u=flow.eu; Field& v=flow.ev; Field& w=flow.ew;
    auto rhs=[&](const Field& f,int i,int d) {
        return -double(flow.divergence(f,i,d))/flow.h;
    };
#endif
    double diff=0., norm=0.;
    // Reuse a small Flow for each tile. All N³ cells contribute once.
    for(int Z=0;Z<n;Z+=tile) for(int Y=0;Y<n;Y+=tile) for(int X=0;X<n;X+=tile) {
        // For local index i=1 the cell centre is at (X+1/2)h.
        const Wave *x=basis[0].data()+2*X, *y=basis[1].data()+2*Y, *z=basis[2].data()+2*Z;
        for(int c=0;c<=tile+1;c++) for(int b=0;b<=tile+1;b++) for(int a=0;a<=tile+1;a++) {
            int i=flow.idx(a,b,c);
            auto f=velocity(x[2*a],y[2*b],z[2*c]);
            u[i]=float(f[0]); v[i]=float(f[1]); w[i]=float(f[2]);
        }
        for(int c=1;c<=tile;c++) for(int b=1;b<=tile;b++) for(int a=1;a<=tile;a++) {
            int i=flow.idx(a,b,c);
            // Each derivative belongs at the corresponding positive face.
            Wave xc=x[2*a], yc=y[2*b], zc=z[2*c];
            auto ux=velocity(x[2*a+1],yc,zc);
            auto uy=velocity(xc,y[2*b+1],zc);
            auto uz=velocity(xc,yc,z[2*c+1]);
            double exact[] = {yc.s*ux[1]-zc.c*ux[2]-flow.nu*(ux[0]-V[0]),
                              zc.s*uy[2]-xc.c*uy[0]-flow.nu*(uy[1]-V[1]),
                              xc.s*uz[0]-yc.c*uz[1]-flow.nu*(uz[2]-V[2])};
            double numerical[] = {rhs(u,i,1),rhs(v,i,flow.j),rhs(w,i,flow.k)};
            for(int d=0;d<3;d++) {
                double e=numerical[d]-exact[d];
                diff+=e*e;
                norm+=exact[d]*exact[d];
            }
        }
    }
    return std::sqrt(diff/norm);
}
} // namespace

int main() {
    Flow f(4,50.f,true);
#ifdef ABC_V1
    constexpr auto name="v1";
    constexpr double min_order=.9;
#else
    constexpr auto name="v2";
    constexpr double min_order=1.9;
#endif
    std::puts("scheme,n,relative_l2,order");
    double previous=0.;
    for(int n: {16,32,64,128}) {
        double error=relative_error(f,n);
        if(!std::isfinite(error)||error<=0.)return 1;
        std::printf("%s,%d,%.10g,",name,n,error);
        if(previous>0.) {
            double slope=std::log2(previous/error);
            std::printf("%.6f\n",slope);
            if(slope<min_order)return 1;
        } else std::puts("");
        previous=error;
    }
}
