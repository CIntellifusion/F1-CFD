# 依赖、数据与引用

## 实验数据

- 车头几何和速度参照来自 [ERCOFTAC Classic Collection 082](http://cfd.mace.manchester.ac.uk/ercoftac/doku.php?id=cases:case082)，由 H. Lienhart、S. Becker、C. Stoots 等测得。请参照原站的使用与引用要求及 [Lienhart 与 Becker 的论文](https://doi.org/10.4271/2003-01-0656)。[25° 下载及坐标约定](ahmed/experiment/README.md) 和 [35° 排列检查](ahmed/v3/holdout/README.md) 说明了来源、镜像与校验。
- 阻力系数取 [Meile 等，2011，图 4a 和 4b](https://www.akademiabaru.com/submit/index.php/cfdl/article/download/3333/2364/15357#page=5) 的零偏航实验。测力与测速来自不同风洞。
- 本包保留模拟预测、误差统计和研究图。原始测量表由下载脚本按需获取并通过 SHA-256 校验。重新生成的本地报告和纵向测点明细含实测值，转发前请核对原作者要求。
- 求解器为独立的 C++17 实现。数值方法参考见[壁面应力](ahmed/v3/README.md)和[部分开口面](ahmed/v4/README.md)。运行时无须 OpenFOAM。

## 软件

使用 [NumPy](https://numpy.org/)、[Pillow](https://python-pillow.org/) 做数值处理和绘图，[esbuild](https://esbuild.github.io/) 打包网页。可选的录屏步骤使用 [Playwright](https://playwright.dev/)、Chromium 和 FFmpeg。这些工具和系统字体需单独安装，遵循各自的许可。

项目页使用 [Archivo](https://github.com/Omnibus-Type/Archivo) 字体，版权归 The Archivo Project Authors 所有，遵循 [SIL Open Font License 1.1](site/fonts/OFL.txt)。

浏览器风洞内置 [Three.js](https://threejs.org/) 0.187.0。以下版权和许可适用于 Three.js。打包脚本也将对应的许可文本包含在独立风洞 HTML 内。

```text
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

```
