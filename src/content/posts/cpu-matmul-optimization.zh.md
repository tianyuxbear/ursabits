---
title: "从零实现高性能 CPU 矩阵乘法：逼近 OpenBLAS 的优化之路"
pubDatetime: 2025-12-28T10:16:05Z
featured: true
draft: false
lang: "zh"
category: "Tech/HPC/CPU"
tags:
  - HPC
  - SIMD
  - OpenMP
  - OpenBLAS
  - GEMM
ogImage: "../../assets/images/matmul-cpu/matmul-cpu.jpg"
description: "从零实现高性能 AVX-512 CPU 矩阵乘法（GEMM）：结合 SIMD、BLIS 多级缓存分块、数据打包、14×32 寄存器微内核与 OpenMP 并行，在单核达到 OpenBLAS 的 82.4%，24 核并行超越 OpenBLAS 6%。"
---

![CPU 矩阵乘法优化之路](../../assets/images/matmul-cpu/matmul-cpu.jpg)

在大模型推理引擎开发中，矩阵乘法（GEMM）是最核心的计算密集型算子。虽然可以直接调用 OpenBLAS、MKL 等成熟库，但在实际工程中常会遇到三类诉求：

1. **部署体积**：OpenBLAS 等通用库动辄数十 MB，会显著增大轻量推理引擎的分发体积；
2. **线程资源竞争**：BLAS 内部维护独立线程池，与外部 OpenMP 混用时容易出现过度订阅与上下文切换开销；
3. **底层理解**：手写高性能 GEMM 是贯通 SIMD、缓存层次、流水线调度与多核并行的最佳实践。

