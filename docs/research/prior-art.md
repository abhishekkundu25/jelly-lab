# Prior art, and an attack on our own protocol

Written 2026-12-22 against commit `d956061`. This file has three jobs: say what others have already done, say what is honestly new in our ideas, and find the holes in `docs/PERFORMANCE_RESEARCH.md` before a reviewer does.

How sure each number is:

| Mark | Meaning |
| --- | --- |
| P | Read in the paper, the official page or the source itself |
| D | Derived here from P numbers, with the calculation shown |
| S | Seen only in a search result or abstract, not in the full text |
| M | Measured here, on the frozen reference (Apple M6 Mac mini, Node 26.10) |

## Summary

1. **The floor test does not support fact 2 of the protocol.** It nudges one velocity component of one node per body, and five of its seven published values are the rounding of the Float32 recording. When a nudge of the documented size is applied to every node, `stack` and `chop` miss the 0.004 tolerance in 12 of 12 runs, with a median largest error of 1.5 and 1.9 units. The published floor of `chop` is 8.1e-6. No method that is not bit-exact can track these two scenes.
2. **1000 times is out of reach for the same arithmetic on this machine.** The sweep needs about 760 floating-point operations per cell. One thousand times the reference rate is 7.1 TFLOP/s. The measured FP32 peak of an M6 GPU is 4.38 TFLOP/s [M6]. The best conceivable port reaches about 500 times, and about 100 times when the data has to come from main memory. Anything beyond that has to replace work, not run it faster.
3. **None of A to D is new as a mechanism.** The nearest work to A appeared in February 2026 [Chang26] and does most of what A describes. C is the opening example of a paper from 1974 [Lamport74]. What can be claimed is a combination, a measurement and a standard of proof.

## 1. Real-time deformable simulation, 2016 to today

"Element-iterations per second" is elements x steps x iterations / time. It is the closest thing to our cell-substeps per second, because our solver does one sweep per substep. It ignores that the methods converge at different speeds, that a tetrahedron is cheaper than our cell, and that some times include collisions. A cube splits into 5 or 6 tetrahedra.

For scale, **our reference does 9.3 million cell-substeps per second on one CPU core** (668 cells x 12 / 0.86 ms), and the target is 9.3 billion.

| Work | Problem (P) | Time (P) | Hardware (P) | Element-iterations per second (D) |
| --- | --- | --- | --- | --- |
| XPBD small steps [Macklin19] | Beam, 12,800 tets, 100 substeps | 6 ms per frame | RTX 2080 Ti | 12,800 x 100 / 6 ms = 213 M |
| Stable neo-Hookean XPBD [Macklin21] | Elephant tissue, 80,000 tets | 8 ms per frame, with self-collision and skinning | RTX 2080 Ti | Substep count not found |
| Clustered block XPBD [TonThat23] | Bunny, 56,371 tets, 50 substeps | 52.8 ms per 10 ms step | RTX 2060 Super | 56,371 x 50 / 52.8 ms = 53 M |
| XPBD as measured by [Chen24] | Squishy ball, 700,000 tets, 2 x 120 iterations | 0.32 s per frame | RTX 4090 | 700,000 x 240 / 0.32 s = 525 M |
| VBD [Chen24] | Same ball, 230,000 vertices, 120 iterations | 15 ms per step | RTX 4090 | 700,000 x 120 / 15 ms = 5.6 G |
| VBD [Chen24] | 216 balls, 151 M tets, 40 iterations | 3.6 s per step | RTX 4090 | 151 M x 40 / 3.6 s = 1.7 G |
| VBD [Chen24] | 4 octopi, 60,000 tets, 10 iterations | 1.1 ms per step | RTX 4090 | 60,000 x 10 / 1.1 ms = 545 M |
| JGS2 [Lan25] | Dragon, 100,000 elements, 9 iterations | 7.3 ms per step of 1/100 s | RTX 3090 | 100,000 x 9 / 7.3 ms = 123 M |
| JGS2 [Lan25] | 6 armadillos, 6 M elements, 58 iterations | 883 ms per step | RTX 3090 | 6 M x 58 / 883 ms = 394 M |
| MGPBD [Li25] | Muscles, 1.667 M tets, 20 iterations | 40.6 s per frame (step 3 ms) | RTX 4090 | 1.667 M x 20 / 40.6 s = 0.8 M |
| Galerkin multigrid [Xian19] | Armadillo, 306,957 elements, 1 nonlinear iteration | 55.2 fps | RTX 2080 | 306,957 x 55.2 = 17 M, each a whole V-cycle |
| VBD with Anderson acceleration [Yang26] | Bunny, 59,588 tets | 86.0 ms | RTX 4090 | Not derived: iteration count not checked |

Rigid bodies, for comparison. The unit is body-iterations.

| Work | Problem (P) | Time (P) | Hardware (P) | Body-iterations per second (D) |
| --- | --- | --- | --- | --- |
| AVBD [Giles25] | 110,000 blocks, 4 iterations | 3.5 ms solve, 9.8 ms with collision detection | RTX 4090 | 110,000 x 4 / 3.5 ms = 126 M |
| AVBD [Giles25] | 510,000 blocks, 3 iterations (Table 1; the Figure 3 caption says 4) | 10.3 ms solve | RTX 4090 | 510,000 x 3 / 10.3 ms = 149 M |

