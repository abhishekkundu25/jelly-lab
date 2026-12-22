# The exact solver on the CPU

How fast can the reference solver run on a CPU in a browser if every bit of its result must stay the same?

**Result.** On one core of an Apple M6 the solver takes 2.0 to 2.6 times less time per frame, and deforming the surface 4.4 to 5.0 times less. Position, velocity, creep strain and events equal the reference bit for bit in all seven scenes and all five held-out scenes, in V8, SpiderMonkey and JavaScriptCore. One jelly gains little from more cores: a prototype reached 1.4 times for the pudding on three threads, and is not in the app. Many independent jellies gain 6.3 times on twelve cores.

The order of the sweep is level scheduling, which is prior art: [Lamport74] and [Anderson89], see [prior art](prior-art.md), 3 C. We apply it to a nonlinear XPBD sweep in the browser and verify bit-identical trajectories.

## The factors

All figures are measured. "M" is million awake cell-substeps per second.

| Factor | One jelly (`wobble`, 668 cells, `step` per frame) | Many jellies (one pudding per worker) |
| --- | --- | --- |
| Scalar reference, one core | 1.041 ms, 7.7 M | 9.2 M |
| Best exact code, one core | 0.394 ms, 20.3 M: **x 2.64** | 18.3 M: **x 1.98** |
| All cores | prototype, 3 threads, 0.489 to 0.351 ms: **x 1.39** | 12 workers, 114.2 M: **x 6.25** |
| Product | x 3.7, derived from the two factors | x 12.4 |

The columns come from different programs. The pudding in the right column is kicked once per second and never sleeps, and its 1.98 was measured while other work ran on the machine. The two factors of the left column come from two sessions, which is why their absolute times differ.

## Method

- Apple M6 (2 + 4 + 6 cores), macOS, Node 26.10.0 with V8 14.6.202.34-node.34, rustc 1.99.0. Browsers: Chrome 159, Playwright's WebKit 27.2 and Firefox 157.
- `node bench/run.ts` times whole runs of a scene in random order and reports the median over the runs of the mean per frame, and the median and 95th percentile over all frames. `--fresh` gives every run its own process. All runs hold the lock in `bench/lock.ts`.
- The same script plays both solvers side by side and compares the bits of `x`, `v` and `creep` and all events after every frame.
- Other partners compiled and tested on the machine at the same time. The load average was between 3 and 11. Absolute times moved by up to 1.6 between sessions, ratios within a session by about 0.2. For small steps we compared instructions and cycles from `/usr/bin/time -l` instead of time.

### Scenes

Seven runs each, every run in a fresh process. Milliseconds per frame.

| Scene | Cells, awake on average | Reference `step`, p95 | Now, p95 | x step | Reference deform | Now | x deform | x both | State |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| land | 252 | 0.406, 1.272 | 0.174, 0.528 | 2.33 | 0.204 | 0.046 | 4.4 | 2.77 | exact |
| wobble | 668 | 1.041, 1.347 | 0.394, 0.599 | 2.64 | 0.537 | 0.107 | 5.0 | 3.15 | exact |
| stretch | 864 | 0.968, 1.102 | 0.424, 0.745 | 2.28 | 0.400 | 0.083 | 4.8 | 2.70 | exact |
| poke | 569 | 0.825, 1.072 | 0.329, 0.422 | 2.51 | 0.385 | 0.082 | 4.7 | 2.95 | exact |
| stack | 2188 | 2.849, 4.080 | 1.321, 2.483 | 2.16 | 1.304 | 0.273 | 4.8 | 2.61 | exact |
| chop | 849 | 1.593, 2.687 | 0.792, 1.791 | 2.01 | 0.888 | 0.198 | 4.5 | 2.51 | exact |
| rest | 139 | 0.202, 0.930 | 0.086, 0.388 | 2.34 | 0.096 | 0.021 | 4.5 | 2.77 | exact |

"x both" is the time of `step` and deform together. An earlier session in one process gave 1.97 to 2.39 for `step`.

### Held-out scenes

Run once, after the last change of the code. Nine runs each, in one process.

