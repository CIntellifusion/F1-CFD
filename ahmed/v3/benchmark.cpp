// Reuse the frozen V2 geometry, sampler, pressure integral and time-averaging code.
#define main archived_case_main
#include "../src/benchmark.cpp"
#undef main
#include "../../src/wall_stress.h"
int main(int argc,char**argv)try{
    if(argc<4)throw runtime_error("benchmark h_mm nu output_dir [angle=25] [C=0.3] [passages=12]");
    double d=stod(argv[1])*.001,nu=stod(argv[2]),theta=argc>4?stod(argv[4]):25,C=argc>5?stod(argv[5]):.3;
    int turns=argc>6?stoi(argv[6]):12;
    check(d>=.0075 && d<=.02 && nu>0&&nu<=.025 && C>0&&C<=.32 && (theta==25||theta==35)&&turns>=6&&turns%2==0,"bad parameters");
    for(double v:{2.16,1.44,.96})check(abs(v/d-round(v/d))<1e-6,"unsupported mesh");
    fs::path dir=argv[3];fs::create_directories(dir);fs::remove(dir/"run.json");
    Case f(d,nu,theta,C);
    wall3::Walls walls(f,0,&f.material);
    int per=lround(L/d/C),n=per*turns,start=4*per,mid=(start+n)/2;
    check(abs(per*C*d-L)<1e-8&&12*nu*f.dt/(d*d)<.32,"invalid time step");
    Averager first(f),second(f);
    ofstream forces(dir/"forces.csv"),res(dir/"residuals.csv");
    res<<"step,t_s,rms_div_h_over_U,max_div_h_over_U,relative_flow_error,peak_ms\n";
    forces<<"step,t_star,cd_p,cd_visc_t,cd_visc_n,cd_jump,cd_adv,cd_stands,cd_surface,cd_discrete\n"<<setprecision(10);
    auto begin=chrono::steady_clock::now();
    f.project(0);f.report(0,res);
    for(int s=1;s<=n;s++){
        int split=s<=60?2:1;
        if(s==61)f.restart();
        float dt=f.dt; f.dt=dt/split;
        for(int sub=1;sub<=split;sub++){
            f.wall();
            bool observe=sub==split && s%2==0;
            auto R=observe?f.reaction():array<double,8>{};
            f.momentum();
            auto shear=walls.apply(f);
            if(observe)for(int m=0;m<2;m++){
                R[m*4]=shear[m]*f.dragScale();
                R[m*4+2]=0; // wall jump term canceled in all three momentum equations
            }
            f.project(f.step);
            if(observe){
                auto p=f.pressureDrag();
                double body=p[0]+accumulate(R.begin(),R.begin()+4,0.);
                double legs=p[1]+accumulate(R.begin()+4,R.end(),0.);
                check(isfinite(body+legs)&&abs(body)<100,"unstable load");
                forces<<s<<","<<double(s)/per<<","<<p[0];
                for(int i=0;i<4;i++)forces<<","<<R[i];
                forces<<","<<legs<<","<<p[0]+R[0]<<","<<body<<"\n";
                if(s>start)(s<=mid?first:second).add(f);
            }
        }
        f.dt=dt;
        if(s<=2||s%100==0||s==n){f.report(s,res);forces.flush();}
    }
    double error=f.identity();check(abs(error)<1e-7,"pressure telescoping failed");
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
        if(f.solid[f.idx(x,y,1)])plane<<"nan";else plane<<(first.slice[i]+second.slice[i])/samples;
        plane<<(x==f.nx?'\n':',');
    }
    ofstream meta(dir/"run.json");meta<<setprecision(12);
    meta<<"{\n \"wall_law\":\"Werner-Wengle\",\"h\":"<<d<<",\"nx\":"<<f.nx<<",\"ny\":"<<f.ny<<",\"nz_half\":"<<f.nz
        <<",\"nu\":"<<nu<<",\"U\":"<<U0<<",\"angle\":"<<theta<<",\"Aref\":"<<area
        <<",\"dt\":"<<f.dt<<",\"C\":"<<C<<",\"steps\":"<<n<<",\"updates\":"<<f.updates
        <<",\"discard_steps\":"<<start<<",\"samples\":"<<samples<<",\"t_star\":"<<turns
        <<",\"body_area_voxel\":"<<f.exposed[1]*2*d*d<<",\"nose_rays\":"<<f.noseRays
        <<",\"pressure_identity_error\":"<<error<<",\"wall_seconds\":"<<chrono::duration<double>(chrono::steady_clock::now()-begin).count()<<"\n}\n";
    check(meta&&forces&&obs&&plane&&res,"output failure");
    return 0;
}catch(exception &e){fprintf(stderr,"%s\n",e.what());return 1;}
