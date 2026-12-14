# Lightweight CFD for an F1 Wind Tunnel.

**[打开交互风洞 · Live Demo](https://cintellifusion.github.io/F1-CFD/)**

**V3 · 交互式赛车风洞**　来流 50 m/s，移动地面，固定车轮。可以旋转车身、移动截面，读取局部流速和相对静压。

在 8 核 Apple M1 Pro 上，同一求解器的 240 步短算例从串行 **8.14 s** 降到并行 **3.61 s**，加速比 **2.26×**。两种模式各运行三次，取实际耗时中位数。六次流场输出逐字节相同。

[![V3 末帧速度场上的三维流线](site/media/poster.jpg)](https://cintellifusion.github.io/F1-CFD/)

## 本地运行

使用 Node.js 22 和 npm。仓库已包含交互所需的压缩流场，首次预览无需运行求解器。

```sh
git clone --depth 1 https://github.com/CIntellifusion/F1-CFD.git
cd F1-CFD
npm ci
npm run build
```

打开 `docs/index.html`，或用 `npm run preview` 访问 [本机预览](http://127.0.0.1:8000/)。三维视图需要 WebGL 2。进入风洞后用空格暂停，按 R 复位，在尾流截面拖动滑杆查看速度亏损。

## 复现计算

需要 Make、C++17、Python 3.9+ 和 NumPy。macOS 使用 Grand Central Dispatch，Linux 使用支持 OpenMP 的编译器。

```sh
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r requirements.txt
make smoke
make benchmark
make simulate
npm run build -- scratch/run
```

| 命令 | 计算内容 | 输出 |
| --- | --- | --- |
| `make smoke` | 检查均匀来流、对称性、质量守恒与流场编码 | 终端检查结果 |
| `make benchmark` | 264 × 60 × 120，240 步，对比串行与并行 | `scratch/timing.json` |
| `make simulate` | 528 × 120 × 240，2,700 步，计算至 0.432 s | `scratch/run/` |

计时包含进程启动、求解和写盘，排除编译与压缩。短算例加速比仅适用于这次测试。完整网格另计一次并行运行，含压缩约 165 秒。重算结果写入 `scratch/`，项目页保留上述原始计时。运行 `npm test` 可检查交互与中英文布局，若本机没有 Chrome，请先执行 `npx playwright install chromium`。

## 计算与验证

[求解器](src/main.cpp)使用交错网格有限体积法，在对称半域上[推进动量](src/flow.h)，用 [Werner–Wengle 壁面律](src/wall_stress.h)估计剪切力，再用[多重网格](src/multigrid.h)求解压力并校正面速度。[三维视图](site/tunnel.js)在末帧速度场上积分流线。车后 1 m 和 3 m 处，宽 2 m、高 1 m 窗口内的平均轴向速度分别为 26.32 和 36.58 m/s。

[四组 Ahmed Body 对照](data/ahmed.json)保留了独立算例的汇总结果。25° 斜背、10 mm 网格下，计算阻力系数为 0.44635，实测为 0.299，2,520 个测点的轴向速度 RMSE 为 11.03 m/s。这项验证显示模型仍高估阻力，无法据此推断 F1 实车精度。

项目页列有五篇主要论文。[OpenFOAM-13](https://github.com/OpenFOAM/OpenFOAM-13) 是面通量与压力校正的设计参考，三维渲染使用 [Three.js](https://github.com/mrdoob/three.js)。求解器独立运行。

[引用项目（BibTeX）](site/cite.bib) · [GitHub 引用信息](CITATION.cff) · [测量来源与第三方许可](THIRD_PARTY.md)
