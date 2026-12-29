# Performance research

The question: how much faster can this jelly run in a browser while it stays the same jelly? The target is 1000 times.

This file holds the protocol, the summary of results and the ledger of experiments. Each research track keeps its derivations in `docs/research/`.

## Protocol

### Reference

`bench/reference` is a frozen copy of the solver at commit `e2f3c37`: XPBD on a coarse lattice, one Gauss-Seidel sweep per substep, 720 substeps per second, double precision, JavaScript. "Same jelly" means the same as this. Never edit it.

### What counts as a speedup

One number cannot carry the claim, so there are four, and each is always reported under its own name.

| Name | Definition |
| --- | --- |
| Throughput | Awake cell-substeps that were really computed per second, sustained |
| Cost at an error | Time per simulated second of a stated scene, next to the error made. For methods that take fewer steps or skip work. |
| Main thread time | Time per frame that the page is blocked by jelly work, wherever the work is really done |
| Frame time | CPU and GPU time of a whole frame in the app |

A total speedup is written as a product with absolute times for every factor: scalar reference, best exact code on one core, all cores, GPU, change of algorithm.

Rules:

- State hardware, browser, scene, number of cells, and whether the figure is measured or derived. State precomputation time and memory.
- A speedup from hiding work (another thread, precomputation) is not a throughput speedup.
- A speedup from many jellies says nothing about one jelly. Report both ends.
- Compare on the same machine, one benchmark at a time (`bench/lock.ts`).
- `bench/holdout.ts` holds scenes that nobody may tune on. A method is run on them once, when it is finished.

### What counts as the same jelly

| Level | Test | Scenes |
| --- | --- | --- |
| Exact | Position, velocity and creep strain have the same bits in double precision in every frame, and the events are the same. Valid for a named JavaScript engine. | All |
| Tracking | The largest node error over the whole run stays below 0.004 units (0.2 mm) | land, wobble, stretch, poke, rest |
| Equivalent | Statistics of an ensemble of nudged runs cannot be told from those of the reference. Statistics, ensemble size and pass rule are fixed before measuring. | stack, chop |

**Random scenes.** Passing the five Tracking scenes is not enough. A solver that is not Exact must also report how many of 70 random scenes (`bench/research/arithmetic/drops.ts`: throws, kicks and pulls of every mould with random firmness and damping) exceed 0.004 units, next to two baselines on the same seeds. On seeds 1 to 70 the reference nudged by 1e-5 units/s exceeds it in 4, and the GPU kernel in 32 bits in 7. A kernel that updates its softening every fourth substep passes the five scenes with 0.0026 and exceeds the limit in 38. So the claim for the GPU kernel is "tracks in about 90% of random scenes", not "tracks".

The tolerance is a standard of imitation, not of accuracy. Halving the substep of the reference moves its own result 3 to 16 times that far in calm scenes ([prior art](research/prior-art.md), 4.5). The jelly was tuned by eye at 720 substeps per second, so the solver with its errors is what has to be reproduced.

## Baseline

Apple M6, one core, Node 26, `node bench/run.ts` for the times, lengths in units of 5 cm. The floor comes from `node bench/floor.ts`: every node of the reference gets a random nudge of up to 0.0001 units per second, and the largest node error against the untouched run is recorded for 20 seeds.

| Scene | Cells | Physics, mean ms | Physics, p95 ms | Deform, mean ms | Floor, median | Floor, worst |
| --- | --- | --- | --- | --- | --- | --- |
| land | 668 | 0.32 | 0.87 | 0.18 | 1.5e-6 | 2.5e-6 |
| wobble | 668 | 0.86 | 0.90 | 0.45 | 6.5e-7 | 1.1e-4 |
| stretch | 864 | 0.87 | 0.95 | 0.36 | 7.6e-7 | 1.3e-6 |
| poke | 652 | 0.73 | 0.85 | 0.35 | 5.3e-7 | 7.4e-7 |
| stack | 2188 | 2.65 | 3.40 | 1.21 | 1.0e-1 | 2.8 |
| chop | 1094 | 1.49 | 2.59 | 0.84 | 1.5 | 2.3 |
| rest | 668 | 0.18 | 0.84 | 0.10 | 5.4e-7 | 7.7e-7 |

Throughput of the reference: 668 cells * 12 substeps / 0.86 ms = 9.3 million cell-substeps per second (wobble, contacts included).

What follows:

