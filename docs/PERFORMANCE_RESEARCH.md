# Performance research

The question: how much faster can this jelly run in a browser while it stays the same jelly? The target is 1000 times.

This file holds the protocol, the summary of results and the ledger of experiments. Each research track keeps its derivations in `docs/research/`.

## Protocol

### Reference

`bench/reference` is a frozen copy of the solver at commit `f1660a6`: XPBD on a coarse lattice, one Gauss-Seidel sweep per substep, 720 substeps per second, double precision, JavaScript. "Same jelly" means the same as this. Never edit it.

### What counts as a speedup

One number cannot carry the claim, so there are four, and each is always reported under its own name.

| Name | Definition |
| --- | --- |
| Throughput | Cell-substeps per second, sustained, divided by that of the reference on one CPU core |
| Scene time | Time per frame of a scenario in `bench/scenarios.ts`, physics plus surface deformation |
| Main thread time | Time per frame that the page is blocked by jelly work, wherever the work is really done |
| Frame time | CPU and GPU time of a whole frame in the app |

A method that takes larger or fewer steps does fewer cell-substeps. Its throughput is counted as reference cell-substeps *replaced* per second, and is valid only together with its error.

Rules:

- State hardware, browser, scene, number of cells, and whether the figure is measured or derived.
- A speedup from hiding work (another thread, precomputation) is not a throughput speedup.
- A speedup from many jellies says nothing about one jelly. Report both ends.
- Compare with the reference on the same machine, one benchmark at a time (`bench/lock.ts`).

### What counts as the same jelly

| Level | Test |
| --- | --- |
| Exact | Every node position has the same bits in every frame |
| Tracking | The largest node error over the whole run stays below 0.004 units (0.2 mm). The solver itself regards motion below this as rest (`STILL_DISTANCE`). |
| Equivalent | Chaotic scenes only: frequencies, decay, peak strain, rest shape and settling time agree with the reference as closely as the reference agrees with itself after an invisible nudge |

The nudge is a change of 0.0001 units per second in the starting velocity. The columns `floor rms` and `floor max` of `bench/run.ts` show how far the reference then strays from itself. A method may claim Equivalent instead of Tracking only for scenes where this floor is itself large.

## Baseline

Apple M6, one core, Node 26, `node bench/run.ts`, lengths in units of 5 cm.

| Scene | Cells | Physics, mean ms | Physics, p95 ms | Deform, mean ms | Floor, max |
| --- | --- | --- | --- | --- | --- |
| land | 668 | 0.32 | 0.87 | 0.18 | 1.3e-7 |
| wobble | 668 | 0.86 | 0.90 | 0.45 | 1.2e-7 |
| stretch | 864 | 0.87 | 0.95 | 0.36 | 2.4e-7 |
| poke | 652 | 0.73 | 0.85 | 0.35 | 1.2e-7 |
| stack | 2188 | 2.65 | 3.40 | 1.21 | 2.1e-2 |
| chop | 1094 | 1.49 | 2.59 | 0.84 | 8.1e-6 |
| rest | 668 | 0.18 | 0.84 | 0.10 | 1.2e-7 |

Throughput of the reference: 668 cells * 12 substeps / 0.86 ms = 9.4 million cell-substeps per second (wobble, contacts included).

Two facts follow.

1. **One jelly is already cheap.** Its physics takes 5% of a 60 fps frame and drawing it takes about 12 ms of GPU time on High. By Amdahl's law no solver, however fast, makes a one-jelly frame 1000 times shorter. Throughput can grow that much. Frame time cannot, unless drawing does too.
2. **The jelly forgets.** After a nudge the reference converges back to itself in every scene without a pile. The dynamics is a contraction there, so a small error made by a faster method is damped rather than amplified. That is what makes tracking over a whole run a fair demand.

## Ideas from far away

The five obvious routes are compiled SIMD code, a GPU port with graph colouring, modal reduction, level of detail and a neural surrogate. The field gravitates to them because the tools exist. They are tested in their own tracks, but were banned while looking for new mechanisms. Three candidates survived the check for concrete mechanism.

### A. Exponentiate the program

- **Mechanism.** In quantum mechanics one does not integrate a time-independent system step by step but applies its propagator. Treat the solver, not the elastic equation, as the system: take the linearisation `A` of its whole-frame map, including the order of its sweep, its numerical damping and its stuck feet. Then `A` already contains 12 substeps, and `A^n` contains 12n.
- **Why it is missed.** Reduced models are derived from the physics, so they reproduce the ideal jelly instead of the solver that people have tuned by eye. Solver error is treated as noise and not as part of the thing to be reproduced.
- **Why it can work.** The frame map is differentiable between contact events, and it is a contraction (fact 2). What is left is the nonlinear remainder, which can be measured at run time and corrected by a real frame when it grows.
- **How to kill it.** Count the modes needed to track `wobble` to 0.004 units. If a frame costs more than a real frame, or the remainder is large at ordinary amplitudes, it is dead.

### B. Run ahead and roll back

- **Mechanism.** Processors execute past a branch before they know its outcome. Jelly with nobody touching it has a known future, so another core computes it ahead, and the page only copies nodes. An input is a mispredicted branch: throw away the future and restart from that frame.
- **Why it is missed.** Physics engines are written as a function called once per frame. Rollback is known from networked games, where it hides latency and not compute.
- **Why it can work.** The solver is deterministic to the bit, so what is replayed is exactly what would have been computed.
- **How to kill it.** Measure the main thread time per frame, and the stall after an input. This is a main thread speedup only and never a throughput speedup.

### C. Sweep the diagonal

- **Mechanism.** Systolic arrays align DNA by moving along the anti-diagonals of the table, where no entry depends on another. The sequential Gauss-Seidel sweep has the same structure: its dependency graph has levels, and cells in a level can be done together with a result that is the same to the last bit.
- **Why it is missed.** Solvers are parallelised by colouring, which changes the order and so the behaviour. The change is accepted because nobody demands the same bits.
- **Why it can work.** Two cells that share no node commute exactly, also in floating point.
- **How to kill it.** Count the levels. If there are too few cells per level to fill a SIMD register, the gain is lost.

## Ledger

| # | Track | Hypothesis | Result | Verdict |
| --- | --- | --- | --- | --- |
| 1 | speculation | An untouched future can be computed ahead and replayed exactly | Replay is exact in 7 of 7 scenes. Showing a frame costs a copy of under 0.001 ms instead of a step of 0.9 to 4.1 ms while jelly moves. Same total work. | Survives the kill test, not built |
