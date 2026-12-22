# Many jellies on the GPU

Status: finished as a solver for lone jellies on the table, not in the app. Code in `src/gpu`, page `dev/gpu.html`, benchmark `bench/gpu.mjs`, tests `tests/gpu.test.ts`.

**Result.** A WebGPU solver runs the same material law, substep, order of cells and table contact as the reference. On an Apple M6 it computes 1064 M awake cell-substeps per second with 1536 puddings. That is 116 times the reference on one core, 58 times the best exact code on one core, and 9.3 times that code on 12 workers. It holds 2200 awake puddings at 60 frames per second if the GPU does nothing else. The largest node error is 7.8e-7 units in `land`, 5.4e-6 in `wobble` and 1.5e-7 in `rest`, against a tolerance of 0.004. The goal of 1000 times is out of reach on this GPU: the elasticity alone would need 1.7 times its peak arithmetic rate.

## Measurements

Apple M6, 12 GPU cores, 32 GB, macOS 27.2.1, headless Chrome 159, adapter `apple metal-3`, not a fallback adapter. All figures are measured unless marked as derived. Every timed run held `bench/lock.ts`. Times are the mean over 1.5 seconds of frames, after 60 frames of warm-up, with at most two frames waiting. The clock on the wall and the GPU timestamps agree within 1%.

Jellies start at random places and speeds, and by the time of measurement they lie on the table with all contacts at work. They may not sleep, so every cell-substep counted was computed.

### Speed by number of jellies

Pudding: 668 cells, 996 nodes, 12 substeps per frame.

| Jellies | GPU ms per frame | M cell-substeps/s | x reference, 9.2 M | x exact SIMD, 18.3 M | x 12 workers, 114.2 M |
| --- | --- | --- | --- | --- | --- |
| 1 | 0.396 | 20 | 2.2 | 1.1 | 0.18 |
| 12 | 0.394 | 244 | 27 | 13 | 2.1 |
| 48 | 0.508 | 758 | 82 | 41 | 6.6 |
| 96 | 0.770 | 1000 | 109 | 55 | 8.8 |
| 192 | 1.605 | 959 | 104 | 52 | 8.4 |
| 768 | 5.928 | 1039 | 113 | 57 | 9.1 |
| 1536 | 11.571 | 1064 | 116 | 58 | 9.3 |
| 2200 | 16.496 | 1069 | 116 | 58 | 9.4 |
| 3072 | 23.020 | 1070 | 116 | 58 | 9.4 |

Eight seconds without a break with 1536 puddings gave 1064 M.

As a product with absolute times for one frame of one pudding: 0.871 ms in the reference (derived from 9.2 M), 0.438 ms in exact SIMD (x 1.98), 0.0075 ms on the GPU among 1536 (x 58).

**Crossover.** Counted in GPU time, one jelly is already 2.2 times faster than on one core with the reference, and level with exact SIMD. But the result of a single frame can be read only 0.6 to 0.9 ms after it is handed in (median of 60, 95th percentile 1.7 to 1.8 ms), for 1 jelly as for 12. With that delay the GPU overtakes one core of exact SIMD at 2 or 3 jellies, and 12 workers at about 9 to 13 (derived).

### Speed by mould

768 awake jellies of each.

| Mould | Cells | Period, span in ticks | M cell-substeps/s | KB per jelly |
| --- | --- | --- | --- | --- |
| pudding | 668 | 24, 65 | 1035 | 66 |
| cube | 864 | 28, 76 | 1176 | 73 |
| ring | 704 | 24, 69 | 1015 | 70 |
| heart | 656 | 23, 65 | 1079 | 64 |
| star | 542 | 26, 68 | 947 | 59 |
| dome | 652 | 25, 68 | 1028 | 65 |
| bear | 396 | 47, 95 | 478 | 94 |

All moulds but the bear test only the contact points near their foot. In 24 random drops of each, no higher point touched the table. The bear falls over and needs all 2109 points, which halves its speed. The pudding with all 3072 points runs at 500 M.

Preparing a mould takes 10 to 50 ms, or up to 190 ms when Chrome has not compiled its shader yet. A mould shares about 240 KB between its jellies.

### Error

Largest distance of any node from the reference over all frames, in units.

| Scene | Max | Rms | Falls asleep in frame |
| --- | --- | --- | --- |
| land | 7.8e-7 | 6.5e-8 | 68, reference 68 |
| wobble | 5.4e-6 | 4.7e-8 | neither |
| rest | 1.5e-7 | 4.5e-8 | 50, reference 50 |
| soft ring (held out) | 3.3e-4 | 1.3e-5 | neither |
| firm bear (held out) | 8.9e-6 | 1.4e-6 | neither |