Reduced models, neural models and particles. Their cost does not depend on the mesh, so an element rate means little.

| Work | Problem | Time | Hardware |
| --- | --- | --- | --- |
| Subspace integration [Barbic05] | Bridge, 4 reduced dimensions | Over 200 kHz (S) | Not found |
| Hyper-reduced projective dynamics [Brandt18], as timed by [Holden19] | Bunny, 2,503 vertices | 2.83 ms per frame (P, in Holden) | One CPU thread |
| Subspace neural physics [Holden19] | Same bunny, 128 / 64 bases | 113 / 34 microseconds per frame, against 2.5 s for Maya nCloth (P) | One CPU thread |
| Simplicits [Modi24] | Mesh monkey | 51 ms per step (P) | RTX 3070, PyTorch |
| Affine body dynamics [Lan22] | Nearly rigid bodies with 12 degrees of freedom each | Several scenes at 143 to 1,000 fps (P) | RTX 3090 |
| MPM [Fei21] | Snow, 1.33 M particles | 68.5 fps (P) | 4 Tesla V100. Steps per frame in that scene not found |
| Muscle-driven XPBD with geometric multigrid [Li26] | Full body | 18 ms per frame (P) | RTX 4090 |

What to take from this:

- **Our target is above everything in the table.** The best figure is 5.6 G tetrahedron-iterations per second on an RTX 4090. With 5 tetrahedra per cell, 9.3 G cells are about 47 G tetrahedra, or 8 times that figure.
- **Published ratios depend on the baseline.** Holden's 300 to 5000 times compares a network on one thread with an offline Maya solver (2.5 s per frame). Against another real-time reduced method the same paper reports about 5 times (P). A reviewer will treat our number the same way.
- **The new solvers answer another question.** VBD, JGS2, multigrid and Chebyshev or Anderson acceleration all approach the converged solution faster. Our reference is one unconverged sweep. A better solver gives a different jelly unless it is matched to the reference on purpose.
- **Numbers inside a paper can disagree.** The caption of Figure 7 in [Chen24] gives 0.11 s per frame for the squishy ball. Table 1 (15 ms per step, two steps per frame) and Figure 19 (0.031 s per frame) agree with each other. With the caption the rate would be 1.5 G instead of 5.6 G.

## 2. The browser

| Engine | What it is | Published numbers | Rate |
| --- | --- | --- | --- |
| threers `SoftBody` [Threers] | XPBD on cubes split into 5 tetrahedra, 12 substeps per frame, Rust. The CPU solver reproduces a JavaScript original bit for bit. | Jellyfish, 7,747 particles: 7.8 ms per frame on the CPU, 1.9 ms GPU + 0.4 ms CPU. Octopus, 12,640 particles: 9.4 ms, 2.0 + 0.4 ms. Apple M4 Pro (P). In a browser: 9 ms for the JavaScript, about 8 ms for WebAssembly (P, creature not stated) | CPU: 7,747 x 12 / 7.8 ms = 11.9 M and 16.1 M particle-substeps/s. GPU: 40 M and 63 M (D) |
| three-avbd [ThreeAVBD] | AVBD in WebGPU | 110,442 bricks, 4 iterations: 9.27 ms, M4 Max, headless Dawn. Soft ball, 6,000 tets, 5 iterations: 1.52 ms per step (P) | Ball: 6,000 x 5 / 1.52 ms = 20 M tet-iterations/s (D) |
| WebGPU cloth [Sung25] | Mass-spring, explicit Euler | 60 fps up to 640,000 nodes without collisions, RTX 4070 Ti. 3.05 fps at 65,500 nodes against a 50,000-triangle model (P). Steps per frame not found | At least 640,000 x 60 = 38 M node-frames/s (D). 60 fps at every size looks like a display limit, so this is a lower bound |
| WebGPU-Ocean [Ocean] | MLS-MPM fluid | About 100,000 particles in real time on integrated graphics, about 300,000 on "decent GPUs" (P) | Step rate not found |
| TetSim [TetSim] | Shape-matching tetrahedra in WebGL, next to a neo-Hookean CPU version | "~20x speedup" of GPU over CPU, with a different material (P) | No absolute numbers found |
| holtsetio softbodies [Holtsetio] | The same solver in WebGPU with collisions | None found. 180 steps per second and 100 bodies are the defaults in the source (P) | Not found |
| Tetrament [Tetrament] | The same solver as a library | None found | Not found |
| Ten Minute Physics 10 [Mueller] | XPBD edges and volumes, plain JavaScript | None found. The bunny has 1,351 tets, 10 substeps at 60 Hz (P, counted in the file) | Not found |
| Rapier [Rapier] | Rust and WebAssembly. Soft bodies since the 0.21 JavaScript release (autumn 2026): shape matching, constraints or FEM | No soft body timing found in the guide or the announcement | Not found |
| NeDO-Web-Sim [NeDOWeb] | Neural optimiser for cloth and tetrahedra in WebGPU | No timing found in the README | Not found |
| Jolt in WebAssembly, ammo.js | Soft bodies exist in both (S) | No soft body timing found | Not found |