本文记录了在 AVX-512 平台上从零实现高性能 CPU 矩阵乘法的完整演进过程：最终**单核达到 OpenBLAS 的 82.4%**，**24 核并行超越 OpenBLAS 6%**。完整源码与基准测试见 [github.com/tianyuxbear/matmul-cpu](https://github.com/tianyuxbear/matmul-cpu)。

**问题定义：**

$$
C = AB^T + C, \quad A \in \mathbb{R}^{M \times K}, \quad B \in \mathbb{R}^{N \times K}, \quad C \in \mathbb{R}^{M \times N}
$$

所有矩阵均为 **行主序（Row-Major）** 存储。

**测试环境：**

```bash
CPU:             Intel Xeon Silver 4310 @ 2.10GHz (Turbo: 3.30GHz)
Sockets:         2
Cores/Socket:    12
Physical Cores:  24

Cache (per core):
  L1d:           48 KiB
  L2:            1.25 MiB
  L3:            18 MiB (shared)

ISA Extensions:  AVX, AVX2, AVX-512 (F/DQ/BW/VL/VNNI/VBMI/VBMI2)
```

**理论峰值性能[^1]：**

```plaintext
FP32 峰值 FLOPS = 频率 × FMA 端口数 × 每 FMA 操作数 × SIMD 宽度
                = 2.10 GHz × 2 × 2 × 16 = 134.4 GFLOPS/core（基频）
                = 3.30 GHz × 2 × 2 × 16 = 211.2 GFLOPS/core（单核最大睿频）
```

**理论峰值内存带宽[^1]：**

```plaintext
理论峰值内存带宽 = 内存传输速率 × 内存通道数 × 每通道位宽
                = 2667 MT/s × 8 × 8 Bytes
                ≈ 170.7 GB/s（单 Socket，12 核共享）
                ≈ 341.4 GB/s（双 Socket）
```

**最终性能对比：**

> [!info]
> 测试规模 $M = N = K = 4096$，2 轮预热（warmup）+ 10 轮正式计时（benchmark）。

| 配置  | 实现     | Peak GFLOPS | Avg GFLOPS | vs OpenBLAS |
| ----- | -------- | ----------- | ---------- | ----------- |
| 单核  | 本文实现 | 110.74      | 109.37     | 82.4%       |
| 单核  | OpenBLAS | 132.88      | 132.62     | —           |
| 24 核 | 本文实现 | 2010.61     | 1909.40    | **106%**    |
| 24 核 | OpenBLAS | 1914.91     | 1796.69    | —           |

## 第一部分：理论基础

### 1.1 Roofline 模型：计算瓶颈 vs 访存瓶颈

![Roofline 模型](../../assets/images/matmul-cpu/roofline.png)

Roofline 模型用三个指标刻画硬件上限与算子瓶颈[^2]：

- **算力上限** $\pi$：硬件每秒最多能完成的浮点运算数，单位 `FLOPS`（或 `FLOP/s`）。

$$
\pi: \text{Maximum FLOPs Per Second}
$$

- **带宽上限** $\beta$：硬件每秒最多能完成的内存数据交换量，单位 `Byte/s`。

$$
\beta: \text{Maximum Memory Access Per Second}
$$

- **计算强度拐点** $I_{\max}$：两者之比，表示要打满硬件算力、每字节内存访问至少需要支撑多少次浮点运算，单位 `FLOPs/Byte`。

$$
I_{\max} = \frac{\pi}{\beta}
$$

> 注：这里的“内存”泛指主存层次：在 CPU 上是 DRAM，在 GPU 上则是显存（HBM/GDDR）[^2]。

### 1.2 朴素实现的瓶颈分析

```cpp
/* Naive reference implementation for correctness testing (single-threaded)
 * Operation: C = A * B^T + C
 * Dimensions:
 *   C: [M, N]
 *   A: [M, K]
 *   B: [N, K]
 * Layout:
 *   Matrices A, B, and C are stored in row-major order.
 */
void matmul_ref(const float *A, const float *B, float *C, size_t M, size_t N, size_t K) {
    for (size_t i = 0; i < M; ++i) {
        for (size_t j = 0; j < N; ++j) {
            float sum = 0.0f;
            for (size_t k = 0; k < K; ++k) {
                // A[i][k] * B[j][k] (Accessing B as N*K row-major)
                sum += A[i * K + k] * B[j * K + k];
            }
            C[i * N + j] += sum;
        }
    }
}
```

**计算量与访存量分析：**

```plaintext
计算 C[M, N] 中每个元素 C[i, j]：
  • 读取：A[i, 0:K]（K 个 float）+ B[j, 0:K]（K 个 float）
  • 计算：K 次乘法 + K 次加法

总计算量 = 2MNK FLOPs

最坏访存量（无缓存复用）：
  • 读 A：M × N × K × 4 bytes
  • 读 B：M × N × K × 4 bytes
  • 写 C：M × N × 4 bytes
  = (2MNK + MN) × 4 bytes ≈ 8MNK bytes

计算访存比 = 2MNK / 8MNK = 0.25 FLOPs/Byte
```

**与硬件 Roofline 拐点对比：**

```plaintext
单 Socket 理论带宽 ≈ 170.7 GB/s
单核基频峰值算力   ≈ 134.4 GFLOPS

Roofline 拐点 = 134.4 / 170.7 ≈ 0.79 FLOPs/Byte

朴素实现：0.25 FLOPs/Byte < 0.79 FLOPs/Byte → 深陷 Memory-Bound 区域
```

| 瓶颈           | 根因                             | 性能影响                      |
| -------------- | -------------------------------- | ----------------------------- |
| 计算访存比过低 | 缺少数据复用，元素反复从主存加载 | 受限于内存带宽                |
| 无 SIMD 向量化 | 标量逐元素计算                   | 浪费 AVX-512 的 16 路并行算力 |
| 缺少指令级并行 | `sum` 存在循环携带依赖           | FMA 流水线空转停顿            |

**理想访存下界：**

```plaintext
若每个输入/输出元素只从主存访问一次：
  计算量 = 2MNK
  访存量 = (MK + NK + 2MN) × 4 bytes

当 M = N = K 时：
  计算量 = 2N³
  访存量 = 16N² bytes
  计算访存比 = 2N³ / 16N² = N / 8 FLOPs/Byte → O(N)
```

**优化核心目标**：通过多级分块、打包和寄存器复用，把计算访存比从 `0.25` 拉升至接近 $O(N)$，让内核从 **Memory-Bound** 跨越拐点进入 **Compute-Bound**。

## 第二部分：优化路线全景

```plaintext
Level 0  朴素三重循环（正确性基线）
Level 1  SIMD 向量化（AVX2 / AVX-512）              → 6 ~ 7 GFLOPS
Level 2  2D Loop Tiling（基础循环分块）              → ~20 GFLOPS
Level 3  多级缓存分块 + 数据打包 + 14×32 寄存器微内核 → ~110 GFLOPS（OpenBLAS 的 82.4%）
Level 4  OpenMP 多线程并行（24 核）                 → ~1909 GFLOPS（超越 OpenBLAS 6%）
```

其中 **Level 3** 是单核性能跃升的关键，由三项技术协同构成：

- **Multi-level cache blocking**：依据 L1/L2/L3 容量设计分块参数（`MC`、`NC`、`KC`），精确控制数据块驻留层级；
- **Data packing**：将分块数据重排为连续布局，最大化 cache line 利用率与硬件预取命中率；
- **Register blocking**：构建 `14×32` 外积微内核，将累加器常驻 ZMM 寄存器，消除循环依赖。

**早期基线演进（单核，$4096^3$）：**

| Kernel           | 说明                   | Peak GFLOPS | Avg GFLOPS |
| ---------------- | ---------------------- | ----------- | ---------- |
| `core_v1_avx2`   | AVX2 向量化内层点积    | 6.42        | 6.35       |
| `core_v2_avx512` | AVX-512 向量化内层点积 | 7.12        | 7.07       |
| `core_v3_block`  | 简单 2D 循环分块       | 19.74       | 19.73      |

> 注意：从 AVX2 升到 AVX-512 仅提升约 11%，原因正是内核此时仍受限于内存带宽；在访存模式改善前，单方面加宽算力收益甚微。

**基线源码：**

- `core_v1_avx2`：[matmul_v1_av2.cpp](https://github.com/tianyuxbear/matmul-cpu/blob/master/src/core/matmul_v1_av2.cpp)
- `core_v2_avx512`：[matmul_v2_avx512.cpp](https://github.com/tianyuxbear/matmul-cpu/blob/master/src/core/matmul_v2_avx512.cpp)
- `core_v3_block`：[matmul_v3_avx512_block.cpp](https://github.com/tianyuxbear/matmul-cpu/blob/master/src/core/matmul_v3_avx512_block.cpp)

> [!info]
>
> - SIMD 通过单指令并行处理 8/16 个 `float` 提升计算吞吐；
> - 分块的本质是缩小工作集，让数据停留在更高速的缓存层级中完成多次复用后再被换出。

## 第三部分：为什么基础分块有效

### 3.1 朴素循环的缓存抖动

```cpp
// 假设 M = N = K = 1024
for (int i = 0; i < M; i++) {       // 1024 次
    for (int j = 0; j < N; j++) {   // 1024 次
        dot_product(A[i], B[j]);    // 每次读取 K = 1024 个元素
    }
}
```

| 矩阵   | 单次内层读取 | 总调用次数   | 总读取元素量 |
| ------ | ------------ | ------------ | ------------ |
| `A[i]` | $K$ 个元素   | $M \times N$ | $MNK$        |
| `B[j]` | $K$ 个元素   | $M \times N$ | $MNK$        |

```plaintext
i = 0:
  j = 0:    读 A[0], B[0]
  j = 1:    读 A[0], B[1]   ← A[0] 复用，但 B 持续冲刷缓存
  ...
  j = 1023: 读 A[0], B[1023]

i = 1:
  j = 0:    读 A[1], B[0]   ← B[0] 早已被踢出缓存，必须重读主存
```

由于整个 B 矩阵无法装入缓存，B 的每一行都要从主存重复加载 $M$ 次。

### 3.2 2D 分块带来的流量缩减

```cpp
#define TILE 16

for (int i0 = 0; i0 < M; i0 += TILE) {           // 遍历 A 的行块
    for (int j0 = 0; j0 < N; j0 += TILE) {       // 遍历 B 的行块
        // 计算 C[i0:i0+TILE, j0:j0+TILE]
        for (int i = i0; i < i0 + TILE; i++) {
            for (int j = j0; j < j0 + TILE; j++) {
                C[i][j] = dot_product(A[i], B[j]);
            }
        }
    }
}
```

以 $M = N = K = 1024$、`TILE = 16`（FP32，4 字节）为例对比主存流量：

- **朴素版本**：A 与 B 各读取 $1024^3 \times 4 = 4\text{ GB}$，总计 **8 GB**。
- **分块版本**：
  - 处理一个 `16×16` 子块需 A 的 16 行（64 KB）+ B 的 16 行（64 KB）= **128 KB**，可完整驻留 L2 Cache；
  - 全部 $(1024/16)^2 = 4096$ 个子块中，A 和 B 每行仅被重读 $1024/16 = 64$ 次；
  - 总流量：$2 \times 1024 \times 1024 \times 64 \times 4 =$ **512 MB**，相较朴素版**下降 16 倍**（恰好等于 `TILE`）。

```plaintext
朴素版本（缓存频繁失效）：
  t1: Cache = [A[0], B[0], B[1], ...]
  t2: Cache = [A[0], B[100], B[101], ...]  ← B[0..99] 被驱逐
  t3: Cache = [A[1], B[0], B[1], ...]      ← B[0] 被迫重读

分块版本（工作集驻留缓存）：
  子块 (0, 0): Cache = [A[0:16], B[0:16]]  ← 一次加载，256 次点积全部命中
  子块 (0, 1): Cache = [A[0:16], B[16:32]] ← A[0:16] 已在缓存，仅加载新 B
```

| 分块收益         | 机制                            |
| ---------------- | ------------------------------- |
| 缓存命中率提升   | 工作集缩小至可驻留 L2，避免抖动 |
| 内存带宽压力降低 | 主存传输量下降 `TILE` 倍        |
| 计算访存比提升   | 单位字节数据支撑更多浮点运算    |

> [!success]
> 这一思想在 GPU 上更加关键：通过分块将数据从高延迟 Global Memory 显式搬运至片上 Shared Memory 复用，正是高性能 CUDA GEMM 优化的核心基石。

## 第四部分：寄存器分块与微内核设计

仅做 2D 分块只能达到约 20 GFLOPS，因为内层仍在反复读写缓存并受限于标量/内积累加依赖。要逼近算力峰值，需要采用 BLIS 风格的**外积寄存器微内核（micro-kernel）**[^3]。

### 4.1 寄存器资源与分块推导

AVX-512 提供 **32 个 512-bit ZMM 寄存器**，每个可装 16 个 `float`。设微内核计算输出矩阵 `C` 的一个 $M_R \times N_R$ 子块（行主序存储要求 $N_R$ 为 16 的整数倍，便于整向量读写 `C[MR, NR]`）：

- `C` 累加器：$M_R \times (N_R / 16)$ 个 ZMM
- `A` 广播寄存器：1 个 ZMM
- `B` 向量寄存器：$N_R / 16$ 个 ZMM

寄存器总数约束：

$$
\frac{N_R}{16} \cdot M_R + \frac{N_R}{16} + 1 \le 32
$$

| 候选配置       | C 寄存器 | A   | B   | 富余 | 总计 | 每 K 步 FMA 数 |
| -------------- | -------- | --- | --- | ---- | ---- | -------------- |
| `MR=30, NR=16` | 30       | 1   | 1   | 0    | 32   | 30             |
| `MR=14, NR=32` | 28       | 1   | 2   | 1    | 32   | 28             |

### 4.2 为什么 `14×32` 优于 `30×16`？

虽然 `30×16` 单步 FMA 数略高，但实测 `14×32` 明显更快，原因有二：

#### a. 广播与 FMA 吞吐更均衡

对比每次 K 迭代的指令比例（Broadcast / FMA / Load 次数精确对应内核指令，具体端口延迟因微架构略有差异）：

- **`30×16`**：30 次 Broadcast、30 次 FMA、1 次 Load；Broadcast 与 FMA 比为 `1:1`，单端口广播压力大，且寄存器零富余易发生溢出（spill）；
- **`14×32`**：14 次 Broadcast、28 次 FMA、2 次 Load；每次广播支撑 **2 条 FMA**（比例 `1:2`），正好匹配双 FMA 端口的发射吞吐，且保留 1 个富余寄存器避免溢出。

#### b. Cache Line 对齐更规整

- **`14×32`**：每次读取 32 个 `float` 的 B = 128 bytes = **2 条完整 cache line**；
- **`30×16`**：每次需读 30 个 `float` 的 A = 120 bytes，跨 2 条 cache line 且利用率不如 `14×32` 规整。

### 4.3 微内核实现

```cpp
/**
 * @brief The Core FMA Loop.
 * Computes 14x32 outer-product accumulation over the K-dimension (size kc).
 * Uses explicit loop unrolling for maximum pipeline utilization.
 */
static inline void fma_loop(float *packedA, float *packedB,
                            __m512 C_accum[MR][2],
                            __m512 *va, __m512 *vb0, __m512 *vb1, int kc) {

    for (int k = 0; k < kc; ++k) {
        // Load 32 elements of B (2 ZMMs)
        // Since B is packed, these are sequential loads.
        *vb0 = _mm512_loadu_ps(packedB);
        *vb1 = _mm512_loadu_ps(packedB + 16);

// Broadcast A elements and multiply-add
// Unrolling MR (14) times
#define UNROLL_FMA(i)                                          \
    *va = _mm512_set1_ps(packedA[i]);                          \
    C_accum[i][0] = _mm512_fmadd_ps(*va, *vb0, C_accum[i][0]); \
    C_accum[i][1] = _mm512_fmadd_ps(*va, *vb1, C_accum[i][1]);

        UNROLL_FMA(0);
        UNROLL_FMA(1);
        UNROLL_FMA(2);
        UNROLL_FMA(3);
        UNROLL_FMA(4);
        UNROLL_FMA(5);
        UNROLL_FMA(6);
        UNROLL_FMA(7);
        UNROLL_FMA(8);
        UNROLL_FMA(9);
        UNROLL_FMA(10);
        UNROLL_FMA(11);
        UNROLL_FMA(12);
        UNROLL_FMA(13);

#undef UNROLL_FMA

        // Advance pointers
        // A moves by MR (14 floats), B moves by NR (32 floats)
        packedA += MR;
        packedB += NR;
    }
}

/**
 * @brief The Micro-Kernel.
 * Manages register allocation, accumulation, and boundary masking.
 */
static inline void micro_kernel(float *packedA, float *packedB, float *C,
                                int mr, int nr, int kc, int N_stride) {

    __m512 C_accum[MR][2];        // 28 Registers used for Accumulation
    __m512 a_reg, b0_reg, b1_reg; // 3 Registers for operands
    // Total regs used: 31 (fits cleanly in 32 ZMMs)

    if (likely(nr == NR)) {
        load_accum(C, C_accum, N_stride, mr);
        fma_loop(packedA, packedB, C_accum, &a_reg, &b0_reg, &b1_reg, kc);
        store_accum(C, C_accum, N_stride, mr);
    } else {
        // Boundary handling with AVX-512 opmasks
        __mmask16 mask0 = create_mask(nr);
        __mmask16 mask1 = create_mask(nr - 16);

        maskload_accum(C, C_accum, N_stride, mr, mask0, mask1);
        fma_loop(packedA, packedB, C_accum, &a_reg, &b0_reg, &b1_reg, kc);
        maskstore_accum(C, C_accum, N_stride, mr, mask0, mask1);
    }
}
```

### 4.4 外积（Rank-1 Update）的数学本质

矩阵乘法可等价分解为 $K$ 次秩 1 更新（Rank-1 Update）之和：

$$
C = AB^{T} = \sum_{k=0}^{K-1} A_{:,k} \otimes B_{:,k}
$$

其中 $\otimes$ 表示向量外积：

$$
\begin{bmatrix}
a_0 \\
a_1 \\
\vdots
\end{bmatrix}
\begin{bmatrix}
b_0 & b_1 & \dots
\end{bmatrix}
=
\begin{bmatrix}
a_0 b_0 & a_0 b_1 & \dots \\
a_1 b_0 & a_1 b_1 & \dots \\
\vdots  & \vdots  & \ddots
\end{bmatrix}
\quad \leftarrow \text{Rank-1 Matrix}
$$

| 维度          | 内积（Dot Product）              | 外积（Outer Product）                   |
| ------------- | -------------------------------- | --------------------------------------- |
| 活跃累加器    | 1 个（单个 `C[i, j]`）           | $M_R \times N_R = 448$ 个（整块子矩阵） |
| 累加器位置    | 需反复归约写回                   | 全程常驻 28 个 ZMM 寄存器               |
| 单次 K 步更新 | 1 个 C 元素                      | 448 个 C 元素                           |
| A 的复用      | 跨时间被 N 行 B 复用（易被驱逐） | 同时被 $N_R$（32）个 B 元素复用         |
| B 的复用      | 每行仅用一次                     | 同时被 $M_R$（14）个 A 元素复用         |

核心差异在于：**内积的复用是“跨时间”的**，容易在复用间隙被驱逐出缓存；**外积的复用是“同时发生”的**，A 与 B 直接在寄存器层面互相复用。

## 第五部分：多级缓存分块（BLIS 架构）

为了让微内核在持续高速计算时不被主存延迟饿死，需要在外层叠加三级缓存分块。下面采用经典的 BLIS 五层循环架构[^3]：

![BLIS 缓存分块设计](../../assets/images/matmul-cpu/blis_design.png)

### 5.1 存储层次与驻留分工

```plaintext
┌──────────────┬───────────┬─────────────┬─────────────────────────────────┐
│ Cache Level  │ Capacity  │ Data Block  │ Residency & Reuse               │
├──────────────┼───────────┼─────────────┼─────────────────────────────────┤
│ Registers    │ 32 ZMM    │ C[MR, NR]   │ Pinned across all kc steps      │
├──────────────┼───────────┼─────────────┼─────────────────────────────────┤
│ L1d (48 KiB) │ Fastest   │ B[NR, KC]   │ Reused MC/MR times in ir loop   │
│              │           │ A[MR, KC]   │ Streamed into L1 per micro-tile │
├──────────────┼───────────┼─────────────┼─────────────────────────────────┤
│ L2 (1.25 MiB)│ Medium    │ A[MC, KC]   │ Reused NC/NR times in jr loop   │
├──────────────┼───────────┼─────────────┼─────────────────────────────────┤
│ L3 (18 MiB)  │ Largest   │ B[NC, KC]   │ Reused M/MC times in i loop     │
└──────────────┴───────────┴─────────────┴─────────────────────────────────┘
```

### 5.2 分块参数推导与 L1 预算

根据各级缓存容量可列出基础约束：

- `KC × NR × 4 ≤ L1_size`（B micro-panel 驻留 L1）
- `MC × KC × 4 ≤ L2_size`（A block 驻留 L2）
- `NC × KC × 4 ≤ L3_size`（B block 驻留 L3）

对于 `MR = 14, NR = 32`，若按容量上限估算可得到一组初始值：`KC = 384`、`MC = 840`、`NC = 1024`。

#### 为什么不能把 L1 塞满？（L1 缓存预算分析）

```plaintext
[ L1d 预算分析 ] 总容量: 48 KiB
──────────────────────────────────────────────────────
1. 驻留块 B[NR, KC] = 32 × 384 × 4B = 48 KiB（占满 100%）
2. 流式块 A[MR, KC] = 14 × 384 × 4B = 21 KiB（仍需经过 L1）
──────────────────────────────────────────────────────
合计需求 ≈ 69 KiB > 48 KiB → 必然产生 L1 冲突驱逐
```

因此更稳妥的工程约束是将 L1 预算收紧为 **`KC × NR × 4 ≤ L1_size / 2`**：

1. **为流式 A 留出空间**：虽然 `A[MC, KC]` 主驻留 L2，但当前微内核读取的 `A[MR, KC]` 仍会进入 L1；
2. **避免互相驱逐**：B 占满 L1 时，A 与 B 会反复把对方换出；
3. **组相联余量**：组相联缓存无法做到 100% 有效占用，留出一半是通用工程经验。

> [!info]
> 按 `L1 / 2 = 24 KiB` 反推，`KC` 理论上限约 `192`；实际调优中可在 `192 ~ 384` 区间结合实测微调，平衡 L1 命中率与 K 维外层循环/写回开销。

### 5.3 五层循环结构实现

```cpp
// Optimization: Cache Blocking + Packing + Register Blocking (AVX-512)
// C = A * B^T + C
// Layout: C[M, N], A[M, K], B[N, K] (Row-Major)
void matmul_v4_cache_opt(const float *A, const float *B, float *C, size_t M, size_t N, size_t K) {

    // 1. Loop over N (L3 Cache Blocking for B)
    for (size_t j = 0; j < N; j += NC) {
        int nc = MIN(N - j, NC);

        // 2. Loop over K (Reduction Dimension)
        for (size_t p = 0; p < K; p += KC) {
            int kc = MIN(K - p, KC);

            // Pack Block B into contiguous memory (L3 resident)
            pack_blockB(&B[j * K + p], blockB_packed, nc, kc, K);

            // 3. Loop over M (L2 Cache Blocking for A)
            for (size_t i = 0; i < M; i += MC) {
                int mc = MIN(M - i, MC);

                // Pack Block A into contiguous memory (L2 resident)
                pack_blockA(&A[i * K + p], blockA_packed, mc, kc, K);

                // 4. Micro-Kernel Loops (Register Blocking)
                for (int jr = 0; jr < nc; jr += NR) {
                    int nr = MIN(NR, nc - jr);

                    for (int ir = 0; ir < mc; ir += MR) {
                        int mr = MIN(MR, mc - ir);

                        // Compute 14x32 micro-tile
                        micro_kernel(
                            &blockA_packed[ir * kc],
                            &blockB_packed[jr * kc],
                            &C[(i + ir) * N + (j + jr)],
                            mr, nr, kc, N);
                    }
                }
            }
        }
    }
}
```

### 5.4 数据复用路径小结

- **`B[NC, KC]`**：Pack 一次，在 Loop 3（`i` 循环）被复用 $M / M_C$ 次；其子面板 `B[NR, KC]` 在内层 `ir` 循环中被复用 $M_C / M_R$ 次，进入微内核后每个元素再被 $M_R$ 行 A 复用。
- **`A[MC, KC]`**：Pack 一次，在 Loop 4（`jr` 循环）被复用 $N_C / N_R$ 次；进入微内核后每个元素被 $N_R$ 列 B 复用。

最终整套循环将有效计算访存比提升至接近硬件算力上限所需的区间。

## 第六部分：数据打包（Packing）

### 6.1 为什么必须 Pack？

原始 `B[N, K]` 按行主序存储，而外积微内核每一步需要读取同一列 `k` 的连续 32 个元素 `B[0..31, k]`，相邻元素在内存中相隔 `K × 4` 字节：

```plaintext
原始 B[N, K] 行主序内存：
  [B00 B01 ... B0,K-1] [B10 B11 ... B1,K-1] ...

读取 B[0..31, k]：
  • 当 K = 4096 时，相邻元素地址跨度高达 16 KB
  • 每条 64B cache line（16 个 float）仅用到 1 个元素，利用率仅 1/16（6.25%）
  • 硬件预取器与 TLB 压力极大
```

### 6.2 Pack 后的连续内存布局

```plaintext
Pack B 后的布局（k 优先，面板尺寸 [KC, NR]）：
┌─────────────────────────────────────────────────────────────┐
│ B[0,0] B[1,0] ... B[31,0] │ B[0,1] B[1,1] ... B[31,1] │ ... │
└─────────────────────────────────────────────────────────────┘
  └──── k=0 的 32 个元素 ────┘ └──── k=1 的 32 个元素 ────┘

微内核访问 B[:, k]：
  • 顺序读取 32 float = 128 bytes = 2 条完整 cache line ✓
  • 100% 顺序访存，硬件预取器完美命中 ✓
```

### 6.3 Pack 实现

```cpp
/**
 * @brief Packs a panel of Matrix A into contiguous memory.
 * Layout: [KC, MR] (Row-Major within the block).
 * Goal:   Optimized for broadcasting A elements in the FMA loop.
 */
static inline void pack_panelA(const float *A, float *packed_ptr, int mr, int kc, int K_stride) {
    for (int k = 0; k < kc; ++k) {
        for (int i = 0; i < mr; ++i) {
            *packed_ptr++ = A[i * K_stride + k];
        }
        // Zero-padding if mr < MR
        for (int i = mr; i < MR; ++i) {
            *packed_ptr++ = 0.0f;
        }
    }
}

static inline void pack_blockA(const float *A, float *packed_buffer, int mc, int kc, int K_stride) {
    for (int i = 0; i < mc; i += MR) {
        int mr = MIN(MR, mc - i);
        pack_panelA(&A[i * K_stride], &packed_buffer[i * kc], mr, kc, K_stride);
    }
}

/**
 * @brief Packs a panel of Matrix B into contiguous memory.
 * Layout: [KC, NR] (Row-Major within the block).
 * Goal:   Optimized for sequential vector loads (ZMM) in the FMA loop.
 */
static inline void pack_panelB(const float *B, float *packed_ptr, int nr, int kc, int K_stride) {
    for (int k = 0; k < kc; ++k) {
        for (int j = 0; j < nr; ++j) {
            *packed_ptr++ = B[j * K_stride + k];
        }
        // Zero-padding if nr < NR
        for (int j = nr; j < NR; ++j) {
            *packed_ptr++ = 0.0f;
        }
    }
}

static inline void pack_blockB(const float *B, float *packed_buffer, int nc, int kc, int K_stride) {
    for (int j = 0; j < nc; j += NR) {
        int nr = MIN(NR, nc - j);
        pack_panelB(&B[j * K_stride], &packed_buffer[j * kc], nr, kc, K_stride);
    }
}
```

### 6.4 Pack 开销占比

Pack 的总数据拷贝量在 $O(MK + NK)$ 量级，而矩阵乘计算量是 $O(MNK)$：

$$
\frac{MK + NK}{MNK} = \frac{1}{N} + \frac{1}{M}
$$

当 $M = N = K = 4096$ 时，Pack 相对计算量的占比仅约 $2 / 4096 \approx 0.05\%$，在大矩阵下几乎可以忽略不计。

## 第七部分：指令级并行与循环展开

### 7.1 FMA 流水线特性

```plaintext
Intel Skylake-X / Ice Lake 的 AVX-512 FMA 特性：
  • Latency（延迟）：4 cycles
  • Throughput（吞吐）：2 / cycle（Port 0 & Port 1）

打满吞吐至少需要的独立 FMA 链条数 = Latency × Throughput = 4 × 2 = 8
```

我们的 `14×32` 微内核拥有 **28 个独立累加器**，远高于 8 条下限，足以完全掩盖 FMA 延迟。

### 7.2 为什么要显式展开 FMA 循环？

#### 1. 消除循环分支开销

```cpp
// 未展开：每次迭代附带 i++、cmp、jmp 指令
for (int i = 0; i < 14; ++i) {
    C[i] = FMA(A[i], B, C[i]);
}

// 展开后：连续纯计算指令流
C[0] = FMA(A[0], B, C[0]);
C[1] = FMA(A[1], B, C[1]);
// ...
```

#### 2. 确保累加器静态映射到固定 ZMM 寄存器

变量下标 `C[i]` 有时会妨碍编译器将数组元素完全标量替换为固定寄存器；显式展开后，28 个 `C_accum[i][0..1]` 均为编译期常量索引，可直接绑定到独立 ZMM 寄存器。

#### 3. 提升乱序执行的指令级并行（ILP）

展开后 28 条互不依赖的 FMA 指令直接暴露给 CPU 乱序调度窗口，更容易稳定跑满双端口发射吞吐。

## 第八部分：OpenMP 多线程并行化

### 8.1 并行策略与实现

并行化同时覆盖 **数据打包** 与 **微内核计算** 两个阶段：

- `pack_blockA` / `pack_blockB` 按独立面板并行写入各自区间，无数据竞争；
- 计算阶段沿 `jr` 维度切分输出列块：所有线程只读共享 `blockA_packed` 和 `blockB_packed`，各自写入互不重叠的 `C` 区域，天然线程安全且避免伪共享（false sharing）。

```cpp
constexpr int NTHREADS = 24;

// Helper to stringify the thread count for the pragma
#define PRAGMA_STR(x) _Pragma(#x)

// Strictly enforce num_threads to match our blocking logic.
#define PARALLEL_FOR_LOOP PRAGMA_STR(omp parallel for num_threads(NTHREADS))

static inline void pack_blockA(const float *A, float *packed_buffer, int mc, int kc, int K_stride) {
    PARALLEL_FOR_LOOP
    for (int i = 0; i < mc; i += MR) {
        int mr = MIN(MR, mc - i);
        pack_panelA(&A[i * K_stride], &packed_buffer[i * kc], mr, kc, K_stride);
    }
}

static inline void pack_blockB(const float *B, float *packed_buffer, int nc, int kc, int K_stride) {
    PARALLEL_FOR_LOOP
    for (int j = 0; j < nc; j += NR) {
        int nr = MIN(NR, nc - j);
        pack_panelB(&B[j * K_stride], &packed_buffer[j * kc], nr, kc, K_stride);
    }
}

// Optimization: Cache Blocking + Packing + Register Blocking + OpenMP Parallelism
void matmul_v5_parallel(const float *A, const float *B, float *C, size_t M, size_t N, size_t K) {

    // 1. Loop over N (L3 Cache Blocking for B)
    for (size_t j = 0; j < N; j += NC) {
        int nc = MIN(N - j, NC);

        // 2. Loop over K (Reduction Dimension)
        for (size_t p = 0; p < K; p += KC) {
            int kc = MIN(K - p, KC);

            // Pack B in parallel (disjoint output panels -> thread-safe)
            pack_blockB(&B[j * K + p], blockB_packed, nc, kc, K);

            // 3. Loop over M (L2 Cache Blocking for A)
            for (size_t i = 0; i < M; i += MC) {
                int mc = MIN(M - i, MC);

                // Pack A in parallel (disjoint output panels -> thread-safe)
                pack_blockA(&A[i * K + p], blockA_packed, mc, kc, K);

                // 4. Parallel Compute Loop
                // Shared read-only packed A/B, disjoint writes to C.
                PARALLEL_FOR_LOOP
                for (int jr = 0; jr < nc; jr += NR) {
                    int nr = MIN(NR, nc - jr);

                    for (int ir = 0; ir < mc; ir += MR) {
                        int mr = MIN(MR, mc - ir);

                        micro_kernel(
                            &blockA_packed[ir * kc],
                            &blockB_packed[jr * kc],
                            &C[(i + ir) * N + (j + jr)],
                            mr, nr, kc, N);
                    }
                }
            }
        }
    }
}
```

### 8.2 多核性能结果与复盘

测试配置：$M = N = K = 4096$，24 物理核：

| Kernel                     | Peak GFLOPS | Avg GFLOPS |
| -------------------------- | ----------- | ---------- |
| `core_v5_parallel`         | 2010.61     | 1909.40    |
| `blas_row_AB^T` (OpenBLAS) | 1914.91     | 1796.69    |

**回顾最终结果的两个关键观察：**

1. **单核为何还差 OpenBLAS 约 18%？** OpenBLAS 的微内核采用手写汇编，进行了极细粒度的指令交错调度、软件预取（`prefetcht0`）与 K 维多路展开，而纯 C++ intrinsics 仍依赖编译器的指令重排策略。
2. **为何 24 核反而超越 OpenBLAS 6%？** 在多核场景下，我们将 `pack_blockA` / `pack_blockB` 同步并行化，同时保证线程间共享只读打包块、写入互不重叠的 `C` 列块，线程扩展效率高；相比通用库兼顾各种矩阵形状与同步路径的保守策略，针对特定算子（`AB^T`）和核心数定制的并行切分反而能跑出更高的有效吞吐。

[^1]: [Intel Xeon Silver 4310 Processor Specifications](https://www.intel.com/content/www/us/en/products/sku/215277/intel-xeon-silver-4310-processor-18m-cache-2-10-ghz/specifications.html)

[^2]: [Roofline Model 与深度学习模型的性能分析](https://zhuanlan.zhihu.com/p/34204282)

[^3]: [现代多核处理器上的高级矩阵乘法优化](https://mp.weixin.qq.com/s/hARNYew5nluJB_bk9_1qZA)