These runs test all contact points. The held-out scenes ran once, after the solver was finished. `stretch`, `poke`, `pulled star` and `halved heart` need grabs, tools or cuts, which are not implemented. `fine pudding` has too many nodes for workgroup memory.

Sixteen random drops of each mould, 180 frames:

| Mould | Max | Rms | Runs above 0.004 | Reference against itself after a nudge of 1e-4 units/s, max |
| --- | --- | --- | --- | --- |
| pudding | 2.5e-3 | 5.8e-5 | 0 | 1.3e-3 |
| cube | 6.8e-3 | 1.5e-4 | 1 | 6.8e-3 |
| ring | 1.0e-3 | 2.3e-5 | 0 | 1.0e-3 |
| heart | 2.9e-3 | 1.4e-4 | 0 | 3.7e-4 |
| star | 1.3e-3 | 5.9e-5 | 0 | 2.0e-3 |
| dome | 2.1e-3 | 4.0e-5 | 0 | 2.7e-3 |
| bear | 8.6e-3 | 2.4e-4 | 2 | 2.7e-2 |

**Three of 112 random drops miss the tolerance.** A contact point that reaches the table or starts to slide one substep earlier than in double precision changes the course of the jelly. The errors are of the size that a nudge of 1e-5 to 1e-4 units/s causes in the reference. A nudge of 1e-7 stays below 1e-4 in all of its runs we tried, so 32 bits do add more than the smallest possible disturbance.

Speed and error in the same run, 1024 jellies for 120 frames, four of them picked at random and compared. Only awake jellies count as work:

| Mould | Awake | M cell-substeps/s | Largest error of the four |
| --- | --- | --- | --- |
| pudding | 80% | 1045 | 1.2e-4 |
| star | 90% | 948 | 6.9e-4 |
| bear | 100% | 474 | 7.5e-3 |

An earlier run of the same command picked another bear sample, with 5.5e-4.

## Design

### Order: the exact sequence, overlapped

The reference solves the cells of a jelly one after another. Two cells that share no node commute exactly. So any order that keeps the sequence at every node gives the same numbers, and the only freedom needed is to overlap.

Within one substep the chain of dependent cells is 40 to 60 steps long, with 9 to 14 cells side by side. That fills less than half of a subgroup. But the next substep can follow through the jelly before the current one is through. We schedule one substep so that it repeats every `period` ticks, while each takes `span` ticks from start to end. Compilers call this modulo scheduling. At any tick a pudding has cells of up to three substeps at work.

A list scheduler places every job as early as its nodes allow. A node must also be done with one substep before the next one starts it. Where that fails, the job is delayed and the placement repeated. The pudding gets a period of 24 ticks for its 668 cells on 32 threads, where 21 is the least possible. `tests/gpu.test.ts` checks that every node sees the same jobs in the same order as in the sequential solver.

**Colouring gains nothing here.** With eight colours the cells of a pudding take 24 ticks as well, because the last tick of each colour is not full. And it is a different solver. Six random drops each, in double precision on the CPU, contacts in the original order, max and rms:

| Mould | Coloured cells | Reversed cells | Nudge of 1e-4 units/s |
| --- | --- | --- | --- |
| pudding | 7.9e-2, 1.9e-2 | 9.7e-2, 2.2e-2 | 1.3e-3, 2.4e-5 |
| cube | 1.9e-1, 2.3e-2 | 3.7e-1, 4.2e-2 | 6.6e-3, 5.1e-4 |
| ring | 6.3e-2, 2.3e-2 | 1.8e-1, 7.5e-2 | 1.0e-3, 2.8e-5 |
| heart | 3.6e-2, 1.0e-2 | 6.0e-2, 1.7e-2 | 1.3e-4, 9.9e-6 |
| star | 7.7e-2, 1.8e-2 | 1.4e-1, 4.3e-2 | 1.5e-3, 3.0e-5 |
| dome | 4.0e-2, 6.5e-3 | 6.3e-2, 2.0e-2 | 8.2e-4, 3.4e-5 |
| bear | 2.3e-1, 2.2e-2 | 3.7e-1, 3.8e-2 | 2.4e-3, 2.0e-4 |

Colouring misses the tolerance 9 to 58 times over. So does another order of the contacts: coloured contacts alone reach 1.6e-2 for the pudding and 0.42 for the bear. We did not time a coloured kernel. Coloured contacts would need 12 ticks instead of 24 and could save part of the contact time below.

### One jelly per workgroup