### A fair "standard browser implementation"

A standard implementation is what a competent developer gets from public code: XPBD with edge and volume constraints on a coarse tetrahedral lattice, 10 to 12 substeps, one iteration, scalar JavaScript, one thread.

**On that scale our reference is not a slow implementation.** It handles 996 nodes x 12 / 0.86 ms = 13.9 M node-substeps per second, contacts included (D). The threers CPU solver handles 11.9 to 16.1 M on an M4 Pro. The chips and materials differ, so this shows the same class and no ranking. It also means that "faster than the usual browser jelly" and "faster than our reference" are close to the same claim for JavaScript, and different claims for WebAssembly with SIMD and threads or for WebGPU.

Proposed outside baselines, not run here:

1. **Axolotl Jelly** [Axolotl], commit `eafaa75`. It is plain JavaScript under the MIT licence, `sim.js` does not touch the page in its solver, and it also runs 12 substeps per frame. The file declares a class and has no exports. Load `shape.js` and `sim.js` with `node:vm`, build the creature, call the step 600 times under `bench/lock.ts`, and report particles x 12 / time, and also tetrahedra x 12 / time.
2. **Ten Minute Physics 10** [Mueller]. Copy the `SoftBody` class out of the page, stub the three.js calls in `updateMeshes`, and time `preSolve`, `solve` and `postSolve` for the bunny. This is the version most people have seen.
3. **threers in a browser**, `?solver=gpu` and `?solver=cpu`, as the state of the art for the same kind of toy.

## 3. Prior art for our own ideas

### A. Exponentiate the program

| Closest work | What it already does |
| --- | --- |
| Low-rank Koopman deformables [Chang26] | Fits a low-rank linear operator to the step map of a deformable simulator, on displacement and velocity together. Advances N steps with one power. Treats forces as impulses on the state. Shows interactive dragging. |
| The same for fluids [Chen25], and DMD in general [Schmid10] | Linear propagators learned from the output of a solver |
| Time-stepper analysis [Tuckerman00] | Treats an existing time-stepping code as a black box and works with its linearisation |
| Precise time integration [Zhong94] | Reaches 2^N small steps by squaring the step matrix N times |
| Exponential integrators in graphics [Michels14], [Chen18], and with Krylov subspaces [Pari24] | Exact linear part, approximate nonlinear part |
| Precomputed deformable scenes [James03] | Tabulates state space dynamics and impulse responses |
| Trajectory piecewise-linear models [Rewienski01] | Switches between several linearisations of a nonlinear system |
| Powers of linear stencils with the FFT [Ahmad21] | Evolves a grid by many steps at once in less than N x T work |
| Parareal [Lions01], time-parallel cloth [Liang18] | Parallel in time with a cheap coarse model |

The protocol says that reduced models "are derived from the physics, so they reproduce the ideal jelly instead of the solver". That is no longer true. DMD models are fitted to solver output and inherit its numerical damping.

What is left that differs: A is the Jacobian of one specific solver and not a fit to trajectories. It includes stuck contacts, which [Chang26] lists as future work. It is judged by the largest node error against that solver over whole runs, while [Chang26] reports mean squared error in percent. It has a run-time test that falls back to a real step. I did not find these four together.

Honest wording: "We apply a known idea, a low-rank linear propagator, to the Jacobian of an unconverged XPBD step including its contact state, and we measure how far it tracks the solver." Do not write "we propose to treat the solver as the system".

### B. Run ahead and roll back

| Closest work | What it already does |
| --- | --- |
| Timewarp rigid bodies [Mirtich00] | Optimistic simulation with rollback, after Jefferson's time warp from 1985 |
| Speculative asynchronous contact [Ainsley12] | The same principle for deformable contact, with unchanged results, two orders of magnitude faster than its predecessor |
| RetroArch run-ahead [RunAhead] | Computes frames ahead in the background from save states and rolls back to the moment of the input. It has a mode with a second instance. |
| Rollback networking in games | Deterministic state, prediction, restore, replay |

What differs is the goal. Run-ahead hides the latency of a game, and ours empties the main thread of a page. The mechanism is the same.

Honest wording: "We use run-ahead, known from emulators and rollback networking, to move jelly physics off the main thread while nobody touches it." It is an engineering result. The report must include the share of time in which a user does touch the jelly, because the gain is zero there.

### C. Sweep the diagonal

[Lamport74] opens with a Gauss-Seidel relaxation loop, runs it in parallel along the planes `2I + J + K = constant`, and requires that this "must be done in such a way as to produce the same results as the given loop" (P). The index `I` is the sweep number, so the paper also overlaps successive sweeps in time. For irregular meshes the same thing is level scheduling [Anderson89]. [Park15] uses it for a Gauss-Seidel smoother because colouring changes the convergence, and scales it to 60 cores. Sparse tiling [Strout04] groups several irregular sweeps for the cache.