1. **One jelly is already cheap.** Its physics takes 5% of a 60 fps frame and drawing it takes about 12 ms of GPU time on High. By Amdahl's law no solver, however fast, makes a one-jelly frame 1000 times shorter. Throughput can grow that much. Frame time cannot, unless drawing does too.
2. **A lone jelly forgets, a pile does not.** In the five scenes with one whole jelly the reference converges back to itself after a nudge. In `stack` and `chop` it ends up centimetres away in 20 of 20 runs. No method that rounds differently can track those two.
3. **Repeated errors add up.** An error made in every frame was amplified by up to 189 in `stretch` and 263 in `poke` ([prior art](research/prior-art.md), 4.2). While jelly is held or pressed, a method must stay near 0.00001 units per frame.
4. **The same arithmetic cannot run 1000 times faster on this machine.** A cell takes about 758 floating point operations, so 1000 times the reference is 7.1 TFLOP/s. The published peak of this GPU is 4.38 TFLOP/s, and with the mix of additions and multiplications in this kernel the ceiling is about 500 times. Reaching 1000 needs less arithmetic as well as more hardware.

### Correction

The first version of this protocol nudged a single node, found that the reference converged back to itself in every scene without a pile, and listed `chop` as calm. That test measured rounding of the recording. The literature track found the mistake, and `bench/floor.ts` confirmed it.

## The reference blew up

The renormalise partner saw it first: in rough play the reference blew up in 42 of 120 runs. No rough play is needed. Two jellies dropped on each other blow up from firmness 0.6, three nearly always above 0.8, and a single bear, heart, cube or dome does at firmness 1 after a fall of 2 units. Players could reach this with the firmness slider. It is as old as the solver.

**Cause.** The hourglass modes H of a cell get a force c H with c = 1.5 + 150 |H|⁴. The implicit step divides by 1 + q w c (shear + viscous), which takes c for the slope of the force. But the slope of |H|⁴ H along H is 5 |H|⁴. So a cell that folds overshoots by up to five times, and every sweep adds energy.

**Fix.** The divisor uses 1.5 + 5 · 150 |H|⁴. The force itself stays the same, and so does the resting shape.

| Runs that go wild | Before | After |
| --- | --- | --- |
| Rough play, three jellies (`bench/research/renormalise/soak.ts 120`) | 42 of 120 | 0 of 120 |
| Seven moulds, alone and in pairs, firmness 0.6 to 1 | 41 of 126 | 0 of 126 |
| Random piles of three, firmness 0.6 to 0.8 | 65 of 80 | 0 of 80 |
| The same, 0.8 to 1 | 80 of 80 | 4 of 80 |
| The same, 0.8 to 0.95 | not run | 2 of 320 |

What is left comes from cells under high pressure. Adding the pressure beyond the shear modulus to the main divisor gives 2 of 320 up to firmness 1, but moves `land` by 0.0076 units and costs work in every cell. Instead the slider now stops at 0.95. This remains open.

**What it changes.** Largest distance to the old reference: `land` 0.0030, `wobble` 0.0034, `rest` 0, `stretch` 0.049 (rms 0.005), `poke` 0.031 (rms 0.001). `stack` and `chop` are chaotic. Error figures from before this fix (ledger rows 1 to 23) were measured against the old reference. The seven scenes, the WebAssembly solver and the checks of the GPU solver were repeated against the new one: the first is exact, with 2.1 to 2.4 times the speed. `tests/physics.firm.test.ts` guards the fix; the old solver fails three of its four cases.

## Ideas from far away

The five obvious routes are compiled SIMD code, a GPU port with graph colouring, modal reduction, level of detail and a neural surrogate. The field gravitates to them because the tools exist. They are tested in their own tracks, but were banned while looking for new mechanisms. Three candidates survived the check for concrete mechanism. None of them is new as a mechanism: see [prior art](research/prior-art.md) for the closest known work and for what may be claimed.

### A. Exponentiate the program

- **Mechanism.** In quantum mechanics one does not integrate a time-independent system step by step but applies its propagator. Treat the solver, not the elastic equation, as the system: take the linearisation `A` of its whole-frame map, including the order of its sweep, its numerical damping and its stuck feet. Then `A` already contains 12 substeps, and `A^n` contains 12n.
- **Why it is missed.** Reduced models are derived from the physics, so they reproduce the ideal jelly instead of the solver that people have tuned by eye. Solver error is treated as noise and not as part of the thing to be reproduced.
- **Why it can work.** The frame map is differentiable between contact events, and for a lone jelly it is a contraction (fact 2). What is left is the nonlinear remainder, which can be measured at run time and corrected by a real frame when it grows.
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

