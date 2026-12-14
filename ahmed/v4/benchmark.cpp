// Reuse V2 dimensions, measurement coordinates, time windows and sampling on uncut wake cells.
#define main archived_case_main
#include "../src/benchmark.cpp"
#undef main
#include "../../src/aperture.h"
#include "shape.h"
int main(int argc,char**argv)try{
    if(argc<4)throw runtime_error("benchmark h_mm nu output_dir [angle=25] [C=0.3] [passages=12]");
    double d=stod(argv[1])*.001,nu=stod(argv[2]),theta=argc>4?stod(argv[4]):25,C=argc>5?stod(argv[5]):.3;
    int turns=argc>6?stoi(argv[6]):12;
    check(d>=.0075 && d<=.02 && nu>0&&nu<=.025 && C>0&&C<=.32 && (theta==25||theta==35)&&turns>=6&&turns%2==0,"bad parameters");
    for(double v:{2.16,1.44,.96})check(abs(v/d-round(v/d))<1e-6,"unsupported mesh");
    fs::path dir=argv[3];fs::create_directories(dir);fs::remove(dir/"run.json");
    Case f(d,nu,theta,C);
    eb::Apertures walls(f,0);
    Ahmed shape(f);shape.install(walls);
    printf("fractional faces %d min A %.6f frontal %.8f\n",walls.cut,walls.minA,2*d*d*walls.frontal);
    int per=lround(L/d/C),n=per*turns,start=4*per,mid=(start+n)/2;
    check(abs(per*C*d-L)<1e-8&&12*nu*f.dt/(d*d)<.32,"invalid time step");
    for(auto &a:f.probes)for(auto i:a.cell)for(int d=0;d<3;d++)
        check(walls.A[d][i]==1 && (walls.A[d][i-walls.D[d]]==1 || (d==2 && i/f.k==1)),"wake interpolant cuts a wall");
    Averager first(f),second(f);
    ofstream forces(dir/"forces.csv"),res(dir/"residuals.csv");
    res<<"step,t_s,rms_div_h_over_U,max_div_h_over_U,relative_flow_error,peak_ms\n";
    forces<<"step,t_star,cd_p,cd_visc_t,cd_stands,cd_surface\n"<<setprecision(10);
    auto begin=chrono::steady_clock::now();
    f.project(0);f.report(0,res);
    for(int s=1;s<=n;s++){
        int split=s<=60?2:1;
        if(s==61)f.restart();
        float dt=f.dt; f.dt=dt/split;
        for(int sub=1;sub<=split;sub++){
            walls.boundaries();
            bool observe=sub==split && s%2==0;
            auto shear=walls.momentum();
            f.project(f.step);
            if(observe){
                auto p=walls.pressure(f.dragScale());
                double body=p[0]+shear[0]*f.dragScale(),legs=p[1]+shear[1]*f.dragScale();
                check(isfinite(body+legs)&&abs(body)<100,"unstable load");
                forces<<s<<","<<double(s)/per<<","<<p[0]<<","<<shear[0]*f.dragScale()<<","<<legs<<","<<body<<"\n";
                if(s>start)(s<=mid?first:second).add(f);
            }
        }
        f.dt=dt;
        if(s<=2||s%100==0||s==n){f.report(s,res);forces.flush();}
    }
    double error=walls.identity(f.dragScale());check(abs(error)<1e-7,"pressure telescoping failed");
    int samples=first.n+second.n;check(first.n==second.n&&samples>0,"unequal sample windows");
    ofstream obs(dir/"probes.csv");
    obs<<"x_mm,y_mm,z_mm,U,V,W,U_first,U_second\n"<<setprecision(10);
    for(size_t i=0;i<f.probes.size();i++){
        auto P=f.probes[i].xyz;obs<<P.x<<","<<P.y<<","<<P.z;
        for(int axis=0;axis<3;axis++)obs<<","<<(first.total[i][axis]+second.total[i][axis])/samples;
        obs<<","<<first.total[i][0]/first.n<<","<<second.total[i][0]/second.n<<"\n";
    }
    ofstream plane(dir/"midplane.csv");plane<<setprecision(8);
    for(int y=1;y<=f.ny;y++)for(int x=1;x<=f.nx;x++){
        int i=(y-1)*f.nx+x-1;
        int I=f.idx(x,y,1);double stencil=walls.A[0][I]+walls.A[0][I-1];
        if(stencil==0)plane<<"nan";else plane<<(first.slice[i]+second.slice[i])*2/(stencil*samples);
        plane<<(x==f.nx?'\n':',');
    }
    ofstream meta(dir/"run.json");meta<<setprecision(12);
    meta<<"{\n \"cut_faces\":"<<walls.cut<<",\"subsamples\":8,\"wall_law\":\"Werner-Wengle\",\"h\":"<<d<<",\"nx\":"<<f.nx<<",\"ny\":"<<f.ny<<",\"nz_half\":"<<f.nz
        <<",\"nu\":"<<nu<<",\"U\":"<<U0<<",\"angle\":"<<theta<<",\"Aref\":"<<area
        <<",\"dt\":"<<f.dt<<",\"C\":"<<C<<",\"steps\":"<<n<<",\"updates\":"<<f.updates
        <<",\"discard_steps\":"<<start<<",\"samples\":"<<samples<<",\"t_star\":"<<turns
        <<",\"body_area_projected\":"<<walls.frontal*2*d*d<<",\"nose_rays\":"<<f.noseRays
        <<",\"pressure_identity_error\":"<<error<<",\"wall_seconds\":"<<chrono::duration<double>(chrono::steady_clock::now()-begin).count()<<"\n}\n";
    check(meta&&forces&&obs&&plane&&res,"output failure");
    return 0;
}catch(exception &e){fprintf(stderr,"%s\n",e.what());return 1;}