The protocol says this is missed because "nobody demands the same bits". High-performance computing has demanded the same order for decades. In graphics, my searches for order-preserving scheduling of position-based dynamics found only colouring. That is weak evidence, since engine code is rarely described in papers.

Two warnings for the partners. Overlapping substeps is only legal if grabs, welds, contacts and the velocity update fit in the dependency graph. The bits are the same only if the arithmetic inside a cell is unchanged, so no fused multiply-add and no Float32.

Honest wording: "We apply level scheduling to a nonlinear XPBD sweep in the browser and verify bit-identical trajectories." The contribution is the speed on this lattice and the verification.

### D. Eliminate the stiff volumetric term exactly

Per cell this is already in the code. `relief` in `bench/reference/physics/elasticity.ts` is the Sherman-Morrison formula for a rank-one volumetric term. [Macklin21] separates the hydrostatic constraint inside XPBD, and [TonThat23] solves the hydrostatic and deviatoric constraints of an element as one block.

If D means a global solve, it is a pressure projection. [Irving07] conserves volume that way for deformable bodies. [Francu21] uses a mixed formulation with static condensation against locking (S). Fluid solvers have removed the fast pressure waves by projection since the 1960s.

There is also a problem of principle. The reference does not solve the volumetric term exactly. One sweep leaves an error that is part of its look. Exact elimination gives a better material and another jelly, so it has to be matched to the reference like any other coarser method.

Honest wording: "a standard Schur complement of the volumetric term". I found nothing to claim here, unless the group means something more specific than the brief says.

## 4. Attack on the protocol

### What a reviewer would reject

**4.1 The floor test measures the recording, not the jelly.** `bench/run.ts` adds 1e-4 to `body.velocity[0]`, which is the x velocity of the first node of about a thousand. After one frame that node is off by 1.1e-7. The run is then compared in Float32, whose rounding near 1 is also 1.2e-7. The published floors of `land`, `wobble`, `poke` and `rest` (1.2e-7 to 1.3e-7) and `stretch` (2.4e-7) are this number.

The same reference, compared in double precision (M):

| Scene | Published nudge, one node | 1e-4 on every node, same direction | 1e-2 on every node | Random nudge up to 1e-4 on every node, 12 seeds: median, largest | Seeds above 0.004 |
| --- | --- | --- | --- | --- | --- |
| land | 1.1e-7 | 1.6e-5 | 1.6e-3 | 1.5e-6, 2.8e-6 | 0 of 12 |
| wobble | 1.1e-7 | 1.1e-4 | 1.5e-3 | 1.1e-4, 1.1e-4 | 0 of 12 |
| stretch | 1.0e-7 | 1.4e-5 | 1.2e-2 | 6.7e-7, 1.6e-6 | 0 of 12 |
| poke | 8.1e-8 | 6.3e-6 | 2.9e-3 | 5.4e-7, 7.1e-7 | 0 of 12 |
| stack | 2.1e-2 | 2.1 | 4.0 | 1.5, 2.8 | 12 of 12 |
| chop | 8.1e-6 | 2.0 | Pieces differ | 1.9, 2.1 | 12 of 12 |
| rest | 1.1e-7 | 7.6e-6 | 1.5e-3 | 5.0e-7, 6.5e-7 | 0 of 12 |

`chop` is not a mismatch of piece order. With 1e-4 on every node, the centroids also end up to 1.0 unit apart under nearest matching. The largest node error is 2.6e-6 at frame 10, 9e-4 at frame 40 with 6 pieces, 0.018 at frame 50 with 8 pieces, 0.5 at frame 80 with 16 pieces, and 2.0 at the end. One unit is 5 cm, so the reference puts a node 10 cm away from itself.

So fact 2 holds for a single untouched or lightly touched jelly, and not for cuts followed by piles. "Every scene without a pile" hides that `chop` ends as a pile of 16 pieces. The step from 1e-4 to 1e-2 in `stretch` shows that the answer also depends on the size of the nudge.

**4.2 "A small error is damped" needs a gain.** A faster method makes an error in every frame, not once. I added a small shear to the reference after every frame, with zero at the table and `e` at the top, and divided the largest error by `e` (M):

| Scene | e = 1e-5 | e = 1e-4 | e = 4e-4 |
| --- | --- | --- | --- |
| land | 30 | 21 | 8 |
| wobble | 11 | 5 | 2 |
| stretch | 189 | 65 | 40 |
| poke | 263 | 37 | 18 |
| rest | 3 | 2 | 2 |

In `stretch`, an error of 1e-4 per frame already ends at 6.5e-3 and fails. To pass, a method has to stay near 1e-5 per frame when jelly is held or pressed. This is one kind of error, so the gains are examples and not bounds.

**4.3 The denominator is one scalar core, and the target sounds like an algorithm.** Rule 1 of [Hoefler15] asks for the kind of base case and its absolute speed. [Lee10] found that GPU gains of 100 times shrank to 2.5 on average once the CPU code was tuned. A GPU result divided by scalar JavaScript in double precision mixes five factors: compiler, vector width, cores, precision and algorithm. The reference is fine as a definition of the jelly. It is not acceptable as the only speed baseline.