| Scene | Cells | Reference `step` | Now | x step | x deform | State |
| --- | --- | --- | --- | --- | --- | --- |
| soft ring | 704 | 0.929 | 0.384 | 2.42 | 4.6 | exact |
| firm bear | 396 | 0.434 | 0.189 | 2.29 | 4.5 | exact |
| pulled star | 542 | 0.737 | 0.318 | 2.32 | 4.6 | exact |
| halved heart | 734 | 0.465 | 0.205 | 2.27 | 4.6 | exact |
| fine pudding | 11926 | 12.662 | 6.014 | 2.11 | 6.4 | exact |

The gain hardly depends on size. The fine pudding runs at 23.8 M cell-substeps per second, a normal one at 20 to 25 M, so the cost per cell stays the same up to 18 times as many cells.

### Browsers

`node native/tools/browsers.ts`, five runs each, median. The scenes play on the main thread of the page.

| | land | wobble | stretch | poke | stack | chop | rest | State |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Chrome 159 | 2.46 | 2.55 | 2.46 | 2.66 | 2.26 | 1.70 | 2.57 | exact |
| Firefox 157 | 2.58 | 2.60 | 2.54 | 2.86 | 2.38 | 1.76 | 2.59 | exact |
| WebKit 27.2 | 1.59 | 1.62 | 1.41 | 1.56 | 1.40 | 1.35 | 1.63 | exact |

Exact means equal to the reference in the same engine. Two engines may differ from each other, because `Math.hypot`, `Math.acos`, `Math.cos` and `Math.exp` are not specified to the last bit. In WebKit the reference is faster than in Chrome and our code slower (`wobble` 0.93 and 0.58 ms, against 1.12 and 0.44 ms). We did not look into the reason. The Firefox figures come from a script that started Firefox directly, because Playwright could not drive the version we had.

## Why the result is exact

**Order of the cells.** The reference visits the cells `c = 0, 1, 2, …`. Cell `c` reads and writes the positions of its 8 nodes and its own creep strain, and only reads values that are constant during the sweep. Two cells without a common node touch disjoint memory, so exchanging them when they are neighbours in the order changes no operand of any operation, and so no bit. Give each cell the level

    level(c) = 1 + max { level(b) : b < c, b shares a node with c },    or 0 if there is no such b.

Cells of one level share no node, because of two that share one the later has the higher level. If `b < c` share a node, then `level(b) < level(c)`. So visiting the cells level by level keeps the order of every pair that shares a node, and can be reached from the original order by such exchanges. The argument is about memory, not about arithmetic, so it holds for floating point. Coloring does not have this property: it changes the order of pairs that do share a node, and with it the result.

**Arithmetic.** Rust compiles each expression to the operations as written. It does not reorder sums or contract `a * b + c`, and WebAssembly fixes the result of `+ - * /` and `sqrt` on doubles to IEEE 754, as JavaScript does. `f64x2.min` and `f64x2.max` agree with `Math.min` and `Math.max` for NaN and signed zeros. Functions whose rounding depends on the engine stay in JavaScript: the kernel calls `Math.hypot`, and the largest stretch per cell is split around `acos` and `cos`. There is no fused multiply-add and no relaxed SIMD.

**Contacts.** Contacts with the table obey the same argument, with one more dependency: the first touch of a body in a frame may be reported as an impact, and which contact comes first matters. The kernel uses the original order until every body that is awake has touched the table in this frame, and the level order after that.

**Tests.** `tests/physics.exact.test.ts` plays 12 random scripts of drops, kicks, grabs, cuts and tools, 2880 frames with up to 11 bodies, and compares all state after each frame, also friction anchors and grip. Together they pass through 143 impacts, 13 tears and 1001 frames with welds. To see that the test can fail, we changed one friction constant by one unit in the last place, and 11 of 12 scripts failed.

## What was done

### 1. The sweep, two cells at a time

The levels of the default shapes:

| Shape | Cells | Levels | Cells per level | Lanes filled at 2, 4 and 8 |
| --- | --- | --- | --- | --- |
| pudding | 668 | 55 | 12.1 | 96, 89, 75 % |
| cube | 864 | 60 | 14.4 | 97, 89, 82 % |
| bear | 396 | 40 | 9.9 | 96, 89, 76 % |
| nugget | 8 | 8 | 1.0 | 50, 25, 13 % |

