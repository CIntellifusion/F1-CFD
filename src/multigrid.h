#pragma once
#include <algorithm>
#include <cmath>
#include <memory>
#include <vector>
#ifdef __APPLE__
#include <dispatch/dispatch.h>
#endif

using Field = std::vector<float>;
template <class F> void slices(int n, F func) {
#ifdef CFD_SERIAL
    for (int k = 1; k <= n; k++)
        func(k);
#else
    if (n < 12) {
        for (int k = 1; k <= n; k++)
            func(k);
        return;
    }
#ifdef __APPLE__
    dispatch_apply_f(n, dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), &func,
                     [](void *f, size_t k) { (*static_cast<F *>(f))(int(k) + 1); });
#else
#pragma omp parallel for schedule(static)
    for (int k = 1; k <= n; k++)
        func(k);
#endif
#endif
}

struct Grid {
    int nx, ny, nz, j, k, size;
    Grid(int x, int y, int z) : nx(x), ny(y), nz(z), j(x + 2), k(j * (y + 2)), size(k * (z + 2)) {}
    int idx(int x, int y, int z) const { return x + j * y + k * z; }
    template <class F> void rows(F f) const {
        slices(nz, [&](int z) {
            for (int y = 1; y <= ny; y++)
                f(idx(1, y, z));
        });
    }
    template <class F> void each(F f) const {
        rows([&](int m) {
            for (int i = m; i < m + nx; i++)
                f(i);
        });
    }
};

// A q = b, A = -div grad with zero conductance across solid faces.
// inv holds D^-1. Coarse faces use the sum of open areas / twice the spacing.
// Each aggregate carries the sum of its eight fine-grid residuals.
struct Poisson : Grid {
    Field ax, ay, az, inv, q, tmp, b;
    std::vector<unsigned char> regular;
    std::unique_ptr<Poisson> coarse;
    float weight;
    Poisson(int x, int y, int z, float w = 1)
        : Grid(x, y, z), ax(size), ay(size), az(size), inv(size), q(size), tmp(size), b(size),
          regular((y + 2) * (z + 2)), weight(w) {}
    template <class F> void blocks(F f) {
        auto &c = *coarse;
        slices(c.nz, [&](int z) {
            for (int y = 1; y <= c.ny; y++)
                for (int x = 1; x <= c.nx; x++)
                    f(idx(2 * x - 1, 2 * y - 1, 2 * z - 1), c.idx(x, y, z));
        });
    }
    void setup() {
        rows([&](int m) {
            bool full = true;
            for (int i = m; i < m + nx; i++) {
                float d = ax[i] + ay[i] + az[i] + ax[i - 1] + ay[i - j] + az[i - k];
                inv[i] = d > 0 ? 1.f / d : 0;
                if (i > m && i < m + nx - 1 && d != 6 * weight)
                    full = false;
            }
            regular[m / j] = full;
        });
        if (nz < 8 || nx % 2 || ny % 2 || nz % 2)
            return;
        coarse = std::make_unique<Poisson>(nx / 2, ny / 2, nz / 2, weight * 2);
        auto &c = *coarse;
        blocks([&](int i, int p) {
            c.ax[p] = .5f * (ax[i + 1] + ax[i + 1 + j] + ax[i + 1 + k] + ax[i + 1 + j + k]);
            c.ay[p] = .5f * (ay[i + j] + ay[i + j + 1] + ay[i + j + k] + ay[i + j + 1 + k]);
            c.az[p] = .5f * (az[i + k] + az[i + k + 1] + az[i + k + j] + az[i + k + j + 1]);
        });
        // The outlet ghost stays at the original physical location. For
        // coarse spacing H, its distance from the last centre is (H+h)/2.
        c.rows([&](int m) {
            int last = m + c.nx - 1;
            if (c.ax[last] > 0)
                c.ax[last] = c.weight * (2 * c.weight / (c.weight + 1));
        });
        c.setup();
    }
    inline float residual(int i) const {
        float v = q[i];
        return b[i] + ax[i] * (q[i + 1] - v) + ax[i - 1] * (q[i - 1] - v) + ay[i] * (q[i + j] - v) +
               ay[i - j] * (q[i - j] - v) + az[i] * (q[i + k] - v) + az[i - k] * (q[i - k] - v);
    }

