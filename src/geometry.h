// Simplified symmetric F1 geometry. x downstream, y up, z from centre, in metres.
#pragma once
#include <cmath>
#include <algorithm>
struct Station {
    float x, base, top, radius;
};
inline float square(float x) { return x * x; }
template <size_t N> bool loft(float x, float y, float z, const Station (&s)[N], float inner = 0.f) {
    if (x < s[0].x || x > s[N - 1].x || z < inner)
        return false;
    for (size_t i = 1; i < N; i++)
        if (x <= s[i].x) {
            auto l = s[i - 1], r = s[i];
            float u = (x - l.x) / (r.x - l.x);
            float b = l.base + (r.base - l.base) * u, t = l.top + (r.top - l.top) * u;
            float w = l.radius + (r.radius - l.radius) * u;
            float a = (2 * y - b - t) / (t - b), d = std::max(0.f, (z - inner) / (w - inner));
            return square(a * a) + square(d * d) < 1;
        }
    return false;
}
inline bool car(float x, float y, float z) {
    if (z > 1 || y > 1.03f || x < -2.8f || x > 2.8f)
        return false;
    const Station hull[] = {{-2.72, .14, .21, .08}, {-2.4, .17, .32, .12}, {-1.75, .24, .45, .16},
                            {-1.22, .18, .53, .24}, {-.7, .1, .6, .31},    {-.3, .1, .61, .34},
                            {.15, .1, .6, .36},     {.52, .1, .66, .35},   {1.1, .1, .51, .26},
                            {1.7, .13, .39, .16},   {2.35, .23, .39, .1}};
    const Station cover[] = {{.28, .53, 1.01, .13},
                             {.55, .5, .98, .17},
                             {1.25, .34, .79, .1},
                             {1.85, .27, .6, .045},
                             {2.08, .27, .42, .025}};
    const Station pods[] = {{-.56, .29, .53, .52}, {-.38, .22, .59, .75}, {.02, .17, .57, .79},
                            {.52, .14, .47, .69},  {1, .14, .36, .55},    {1.45, .15, .28, .36},
                            {1.82, .16, .23, .24}};
    if (loft(x, y, z, hull) || loft(x, y, z, cover) || loft(x, y, z, pods, .19))
        return true;
    if (square(x - .06f) + square(y - .70f) + square(z) < square(.16f))
        return true;
    for (float axle : {-1.73f, 1.83f}) {
        float dx = x - axle;
        if (z > (axle < 0 ? .69f : .61f) && square(dx) + square(y - .36f) < square(.36f))
            return true;
        if (z < .77f && (std::abs(y - .29f) < .026f || std::abs(y - .42f) < .023f) &&
            std::abs(std::abs(dx) - (.76f - z) * .57f) < .04f)
            return true;
    }
    if (x >= -.95f && x < 2.4f) {
        float bottom = .075f + .155f * std::clamp((x - 1.4f), 0.f, 1.f);
        float width = .81f - .28f * std::clamp((x - 1.36f) / .14f, 0.f, 1.f);
        if (y > bottom && y < bottom + .068f && z < width)
            return true;
    }
    if (x < -2.26f && z < .94f) {
        float u = (x + 2.80f) / .54f;
        if (std::abs(y - (.105f + .126f * u * u)) < .037f || (z > .89f && y > .06f && y < .26f))
            return true;
    }
    if (x >= 2.26f && z < .615f) {
        float u = (x - 2.26f) / .54f;
        if (std::abs(y - (.717f + .204f * u * u)) < .048f || (z > .56f && y > .54f && y < .96f))
            return true;
        if (x < 2.48f && std::abs(z - .125f) < .035f && y > .24f && y < .74f)
            return true;
    }
    return false;
}
