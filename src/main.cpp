// Run an F1 wind tunnel or empty-domain test.
#include "wall_stress.h"
#include <filesystem>
namespace fs = std::filesystem;
int main(int argc, char **argv) {
    int m = argc > 1 ? std::atoi(argv[1]) : 24;
    int steps = argc > 2 ? std::atoi(argv[2]) : 2700;
    float speed = argc > 3 ? std::atof(argv[3]) : 50;
    std::string dir = argc > 4 ? argv[4] : "scratch/run";
    bool empty = argc > 5 && std::string(argv[5]) == "empty";
    float C = argc > 6 ? std::atof(argv[6]) : .30f;
    if (m < 4 || m > 32 || m % 4 || steps < 1 || !(speed >= 10 && speed <= 100) || !(C > 0 && C <= .30f))
        return 1;
    fs::create_directories(dir);
    std::ofstream csv(dir + "/residuals.csv");
    if (!csv)
        return 3;
    csv << "step,t_s,rms_div_h_over_U,max_div_h_over_U,relative_flow_error,peak_ms\n";
    Flow f(m, speed, empty, C);
    wall::Walls wall(f, speed);
    f.project(0);
    f.report(0, csv);
    for (int s = 1; s <= steps; s++) {
        int parts = s <= 60 ? 2 : 1;
        if (s == 61)
            f.restart();
        float full = f.dt;
        f.dt = full / parts;
        for (int i = 0; i < parts; i++) {
            f.refine = s == steps && i == parts - 1;
            f.predict();
            wall.apply(f);
            f.project(f.step);
        }
        f.dt = full;
        if (s < 3 || s % 50 == 0 || s == steps)
            f.report(s, csv);
    }
    f.save(dir, steps);
    std::ofstream model(dir + "/model.json");
    model << "{\"version\":3,\"wall_law\":\"Werner-Wengle\",\"nu_molecular\":1.5e-5,\"road_speed\":"
          << speed << ",\"interior_jump\":0.08,\"wall_jump\":0}\n";
    return model && csv ? 0 : 3;
}
