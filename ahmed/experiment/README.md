# Ahmed Body 风洞实测数据

数据由 H. Lienhart、S. Becker、C. Stoots 在埃尔朗根 LSTM 低速风洞取得，收录于 [ERCOFTAC Classic Collection Case 082](http://cfd.mace.manchester.ac.uk/ercoftac/doku.php?id=cases:case082)。原站以 HTTP 提供测量文件。若浏览器强制改用 HTTPS 而无法访问，可通过 [ERCOFTAC 官方入口](https://www.ercoftac.org/products_and_services/classic_collection_database/) 查看说明，或运行本目录的校验与下载脚本。

工况为 25° 尾部斜面、40 m/s 来流，空气运动黏度 1.5 × 10⁻⁵ m²/s。以 0.288 m 车高计，雷诺数为 768,000。试验段截面为 1.87 × 1.4 m，除地板外三侧开放。车身距地面 50 mm，圆柱支架直径 30 mm。详见[原始几何图](http://cfd.mace.manchester.ac.uk/ercoftac/lib/exe/fetch.php?media=figs:case082:cas82-geom.png)、[Lienhart 等的实验报告](http://cfd.mace.manchester.ac.uk/ercoftac/lib/exe/fetch.php?media=figs:case082:stab2000_nnfm.pdf)和 [Lienhart 与 Becker 的 SAE 论文](https://doi.org/10.4271/2003-01-0656)。

## 输入文件

`raw/` 内的文件保留原始字节与表头。25° 工况的局部文件名省略了原站的 `ahmed-25-` 前缀。以下四个文件供本案例直接使用。

| 文件 | 样本 | 物理含义 |
|---|---:|---|
| [ahmed-front-geo.dat](http://cfd.mace.manchester.ac.uk/ercoftac/lib/exe/fetch.php?media=cdata:case082:ahmed-front-geo.dat) | 20,000 | 车头圆角的四分之一曲面。原点在车头正中，三个坐标均用 mm，第三轴垂直原点距地面 194 mm。 |
| [xp080-yz.dat](http://cfd.mace.manchester.ac.uk/ercoftac/lib/exe/fetch.php?media=cdata:case082:ahmed-25-xp080-yz.dat) | 840 | 距车尾 80 mm 的横截面 |
| [xp200-yz.dat](http://cfd.mace.manchester.ac.uk/ercoftac/lib/exe/fetch.php?media=cdata:case082:ahmed-25-xp200-yz.dat) | 840 | 距车尾 200 mm 的横截面 |
| [xp500-yz.dat](http://cfd.mace.manchester.ac.uk/ercoftac/lib/exe/fetch.php?media=cdata:case082:ahmed-25-xp500-yz.dat) | 840 | 距车尾 500 mm 的横截面 |

三张横截面表来自激光多普勒测速（LDA）。前三列依次为实验坐标 x、y、z，分别表示车尾下游距离、相对中线的横向距离和离地高度，以 mm 计。第 4 至 6 列是对应的时均速度 U、V、W，以 m/s 计。第 7 列起为速度脉动统计。每面 35 个横向位置和 24 个高度，横向范围 −400 至 400 mm，高度范围 28 至 538 mm。以 y = 0 精确筛选出 24 个中线点，无须对实验数据做插值。

数值求解器内部使用 x 沿流向，y 向上，z 横向。故测点的数值位置按 (x, z, y) × 0.001 转为米，实验速度在数值轴上按 (U, W, V) 排列。对称半域需在镜像时将横向速度反号。轴向速度 U 保留负值。三平面上 U < 0 的实测点数依次为 82、0、0。测点间隔不均匀，对各点等权的误差仅代表采样点统计。

可选文件包括 `inlet-y000/200/400.dat` 三条热线入口剖面（分别为 0、200、400 mm 横向偏移，文件本身坐标单位为 m，x 从车头起算，z 从地面起算）、`press.dat` 的 433 个车尾表面压力系数测点，以及 `y000-whole.dat` 的纵向中线测量。下载这些文件仅便于进一步核对工况，不能据此推断计算已使用实测入口或校验了压力。此数据集不提供可直接使用的整车阻力系数。

## 复现

需要 Python 3 与 NumPy。从本目录执行，脚本只下载缺失文件，校验现有文件时不会覆盖内容。

```sh
python3 fetch.py           # 恢复默认的 4 个必要文件
python3 fetch.py --check   # 只离线校验
python3 fetch.py --all     # 包含 5 个可选文件
```

脚本用原站实测文件的 SHA-256 校验内容、行列数、测点位置和数量。三张横截面和纵向中线表还与[固定版本的镜像](https://github.com/yalcinkayaefe0/ahmed-body-cfd/tree/ad8d92ef223d9284567f7887bff44e2b78bdec87/data/ercoftac)逐字节核对，结果完全一致。镜像仅作原站不可达时的备选，校验标准相同。原站要求在发表使用数据的研究时引用原作者的成果。对外分享测试代码时，建议提供本说明和下载脚本，按原站条件另行获取测量文件。