Pieces of cut jelly with 94 to 412 cells fill 89 to 95 % at 2 lanes. Cells of different bodies can share a register, so rubble is no problem.

The sweep in `f64x2` runs 2.05 times as fast as the JavaScript (30 against 62 ns per cell). Two lanes that are 96 % full account for 1.93 of it. Compiled code as such gives little: with one cell in both lanes, in the original order, it was 1.1 times as fast. A pair takes about 238 cycles for 727 arithmetic operations and 60 shuffles, 83 % of what the four floating-point units can do. The same Rust compiled to native arm64 was about 13 % faster than in V8. So the sweep is close to the limit of this arithmetic on 128-bit registers.

### 2. The rest of the substep

In the reference the sweep is only half of the time of `wobble`, and the contacts with the table are 27 %. All of the substep now runs in the kernel, and the state lives in its memory. Moving the state had to come first, because copying it in and out every substep would cost more than the smaller loops gain.

| Step | Instructions per substep | Cycles per substep |
| --- | --- | --- |
| Direct port | 828 k | 154 k |
| Addresses passed by value, so that no store forces them to be loaded again | 806 k | 140 k |
| Falling, two nodes in three registers | 790 k | 123 k |
| Contacts without unused values, offsets worked out before | 753 k | 124 k |

These are for a pudding on the table. Without contacts it is 540 k instructions and 91 to 111 k cycles, depending on the session.

### 3. The surface

`deformSurface` ran in 31 ns per vertex. In `f64x2` the result is the same to the last bit at 14.7 ns. In `f32x4` it takes 6.8 to 7.2 ns, and the largest deviation is 3.6e-7 units (18 nm). We use `f32x4`. **This is the only place where the app is not exact.** The solver never reads the surface, but the mallet, the spatula and floating aim at it, so a tool may be placed up to that far off.

## Cost

The module has 32 KB, 43 KB as text in the bundle, and compiles in 1.1 ms, once. The first step of a new pudding takes 11.9 ms, against 14.4 ms in the reference, and most of it is not the solver. The reference went first in that process, which favours ours. The levels take 0.2 ms per shape. A world with one pudding uses 2.7 MB, with the fine one 20 MB. The memory of the surface is limited to 64 MB.

## More cores

### Many jellies

`node native/tools/cores.ts` runs one world per worker thread, with nothing shared.

| Workers | 1 | 2 | 3 | 4 | 6 | 8 | 12 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Reference, M | 9.2 | 16.6 | 20.3 | 24.8 | 33.4 | 39.7 | 48.0 |
| Now, M | 18.3 | 34.3 | 48.1 | 59.4 | 81.8 | 89.2 | 114.2 |
| x one core | 1 | 1.88 | 2.63 | 3.25 | 4.48 | 4.88 | 6.25 |

A second session gave 124.8 M on 12 workers. The cores are of three kinds, so 12 is not to be expected.

### One jelly

One level has about 12 cells, or 0.4 µs of work, which is too little to hand to another thread. So the prototype cuts the sweep into chunks of about 56 consecutive cells, and overlaps successive substeps, as [Lamport74] and [Strout04] do. The tasks are chunks of cells with the table contacts next to them, ranges of nodes, and one task each for grabs, welds, joints and tools. A task waits for every earlier task whose range of nodes overlaps its own, in this substep or the one before. While one end of the jelly is still in one substep, the other can be in the next. Impacts are collected and reported afterwards in the original order.

It is exact in all scenes for every number of threads we tried. `step` in ms, seven runs:

