// Standalone case for the unchanged production V2 finite-volume kernels.
// Units m, s. Internal axes x streamwise / y up / z lateral.
// ERCOFTAC uses x streamwise / y lateral / z up (millimetres).
#define WIND_LIBRARY
#include "../../src/solver.cpp"
#include <sstream>
#include <filesystem>
#include <stdexcept>
#include <numeric>
using namespace std;
namespace fs=std::filesystem;
constexpr double L=1.044, W=.389, H=.288, G=.050, U0=40, area=.112;
static void check(bool ok,const string& msg){if(!ok)throw runtime_error(msg);}

struct Point {double x,y,z;};
vector<Point> table(const string &name,size_t count){
    ifstream in("experiment/raw/"+name);
    string line;vector<Point> rows;
    while(getline(in,line)){
        if(line.find_first_not_of(" \t\r")==string::npos||line[0]=='#')continue;
        istringstream stream(line); Point a;
        check(bool(stream>>a.x>>a.y>>a.z),"bad coordinates "+name);
        rows.push_back(a);
    }
    check(rows.size()==count,"missing or truncated "+name);return rows;
}
// ERCOFTAC front patch has 100 radial bands x 200 angular samples.
// Extend the ends tangentially over the central straight segments.
struct Nose {
    vector<Point> a=table("ahmed-front-geo.dat",20000);
    double front(double lateral,double vertical)const{
        double y=max(80.,lateral*1000.),z=max(35.,abs(vertical-.194)*1000.);
        if(y==80 && z==35)return 0;
        auto hit=[&](Point p,Point b,Point c)->double{
            double u=b.y-p.y,v=b.z-p.z,s=c.y-p.y,t=c.z-p.z;
            double det=u*t-v*s;
            if(abs(det)<1e-12)return -1;
            double f=((y-p.y)*t-(z-p.z)*s)/det,g=(u*(z-p.z)-v*(y-p.y))/det;
            if(f< -1e-7||g< -1e-7||f+g>1.0000001)return -1;
            return (p.x+f*(b.x-p.x)+g*(c.x-p.x))*.001;
        };
        for(int r=0;r<99;r++)for(int j=0;j<199;j++){
            int i=r*200+j;
            double d=hit(a[i],a[i+200],a[i+201]);
            if(d<0)d=hit(a[i],a[i+201],a[i+1]);
            if(d>=0)return d;
        }
        // The rectangular extrusion starts at x_nose=100 mm.
        return .100;
    }
};