**4.4 "Cell-substeps replaced per second" has no upper limit.** `A^n` for n = 1000 replaces 1000 frames with one product. A sleeping jelly replaces everything for nothing. A reviewer will reject any headline built on this unit.

**4.5 The tolerance is an imitation standard and not an accuracy standard.** The solver uses `STILL_DISTANCE` for contact points over 0.4 s, and lets it grow while a body stays calm. It says what counts as rest. It does not say that a moving jelly with 0.2 mm of error looks the same. I also ran the reference with smaller substeps, with the contact search interval kept the same in seconds (M):

| Scene | 720 against 1440 per second, largest error | 720 against 2880 | 720 against 1440, in multiples of 0.004 |
| --- | --- | --- | --- |
| rest | 1.4e-2 | 1.9e-2 | 3.5 |
| land | 4.1e-2 | 7.4e-2 | 10 |
| poke | 4.7e-2 | 6.2e-2 | 12 |
| wobble | 6.5e-2 | 9.3e-2 | 16 |
| stretch | 4.0 | 1.8 | 1000 |

Some contact constants are per substep, so this is not a clean convergence study. It still shows that the reference is much further from its own finer steps than the tolerance allows a faster method to be. That is defensible, because the look was tuned at 720. It must be said, because "error below 0.2 mm" will otherwise be read as accuracy.

**4.6 "Exact" is defined by bits but tested on rounded output.** `compare` reads `body.position`, a Float32Array, at the end of each frame. Doubles, velocities and creep strain could differ and still be reported as `bit-exact`. The test is also tied to one engine. ECMAScript calls `Math.hypot`, `Math.sin` and `Math.cos` implementation-approximated [ECMA], and the reference uses such functions. A GPU cannot reach this level at all: WGSL has no 64-bit floats, and an implementation "may reassociate operations" and may fuse them [WGSL].

**4.7 The timing is not what a user gets.**

- The benchmark runs in Node. No browser is measured, although the claim is about browsers.
- It reports the fastest of three runs for each frame separately. That builds a run that never happened, and hides garbage collection and late compilation. The "p95" is the 95th percentile of those minima.
- The reference always runs first in the same process, so both share compiled code, type feedback and heat.
- In a page, `performance.now()` has a resolution of 100 microseconds, or 5 with cross-origin isolation [MDN]. A physics step of 0.3 ms cannot be timed one by one without isolation. Shared memory for threads needs the same headers.
- The document says 9.4 M cell-substeps per second. The table gives 668 x 12 / 0.86 ms = 9.3 M.

**4.8 The scenes are small and also serve as training data.** All have 652 to 2,188 cells, one material setting and one script. Modes or parameters fitted on `wobble` and tested on `wobble` prove nothing. Nothing covers high firmness, low damping, a tear, a body near inversion or thousands of cells. The comparison also ignores surfaces, normals, tear events and impact events, which the user sees and hears.

### Changes I ask for, most important first

1. **Fix the floor test and reclassify `chop`.** Nudge every node with random velocities, use at least 20 seeds, compare in double precision, and report median and maximum. Only `land`, `wobble`, `stretch`, `poke` and `rest` may use Tracking. `stack` and `chop` need Exact or Equivalent. Withdraw fact 2 as written. Add the gain test of 4.2.
2. **Report four numbers as a product, with absolute times.** Scalar reference, then the best single-core CPU version, then all cores, then the GPU, then the change of algorithm. Add one outside baseline from section 2. Give the headline against the best exact CPU version, and the ratio to the scalar reference next to it.
3. **Drop "replaced" from the throughput definition.** Use awake cell-substeps that were computed. For methods that skip work, report time per simulated second for a stated scene and error, as a curve of error against cost.
4. **Report the ceiling.** Print operations per cell, the share of peak and the bytes moved. Section 5 has a first version.
5. **Hold scenes back.** Freeze a second set with other shapes, firmness, damping and random inputs, and do not look at it until a method is finished. Add a scene with 20,000 or more cells.
6. **Measure in browsers.** Use Chrome and Safari at least, on an isolated page, with the version, the date and the commit in the output. Use fresh processes in random order, 10 or more runs, the median of whole runs with a confidence interval, and p95 and p99 of real frames.
7. **Compare the full state for Exact.** Hash the doubles of position, velocity and creep strain, plus the event list, in every frame. Name the JavaScript engine in the claim.
8. **Define Equivalent as a test.** Fix the statistics, the ensemble size and the pass rule before measuring. "As closely as the reference agrees with itself" needs two distributions and not two runs.
9. **State precomputation and memory.** A propagator per shape, material and contact state has a cost that arrives when a user makes a cut.

## 5. How fast can the same arithmetic go

`solveCells` has about 467 additions, 285 multiplications and 6 divisions per cell, counted from the source without index arithmetic (within a few percent, M). Contacts, prediction and velocities come on top.