## Ideas from far away, second round

After the GPU solver the problem looks different. The material law takes 13% of the GPU time and moving nodes between memory and registers about half. The arithmetic peak rules out 1000 times for the same cells and steps. Banned this time: tuning the kernel, half precision, colouring, modes of a whole frame, sleeping or skipping distant jelly.

### D. Renormalise the jelly

- **Mechanism.** In statistical physics one replaces blocks of a lattice by single sites and asks which couplings make the coarse system behave like the fine one. The couplings change with the scale. Here a block is eight cells, and the couplings are the five material constants and the time step.
- **Why it is missed.** A coarser mesh is treated as a loss of quality with the same material. But an unconverged solver has its own softness and damping, which depend on cell size and step, so the material must change with the lattice.
- **Kill test.** `node bench/research/renormalise/run.ts`. Constants fitted on one pudding run, then five other runs, compared on 14,000 surface vertices that both lattices share.

| Largest and rms distance to the reference, six runs | Rms | Max | Less work |
| --- | --- | --- | --- |
| Reference with its cells in reverse order | 0.003 to 0.009 | 0.009 to 0.028 | 1 |
| Reference with twice the substeps | 0.007 to 0.022 | 0.028 to 0.107 | 0.5 |
| Cells 2 times wider, 6 substeps, refitted | 0.007 to 0.020 | 0.033 to 0.101 | 12.4 |

One moving pudding takes 0.114 ms per frame instead of 1.151 ms in the same JavaScript on one core, 10 times less. It fails Tracking by a wide margin. But it is about as far from the reference as the reference is from its own finer steps, so it is not a worse solution of the jelly's equations, only another one. Multiplied with the GPU solver it would pass 1000 times. That product is derived and not measured, and contacts may take a larger share on a coarse lattice.

Untested: grabs, tools, cuts, tears, piles, other firmness and damping, and whether a person sees the difference.

### E. Hand the face to the neighbour

- **Mechanism.** A processor forwards a result to the next instruction instead of writing it to memory and reading it back. Neighbouring cells of a row share a face of four nodes, and in the order of the reference nobody else touches these nodes between the two cells. So a thread that walks along a row can keep the face in registers, already transformed: four nodes loaded and stored per cell instead of eight, and half of the forward transform.
- **Why it is missed.** Order-changing schedules such as colouring place neighbours far apart on purpose, so there is nothing to forward.
- **What is known.** The GPU solver loads eight nodes for every cell. Rows are 5.6 to 9.6 cells long. Exact, and useful only where neighbours have to run in sequence anyway.
- **How to kill it.** Build it. An earlier attempt to keep more in registers made the shader 3% slower.

### F. Shape the noise

- **Mechanism.** An audio converter with one bit sounds clean because the error of each sample is added to the next, which pushes the noise to frequencies that nobody hears. A solver that evaluates a term rarely, or roughly, can carry the missing momentum to the next evaluation. The error is then pushed to fast motion, which jelly damps.
- **Why it is missed.** Approximations in solvers are judged by the error of one step, not by its spectrum.
- **How to kill it.** Evaluate the loss terms and the creep strain every 2, 4 and 6 substeps, with and without carrying the debt. If carrying does not lower the final error by a large factor, it is dead.

## Ledger

