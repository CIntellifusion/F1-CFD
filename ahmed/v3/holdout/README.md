# Ahmed Body 35° 独立工况的尾流实测数据

下载脚本获取 35° 斜背、40 m/s 工况的风洞激光多普勒测速（LDA）结果。数据来自 S. Becker、H. Lienhart、C. Stoots 在埃尔朗根 LSTM 风洞开展的试验，见 [ERCOFTAC Classic Collection 第 082 例](http://cfd.mace.manchester.ac.uk/ercoftac/doku.php?id=cases:case082) 的 35° 测量表和 [Lienhart 与 Becker 的论文](https://doi.org/10.4271/2003-01-0656)。与 25° 案例相比，斜面长度保持 222 mm。风洞来流、几何定义、坐标轴与测量方法见[实验说明](../../experiment/README.md)。本组数据来自同一试验项目的另一斜背角，可检验模型对角度变化的响应。

| 距车尾 | 原站下载 | 实测点数 | 时均 U < 0 的点数 |
|---|---|---:|---:|
| 80 mm | [xp080-yz.dat](http://cfd.mace.manchester.ac.uk/ercoftac/lib/exe/fetch.php?media=cdata:case082:ahmed-35-xp080-yz.dat) | 840 | 148 |
| 200 mm | [xp200-yz.dat](http://cfd.mace.manchester.ac.uk/ercoftac/lib/exe/fetch.php?media=cdata:case082:ahmed-35-xp200-yz.dat) | 840 | 96 |
| 500 mm | [xp500-yz.dat](http://cfd.mace.manchester.ac.uk/ercoftac/lib/exe/fetch.php?media=cdata:case082:ahmed-35-xp500-yz.dat) | 840 | 0 |

本地文件保留原始字节，名称省略了原站的 `ahmed-35-` 前缀。每行 18 列。前三列 x、y、z 分别为车尾下游距离、横向位置和离地高度，单位 mm。第 4 至 6 列 U、V、W 为对应方向的时均有符号速度，单位 m/s。其余列记录脉动统计。每个截面包含 35 个横向位置和 24 个高度。

**必须按测点坐标匹配。** 35° 原表按 y 从 +400 mm 到 −400 mm 排列，每个 y 下的 z 从 28 mm 到 538 mm 递增。25° 原表按 y 递增。直接逐行相减会混淆左右两侧。脚本的 `aligned()` 提供按 x、y、z 依次升序排列的 2,520 × 18 数组。经逐点核对，排序后的三列坐标与 25° 基准测站完全相同，无需在两个实验之间插值。排序仅对内存中的副本生效。

## 复现检查

在本目录运行以下命令，需要 Python 3 与 NumPy。下载脚本从原站按需获取缺失文件，核对 SHA-256、形状、有限性、测站和排列顺序，保留已有数据。原站通过 HTTP 提供文件。使用这些数据发表研究时应引用原作者的工作。

```sh
python3 fetch.py
python3 fetch.py --check
```

以下示例按与基准求解器相同的升序读取数据，保留原始单位。比较其他顺序的计算结果时，需再核对预测文件中的 x、y、z 三列。

```python
from fetch import aligned
samples = aligned()
xyz_mm = samples[:, :3]
U_ms = samples[:, 3]
```