| Quantity | Value |
| --- | --- |
| Reference, elasticity only | 758 x 9.32 M = 7.1 GFLOP/s (D) |
| 1000 times that | 7.1 TFLOP/s (D) |
| Measured FP32 peak of a 12-core M6 GPU, the GPU in this machine | 4.38 TFLOP/s [M6] (P) |
| Ratio at 100% of peak | 4.38 T / 7.1 G = 620 (D) |
| Ratio when every multiplication is fused with an addition and the rest are single additions | 2.19 T / 473 / 9.32 M = 500 (D) |
| Main memory, measured | 150 GB/s [M6] (P) |
| Ratio when all data streams from main memory at about 150 bytes per cell-substep | 150 G / 150 / 9.32 M = 107 (D, the byte count is a rough estimate) |

Real kernels reach a fraction of peak. The FFT in [M6] reaches 35% with data in the cache. A GPU port in the range of 50 to 200 times would therefore be a very good result, and only for many cells, since one jelly of 668 cells cannot fill the GPU. Large scenes need several substeps per pass over memory, which is where the time overlap of [Lamport74] would pay.

## 6. The most promising mechanism that is not on the list

**Keep the linear part exact and freeze the nonlinear remainder.** Exponential time differencing [Cox02] solves `u' = L u + N(u)` with the exact flow of `L`, and holds `N` constant or extrapolates it over a long step. Apply it to the discrete solver. Let `S` be one reference substep, `a` its Jacobian at rest and `n(u) = S(u) - a u`. Then one frame is

    u_12 = a^12 u_0 + sum over j of a^(11-j) n(u_j)

with nothing approximated. The approximation is to evaluate `n` once or twice per frame and to interpolate it in between. In reduced coordinates the sum over `j` is a precomputed matrix. A second saving is to evaluate `n` on a few dozen well-chosen cells, as cubature does [An08].

Why I believe in it: idea A alone fails when the remainder matters, and then falls back to a full frame. This version puts the remainder into the step. The stiff volumetric waves that force 720 substeps are mostly linear and sit in `a`. The remainder comes from rotation and large bending, which change at a few hertz. The parts are old. In one search I did not find them combined with hyper-reduction for a deformable body, which is not proof that nobody did it.

Smallest falsifying experiment, offline and without new engine code:

1. Take `wobble` with stuck feet, or the clamped test bed in `bench/research/propagator/clamped.ts`. Record the state in every substep. Get `a` by finite differences, in the coordinates of the body's mean rotation.
2. Compute `n(u_j)` from the recorded run. Replace the 12 values in each frame with 1, 2 or 3 of them, interpolated, and advance with the exact `a`. Use the method's own state and not the recorded one, so that errors add up.
3. Read off the largest node error over the run.

It is dead if 3 evaluations per frame do not stay below 0.004. Each evaluation costs about one reference substep, so without cubature the gain cannot exceed 12 divided by the number of evaluations. It is also dead if `n` evaluated on 10% of the cells cannot reproduce the full `n` to about 1e-5 per frame, the level that 4.2 asks for.

A companion for contacts: when feet stick or slip, `a` changes in a few rows. The capacitance matrix method [James99] updates a precomputed response for a low-rank change instead of rebuilding it. Test it by counting the rank of the difference between the frame maps with and without ten changed feet.

## 7. What I could not verify

- Full texts I could not open: [Barbic05], [James03], [James99], [Strout04], [Anderson89], [Michels14], [Chen18], [Francu21], [An08], [Brandt18], [Rewienski01], [Zhong94], [Tuckerman00], [Cox02], [Irving07], [Schmid10], [Lions01], [Chen25]. I used abstracts, publisher records and search results for them.
- For [Park15] and [Liang18] I read the abstract, and for [Mirtich00] and [Ainsley12] only the opening pages.
- Whether [Strout04] promises the same bits as the original order. One search result says bitwise identical to the permuted matrix, and I could not confirm it.
- Any published soft body timing for Rapier, Jolt in WebAssembly, ammo.js, Tetrament, holtsetio, TetSim or NeDO-Web-Sim.
- Whether the threers table was measured in the browser or natively. Its command line suggests native.
- What the group means by idea D. The protocol does not define it.

## 8. Reproducing the measurements in section 4

All scripts used `bench/reference` unchanged and compared `pool.x` in double precision after every frame. No timing was taken. The scripts were temporary, because this track owns only this file. They are short:

- **Floor.** As `play` in `bench/run.ts`, but before the first frame add `2e-4 * (random - 0.5)` to every entry of `body.velocity` for the random columns, or a constant to every third entry for the uniform columns.
- **Gain.** After every frame, for every awake body, add `e * y / top` to the x coordinate of every node in `pool.x`, where `top` is the highest point of the body.
- **Substeps.** Copy `bench/reference/physics`, set `SUBSTEP` to 1/1440 or 1/2880 and `SPAN` to 12 or 24. At 1/360 with `SPAN` 3 the `stack` scene explodes.

## References

