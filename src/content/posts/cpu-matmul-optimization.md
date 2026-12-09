---
title: "High-Performance CPU Matrix Multiplication from Scratch: Approaching OpenBLAS"
pubDatetime: 2025-12-28T10:16:05Z
featured: true
draft: false
lang: "en"
category: "Tech/HPC/CPU"
tags:
  - HPC
  - SIMD
  - OpenMP
  - OpenBLAS
  - GEMM
ogImage: "../../assets/images/matmul-cpu/matmul-cpu.jpg"
description: "Building a high-performance AVX-512 CPU GEMM kernel from scratch using SIMD, BLIS multi-level cache blocking, data packing, a 14×32 register micro-kernel, and OpenMP — reaching 82.4% of OpenBLAS single-core and outperforming OpenBLAS by 6% on 24 cores."
---

![High-Performance CPU Matrix Multiplication](../../assets/images/matmul-cpu/matmul-cpu.jpg)

In LLM inference engine development, General Matrix Multiplication (GEMM) is the defining compute-intensive operator. While mature libraries such as OpenBLAS and MKL can be called off the shelf, three practical motivations often justify building a custom kernel:

1. **Binary footprint**: General-purpose BLAS libraries add tens of megabytes to lightweight inference deployments.
2. **Thread-pool contention**: OpenBLAS manages its own internal thread pool, which can oversubscribe cores when mixed with OpenMP.
3. **Systems mastery**: Implementing GEMM from scratch connects SIMD, cache hierarchies, pipeline scheduling, and multi-core parallelism in a single problem.

