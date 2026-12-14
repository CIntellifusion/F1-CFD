#pragma once
// Three-dimensional finite-volume wind tunnel. Velocities live on faces.
// Scaled pressure q = p dt/(alpha rho h), alpha is the one-leg coefficient.
#include "geometry.h"
#include "multigrid.h"
#include <array>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iomanip>
#include <limits>
#include <string>

struct Flow : Poisson {
    float h, xmin, U, rho = 1.225f, nu = 1.5e-5f, dt;
    // u,v,w at time n; un,vn,wn hold time n-1 until overwritten with the
    // predictor. eu,ev,ew are the extrapolated data for flux evaluation.
    Field solid, u, v, w, un, vn, wn, eu, ev, ew;
    bool empty;
    float beta = .16f, alpha = 1;
    int step = 0, updates = 0, cyclesDone = 0;
    bool refine = false;
    float pressureDt = 0;
    void restart() {
        step = 0;
        eu = u;
        ev = v;
        ew = w;
    }
    Flow(int m, float speed, bool test, float courant)
        : Poisson(22 * m, 5 * m, 5 * m), h(.64f / m), xmin(-5.12f), U(speed), dt(courant * h / U),
          solid(size), u(size), v(size), w(size), un(size), vn(size), wn(size), eu(size), ev(size),
          ew(size), empty(test) {
        for (int z = 1; z <= nz; z++)
            for (int y = 1; y <= ny; y++)
                for (int x = 1; x <= nx; x++)
                    solid[idx(x, y, z)] =
                        !empty && car(xmin + (x - .5f) * h, (y - .5f) * h, (z - .5f) * h);
        for (int z = 1; z <= nz; z++)
            for (int y = 1; y <= ny; y++)
                for (int x = 1; x <= nx; x++) {
                    int i = idx(x, y, z);
                    ax[i] = !solid[i] && !solid[i + 1];
                    ay[i] = y < ny && !solid[i] && !solid[i + j];
                    az[i] = z < nz && !solid[i] && !solid[i + k];
                    u[i] = U * ax[i];
                }
        setup();
    }
    void boundaries() {
        for (int z = 1; z <= nz; z++)
            for (int y = 1; y <= ny; y++) {
                int a = idx(0, y, z), f = a + nx;
                eu[a] = U;
                ev[a] = ew[a] = 0;
                eu[f + 1] = eu[f];
                ev[f + 1] = ev[f];
                ew[f + 1] = ew[f];
            }
        for (int z = 1; z <= nz; z++)
            for (int x = 1; x <= nx; x++) {
                int a = idx(x, 0, z), f = a + ny * j;
                eu[a] = 2 * U - eu[a + j];
                ew[a] = -ew[a + j];
                eu[f + j] = eu[f];
                ew[f + j] = ew[f];
            }
        for (int y = 1; y <= ny; y++)
            for (int x = 1; x <= nx; x++) {
                int a = idx(x, y, 0), f = a + nz * k;
                eu[a] = eu[a + k];
                ev[a] = ev[a + k];
                eu[f + k] = eu[f];
                ev[f + k] = ev[f];
            }
    }
    // Conservative centered MAC flux. Neighbouring control volumes use
    // identical face fluxes. The viscous term uses the same face gradient.
    inline float flux(float a, float b, float speed) const {
        // Nonlinear face dissipation. On a smooth field the added kinematic
        // viscosity 0.08 h |delta f| is O(h^2), unlike fixed upwinding.
        float diff = a - b;
        return .5f * speed * (a + b) + (nu / h + .08f * std::abs(diff)) * diff;
    }
    __attribute__((always_inline)) inline float divergence(const Field &f, int i, int d) const {
        float a = f[i];
        return flux(a, f[i + 1], .5f * (eu[i] + eu[i + d])) -
               flux(f[i - 1], a, .5f * (eu[i - 1] + eu[i - 1 + d])) +
               flux(a, f[i + j], .5f * (ev[i] + ev[i + d])) -
               flux(f[i - j], a, .5f * (ev[i - j] + ev[i - j + d])) +
               flux(a, f[i + k], .5f * (ew[i] + ew[i + d])) -
               flux(f[i - k], a, .5f * (ew[i - k] + ew[i - k + d]));
    }
    // Verstappen & Veldman (2003), Eq. 43. The first step uses Euler.
    void momentum() {
        ++step;
        ++updates;
        alpha = step == 1 ? 1.f : .5f + beta;
        const float history = (1 - alpha) / alpha, scale = dt / (h * alpha);
        rows([&](int m) {
            float *__restrict x = un.data(), *__restrict y = vn.data(), *__restrict z = wn.data();
            for (int i = m; i < m + nx; i++) {
                x[i] = ax[i] * (u[i] + history * (x[i] - u[i]) - scale * divergence(eu, i, 1));
                y[i] = ay[i] * (v[i] + history * (y[i] - v[i]) - scale * divergence(ev, i, j));
                z[i] = az[i] * (w[i] + history * (z[i] - w[i]) - scale * divergence(ew, i, k));
            }
        });
        u.swap(un);
        v.swap(vn);
        w.swap(wn);
    }
    void predict() {
        boundaries();
        momentum();
    }
    void solvePressure(int s) {
        each([&](int i) { b[i] = (u[i - 1] - u[i]) + (v[i - j] - v[i]) + (w[i - k] - w[i]); });
        if (s == 0 || s == 1)
            std::fill(q.begin(), q.end(), 0.f);
        int cycles = s == 0 ? 40 : s == 1 ? 12 : s < 10 ? 3 : 1;
        pressureDt = dt;
        for (int a = 0; a < cycles; a++)
            cycle();
        cyclesDone += cycles;
        if (s >= 10)
            localSmooth();
        // Re-converge the saved field. A looser in-step projection is
        // reported separately in residuals.csv, not hidden by this step.
        if (refine) {
            for (int more = 0; more < 12; more++) {
                double ss = 0;
                for (int z = 1; z <= nz; z++)
                    for (int y = 1; y <= ny; y++)
                        for (int x = 1; x <= nx; x++) {
                            float r = residual(idx(x, y, z));
                            ss += double(r) * r;
                        }
                if (ss < 1.e-14 * nx * ny * nz * U * U)
                    break;
                cycle();
                cyclesDone++;
            }
        }
    }
    void correct(int s) {
        const float f = s ? beta : 0;
        each([&](int i) {
            u[i] += ax[i] * (q[i] - q[i + 1]);
            v[i] += ay[i] * (q[i] - q[i + j]);
            w[i] += az[i] * (q[i] - q[i + k]);
            eu[i] = u[i] + f * (u[i] - un[i]);
            ev[i] = v[i] + f * (v[i] - vn[i]);
            ew[i] = w[i] + f * (w[i] - wn[i]);
        });
    }
    void project(int s) {
        double tot = 0;
        for (int z = 1; z <= nz; z++)
            for (int y = 1; y <= ny; y++)
                tot += u[idx(nx - 1, y, z)];
        float shift = U - tot / (ny * nz);
        for (int z = 1; z <= nz; z++)
            for (int y = 1; y <= ny; y++) {
                int i = idx(0, y, z);
                u[i] = U;
                u[i + nx] = u[i + nx - 1] + shift;
            }
        solvePressure(s);
        correct(s);
    }
    std::array<float, 4> sample(int i, float sign = 1) const {
        return {.5f * (u[i] + u[i - 1]), .5f * (v[i] + v[i - j]), sign * .5f * (w[i] + w[i - k]),
                solid[i] ? std::numeric_limits<float>::quiet_NaN()
                         : q[i] * (rho * h * alpha / pressureDt)};
    }
    void report(int s, std::ofstream &csv) {
        double e = 0, peak = 0, flow = 0, maxdiv = 0;
        int n = 0;
        for (int z = 1; z <= nz; z++)
            for (int y = 1; y <= ny; y++) {
                flow += u[idx(nx, y, z)];
                for (int x = 1; x <= nx; x++) {
                    int i = idx(x, y, z);
                    if (solid[i])
                        continue;
                    double d = std::abs((u[i] - u[i - 1]) + (v[i] - v[i - j]) + (w[i] - w[i - k])) / U;
                    maxdiv = std::max(maxdiv, d);
                    e += d * d;
                    n++;
                    auto a = sample(i);
                    peak = std::max<double>(peak, square(a[0]) + square(a[1]) + square(a[2]));
                }
            }
        double err = std::abs(flow / (ny * nz * U) - 1);
        peak = std::sqrt(peak);
        e = std::sqrt(e / n);
        printf("%5d  t=%.5fs  rms(div*h/U)=%.3g  max=%.3g  Qerr=%.3g  peak=%.2f\n", s, s * dt, e, maxdiv,
               err, peak);
        fflush(stdout);
        csv << s << "," << s * dt << "," << e << "," << maxdiv << "," << err << "," << peak << std::endl;
        if (!std::isfinite(e) || peak > 4 * U)
            std::exit(2);
    }
    void save(const std::string &dir, int s) {
        std::ofstream desc(dir + "/field.json");
        desc << std::setprecision(9) << "{\n  \"nx\":" << nx << ",\"ny\":" << ny << ",\"nz\":" << nz * 2
             << ",\"h\":" << h << ",\"origin\":[" << xmin << ",0," << -h * nz << "],\n  \"Uin\":" << U
             << ",\"rho\":" << rho << ",\"nuEff\":" << nu << ",\"dt\":" << dt << ",\"steps\":" << s
             << ",\"time\":" << s * dt << ",\"updates\":" << updates << ",\"vCycles\":" << cyclesDone
             << ",\"jumpCoeff\":0.08,\"cyclesPerStep\":" << 1 << ",\"localDegree\":" << 6
             << ",\"beta\":" << beta
             << ",\"pressureTime\":" << (s * dt - (1 - (step == 1 ? 0.f : beta)) * pressureDt)
             << ",\"empty\":" << (empty ? "true" : "false") << "\n}\n";
        std::ofstream out(dir + "/field.bin", std::ios::binary);
        for (int z = 1 - nz; z <= nz; z++)
            for (int y = 1; y <= ny; y++)
                for (int x = 1; x <= nx; x++) {
                    auto a = sample(idx(x, y, z <= 0 ? 1 - z : z), z <= 0 ? -1 : 1);
                    out.write(reinterpret_cast<char *>(a.data()), 16);
                }
        if (!out || !desc)
            std::exit(3);
    }
};
