# F1 Wind Tunnel · F1 CFD

**交互式赛车风洞、数值方法与 Ahmed Body 实验验证**

[交互页面源码](site/index.html) · [V4 方法与实验](ahmed/v4/README.md) · [V3 壁面模型](ahmed/v3/README.md) · [测量来源和第三方许可](THIRD_PARTY.md)

![来自 V4 末帧速度场的赛车流线](site/media/poster.jpg)

这个项目用独立的 C++17 交错网格有限体积求解器研究简化单座赛车周围的气流。项目页提供中文和英文两种界面，支持拖动三维模型、在剖面上读数、比较两版流场和下载逐工况数据。数值离散参考了 OpenFOAM 的面通量与压力校正思路，运行时无须安装 OpenFOAM。

## 快速预览

使用 Git、Node.js 22、npm、Python 3.9 或更新版本和 Make。页面重建直接使用归档数据，无须编译求解器。Python 预览服务器仅监听本机，支持视频拖动。

```sh
git clone https://github.com/CIntellifusion/F1-CFD.git
cd F1-CFD
npm ci
make site
python3 site/serve.py
```

访问 [http://127.0.0.1:8000/](http://127.0.0.1:8000/)。也可以直接打开构建后的 `docs/index.html`。桌面浏览器推荐开启 WebGL 2。浏览器缺少 WebGL 2 时可查看静态画面、演示视频和剖面对比。单独构建离线风洞可执行 `make viewer`，输出为 `v4/output/F1-Wind-Tunnel.html`。

## 怎样读这些结果

赛车算例在 50 m/s 来流下使用固定车轮、移动地面和对称半域。全域网格 528 × 120 × 240，间距 26.67 mm。粒子沿 0.432 s 时刻的三维速度场运动。显示模型含网格未解析的细节。移动粒子仅表示此时的流向，无法还原随时间变化的湍流。

实测对照使用独立的 Ahmed 标准车体。40 m/s 来流下，每组在车后 80、200、500 mm 三个平面取 2,520 个点，按点等权比较时均轴向速度 U。表面阻力系数采用 0.112 m² 参考面积、压差及壁面剪切力，不含支柱直接载荷。阻力和测速来自不同风洞。

| 尾斜角与网格 | 实测 Cᴅ | Cᴅ，V2 → V3 → V4 | U 的 RMSE，V2 → V3 → V4（m/s） |
|---|---:|---:|---:|
| 25° · 10 mm | 0.299 | 0.56429 → 0.44635 → 0.30792 | 17.09 → 11.03 → 3.93 |
| 25° · 12 mm | 0.299 | 0.58964 → 0.47804 → 0.34232 | 17.96 → 10.91 → 4.92 |
| 25° · 15 mm | 0.299 | 0.62534 → 0.52508 → 0.32062 | 19.87 → 9.49 → 4.58 |
| 35° · 15 mm | 0.279 | 0.63150 → 0.52466 → 0.31789 | 18.00 → 5.40 → 5.05 |

25°、10 mm 时，V4 的阻力系数比实验高 2.98%。相较 V3，阻力绝对误差下降 93.95%，速度 RMSE 下降 64.40%。切换到 35°，80 mm 与 200 mm 两个截面的速度 RMSE 上升。25°、15 mm 短算例各跑两次，平均实耗由 22.26 s 升至 30.31 s。尚未证明网格独立性。Ahmed 的误差不能外推为 F1 实车精度。

[从 V2 到 V3](ahmed/v3/results/scores.csv) · [从 V3 到 V4](ahmed/v4/results/scores.csv) · [局部退化](ahmed/v4/results/regression.json) · [计算成本](ahmed/v4/results/timing.json)

## 目录

| 路径 | 作用 |
|---|---|
| [src/](src/) | C++17 有限体积求解器、多重网格、壁面律和部分开放面通量 |
| [v4/](v4/) | 赛车工况构建目标、可视化缓存、守恒记录及剖面 |
| [v3/data/](v3/data/) | 配对用的早期末帧统计与尾流剖面 |
| [ahmed/](ahmed/) | 实验数据下载与校验、三版预测、统计与验证脚本 |
| [web/](web/) | 独立风洞与项目页复用的三维几何、流线积分和剖面渲染 |
| [tools/](tools/) | 后处理、场压缩、视频、ParaView 导出和校验 |
| [tests/](tests/) | 冻结数据一致性、求解器和浏览器测试 |
| [site/](site/) | 双语项目页、对比剖面、静态构建和预览服务 |

## 验证与重新求解

`make check-data` 只需要 Python 标准库，用于离线核验冻结基线、得分、场元数据和抽样。数值重跑需 macOS Clang 或支持 OpenMP 的 Linux GCC、Python 依赖及中文绘图字体。建议使用虚拟环境。首次执行 Ahmed 单测、重评分或重算时，脚本从 ERCOFTAC 获取几何和实测表并检查 SHA-256。原始实测表未随包分发。

```sh
make check-data
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r requirements.txt
make smoke
make check-v4
```

`make check-v4` 执行边界算子测试、重评分与回归，生成本地报告 `ahmed/v4/Ahmed-V4.html`。下列命令会产生大型文件并可能覆盖现有结果。请在副本中按需执行。

```sh
make f1-v4                      # 重算 V4 赛车和离线风洞，需先 npm ci
make ahmed-v4                   # 重算四组 V4，和归档的 V3 对照
make timing                     # 短算例配对计时，单独运行
make -f v4/Makefile vti          # 从重算后的 V4 原始场生成 ParaView 文件
make pair-fields                # 保留归档，在 scratch 中重算 V3 和 V4
python3 site/slices.py --root scratch
```

## 页面、媒体和发布文件

[构建器](site/build.py) 从两份得分表按角度、网格与版本配对，交叉核验共有 V3 数值，再生成页面与统一 CSV。基准图表使用未舍入数据。归档流场、图表与影片描述本次固定工况，修改工况后需要一起更新素材与说明。

- [对比剖面](site/slices/provenance.json) 从两份原始场按相同坐标三线性插值，取三维速度模，色标在 80 m/s 饱和。网页风洞为压缩半域，显示缓存分辨率为 0.05 m/s 和 1 Pa。统计值取自压缩前的原始场。
- [30 秒演示](site/media/tour.mp4) 从 V4 全高清导出转码到 1280 × 720，保留中文标注和原时长。重新录制可在 `make f1-v4` 后执行 `make -f v4/Makefile film`，需要 Chromium 和 FFmpeg。封面直接由 `node site/posters.mjs` 从构建好的三维场景渲染。
- `make site` 将站点和运行时资源写入 `docs/`。页面的源码入口直接指向 [GitHub 仓库](https://github.com/CIntellifusion/F1-CFD)。使用静态托管时只需部署构建后的 `docs/`。当前构建不上传文件。
- 本地浏览器检查可运行 `node tests/site.mjs`。启动预览服务后还可运行 `node tests/site.mjs http://127.0.0.1:8000/` 检查 HTTP 视频定位。可用 `CHROME_PATH` 指定 Chrome，否则使用系统 Chrome 或 Playwright Chromium。
- 第三方软件、字体与实验来源详见 [THIRD_PARTY.md](THIRD_PARTY.md)。本项目尚未指定自有代码的开源许可证。