A workgroup has 64 threads: a team of 32 for cells, and a team of 32 for contacts and for gravity. A subgroup on this GPU is 32 threads wide, so each team runs its own instructions. After each tick there is a barrier. One dispatch steps every jelly by one frame of 12 substeps, so a frame of 1536 jellies is one command of 11.6 ms.

A contact job holds up to four points of the same cell that follow each other in the reference. It loads the eight nodes once.

Every 6 or 12 substeps, as in the reference, the schedule runs empty and the solver checks speed, edge and seal. At the end of the frame it decides about sleep by the same rule as the reference. The reference adds up 0.4 seconds in frames, and because of rounding it takes 25 frames instead of 24. The GPU solver copies that.

### Precision

In single precision a position of about 1 unit is rounded by up to 6e-8 units. If velocity is the difference of two positions over a substep of 1/720 s, that is 4e-5 units/s of noise in every substep, fed back into the motion.

So each node has two numbers. `place` is the way from its rest position at the start of the substep. `shift` is the way made since, and is the velocity times the substep. Corrections of cells and contacts are added to `shift` alone. It is thousands of times smaller than the place, and its rounding shrinks with the motion. When a substep starts, `place += shift` rounds the place but leaves the velocity as it was.

All lengths are in units of four cells. Then the deformation gradient is a plain sum of corners, without a factor. The offset of the jelly on the table is a separate number, which only contacts read. Bending and viscosity are computed from the modes of `place` and of `shift`, not from differences of sums.

**It settles.** With sleep turned off, the top speed 20 seconds after a drop is 2.3e-5 to 5.8e-5 units/s in all seven moulds. Between 10 and 20 seconds the pudding, ring, heart, star and dome move less than 2e-7 units, the bear 7.3e-6 and the cube 5.7e-4. With sleep on, `rest` and `land` freeze in the same frame as the reference.

### Arithmetic per cell

The reference takes 758 operations for the elasticity of one cell. The shader takes about 470 additions, multiplications or fused pairs, counted by hand in the source. What saves most:

- The eight corners go through a Walsh-Hadamard transform. Its modes are the gradient and the bending at once, and the way back is the same transform.
- The cofactors of F are det F times its inverse transpose. So the sum over the entries of `F E` times the cofactors is `det F * trace E`, and the bulk and shear steps merge into one.
- `S - T` for the viscosity uses the same dot products as the strain.
- The creep strain is stored as twice itself plus one and is compared with `S` directly.
- All constants of the implicit step that depend on the cell and the material are in a table.

A pudding adds 0.87 contact points of about 145 operations and 1.5 node starts of 6 per cell, together about 608 per cell-substep.

## What limits it

### Ceiling

| | Measured or derived | Share |
| --- | --- | --- |
| Peak of 32-bit fused multiply-adds | 2.58 T/s | |
| Used at 1064 M cell-substeps/s, derived | 0.65 T/s | 25% |
| Needed for 1000 times the reference, elasticity alone, derived | 4.3 T/s | 168% |
| Reads from main memory with all data new | 157 GB/s | |
| Passed through main memory, 15 B per cell-substep, derived | 16 GB/s | 10% |

Bytes per cell-substep of a pudding, derived from the source: 386 B to and from workgroup memory, and 435 B to and from buffers. The caches serve almost all of the latter. Main memory sees the 66 KB state of a jelly about twice per frame.

### Where the time goes

We removed parts of the shader and timed the rest, with 1536 puddings. Each line is the difference to the line before, so it depends on the order of removal.

| Part | ms | Share |
| --- | --- | --- |
| Solving contact points | 1.69 | 14% |
| Loading and storing nodes for contacts, contact tables | 1.67 | 14% |
| Starting nodes, with gravity | 0.85 | 7% |
| Material law | 1.52 | 13% |
| Loading, transforming and storing the corners of cells | 3.91 | 34% |
| Tables, loop, barriers, begin and end of the frame | 2.00 | 17% |
| Total | 11.63 | |

Barriers alone cost 0.2 ms. **The material law is an eighth of the time. Moving nodes between memory and registers, with the transform on the way, is about half.**

If contacts and starts were free, the rest would run at 1660 M, 180 times the reference. This is not a bound for all designs, but it shows that no single part hides a large factor.

Idle threads take their share too. The cell team is busy in 76% of its slots, counting the 65 ticks in which a run fills and empties. The contact team is busy in 34% before that: its chain of 40 dependent jobs needs almost every tick, with 11 jobs in each.

### Occupancy