| # | Track | Hypothesis | Result | Verdict |
| --- | --- | --- | --- | --- |
| 1 | speculation | An untouched future can be computed ahead and replayed exactly | Replay is exact in 7 of 7 scenes. Showing a frame costs a copy of under 0.001 ms instead of a step of 0.9 to 4.1 ms while jelly moves. Same total work. | Survives the kill test, not built |
| 2 | prior art | Our own protocol is sound | It was not: the floor test hid chaos in `chop`, and "replaced" substeps have no upper limit | Protocol corrected |
| 3 | exact CPU | Level order plus SIMD speeds up the solver without changing a bit | Exact in 7 scenes and 5 held-out scenes. Physics 2.0 to 2.6 times faster on one core, surface deformation 4.4 to 5.0 times (within 3.6e-7 units, not exact). 114 M cell-substeps/s on 12 workers with one jelly each, 12.4 times the reference on one core. Details in [exact CPU](research/exact-cpu.md) | In the app, one core |
| 4 | exact CPU | One jelly can be spread over several threads | Exact, but only 1.15 to 1.39 times faster at these sizes. The dependency chain is too long. | Dropped |
| 5 | exact CPU | Single precision doubles the lanes and so the speed | 7 to 10% slower with state in doubles, about 1.2 times faster without. Gathering nodes eats the wider lanes. | Dropped |
| 6 | rendering | The same picture can be drawn for less | High, 1440x900 at 2x, GPU time: one moving jelly 12.5 to 6.4 ms, many pieces 15.2 to 8.7 ms, knife 18.0 to 9.4 ms, a resting scene 12.5 to 0 ms because nothing is drawn. Repeated independently. Between 0.03% and 0.12% of pixels differ by more than 2/255, most of them alone (the knife scene is the worst; an earlier version of this row said 0.08%). Details in [rendering](research/rendering.md) | In the app |
| 7 | propagator | A linear propagator of a whole frame replaces 12 substeps | Error 0.068 at a motion of 0.23 units, and a dense propagator takes 28 times more operations. Details in [propagator](research/propagator.md) | Dropped |
| 8 | propagator | A learned quadratic frame map with 128 modes tracks a free jelly | Error settles near 0.006, above the tolerance of 0.004. Fails 1 of 2 held-out scenes it ran on. 1.1 to 1.5 times faster over a session. | Dropped |
| 9 | propagator | The nonlinear remainder needs only 3 evaluations per frame | 0.0009 with a nailed foot, 0.0031 with a real one. At most about 3 times fewer operations (derived). | Survives, not built |
| 10 | propagator | The order of the sweep does not matter | It does: eight colours, reversed and shuffled orders miss the tolerance 12 to 55 times over. Repeated independently. | Colouring ruled out |
| 11 | stutter | The hiccup at the first touch is the jelly's | It was the sound: creating the first `AudioContext` blocks the page for 96 ms. Created while loading, the frame of 117 ms is gone. The longest frame of a play session is now the first slice, 50 ms. | In the app |
| 12 | webgpu | Overlapped substeps keep the exact order of the reference at full GPU speed | 1064 M awake cell-substeps/s with 1536 puddings, 116 times the scalar reference, 58 times exact SIMD on one core, 9.3 times 12 workers. Repeated independently: 1057 M. Lone jellies track in all scenes the engine supports, held-out ones included, but 3 of 112 random drops miss the tolerance. Tests only contact points near the foot; with all points 500 M. Details in [WebGPU](research/webgpu.md) | Survives, not in the app |
| 13 | webgpu | 1000 times the reference fits on this GPU | Elasticity alone would need 1.7 times the measured arithmetic peak of 2.58 T fused operations/s | Ruled out for this kernel |
| 14 | renormalise | A coarser jelly with refitted constants moves like the reference | 10 times faster on one core. Fails Tracking. As far from the reference as the reference with twice the substeps. | Survives the kill test, needs a test by eye |
| 15 | renormalise | What is left is a fixed offset of the resting shape | Taking the offset off changes the rms error by less than 15% | Dropped |
| 16 | stutter | The new renderer brought back a freeze during play | It did not. When the GPU is overloaded, the governor lowers the quality once and resizes the canvas, which blocks for 50 to 250 ms. The build before does the same. Three runs against three had suggested otherwise. | Known, open |
| 17 | arithmetic | A leaner form of the same cell law makes the GPU solver faster | 408 instructions instead of 466, and 1.00 times the speed. Details in [arithmetic](research/arithmetic.md) | Dropped |
| 18 | arithmetic | Handing a face from cell to cell saves memory traffic and so time | Exact, but 18 to 24% slower: the kept numbers occupy registers | Dropped |
| 19 | arithmetic | Carrying the error of rare or 16-bit terms hides it (idea F) | Carrying never lowered the error. Rarer or 16-bit terms miss the tolerance in about half of 70 random scenes. | Dropped |
| 20 | arithmetic | Five Tracking scenes are enough to accept a kernel | They are not: four variants passed all five and failed about half of 70 random scenes. Repeated independently for one of them: 0.0026 on the five, 38 of 70 random scenes missed. | Protocol extended |
| 21 | renormalise | A coarse jelly with derived constants passes Lookalike | It fails: 11 of 28 lone scenes, 0 of 5 held-out ones, no pile, slice or drop. The old constants pass 1 of 28, the reference with 8 substeps 7 of 28. 3.5 times faster on one core, not 12, because contacts do not shrink with the cells. Details in [renormalise](research/renormalise.md) | Fails its rule. Waits for the blind test |
| 22 | webgpu | The foot shortcut can be made safe | A search picks the shortest schedule that covers every contact found. 1792 kicked jellies end with the same bits as with all points tested (partner's figure). 1050 M cell-substeps/s for pudding, 740 M for bear, 114 times the reference. Repeated independently for other moulds: heart 1044 M, bear 739 M. | Survives. In `field.html`, not in the lab |
| 23 | cutting | No frame with a cut takes over 8 ms | Missed. Longest frame in Chrome, before and now: first slice 60.6 to 20.5 ms, later slices 24 to 33 ms down to 13 to 15 ms, smash 25.4 to 15.5 ms, with the same pieces to the bit. Details in [cutting](research/cutting.md) | In the app |
| 24 | reference | The reference is stable | It was not. See [The reference blew up](#the-reference-blew-up). | Fixed in every solver |
| 25 | offload | A worker can do the jelly's work before the page needs it, without changing a bit | Exact in 7 of 7 scenes and 5 of 5 held-out ones. Main thread per frame: 30 pieces 3.9 to 1.3 ms, smash 3.6 to 1.8, tear 1.45 to 1.0 (repeated independently). Nothing for jelly that is being touched. It hides work: all threads together take up to 71% more. Details in [offload](research/offload.md) | In the app |
| 26 | offload | Cuts and tears prepared between frames remove the late frames | Longest frame: tear 16 to 18 down to 5 to 6 ms, smash 12 to 13 down to 6, slices 10 to 11 down to 8 (repeated independently; the partner's runs gave 8 to 10 for slices). Grinder 16 down to 9 to 10, still over the aim of 8 ms | In the app |
| 27 | offload | Hitches come from jelly alone | They do not. Making a sound at the moment it is heard blocked the page for 2 to 18 ms. Sounds are now made ahead, about 0.9 MB | In the app |
| 28 | offload | Milliseconds of a paced frame can be compared between runs | They cannot. The same build took 4.23 or 2.13 ms, depending on what other programs did to the clock. Compare in turn | Protocol |
| 29 | rendering | The GPU time of a frame can be halved again with the same picture | It cannot, with what was tried. One jelly on High: 6.4 to 5.8 ms paced (4.2 to 3.8 in a row). Many pieces and the knife: at most 2%. Against the first renderer 12.4 to 5.8 ms (repeated independently). Details in [rendering](research/rendering.md) | Small gain in the app, goal missed |
| 30 | rendering | The freeze at a change of quality comes from making new targets | It came from resizing the canvas, which waits for the queue of the GPU. With a canvas of one size the change to Medium takes 17 to 50 ms at five times the load, before 100 to 117 | In the app |
| 31 | rendering | The last frame can be reused, moved along with the jelly | 7 to 41% of the jelly's pixels are off by more than 2/255 after one frame, even with exact motion, because refraction does not move with the skin | Dropped |
| 32 | rendering | Shading every other pixel saves time | 26% slower in a row | Dropped |
| 33 | rendering | All jellies drawn as one mesh | Script per frame with 29 pieces 1.05 to 0.54 ms | In the app |
| 34 | rendering | Pictures of the reference are a fixed standard | Not to the last pixel. A dead branch in its own shader changes 0.06 to 0.07% of the pixels in `pieces` and `knife`, so about half of the limit of 0.12% measures the compiler there | Protocol |
| 35 | offload | Loose liquid can be worked out on another thread, though a page reads the answer a frame late | It can, if each vertex is moved along with the jelly it clings to. Script per frame, 4 pieces pouring: 3.6 to 0.8 ms, worst 13.0 to 5.4. Four times slower: 8.8 to 2.6, worst 28 to 14. The browser as a whole uses 40% more processor time meanwhile. Details in [loose liquid](research/liquid-offload.md) | In the app |
| 36 | rendering | Without three.js, and with modules and shaders packed better, the game is lighter and looks the same | 757 to 528 kB packed, played 0.3 s earlier, 1.0 s on a slow line. Script for a picture halved, sum of 35 moments 14.5 to 7.6 ms. The GPU time stays the same. Not tried on Windows. Details in [drawing layer](research/drawing-layer.md) | On a branch |
