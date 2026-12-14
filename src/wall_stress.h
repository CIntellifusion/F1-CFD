#pragma once
#include "flow.h"
// For stationary voxel solids and a flat translating road.
// Werner & Wengle, Turbulent Shear Flows 8 (1993), cell-average power law.
#include <array>
#include <cmath>
#include <vector>
#include <cassert>
namespace wall {
struct Law {
    float s; // nu/h
    explicit Law(float nuOverH) : s(nuOverH) { assert(s > 0); }
    // Magnitude of tau/rho divided by the tangential speed. R = |Ut| h/nu.
    // q = u_tau h/nu. R = integral from 0 to q of min(y+,A y+^B) dy+.
    float coefficient(float M) const {
        constexpr float A = 8.3f, B = 1.f / 7;
        static const float Rc = .5f * std::pow(A, 2.f / (1.f - B));
        float R = M / s;
        if (R <= Rc)
            return 2 * s;
        float x = ((1 - B) * Rc + (1 + B) * R) / A;
        float rt = std::sqrt(x);
        return (s * s / M) * (x * rt * std::sqrt(rt)); // x^(7/4)
    }
};
struct Sample {
    int hi, lo;
    // A single available face gets unit weight. A missing component contributes zero.
    Sample(int i, int d, const Field &mask) {
        hi = mask[i] ? i : 0;
        lo = mask[i - d] ? i - d : 0;
        if (!hi)
            hi = lo;
        if (!lo)
            lo = hi;
    }
    float get(const Field &f) const { return hi ? .5f * (f[hi] + f[lo]) : 0.f; }
    void add(Field &f, float delta) const {
        if (hi) {
            f[hi] += .5f * delta;
            f[lo] += .5f * delta;
        }
    }
};
struct Face {
    Sample a, b;
    int type;
};
struct Cut {
    int i;
    bool normal;
};
struct Walls {
    std::array<std::vector<Cut>, 3> cuts;
    std::array<std::vector<Face>, 3> faces;
    std::vector<Face> floor;
    float road;
    explicit Walls(const Flow &f, float roadSpeed = 0,
                   const std::vector<unsigned char> *material = nullptr)
        : road(roadSpeed) {
        int D[3] = {1, f.j, f.k};
        const Field *mask[3] = {&f.ax, &f.ay, &f.az};
        // Build the sparse wall operator once. Never cancel diffusion on free-slip mirrors.
        for (int z = 1; z <= f.nz; z++)
            for (int y = 1; y <= f.ny; y++)
                for (int x = 1; x <= f.nx; x++) {
                    int i = f.idx(x, y, z);
                    if (f.solid[i])
                        continue;
                    if (y == 1)
                        floor.push_back({{i, 1, f.ax}, {i, f.k, f.az}, 0});
                    for (int n = 0; n < 3; n++) {
                        int d = D[n], a = (n + 1) % 3, b = (n + 2) % 3;
                        for (int s : {-1, 1}) {
                            int j = i + s * d;
                            if (f.solid[j]) {
                                int kind = material ? (*material)[j] : 1;
                                faces[n].push_back({{i, D[a], *mask[a]}, {i, D[b], *mask[b]}, kind});
                            }
                            for (int l = 0; l < 3; l++) {
                                if ((*mask[l])[i] && (f.solid[j] || f.solid[j + D[l]]))
                                    cuts[l].push_back({i, l == n});
                            }
                        }
                    }
                }
    }
    // Apply immediately after Flow::momentum, before the pressure projection.
    // Return the x-component of total applied body and support shear / (rho h^2).
    std::array<double, 2> apply(Flow &f) const {
        const Field *e[] = {&f.eu, &f.ev, &f.ew};
        Field *out[] = {&f.u, &f.v, &f.w};
        const float lambda = f.dt / (f.alpha * f.h), nuH = f.nu / f.h;
        Law law(nuH);
        for (int l = 0; l < 3; l++) {
            const Field &a = *e[l];
            Field &u = *out[l];
            for (auto link : cuts[l]) {
                float v = a[link.i];
                // Keep the normal viscous gradient, leave the centered convective stencil intact.
                u[link.i] += lambda * v * ((link.normal ? 0.f : nuH) + .08f * std::abs(v));
            }
        }
        // Wall ghost values are reflected about U_road. Remove BOTH old wall terms.
        for (int z = 1; z <= f.nz; z++) {
            int start = f.idx(1, 1, z);
            for (int i = start; i < start + f.nx; i++) {
                float a = f.eu[i] - road, b = f.ew[i];
                f.u[i] += lambda * f.ax[i] * a * (2 * nuH + .32f * std::abs(a));
                f.w[i] += lambda * f.az[i] * b * (2 * nuH + .32f * std::abs(b));
            }
        }
        std::array<double, 2> shear{};
        auto stress = [&](const std::vector<Face> &list, int a, int b, float relative) {
            for (const Face &w : list) {
                float A = w.a.get(*e[a]) - (w.a.hi ? relative : 0.f), B = w.b.get(*e[b]);
                float c = law.coefficient(std::sqrt(A * A + B * B));
                float ta = c * A, tb = c * B;
                // The transpose of the interpolation spreads the stress. Wall work
                // in the relative frame is -c (A^2+B^2) per face.
                w.a.add(*out[a], -lambda * ta);
                w.b.add(*out[b], -lambda * tb);
                if (w.type)
                    shear[w.type - 1] += (a == 0 ? ta : b == 0 ? tb : 0.f);
            }
        };
        stress(floor, 0, 2, road);
        for (int n = 0; n < 3; n++)
            stress(faces[n], (n + 1) % 3, (n + 2) % 3, 0.f);
        return shear;
    }
};
} // namespace wall