    // No conductance or diagonal loads for regular interior rows. Handle the
    // first cell of each row separately (inlet, normal flux prescribed).
    template <bool residualOnly> void sweep(float omega) {
        const float gain = omega / (6 * weight);
        const float *__restrict a = q.data(), *__restrict rhs = b.data();
        float *__restrict out = tmp.data();
        rows([&](int m) {
            bool full = regular[m / j];
            int last = full ? m + 1 : m + nx;
            for (int i = m; i < last; i++) {
                float r = residual(i);
                out[i] = residualOnly ? r : a[i] + (omega * inv[i]) * r;
            }
            if (!full)
                return;
            int end = m + nx - 1;
            float edge = residual(end);
            out[end] = residualOnly ? edge : a[end] + (omega * inv[end]) * edge;
            for (int i = m + 1; i < end; i++) {
                float v = a[i];
                float lap = ((a[i + 1] - v) + (a[i - 1] - v)) + ((a[i + j] - v) + (a[i - j] - v)) +
                            ((a[i + k] - v) + (a[i - k] - v));
                float r = rhs[i] + weight * lap;
                out[i] = residualOnly ? r : v + gain * r;
            }
        });
        if (!residualOnly)
            q.swap(tmp);
    }
    // Lottes (2023), Eqs. 7-9. Gershgorin gives rho(D^-1 A)<=2.
    // At degree 2 the two real roots give two Richardson weights. This
    // factored form does not load a history vector for the second pass.
    void smooth() {
        sweep<false>(.5527864045f);
        sweep<false>(1.4472135955f);
    }
    // Solve on span{1[x=i]}. Transverse face fluxes cancel within
    // each yz plane. Z^T A Z is a weighted 1-D Laplacian, inverted by
    // forward flux accumulation and backward pressure integration.
    void planeCorrection() {
        if (ax[idx(nx, ny, nz)] == 0)
            return; // pure Neumann verification box
        std::vector<double> r(nx + 1), w(nx + 1);
        for (int z = 1; z <= nz; z++)
            for (int y = 1; y <= ny; y++) {
                int base = idx(0, y, z);
                for (int x = 1; x <= nx; x++) {
                    r[x] += residual(base + x);
                    w[x] += ax[base + x];
                }
            }
        double sum = 0, d = 0;
        for (int x = 1; x <= nx; x++) {
            sum += r[x];
            r[x] = w[x] > 0 ? sum / w[x] : 0;
        }
        for (int x = nx; x > 0; x--) {
            d += r[x];
            r[x] = d;
        }
        for (int z = 1; z <= nz; z++)
            for (int y = 1; y <= ny; y++) {
                int base = idx(0, y, z);
                for (int x = 1; x <= nx; x++)
                    q[base + x] += float(r[x]);
            }
    }
    void bottom() {
        planeCorrection();
        // Fourth-kind recurrence, using tmp as the previous iterate.
        for (int s = 1; s <= 16; s++) {
            const float momentum = s == 1 ? 0.f : (2 * s - 3.f) / (2 * s + 1.f);
            const float scale = (4 * s - 2.f) / (2 * s + 1.f);
            each([&](int i) {
                tmp[i] = q[i] + momentum * (q[i] - tmp[i]) + scale * inv[i] * residual(i);
            });
            q.swap(tmp);
        }
        planeCorrection();
    }
    // Additional smoothing near the vehicle and in its wake. Keep Dirichlet
    // values at the artificial patch boundary fixed in both work buffers.
    // Even degree returns the complete pressure in the original q buffer.
    void localSmooth() {
        const int yMax = ny * 3 / 5, zMax = nz * 3 / 5;
        for (int z = 1; z <= zMax + 1; z++)
            for (int y = 1; y <= yMax + 1; y++)
                if (y == yMax + 1 || z == zMax + 1) {
                    int i = idx(1, y, z);
                    std::copy_n(q.data() + i, nx, tmp.data() + i);
                }
        for (int t = 1; t <= 6; t++) {
            const float a = t == 1 ? 0.f : (2 * t - 3.f) / (2 * t + 1.f);
            const float gain = (4 * t - 2.f) / (2 * t + 1.f);
            slices(zMax, [&](int z) {
                for (int y = 1; y <= yMax; y++) {
                    int m = idx(1, y, z);
                    for (int i = m; i < m + nx; i++)
                        tmp[i] = q[i] + a * (q[i] - tmp[i]) + gain * inv[i] * residual(i);
                }
            });
            q.swap(tmp);
        }
    }
    void cycle() {
        if (!coarse) {
            bottom();
            return;
        }
        smooth();
        sweep<true>(0);
        auto &c = *coarse;
        blocks([&](int i, int p) {
            c.q[p] = 0.f;
            c.b[p] = tmp[i] + tmp[i + 1] + tmp[i + j] + tmp[i + j + 1] + tmp[i + k] + tmp[i + k + 1] +
                     tmp[i + k + j] + tmp[i + k + j + 1];
        });
        c.cycle();
        blocks([&](int i, int p) {
            // Reconstruct a locally linear correction with zero-mean slopes
            // over the eight children. Suppress slopes where faces are blocked.
            const float v = c.q[p];
            const float d = .98f * v, scale = .1225f / c.weight;
            float dx = scale * (c.ax[p] * (c.q[p + 1] - v) + c.ax[p - 1] * (v - c.q[p - 1]));
            float dy = scale * (c.ay[p] * (c.q[p + c.j] - v) + c.ay[p - c.j] * (v - c.q[p - c.j]));
            float dz = scale * (c.az[p] * (c.q[p + c.k] - v) + c.az[p - c.k] * (v - c.q[p - c.k]));
            q[i] += d - dz - dy - dx;
            q[i + 1] += d - dz - dy + dx;
            q[i + j] += d - dz + dy - dx;
            q[i + j + 1] += d - dz + dy + dx;
            q[i + k] += d + dz - dy - dx;
            q[i + k + 1] += d + dz - dy + dx;
            q[i + k + j] += d + dz + dy - dx;
            q[i + k + j + 1] += d + dz + dy + dx;
        });
        smooth();
    }
};