| Scene | Shipped, 1 thread | Prototype, 1 | 2 | 3 | 4 | 6 | Best |
| --- | --- | --- | --- | --- | --- | --- | --- |
| land | 0.207 | 0.222 | 0.149 | 0.159 | 0.168 | 0.202 | x 1.39 |
| wobble | 0.489 | 0.559 | 0.392 | 0.351 | 0.354 | 0.459 | x 1.39 |
| stretch | 0.530 | 0.625 | 0.459 | 0.446 | 0.454 | 0.591 | x 1.19 |
| poke | 0.426 | 0.501 | 0.371 | 0.394 | 0.445 | 0.477 | x 1.15 |
| stack | 1.831 | 2.074 | 1.487 | 1.414 | 1.495 | 1.446 | x 1.29 |
| chop | 1.293 | 1.438 | 1.116 | 1.095 | 1.128 | 1.076 | x 1.20 |
| rest | 0.119 | 0.137 | 0.095 | 0.096 | 0.120 | 0.126 | x 1.25 |
| three separate bodies | 1.576 | 2.007 | 1.290 | 0.977 | 1.028 | 0.826 | x 1.91 |
| pudding, 2812 cells | 1.723 | 1.931 | 1.288 | 1.048 | 0.975 | 1.167 | x 1.77 |
| pudding, 11926 cells | 4.912 | 5.149 | 3.959 | 2.504 | 2.184 | 2.718 | x 2.25 |

Three things limit it. The chain of dependencies allows 2.3 for the pudding with batches of 6 substeps, derived from the real chunks and a cost per task. Batches end after 6 or 12 substeps, because the contacts have to be searched again. And about 20 % of `step` is outside the substeps and stays on one thread. The chunks also fill the lanes less well, which is most of the loss with one thread.

We left it out of the app. It would save 0.14 ms per frame for a pudding. In return it needs a page that is cross-origin isolated, a second module for shared memory built with a target feature that Rust calls unstable, and threads that spin during `step`. The gain grows with the size of the lattice, so the decision should be looked at again if finer lattices are wanted. The prototype is kept as [team.patch](../../native/research/team.patch). To repeat the table, apply it to commit `843c810` in a separate copy, run `node native/build.mjs`, then `node native/tools/team.ts 7 0,1,2,3,4,6`.

## What did not work

| Idea | Result | Reason |
| --- | --- | --- |
| Four cells per iteration in `f64x2`, two independent pairs interleaved | 46 instead of 31 ns per cell | One pair already keeps the arithmetic units 83 % busy, and two do not fit in 32 registers |
| Reordering the code of the sweep for a shorter critical path, five variants | 2.00 to 2.06 instead of 2.05 | The processor reorders it anyway |
| Two table contacts at a time | x 0.95 to 0.97 of `step` | One contact fills the lanes with x and y already, and pairing adds shuffles |
| Table contacts without branches | x 0.95 to 1.02 | The branches are predictable |
| Table contacts in level order | x 1.00 to 1.02 | Fewer waits for the contact before. Kept, since it costs nothing |
| Pipelining with a fixed delay between substeps | x 1.0 on 2 threads | The delay came out as a whole substep. Fixed by working out the earliest start of every task |

### Single precision in the sweep

These two variants are **not exact**. They were built to see whether giving up the bits would pay on the CPU.

| Variant | Speed | Deviation |
| --- | --- | --- |
| Sweep in `f32x4`, state in doubles | x 0.90 to 0.93 of `step` (slower) | 1.1e-4 units at most in `wobble`, 1.3e-7 to 2.5e-7 in land, stretch, poke and rest |
| Sweep and state in `f32x4`, without contacts | x 1.17 to 1.26 in cycles, x 1.13 in instructions | 2.5e-5 units after 1 s of free flight, 1.8e-2 after 3 s |

Twice the lanes do not give twice the speed, because a cell has to collect 16 nodes from all over the memory and put 8 back. That work grows with the number of lanes, and the conversion between the two precisions costs more than the arithmetic saves. The first variant meets the level Tracking in the scenes that ask for it, but is slower. The second has no contacts, so it cannot be tested against the scenes, and its flight after 3 s is beyond the limit of 0.004. We did not try fused multiply-add.

## Not verified

- Processors other than the M6, and any machine with x86.
- Safari itself. We used Playwright's build of WebKit.
- Threads in a browser. The prototype ran in Node only.
- `chop` is limited by work outside the kernel: cutting the geometry and preparing the pieces. We did not port it.
