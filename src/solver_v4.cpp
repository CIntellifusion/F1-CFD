// F1 driver for the fractional-face method tested on the Ahmed body.
#define WIND_LIBRARY
#include "solver.cpp"
#include "aperture.h"
#include <filesystem>
namespace fs=std::filesystem;
struct SingleSeater {
    const Flow& f;
    bool inside(double x,double y,double z)const{
        return !f.empty && car(f.xmin+x*f.h,y*f.h,z*f.h);
    }
    int kind(double,double,double)const{return 1;}
    void install(eb::Apertures &w)const{
        int x0=int((-2.8-f.xmin)/f.h)-2, x1=int((2.8-f.xmin)/f.h)+3;
        w.build(x0,x1,int(1.03/f.h)+3,int(1/f.h)+3,*this,8);
    }
};
int main(int argc,char**argv){
    int m=argc>1?std::atoi(argv[1]):24;
    int steps=argc>2?std::atoi(argv[2]):2700;
    float speed=argc>3?std::atof(argv[3]):50;
    std::string dir=argc>4?argv[4]:"v4/data";
    bool empty=argc>5&&std::string(argv[5])=="empty";
    float C=argc>6?std::atof(argv[6]):.30f;
    if(m<4||m>32||m%4||steps<1||!(speed>=10&&speed<=100)||!(C>0&&C<=.30f))return 1;
    fs::create_directories(dir);
    std::ofstream csv(dir+"/residuals.csv");if(!csv)return 3;
    csv<<"step,t_s,rms_div_h_over_U,max_div_h_over_U,relative_flow_error,peak_flux_over_h2\n";
    Flow f(m,speed,empty,C);
    f.nu=1.5e-5f;
    eb::Apertures wall(f,speed);
    SingleSeater geometry{f};geometry.install(wall);
    printf("partial faces %d min A %.6f\n",wall.cut,wall.minA);
    f.project(0); f.report(0,csv);
    for(int s=1;s<=steps;s++){
        int parts=s<=60?2:1;
        if(s==61)f.restart();
        float full=f.dt; f.dt=full/parts;
        for(int i=0;i<parts;i++){
            f.refine=s==steps && i==parts-1;
            wall.boundaries();
            wall.momentum();
            f.project(f.step);
        }
        f.dt=full;
        if(s<3||s%50==0||s==steps)f.report(s,csv);
    }
    // Record continuity BEFORE decoding F=A*u. Decode only for the visualization.
    double maxFluxError=0;
    for(int x=1;x<=f.nx;x++){
        double s=0;
        for(int z=1;z<=f.nz;z++)for(int y=1;y<=f.ny;y++)s+=f.u[f.idx(x,y,z)];
        maxFluxError=std::max(maxFluxError,std::abs(s/(speed*f.nz*f.ny)-1));
    }
    f.each([&](int i){
        for(int d=0;d<3;d++){
            float a=wall.A[d][i];
            if(a>0&&a<1)(*wall.F[d])[i]/=a;
        }
    });
    f.save(dir,steps);
    std::ofstream model(dir+"/model.json");
    model<<"{\"version\":4,\"wall_law\":\"Werner-Wengle\",\"nu_molecular\":1.5e-5,\"road_speed\":"
         <<speed<<",\"interior_jump\":0.08,\"wall_jump\":0,\"cut_faces_half\":"<<wall.cut
         <<",\"min_area_fraction\":0.125,\"inertia_floor\":0.5,\"max_face_plane_relative_error\":"<<maxFluxError<<"}\n";
    return model&&csv?0:3;
}