From 1 to 12 jellies, one per core, a frame takes the same 0.39 ms. That is the time for one jelly to run through its chain of ticks. The rate then grows with the number of jellies that a core holds at once, up to eight. More jellies wait for a free place. At eight per core each one takes 0.77 ms, twice as long as alone, so the core is by then loaded as well as full.

Workgroup memory and registers share the space on the core. In test kernels a core held 4 to 5 workgroups of 24 KB, 8 of 12 KB and 16 of 6 KB, which suggests a pool of about 96 KB.

### Local or streaming

The placement of the state was tested directly, in M cell-substeps/s with 1536 puddings:

| Placement | Rate |
| --- | --- |
| Shifts in workgroup memory, places in a buffer (in use) | 1060 |
| All state in buffers | 833 |
| Shifts and places both in workgroup memory, 24 KB | 791 |

The second line is not streaming from main memory, because a workgroup stays on its jelly for 12 substeps and the caches serve it. To force streaming, each dispatch made fewer substeps before it moved on to the next jelly, with 768 puddings:

| Substeps per pass over all jellies | Rate | Ticks per frame, derived |
| --- | --- | --- |
| 12 | 1040 | 329 |
| 6 | 936 | 370 |
| 3 | 778 | 452 |
| 1 | 438 | 780 |

Streaming every substep costs a factor of 2.37. The schedule then has no overlap and needs 2.37 times as many ticks. So the loss is explained by the lost overlap, and not by the bandwidth. At 438 M about 183 B per cell-substep pass through main memory (derived), which is 80 GB/s, half of the bandwidth.

## Dead ends

Speeds are for puddings and compare variants of the same day.

| Idea | Result |
| --- | --- |
| Places and shifts both in workgroup memory, contacts and cells taking turns on 32 threads | 380 M. Too few jellies fit on a core. |
| Single jobs instead of rows of cells, places in a buffer | 607 to 670 M |
| A second team for contacts, in parallel | About 1000 M. The largest single gain. |
| Two jellies per workgroup with a shared contact team | Correct, 938 to 1067 M, level with one jelly. It halves the idle contact threads, and gains nothing. |
| Loading the tables of all contact points before solving any | 12% slower. It keeps too many registers. |
| Keeping the shifts of a cell in registers from load to store | 3% slower, for the same reason, although it saves 24 loads |
| Nodes ordered in memory so that threads read neighbours | In a test kernel a subgroup reads neighbours 2.3 times faster than scattered nodes. Simulated annealing cut the 64-byte lines per read from 27 to 7. The solver became 1 to 3% slower. We do not know why it does not gain. |
| Shifts as `vec4f`, `vec2f` and `f32`, or three arrays | 0 to 6% slower, and 0 to 24% with `vec4f`, which needs more memory |
| Fewer ticks with contacts, longer period | By a cost model no better for pudding, heart, star and dome, 1% for the ring and 13% for the cube. Not built. |
| One contact point per job | Period of 56 instead of 24 |
| Half precision for part of the work | Mixed kernels gain at most 15% in arithmetic, which is an eighth of the time. Not tried in the solver. |
| Contact points in another order | Misses the tolerance, see above |
| Turning off the bounds checks of Chrome | Almost no difference |

## Not done and not verified

- Contact between bodies, grabs, tools, cuts, tears, welds and events. Each jelly lies alone on its own table.
- Moulds with more than about 2700 nodes or 4095 tested contact points.
- Other GPUs. The team width of 32 fits Apple GPUs. Elsewhere the result stays the same, but the speed is unknown.
- That higher contact points of the foot moulds never touch the table. It held in all drops we tried, but a hard kick could tip a jelly over. Without `footHeight` all points are tested, at about half the speed.
- Whether the pool of 96 KB is how the hardware works. It fits our measurements.

## What to try next

| Step | Expected | Confidence |
| --- | --- | --- |
| Coloured contacts, exact cells | 1.1 to 1.2 times. Misses Tracking, so only for crowds in the background | medium |
| Skin and normals computed on the GPU from the same buffers | No solver gain, but saves reading back the state | high |
| The same kernel in Metal | At most 1.5 times | low |
| Contact between bodies through a grid on the GPU | Costs speed. Needs a new order that several bodies can share | low |

For one to three jellies, as in the app, the GPU solver has no advantage in time per frame over exact SIMD. It would only free the main thread, at the price of a delay of 0.6 to 1.8 ms.

## How to repeat

```
node bench/gpu.mjs check
node bench/gpu.mjs speed
node bench/gpu.mjs limits
npx vitest run tests/gpu.test.ts
```

The tables on where the time goes, on placement and on dead ends come from edits to the generated shader that are not in the repository.
