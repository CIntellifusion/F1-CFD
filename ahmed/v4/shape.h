#pragma once
// Physical coordinates use the ERCOFTAC drawing, in metres. Index the original
// triangulated nose by transverse bins to permit sub-face quadrature.
struct Ahmed {
    const Case &f;
    Nose raw;
    vector<vector<int>> bins=vector<vector<int>>(128*128);
    Ahmed(const Case &flow):f(flow){
        auto index=[&](int p,int b,int c){
            Point a=raw.a[p],u=raw.a[b],v=raw.a[c];
            for(int z=int(min({a.z,u.z,v.z})/2);z<=int(max({a.z,u.z,v.z})/2);z++)
            for(int y=int(min({a.y,u.y,v.y})/2);y<=int(max({a.y,u.y,v.y})/2);y++)
                bins.at(z*128+y).push_back(p*2+(b==p+201));
        };
        for(int i=0;i<19800;i++)if(i%200!=199){index(i,i+200,i+201);index(i,i+201,i+1);}
    }
    double front(double Y,double Z)const{
        double y=max(80.,Z*1000.),z=max(35.,abs(Y-.194)*1000.);
        if(y==80 && z==35)return 0;
        for(int code:bins[int(z/2)*128+int(y/2)]){
            int i=code/2;
            Point p=raw.a[i],b=raw.a[i+(code%2?201:200)],c=raw.a[i+(code%2?1:201)];
            double u=b.y-p.y,v=b.z-p.z,s=c.y-p.y,t=c.z-p.z;
            double det=u*t-v*s;
            if(abs(det)<1e-12)continue;
            double a=((y-p.y)*t-(z-p.z)*s)/det,g=(u*(z-p.z)-v*(y-p.y))/det;
            if(a>=-1e-7&&g>=-1e-7&&a+g<=1.0000001)return (p.x+a*(b.x-p.x)+g*(c.x-p.x))*.001;
        }
        return .100;
    }
    bool inside(double x,double y,double z)const{
        double X=(x-f.nx/2)*f.dx,Y=y*f.dx,Z=z*f.dx;
        if(Z>W/2||X>0||X< -L||Y>G+H)return false;
        if(Y<G)return (X+L-.202)*(X+L-.202)+(Z-.1635)*(Z-.1635)<=.015*.015 ||
                         (X+L-.672)*(X+L-.672)+(Z-.1635)*(Z-.1635)<=.015*.015;
        if(X< -L+.1)return X+L>=front(Y,Z);
        return Y<=f.baseHeight-X*tan(f.slant);
    }
    int kind(double x,double y,double)const{
        double X=(x-f.nx/2)*f.dx;
        return y*f.dx<G+f.dx && (abs(X+L-.202)<.045||abs(X+L-.672)<.045)?2:1;
    }
    void install(eb::Apertures& a,int sub=8)const{
        a.build(f.nx/2-int(ceil(L/f.dx))-2,f.nx/2+2,int(ceil((G+H)/f.dx))+1,int(ceil(W/2/f.dx))+1,*this,sub);
    }
};