struct Surface {int i,sign,kind;};
struct Link {int i,axis,sign,kind;};
struct Sample {Point xyz;array<int,8> cell;array<double,8>w;};
struct Case:Flow {
    vector<unsigned char> material;
    vector<Surface> faces;
    vector<Link> links;
    vector<Sample> probes;
    int exposed[3]={};
    int noseRays=0;
    double dx,slant,baseHeight;
    // Allocate a case-specific domain. Reuse Flow::momentum, project, correct,
    // Poisson::cycle, localSmooth and the V2 face flux without editing V2.
    Case(double d,double viscosity,double angle,double C):Flow(4,U0,true),dx(d),
        slant(angle*acos(-1.)/180.),baseHeight(G+H-.222*sin(slant)){
        static_cast<Poisson&>(*this)=Poisson(lround(4.32/d),lround(1.44/d),lround(.96/d));
        h=d; xmin=-2.16f;nu=viscosity;dt=C*d/U0;empty=false;
        for(auto a:{&solid,&u,&v,&w,&un,&vn,&wn,&eu,&ev,&ew})a->assign(size,0.f);
        material.assign(size,0);
        Nose nose;
        for(int z=1;z<=nz;z++)for(int y=1;y<=ny;y++){
            double Z=d*(z-.5),Y=d*(y-.5);
            if(Y>=G+H||Z>=W/2)continue;
            double front=-L+nose.front(Z,Y);
            if(Y>=G && front< -L+.1)noseRays++;
            for(int x=1;x<=nx;x++){
                double X=d*(x-.5-nx/2);
                int i=idx(x,y,z);
                if(Y>=G && X>=front && X<0 && Y<=min(G+H,baseHeight-X*tan(slant)))
                    material[i]=1;
                if(Y<G && (square(X+L-.202)+square(Z-.1635)<.015*.015 ||
                           square(X+L-.672)+square(Z-.1635)<.015*.015))material[i]=2;
                solid[i]=bool(material[i]);
            }
        }
        each([&](int i){
            ax[i]=!solid[i]&&!solid[i+1];
            ay[i]=(i%k)/j<ny&&!solid[i]&&!solid[i+j];
            az[i]=i/k<nz&&!solid[i]&&!solid[i+k];
            u[i]=U*ax[i];
        });
        int balance[3]={},supports=0;
        for(int z=1;z<=nz;z++)for(int y=1;y<=ny;y++)for(int x=1;x<=nx;x++){
            int i=idx(x,y,z);
            if(material[i]){
                int m=material[i];if(m==2)supports++;
                for(int s:{-1,1})if(!material[i+s]){
                    faces.push_back({i+s,-s,m});balance[m]-=s;
                    if(s<0)exposed[m]++;
                }
            }
            if(ax[i])for(int axis:{1,j,k})for(int sign:{1,-1}){
                int p=i+axis*sign;
                int m=material[p]?material[p]:material[p+1];
                if(m)links.push_back({i,axis,sign,m});
            }
        }
        check(!balance[1]&&!balance[2]&&supports&&exposed[1]&&exposed[2],"invalid solid surface");
        setup();
        for(auto name:{"xp080-yz.dat","xp200-yz.dat","xp500-yz.dat"})
            for(auto P:table(name,840))addProbe(P);
    }
    void addProbe(Point P){
        Sample s;s.xyz=P;
        double a=P.x*.001/dx+nx/2+.5,b=P.z*.001/dx+.5,c=abs(P.y)*.001/dx+.5;
        int x=floor(a),y=floor(b),z=floor(c);a-=x;b-=y;c-=z;
        for(int p=0;p<8;p++){
            // At the symmetry plane the two ghost values have equal u,v and opposite w.
            int I=x+(p&1),J=y+((p>>1)&1),K=max(1,z+(p>>2));
            check(I>=1&&J>=1&&I<=nx&&J<=ny&&K<=nz,"probe outside mesh");
            int i=idx(I,J,K);check(!solid[i],"solid probe");
            s.cell[p]=i;s.w[p]=(p&1?a:1-a)*(p&2?b:1-b)*(p&4?c:1-c);
        }
        probes.push_back(s);
    }
    array<double,3> at(const Sample& p)const{
        array<double,3> val{};
        for(int a=0;a<8;a++){
            int i=p.cell[a];double wgt=p.w[a]*.5;
            val[0]+=wgt*(u[i]+u[i-1]);
            val[1]+=wgt*(w[i]+w[i-k]);
            val[2]+=wgt*(v[i]+v[i-j]);
        }
        val[1]*=clamp(.002*p.xyz.y/dx,-1.,1.);
        return val;
    }
    void wall(){
        boundaries();
        for(int z=1;z<=nz;z++)for(int x=1;x<=nx;x++){
            int i=idx(x,0,z);
            eu[i]=-eu[i+j]; // wind-tunnel floor stationary, not a moving road
        }
    }
    double dragScale()const{return 4*dx*dx/(U*U*area);}
    // Active x-momentum control volumes adjacent to a blocked x face.
    // Sum the outgoing numerical flux exactly as in Flow::divergence.
    // [tangential viscosity, normal viscosity, artificial jump, advection]
    array<double,8> reaction()const{
        array<double,8> D{};
        for(auto m:links){
            int off=4*(m.kind-1),i=m.i,l=m.sign>0?i:i-m.axis;
            const Field& speed=m.axis==1?eu:m.axis==j?ev:ew;
            double a=eu[i];
            D[off+(m.axis==1)]+=nu/h*a;
            D[off+2]+=.08*abs(a)*a;
            D[off+3]+=m.sign*.25*a*(speed[l]+speed[l+1]);
        }
        for(auto&x:D)x*=dragScale();
        return D;
    }
    array<double,2> pressureDrag()const{
        array<double,2> p{};
        for(auto m:faces)p[m.kind-1]+=m.sign*double(q[m.i]);
        for(auto&x:p)x*=dragScale()*h*alpha/pressureDt;
        return p;
    }
    double identity()const{
        // Sum pressure differences over all open x faces and telescope.
        double total=0;
        for(int z=1;z<=nz;z++)for(int y=1;y<=ny;y++){
            total+=q[idx(1,y,z)];
            for(int x=1;x<=nx;x++){
                int i=idx(x,y,z);if(ax[i])total-=double(q[i])-q[i+1];
            }
        }
        auto p=pressureDrag();
        return total*dragScale()*h*alpha/pressureDt-p[0]-p[1];
    }
};
struct Averager{
    vector<array<double,3>> total;
    vector<double> slice;
    int n=0;
    Averager(Case& f):total(f.probes.size()),slice(f.nx*f.ny,0){}
    void add(Case& f){
        n++;
        for(size_t l=0;l<total.size();l++){
            auto a=f.at(f.probes[l]);
            for(int d=0;d<3;d++) total[l][d]+=a[d];
        }
        for(int y=1;y<=f.ny;y++)for(int x=1;x<=f.nx;x++){
            int i=f.idx(x,y,1);
            slice[(y-1)*f.nx+x-1]+=.5*(f.u[i]+f.u[i-1]);
        }
    }
};
int main(int argc,char**argv)try{
    if(argc<4)throw runtime_error("benchmark h_mm nu output_dir [angle=25] [C=0.3] [passages=12]");
    double d=stod(argv[1])*.001,nu=stod(argv[2]),theta=argc>4?stod(argv[4]):25,C=argc>5?stod(argv[5]):.3;
    int turns=argc>6?stoi(argv[6]):12;
    check(d>=.0075 && d<=.02 && nu>0&&nu<=.025 && C>0&&C<=.32 && (theta==25||theta==35)&&turns>=6&&turns%2==0,"bad parameters");
    for(double v:{2.16,1.44,.96})check(abs(v/d-round(v/d))<1e-6,"unsupported mesh");
    fs::path dir=argv[3];fs::create_directories(dir);fs::remove(dir/"run.json");
    Case f(d,nu,theta,C);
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
#ifdef FLOOR_DIAGNOSTIC
            // Sensitivity test only. The floor image state is -e. Cancel the
            // 0.08 |2e| (2e) numerical flux there, preserving nu and all body links.
            for(int z=1;z<=f.nz;z++)for(int x=1;x<=f.nx;x++){
                int i=f.idx(x,1,z);
                float fac=.32f*f.dt/(f.h*f.alpha);
                f.u[i]+=f.ax[i]*fac*abs(f.eu[i])*f.eu[i];
                f.w[i]+=f.az[i]*fac*abs(f.ew[i])*f.ew[i];
            }
#endif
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
    meta<<"{\n \"h\":"<<d<<",\"nx\":"<<f.nx<<",\"ny\":"<<f.ny<<",\"nz_half\":"<<f.nz
        <<",\"nu\":"<<nu<<",\"U\":"<<U0<<",\"angle\":"<<theta<<",\"Aref\":"<<area
        <<",\"dt\":"<<f.dt<<",\"C\":"<<C<<",\"steps\":"<<n<<",\"updates\":"<<f.updates
        <<",\"discard_steps\":"<<start<<",\"samples\":"<<samples<<",\"t_star\":"<<turns
        <<",\"body_area_voxel\":"<<f.exposed[1]*2*d*d<<",\"nose_rays\":"<<f.noseRays
        <<",\"pressure_identity_error\":"<<error<<",\"wall_seconds\":"<<chrono::duration<double>(chrono::steady_clock::now()-begin).count()<<"\n}\n";
    check(meta&&forces&&obs&&plane&&res,"output failure");
    return 0;
}catch(exception &e){fprintf(stderr,"%s\n",e.what());return 1;}