- [Ahmad21] Ahmad, Chowdhury, Das, Ganapathi, Gregory, Zhu. Fast Stencil Computations using Fast Fourier Transforms. 2021. https://arxiv.org/abs/2105.06676
- [Ainsley12] Ainsley, Vouga, Grinspun, Tamstorf. Speculative Parallel Asynchronous Contact Mechanics. ACM TOG 31(6), 2012. https://www.cs.columbia.edu/cg/spacm/rollback.pdf
- [An08] An, Kim, James. Optimizing Cubature for Efficient Integration of Subspace Deformations. ACM TOG 27(5), 2008. https://doi.org/10.1145/1409060.1409118
- [Anderson89] Anderson, Saad. Solving Sparse Triangular Linear Systems on Parallel Computers. Int. J. High Speed Computing 1(1), 1989. https://doi.org/10.1142/S0129053389000056
- [Axolotl] Axolotl Jelly, source. 2026. https://github.com/saulfloresjr/axolotl-jelly
- [Barbic05] Barbič, James. Real-Time Subspace Integration for St. Venant-Kirchhoff Deformable Models. ACM TOG 24(3), 2005. https://doi.org/10.1145/1186822.1073300
- [Brandt18] Brandt, Eisemann, Hildebrandt. Hyper-Reduced Projective Dynamics. ACM TOG 37(4), 2018. https://doi.org/10.1145/3197517.3201387
- [Chang26] Chang, Chen, Grinspun, Chiaramonte. Low-Rank Koopman Deformables with Log-Linear Time Integration. 2026. https://arxiv.org/abs/2602.07687
- [Chen18] Chen, Ascher, Pai. Exponential Rosenbrock-Euler Integrators for Elastodynamic Simulation. IEEE TVCG 24(10), 2018. https://doi.org/10.1109/TVCG.2017.2768532
- [Chen24] Chen, Liu, Yang, Yuksel. Vertex Block Descent. ACM TOG 43(4), 2024. https://arxiv.org/abs/2403.06321
- [Chen25] Chen et al. Fast Subspace Fluid Simulation with a Temporally-Aware Basis. ACM TOG 44(4), 2025. https://doi.org/10.1145/3730826
- [Cox02] Cox, Matthews. Exponential Time Differencing for Stiff Systems. J. Comput. Phys. 176(2), 2002. https://doi.org/10.1006/jcph.2002.6995
- [ECMA] ECMAScript language specification, `Math`. https://tc39.es/ecma262/multipage/numbers-and-dates.html
- [Fei21] Fei, Huang, Gao. Principles towards Real-Time Simulation of Material Point Method on Modern GPUs. 2021. https://arxiv.org/abs/2111.00699
- [Francu21] Frâncu, Asgeirsson, Erleben, Rønnow. Locking-Proof Tetrahedra. ACM TOG 40(2), 2021. https://doi.org/10.1145/3444949
- [Giles25] Giles, Diaz, Yuksel. Augmented Vertex Block Descent. ACM TOG 44(4), 2025. https://doi.org/10.1145/3731195
- [Hoefler15] Hoefler, Belli. Scientific Benchmarking of Parallel Computing Systems. SC 2015. https://doi.org/10.1145/2807591.2807644
- [Holden19] Holden, Duong, Datta, Nowrouzezahrai. Subspace Neural Physics. SCA 2019. https://doi.org/10.1145/3309486.3340245
- [Holtsetio] softbodies, source. https://github.com/holtsetio/softbodies
- [Irving07] Irving, Schroeder, Fedkiw. Volume Conserving Finite Element Simulations of Deformable Models. SIGGRAPH 2007. https://doi.org/10.1145/1275808.1276394
- [James03] James, Fatahalian. Precomputing Interactive Dynamic Deformable Scenes. ACM TOG 22(3), 2003. https://doi.org/10.1145/882262.882359
- [James99] James, Pai. ArtDefo: Accurate Real Time Deformable Objects. SIGGRAPH 1999. https://doi.org/10.1145/311535.311542
- [Lamport74] Lamport. The Parallel Execution of DO Loops. Comm. ACM 17(2), 1974. https://lamport.azurewebsites.net/pubs/do-loops.pdf
- [Lan22] Lan, Kaufman, Li, Jiang, Yang. Affine Body Dynamics. ACM TOG 41(4), 2022. https://arxiv.org/abs/2201.10022
- [Lan25] Lan, Lu, Yuan, Xu, Su, Wang, Jiang, Yang. JGS2: Near Second-order Converging Jacobi/Gauss-Seidel for GPU Elastodynamics. ACM TOG 44(4), 2025. https://arxiv.org/abs/2506.06494
- [Lee10] Lee et al. Debunking the 100X GPU vs. CPU Myth. ISCA 2010. https://doi.org/10.1145/1815961.1816021
- [Li25] Li, Yu, Liu, Yu, Xiao, Li, Hao, Gao, Zhao. MGPBD: A Multigrid Accelerated Global XPBD Solver. SIGGRAPH 2025. https://arxiv.org/abs/2505.13390
- [Li26] Li, Yu, Gao, Li, Yu, Hao, Wang. RLMuscle. 2026. https://arxiv.org/abs/2610.30033
- [Liang18] Liang, Lin. Time-Domain Parallelization for Accelerating Cloth Simulation. Computer Graphics Forum 37(8), 2018. https://williamljb.github.io/docs/SCA2018.pdf
- [Lions01] Lions, Maday, Turinici. Résolution d'EDP par un schéma en temps pararéel. C. R. Acad. Sci. 332(7), 2001. https://doi.org/10.1016/S0764-4442(00)01793-6
- [M6] Bergach. Bandwidth, Not FLOPS: FFT Kernels, Matrix Units and SAR Imaging on Apple M6. 2026. https://arxiv.org/abs/2609.32237
- [Macklin19] Macklin, Storey, Lu, Terdiman, Chentanez, Jeschke, Müller. Small Steps in Physics Simulation. SCA 2019. https://mmacklin.com/smallsteps.pdf
- [Macklin21] Macklin, Müller. A Constraint-based Formulation of Stable Neo-Hookean Materials. MIG 2021. https://mmacklin.com/neohookean.pdf
- [MDN] High precision timing. https://developer.mozilla.org/en-US/docs/Web/API/Performance_API/High_precision_timing
- [Michels14] Michels, Sobottka, Weber. Exponential Integrators for Stiff Elastodynamic Problems. ACM TOG 33(1), 2014. https://doi.org/10.1145/2508462
- [Mirtich00] Mirtich. Timewarp Rigid Body Simulation. SIGGRAPH 2000. https://www.merl.com/publications/docs/TR2000-17.pdf
- [Modi24] Modi, Sharp, Perel, Sueda, Levin. Simplicits. ACM TOG 43(4), 2024. https://arxiv.org/abs/2407.09497
- [Mueller] Müller. Ten Minute Physics 10, soft bodies. https://github.com/matthias-research/pages/blob/master/tenMinutePhysics/10-softBodies.html
- [NeDOWeb] NeDO-Web-Sim, commit `574f9d9`. https://github.com/scottstts/NeDO-Web-Sim
- [Ocean] WebGPU-Ocean. https://github.com/matsuoka-601/WebGPU-Ocean
- [Pari24] Pari, Kanungo, Gavini. Exponential Time Propagators for Elastodynamics. 2024. https://arxiv.org/abs/2405.05213
- [Park15] Park et al. Optimizations in a High-Performance Conjugate Gradient Benchmark for IA-based Multi- and Many-core Processors. IJHPCA 30(1), 2015. https://doi.org/10.1177/1094342015593157
- [Rapier] Soft-bodies, user guide 0.21. https://rapier.rs/docs/user_guides/javascript/soft_bodies and https://dimforge.com/blog/2026/09/25/advanced-soft-bodies-for-games-in-the-rapier-physics-engine
- [Rewienski01] Rewienski, White. A Trajectory Piecewise-Linear Approach to Model Order Reduction. ICCAD 2001. https://doi.org/10.1109/ICCAD.2001.968627
- [RunAhead] Libretro documentation, run-ahead. https://docs.libretro.com/guides/runahead/
- [Schmid10] Schmid. Dynamic Mode Decomposition of Numerical and Experimental Data. J. Fluid Mech. 656, 2010. https://doi.org/10.1017/S0022112010001217
- [Strout04] Strout, Carter, Ferrante, Kreaseck. Sparse Tiling for Stationary Iterative Methods. IJHPCA 18(1), 2004. https://doi.org/10.1177/1094342004041294
- [Sung25] Sung, Ma, Kim, Choi, Choi, Hong. Real-Time Cloth Simulation Using WebGPU: Evaluating Limits of High-Resolution Cloth Model. 2025. https://arxiv.org/abs/2507.11794
- [Tetrament] https://github.com/zalo/Tetrament
- [TetSim] https://github.com/zalo/TetSim
- [ThreeAVBD] three-avbd, `docs/data/bench3d/m4-max.json` and `docs/FINDINGS.md`. https://github.com/sbobyn/three-avbd
- [Threers] threers, `docs/softbody.md`, read at commit `15ac17d`. https://github.com/eugenehp/threers/blob/main/docs/softbody.md
- [TonThat23] Ton-That, Kry, Andrews. Parallel Block Neo-Hookean XPBD using Graph Clustering. Computers & Graphics 110, 2023. https://doi.org/10.1016/j.cag.2022.10.009
- [Tuckerman00] Tuckerman, Barkley. Bifurcation Analysis for Timesteppers. IMA Volumes, 2000. https://doi.org/10.1007/978-1-4612-1208-9_20
- [WGSL] WebGPU Shading Language, 15.7.5 Reassociation and Fusion. https://www.w3.org/TR/WGSL/
- [Xian19] Xian, Tong, Liu. A Scalable Galerkin Multigrid Method for Real-time Simulation of Deformable Objects. ACM TOG 38(6), 2019. https://doi.org/10.1145/3355089.3356486
- [Yang26] Yang, Navkar, Deng. Periodic Anderson Acceleration for GPU-based Elastic Body Simulation. HPG 2026. https://graphics.cs.uh.edu/wp-content/papers/2026/2026-HPG-PAA-PhysicalSim.pdf
- [Zhong94] Zhong, Williams. A Precise Time Step Integration Method. Proc. IMechE C 208(6), 1994. https://doi.org/10.1243/PIME_PROC_1994_208_148_02