This post walks through building a high-performance AVX-512 CPU GEMM kernel from scratch — reaching **82.4%** of OpenBLAS on a single core and outperforming **OpenBLAS by 6%** across 24 physical cores. Full source code and benchmarks live at [github.com/tianyuxbear/matmul-cpu](https://github.com/tianyuxbear/matmul-cpu).

**Problem Definition:**

$$
C = AB^T + C, \quad A \in \mathbb{R}^{M \times K}, \quad B \in \mathbb{R}^{N \times K}, \quad C \in \mathbb{R}^{M \times N}
$$

All matrices are stored in **Row-Major** order.

**Benchmark Environment:**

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

**Theoretical Peak Compute[^1]:**

```plaintext
FP32 Peak FLOPS = Frequency × FMA Ports × Ops per FMA × SIMD Width
                = 2.10 GHz × 2 × 2 × 16 = 134.4 GFLOPS/core (base clock)
                = 3.30 GHz × 2 × 2 × 16 = 211.2 GFLOPS/core (max single-core turbo)
```

**Theoretical Peak Memory Bandwidth[^1]:**

```plaintext
Peak Memory Bandwidth = Transfer Rate × Channels × Bus Width per Channel
                      = 2667 MT/s × 8 × 8 Bytes
                      ≈ 170.7 GB/s (single socket, shared by 12 cores)
                      ≈ 341.4 GB/s (dual socket)
```

**Final Benchmark Results:**

> [!info]
> Matrix dimensions: $M = N = K = 4096$, 2 warmup iterations + 10 timed benchmark runs.

| Setup    | Implementation | Peak GFLOPS | Avg GFLOPS | vs OpenBLAS |
| -------- | -------------- | ----------- | ---------- | ----------- |
| 1 Core   | This work      | 110.74      | 109.37     | 82.4%       |
| 1 Core   | OpenBLAS       | 132.88      | 132.62     | —           |
| 24 Cores | This work      | 2010.61     | 1909.40    | **106%**    |
| 24 Cores | OpenBLAS       | 1914.91     | 1796.69    | —           |

## Part 1: Theoretical Foundations

### 1.1 The Roofline Model: Compute-Bound vs. Memory-Bound

![Roofline Model](../../assets/images/matmul-cpu/roofline.png)

The Roofline model characterizes hardware ceilings and kernel bottlenecks using three quantities[^2]:

- **Peak Compute** $\pi$: Upper bound on floating-point operations per second (`FLOPS` or `FLOP/s`).

$$
\pi: \text{Maximum FLOPs Per Second}
$$

- **Peak Memory Bandwidth** $\beta$: Upper bound on sustained memory traffic (`Byte/s`).

$$
\beta: \text{Maximum Memory Access Per Second}
$$

- **Ridge Point** $I_{\max}$: Their ratio — the minimum operational intensity (`FLOPs/Byte`) needed to saturate peak compute.

$$
I_{\max} = \frac{\pi}{\beta}
$$

> Note: "Memory" here refers to main memory in general — DRAM on CPUs, and VRAM (HBM/GDDR) on GPUs[^2].

### 1.2 Analyzing the Naive Implementation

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

**Compute vs. Memory Traffic:**

```plaintext
For each output element C[i, j]:
  • Reads:   A[i, 0:K] (K floats) + B[j, 0:K] (K floats)
  • Compute: K multiplies + K additions

Total Compute = 2MNK FLOPs

Worst-case Memory Traffic (no cache reuse):
  • Read A:  M × N × K × 4 bytes
  • Read B:  M × N × K × 4 bytes
  • Write C: M × N × 4 bytes
  = (2MNK + MN) × 4 bytes ≈ 8MNK bytes

Operational Intensity = 2MNK / 8MNK = 0.25 FLOPs/Byte
```

**Against the Hardware Ridge Point:**

```plaintext
Single-Socket Bandwidth ≈ 170.7 GB/s
Single-Core Base Peak   ≈ 134.4 GFLOPS

Roofline Ridge Point = 134.4 / 170.7 ≈ 0.79 FLOPs/Byte

Naive kernel: 0.25 FLOPs/Byte < 0.79 FLOPs/Byte → Deeply Memory-Bound
```

| Bottleneck                | Root Cause                            | Performance Impact                |
| ------------------------- | ------------------------------------- | --------------------------------- |
| Low operational intensity | No reuse; elements reloaded from DRAM | Capped by memory bandwidth        |
| No SIMD                   | Scalar instructions                   | Wastes 16-wide AVX-512 arithmetic |
| No ILP                    | Loop-carried dependency on `sum`      | FMA pipeline stalls               |

**Ideal Memory Lower Bound:**

```plaintext
If every matrix element is transferred from DRAM only once:
  Compute        = 2MNK
  Memory Traffic = (MK + NK + 2MN) × 4 bytes

When M = N = K:
  Compute        = 2N³
  Memory Traffic = 16N² bytes
  Operational Intensity = 2N³ / 16N² = N / 8 FLOPs/Byte → O(N)
```

**Core Optimization Goal:** Use tiling, packing, and register reuse to lift operational intensity from `0.25` toward $O(N)$, pushing the kernel across the ridge point into the **Compute-Bound** regime.

## Part 2: Optimization Roadmap

```plaintext
Level 0  Naive triple loop (correctness reference)
Level 1  SIMD vectorization (AVX2 / AVX-512)                → 6 ~ 7 GFLOPS
Level 2  2D Loop Tiling (basic cache locality)              → ~20 GFLOPS
Level 3  Multi-level blocking + Packing + 14×32 micro-kernel → ~110 GFLOPS (82.4% of OpenBLAS)
Level 4  OpenMP multi-threading (24 physical cores)         → ~1909 GFLOPS (106% of OpenBLAS)
```

**Level 3** delivers the single-core breakthrough via three coordinated techniques:

- **Multi-level cache blocking**: Choose `MC`, `NC`, and `KC` from L1/L2/L3 sizes to keep active blocks resident in cache;
- **Data packing**: Repack panels into contiguous layouts to maximize cache-line utilization and hardware prefetcher accuracy;
- **Register blocking**: Run a `14×32` outer-product micro-kernel with accumulators pinned in ZMM registers, removing loop-carried dependencies.

**Baseline Progression (1 Core, $4096^3$):**

| Kernel           | Description                    | Peak GFLOPS | Avg GFLOPS |
| ---------------- | ------------------------------ | ----------- | ---------- |
| `core_v1_avx2`   | AVX2-vectorized dot product    | 6.42        | 6.35       |
| `core_v2_avx512` | AVX-512-vectorized dot product | 7.12        | 7.07       |
| `core_v3_block`  | Basic 2D loop tiling           | 19.74       | 19.73      |

> Note: Moving from AVX2 to AVX-512 yields only ~11% speedup here because the kernel is still memory-bound — widening compute alone cannot overcome bandwidth bottlenecks.

**Baseline Sources:**

- `core_v1_avx2`: [matmul_v1_av2.cpp](https://github.com/tianyuxbear/matmul-cpu/blob/master/src/core/matmul_v1_av2.cpp)
- `core_v2_avx512`: [matmul_v2_avx512.cpp](https://github.com/tianyuxbear/matmul-cpu/blob/master/src/core/matmul_v2_avx512.cpp)
- `core_v3_block`: [matmul_v3_avx512_block.cpp](https://github.com/tianyuxbear/matmul-cpu/blob/master/src/core/matmul_v3_avx512_block.cpp)

> [!info]
>
> - SIMD boosts arithmetic throughput by operating on 8 or 16 floats per instruction.
> - Tiling boosts locality by shrinking the active working set so cached data gets reused repeatedly before eviction.

## Part 3: Why Basic Loop Tiling Works

### 3.1 Cache Thrashing in Naive GEMM

```cpp
// Assume M = N = K = 1024
for (int i = 0; i < M; i++) {       // 1024 iterations
    for (int j = 0; j < N; j++) {   // 1024 iterations
        dot_product(A[i], B[j]);    // Reads K = 1024 elements each time
    }
}
```

| Matrix | Reads per Call | Total Calls  | Total Elements Read |
| ------ | -------------- | ------------ | ------------------- |
| `A[i]` | $K$ floats     | $M \times N$ | $MNK$               |
| `B[j]` | $K$ floats     | $M \times N$ | $MNK$               |

```plaintext
i = 0:
  j = 0:    read A[0], B[0]
  j = 1:    read A[0], B[1]   ← A[0] reused while B streams through cache
  ...
  j = 1023: read A[0], B[1023]

i = 1:
  j = 0:    read A[1], B[0]   ← B[0] was evicted long ago and must reload from DRAM
```

Because B does not fit in cache, every row of B gets reloaded from main memory $M$ times.

### 3.2 Cutting Memory Traffic with 2D Tiling

```cpp
#define TILE 16

for (int i0 = 0; i0 < M; i0 += TILE) {           // Row blocks of A
    for (int j0 = 0; j0 < N; j0 += TILE) {       // Row blocks of B
        // Compute C[i0:i0+TILE, j0:j0+TILE]
        for (int i = i0; i < i0 + TILE; i++) {
            for (int j = j0; j < j0 + TILE; j++) {
                C[i][j] = dot_product(A[i], B[j]);
            }
        }
    }
}
```

For $M = N = K = 1024$ and `TILE = 16` (4-byte FP32):

- **Naive**: A and B each transfer $1024^3 \times 4 = 4\text{ GB}$, totaling **8 GB**.
- **Tiled**:
  - One `16×16` tile touches 16 rows of A (64 KB) + 16 rows of B (64 KB) = **128 KB**, fitting cleanly inside L2 Cache;
  - Across all $(1024/16)^2 = 4096$ tiles, each row of A and B is loaded only $1024/16 = 64$ times;
  - Total DRAM traffic: $2 \times 1024 \times 1024 \times 64 \times 4 =$ **512 MB** — a **16× reduction** (matching `TILE`).

```plaintext
Naive (constant eviction):
  t1: Cache = [A[0], B[0], B[1], ...]
  t2: Cache = [A[0], B[100], B[101], ...]  ← B[0..99] evicted
  t3: Cache = [A[1], B[0], B[1], ...]      ← B[0] reloaded from DRAM

Tiled (working set stays hot):
  Tile (0, 0): Cache = [A[0:16], B[0:16]]  ← Loaded once, all 256 dot products hit cache
  Tile (0, 1): Cache = [A[0:16], B[16:32]] ← A[0:16] stays resident; only fetch new B
```

| Tiling Benefit               | Mechanism                                  |
| ---------------------------- | ------------------------------------------ |
| Higher cache hit rate        | Working set fits in L2 without thrashing   |
| Lower bandwidth demand       | Memory traffic drops by a factor of `TILE` |
| Higher operational intensity | More FLOPs executed per byte fetched       |

> [!success]
> The same principle is even more crucial on GPUs: explicitly staging tiles from high-latency Global Memory into fast on-chip Shared Memory is the core mechanism behind high-performance CUDA GEMM kernels.

## Part 4: Register Blocking & Micro-Kernel Design

Basic 2D tiling plateaus around 20 GFLOPS because inner-product accumulation still hammers caches and serializes FMA instructions. Saturating hardware compute requires a BLIS-style **outer-product register micro-kernel**[^3].

### 4.1 Register Budget & Tile Sizing

AVX-512 exposes **32 512-bit ZMM registers**, each holding 16 `float` values. Suppose the micro-kernel computes an $M_R \times N_R$ tile of `C` (row-major storage requires $N_R$ to be a multiple of 16 for full-vector stores):

- `C` accumulators: $M_R \times (N_R / 16)$ ZMM registers
- `A` broadcast register: 1 ZMM register
- `B` vector registers: $N_R / 16$ ZMM registers

Register constraint:

$$
\frac{N_R}{16} \cdot M_R + \frac{N_R}{16} + 1 \le 32
$$

| Candidate      | C Regs | A   | B   | Spare | Total | FMAs / K-step |
| -------------- | ------ | --- | --- | ----- | ----- | ------------- |
| `MR=30, NR=16` | 30     | 1   | 1   | 0     | 32    | 30            |
| `MR=14, NR=32` | 28     | 1   | 2   | 1     | 32    | 28            |

### 4.2 Why `14×32` Beats `30×16`

Although `30×16` issues slightly more FMAs per K-iteration, `14×32` consistently benchmarks faster for two reasons:

#### a. Balanced Broadcast-to-FMA Ratio

Comparing per-iteration instruction counts (Broadcast, FMA, and Load counts follow directly from the kernel; exact execution port latencies vary slightly across microarchitectures):

- **`30×16`**: 30 Broadcasts, 30 FMAs, 1 Load — a `1:1` broadcast-to-FMA ratio puts heavy pressure on broadcast throughput, while zero spare registers risks spilling to stack.
- **`14×32`**: 14 Broadcasts, 28 FMAs, 2 Loads — each broadcast feeds **2 FMAs** (`1:2`), matching dual-port FMA issue bandwidth while leaving 1 spare register.

#### b. Cleaner Cache-Line Alignment

- **`14×32`**: Loads 32 floats of B per step = 128 bytes = **2 full cache lines**.
- **`30×16`**: Requires 30 floats of A = 120 bytes, straddling 2 cache lines with leftover padding.

### 4.3 Micro-Kernel Implementation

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

### 4.4 The Math Behind Outer-Product (Rank-1 Update)

Matrix multiplication decomposes into a sum of $K$ rank-1 updates:

$$
C = AB^{T} = \sum_{k=0}^{K-1} A_{:,k} \otimes B_{:,k}
$$

where $\otimes$ denotes the outer product:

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

| Aspect                | Inner Product               | Outer Product                             |
| --------------------- | --------------------------- | ----------------------------------------- |
| Active accumulators   | 1 (single `C[i, j]`)        | $M_R \times N_R = 448$ (full micro-tile)  |
| Accumulator residency | Frequently reduced/stored   | Pinned in 28 ZMM registers across $k$     |
| Updates per K-step    | 1 element of C              | 448 elements of C                         |
| Reuse of A            | Temporal across N rows of B | Simultaneous across $N_R$ (32) B elements |
| Reuse of B            | Once per row                | Simultaneous across $M_R$ (14) A elements |

The key difference is **temporal vs. simultaneous reuse**: inner products rely on data surviving in cache across loop iterations, whereas outer products reuse A and B directly inside registers in the same batch of FMAs.

## Part 5: Multi-Level Cache Blocking (BLIS Architecture)

To keep the micro-kernel continuously fed without stalling on DRAM, we wrap it in the classic 5-loop BLIS cache-blocking hierarchy[^3]:

![BLIS Cache Blocking Design](../../assets/images/matmul-cpu/blis_design.png)

### 5.1 Cache Hierarchy & Block Residency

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

### 5.2 Choosing Tile Sizes & L1 Cache Budget

Sizing blocks from cache capacities yields the baseline constraints:

- `KC × NR × 4 ≤ L1_size` (B micro-panel in L1)
- `MC × KC × 4 ≤ L2_size` (A block in L2)
- `NC × KC × 4 ≤ L3_size` (B block in L3)

For `MR = 14, NR = 32`, filling capacities naively suggests `KC = 384`, `MC = 840`, `NC = 1024`.

#### Why Not Fill 100% of L1? (Cache Budget Analysis)

```plaintext
[ L1d Budget Analysis ] Total Capacity: 48 KiB
──────────────────────────────────────────────────────────
1. Resident B[NR, KC]  = 32 × 384 × 4B = 48 KiB (100% full)
2. Streaming A[MR, KC] = 14 × 384 × 4B = 21 KiB (passes via L1)
──────────────────────────────────────────────────────────
Total demand ≈ 69 KiB > 48 KiB → Guaranteed L1 thrashing
```

Tightening the L1 rule to **`KC × NR × 4 ≤ L1_size / 2`** is far better practice:

1. **Room for streaming A**: Even though `A[MC, KC]` lives in L2, the active `A[MR, KC]` micro-panel streams through L1.
2. **Preventing self-eviction**: A 100%-full L1 causes A and B to repeatedly evict each other.
3. **Associativity headroom**: Set-associative caches rarely reach 100% effective occupancy; reserving half leaves safe margin.

> [!info]
> With `L1 / 2 = 24 KiB`, the conservative upper bound is `KC ≈ 192`. In practice, tuning `KC` in the `192 ~ 384` range empirically balances L1 hit rate against outer-loop and C write-back overhead.

### 5.3 Five-Loop Implementation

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

### 5.4 Reuse Summary

- **`B[NC, KC]`**: Packed once and reused $M / M_C$ times across Loop 3 (`i`); each micro-panel `B[NR, KC]` is reused $M_C / M_R$ times across the inner `ir` loop, and each scalar inside the micro-kernel is reused across $M_R$ rows of A.
- **`A[MC, KC]`**: Packed once and reused $N_C / N_R$ times across Loop 4 (`jr`), with each element reused across $N_R$ columns of B inside the micro-kernel.

Together, this elevates effective operational intensity comfortably into the compute-bound regime.

## Part 6: Data Packing

### 6.1 Why Pack Matrices?

With `B[N, K]` stored row-major, the micro-kernel needs 32 values from the same column `k` (`B[0..31, k]`), spaced `K × 4` bytes apart:

```plaintext
Original row-major B[N, K]:
  [B00 B01 ... B0,K-1] [B10 B11 ... B1,K-1] ...

Reading B[0..31, k]:
  • For K = 4096, consecutive elements jump 16 KB!
  • Each 64B cache line (16 floats) uses only 1 float → 1/16 (6.25%) utilization
  • Severe hardware prefetcher and TLB pressure
```

### 6.2 Contiguous Packed Layout

```plaintext
Packed B layout (k-major, panel shape [KC, NR]):
┌─────────────────────────────────────────────────────────────┐
│ B[0,0] B[1,0] ... B[31,0] │ B[0,1] B[1,1] ... B[31,1] │ ... │
└─────────────────────────────────────────────────────────────┘
  └──── 32 floats for k=0 ────┘ └──── 32 floats for k=1 ────┘

Micro-kernel reading B[:, k]:
  • Sequential 32-float load = 128 bytes = 2 full cache lines ✓
  • 100% linear access, ideal for hardware prefetchers ✓
```

### 6.3 Packing Implementation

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

### 6.4 Packing Overhead

Packing touches $O(MK + NK)$ elements against $O(MNK)$ FLOPs:

$$
\frac{MK + NK}{MNK} = \frac{1}{N} + \frac{1}{M}
$$

At $M = N = K = 4096$, packing accounts for roughly $2 / 4096 \approx 0.05\%$ of total work — negligible for large matrices.

## Part 7: Instruction-Level Parallelism & Loop Unrolling

### 7.1 FMA Pipeline Characteristics

```plaintext
Intel Skylake-X / Ice Lake AVX-512 FMA pipeline:
  • Latency:    4 cycles
  • Throughput: 2 / cycle (Port 0 & Port 1)

Independent FMA chains required to hide latency = 4 × 2 = 8
```

Our `14×32` micro-kernel maintains **28 independent accumulators**, well above the 8-chain threshold needed to saturate both FMA ports.

### 7.2 Why Unroll the FMA Loop Explicitly?

#### 1. Eliminates Loop Control Overhead

```cpp
// Rolled: extra increment, compare, and branch every iteration
for (int i = 0; i < 14; ++i) {
    C[i] = FMA(A[i], B, C[i]);
}

// Unrolled: straight-line arithmetic
C[0] = FMA(A[0], B, C[0]);
C[1] = FMA(A[1], B, C[1]);
// ...
```

#### 2. Guarantees Static ZMM Register Allocation

Runtime indexing (`C[i]`) can prevent compilers from keeping every accumulator strictly in registers. Unrolling turns all 28 `C_accum[i][0..1]` entries into compile-time constants that map directly to dedicated ZMM registers.

#### 3. Exposes Out-of-Order ILP

Unrolling exposes 28 independent FMAs directly to the CPU's out-of-order issue window, keeping both execution ports steadily saturated.

## Part 8: Multi-Threaded Parallelization with OpenMP

### 8.1 Parallelization Strategy

Parallelism covers both **packing** and **micro-kernel execution**:

- `pack_blockA` and `pack_blockB` pack disjoint panels across threads with zero write contention;
- The compute loop splits along `jr`: all threads share read-only `blockA_packed` and `blockB_packed` while writing to non-overlapping column strips of `C`, avoiding data races and false sharing.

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

### 8.2 Multi-Core Results & Takeaways

Setup: $M = N = K = 4096$, 24 physical cores:

| Kernel                     | Peak GFLOPS | Avg GFLOPS |
| -------------------------- | ----------- | ---------- |
| `core_v5_parallel`         | 2010.61     | 1909.40    |
| `blas_row_AB^T` (OpenBLAS) | 1914.91     | 1796.69    |

**Two key takeaways from the final benchmarks:**

1. **Where does the remaining ~18% single-core gap vs. OpenBLAS come from?** OpenBLAS hand-writes its micro-kernels in assembly with fine-grained instruction interleaving, explicit software prefetching (`prefetcht0`), and multi-step K-unrolling, whereas pure C++ intrinsics leave instruction scheduling to the compiler.
2. **Why does 24-core outperform OpenBLAS by 6%?** Parallelizing both `pack_blockA` / `pack_blockB` and the `jr` compute strip — with shared read-only packed buffers and conflict-free writes to `C` — scales cleanly across all 24 cores. Tailoring the parallel partition directly to `AB^T` and our fixed thread count avoids the general-purpose dispatch and synchronization overhead inside OpenBLAS.

[^1]: [Intel Xeon Silver 4310 Processor Specifications](https://www.intel.com/content/www/us/en/products/sku/215277/intel-xeon-silver-4310-processor-18m-cache-2-10-ghz/specifications.html)

[^2]: [Roofline Model and Performance Analysis for Deep Learning Models (Zhihu)](https://zhuanlan.zhihu.com/p/34204282)

[^3]: [Advanced Matrix Multiplication Optimization on Modern Multi-Core Processors](https://mp.weixin.qq.com/s/hARNYew5nluJB_bk9_1qZA)
