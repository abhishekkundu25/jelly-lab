# Many jellies on the GPU

Status: finished as a solver for lone jellies on the table, with a page that shows a field of them. Solver in `src/gpu`, field in `field.html` and `src/field`, benchmarks `bench/gpu.mjs` and `bench/gpu-field.mjs`, tests `tests/gpu.test.ts` and `tests/gpu-field.test.ts`.

**Result.** A WebGPU solver runs the same material law, substep, order of cells and table contact as the reference. On an Apple M6 it computes 1050 M awake cell-substeps per second with 1536 puddings. That is 114 times the reference on one core, 57 times the best exact code on one core, and 9.2 times that code on 12 workers. The largest node error is 7.8e-7 units in `land`, 5.4e-6 in `wobble` and 1.5e-7 in `rest`, against a tolerance of 0.004. The goal of 1000 times is out of reach on this GPU: the elasticity alone would need 1.7 times its peak arithmetic rate.

**Which contact points are tested is now proven, not assumed.** An earlier version left out the points above the foot and ran at 1064 M. It would have been wrong for a jelly that tips over. Now the GPU applies the reference's own rule at every contact search, and picks a schedule that covers all points the rule names. The pudding is 1% slower than before, and the bear 55% faster (740 M against 478 M).

**The field.** `field.html` moves and draws 1600 awake jellies of five moulds in 16.6 ms at 2880x1800 pixels, or 1300 in 16.7 ms if the field is hit five times per second. Its jellies follow the reference through strokes and hits.

## Measurements

Apple M6, 12 GPU cores, 32 GB, macOS 27.2.1, headless Chrome 159, adapter `apple metal-3`, not a fallback adapter. All figures are measured unless marked as derived. Every timed run held `bench/lock.ts`. Times are the mean over 1.5 seconds of frames, after 60 frames of warm-up, with at most two frames waiting. The clock on the wall and the GPU timestamps agree within 1%.

Jellies start at random places and speeds, and by the time of measurement they lie on the table with all contacts at work. They may not sleep, so every cell-substep counted was computed.

### Speed by number of jellies

Pudding: 668 cells, 996 nodes, 12 substeps per frame.

| Jellies | GPU ms per frame | M cell-substeps/s | Against 9.2 M, reference | Against 18.3 M, exact SIMD | Against 114.2 M, 12 workers |
| --- | --- | --- | --- | --- | --- |
| 1 | 0.41 | 20 | 2.1 | 1.1 | 0.2 |
| 2 | 0.41 | 39 | 4.2 | 2.1 | 0.3 |
| 4 | 0.41 | 77 | 8.4 | 4.2 | 0.7 |
| 12 | 0.42 | 231 | 25.1 | 12.6 | 2.0 |
| 24 | 0.45 | 425 | 46.2 | 23.2 | 3.7 |
| 48 | 0.53 | 732 | 79.5 | 40.0 | 6.4 |
| 96 | 0.79 | 980 | 106.5 | 53.6 | 8.6 |
| 192 | 1.63 | 946 | 102.8 | 51.7 | 8.3 |
| 384 | 3.11 | 990 | 107.7 | 54.1 | 8.7 |
| 768 | 6.06 | 1016 | 110.4 | 55.5 | 8.9 |
| 1536 | 11.73 | 1050 | 114.1 | 57.3 | 9.2 |
| 2200 | 16.71 | 1055 | 114.7 | 57.7 | 9.2 |
| 3072 | 23.28 | 1058 | 115.0 | 57.8 | 9.3 |

Eight seconds without a break with 1536 puddings gave 1050 M.

**Crossover.** Counted in GPU time, one jelly is already 2.1 times faster than on one core with the reference, and level with exact SIMD. But the result of a single frame can be read only 0.9 ms after it is handed in (median of 60, 95th percentile 2 ms), for 1 jelly as for 12. An earlier run gave 0.6 ms. With 0.9 ms the GPU overtakes one core of exact SIMD at 3 jellies, and 12 workers at about 13 (derived).

### Speed by mould

768 awake jellies of each. The first rate is after a drop, the second with one kick per jelly and second, hard enough to throw a bear or a cube over.

| Mould | Cells | Stances | Period, ticks | M/s | M/s with kicks | KB per jelly |
| --- | --- | --- | --- | --- | --- | --- |
| pudding | 668 | 6 | 22 to 44 | 1023 | 749 | 103 |
| cube | 864 | 6 | 28 to 30 | 1143 | 907 | 95 |
| ring | 704 | 6 | 23 to 47 | 996 | 778 | 113 |
| heart | 656 | 6 | 21 to 42 | 1039 | 805 | 93 |
| star | 542 | 6 | 18 to 41 | 933 | 722 | 82 |
| dome | 652 | 6 | 21 to 42 | 989 | 802 | 93 |
| bear | 396 | 18 | 13 to 47 | 740 | 548 | 68 |

Preparing a mould takes 90 to 505 ms. The higher figures include the time in which Chrome compiles its shader. A mould shares about 1 to 3 MB between its jellies, most of it schedules.

### Error

Largest distance of any node from the reference over all frames, in units.

| Scene | Max | Rms | Falls asleep in frame |
| --- | --- | --- | --- |
| land | 7.8e-7 | 6.7e-8 | 68, reference 68 |
| wobble | 5.4e-6 | 4.7e-8 | neither |
| rest | 1.5e-7 | 4.5e-8 | 50, reference 50 |
| soft ring (held out) | 3.3e-4 | 1.3e-5 | neither |
| firm bear (held out) | 8.9e-6 | 1.4e-6 | neither |

These runs test all contact points. The held-out scenes ran once, after the solver was finished. `stretch`, `poke`, `pulled star` and `halved heart` need grabs, tools or cuts, which are not implemented. `fine pudding` has too many nodes for workgroup memory.

Sixteen random drops of each mould, 180 frames, and sixteen of 240 frames with a kick per second. A kick is an impulse of up to 35 units/s against the upper half. The nudge is 1e-4 units/s in the start velocity of the reference, along the table and upwards.

| Mould | Drops: max | Above 0.004 | Nudge: max | Above | Kicks: max | Above 0.004 | Nudge: max | Above |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| pudding | 1.3e-3 | 0 | 2.9e-3 | 0 | 1.8e-2 | 4 | 5.8e-2 | 10 |
| cube | 6.8e-3 | 2 | 6.8e-3 | 3 | 3.3e-1 | 11 | 3.7e-1 | 16 |
| ring | 1.0e-3 | 0 | 3.1e-3 | 0 | 7.6e-3 | 5 | 2.0e-2 | 4 |
| heart | 2.9e-3 | 0 | 1.3e-2 | 1 | 1.8e-2 | 6 | 1.9e-2 | 8 |
| star | 1.8e-3 | 0 | 6.9e-3 | 1 | 2.8e-2 | 4 | 6.4e-2 | 7 |
| dome | 2.1e-3 | 0 | 1.5e-3 | 0 | 1.0e-2 | 4 | 1.5e-2 | 8 |
| bear | 8.6e-3 | 2 | 3.3e-2 | 5 | 9.9e-2 | 9 | 4.2e-1 | 14 |

**Four of 112 drops and 43 of 112 kicked runs miss the tolerance.** The nudged reference misses it against itself in 10 and 67 of them. An earlier build with the same arithmetic but another layout in memory had 3 and 36. A contact point that reaches the table or starts to slide one substep earlier than in double precision changes the course of the jelly. A nudge of 1e-6 units/s stays below 1e-6 in the kicked runs of the pudding and the ring, so 32 bits do add more than the smallest possible disturbance.

Speed and error in the same run, 1024 jellies for 120 frames, four of them picked at random and compared. Only awake jellies count as work:

| Mould | Awake | M/s | Max of the four |
| --- | --- | --- | --- |
| pudding | 80% | 928 | 9.5e-4 |
| star | 90% | 856 | 5.7e-3 |
| bear | 100% | 636 | 3.0e-4 |

One of the four stars is above the tolerance. The rates are lower than above, because the measurement includes the landing.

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

A workgroup has 64 threads: a team of 32 for cells, and a team of 32 for contacts and for gravity. A subgroup on this GPU is 32 threads wide, so each team runs its own instructions. After each tick there is a barrier. One dispatch steps every jelly by one frame of 12 substeps.

A contact job holds up to four tested points of the same cell that follow each other in the reference. It loads the eight nodes once.

Every 6 or 12 substeps, as in the reference, the schedule runs empty and the solver checks speed, edge and contacts. At the end of the frame it decides about sleep by the same rule as the reference. The reference adds up 0.4 seconds in frames, and because of rounding it takes 25 frames instead of 24. The GPU solver copies that.

### Which contact points to test

A pudding has 3072 contact points, and most of the time fewer than 650 are near the table. The chain of contact jobs sets the period of the schedule, so testing all of them halves the speed.

The reference searches before each run of 6 or 12 substeps. It tests the points that are lower than 0.05 units plus 1.5 times the way that the fastest node makes in the run. The GPU does the same search with the same margin. Then it chooses among several **stances**, each a complete schedule that tests a subset of the points:

- none, for jelly in the air
- the points within 0.07, 0.1, 0.18 and 0.3 units above the lowest one
- for the bear, also the points within 0.3 and 0.45 units in six directions on which it can lie
- all

Each point has a bit for every stance that tests it. The threads combine the bits of all points inside the margin, and the shortest stance that covers all of them runs. The last stance covers everything, so there is always one.

So the tested points always include those that the reference tests, up to the rounding of the margin. A point that the reference leaves out may still be tested, which is harmless unless it gets to the table within the run. The reference would then let it sink in.

**Proof by comparison.** The same 256 drops with hard kicks ran once with all stances and once with the last one only, 240 frames for each of the seven moulds. The order of the work is the same in both, so every bit of the state has to be. All 1792 jellies ended with the same bits. 219 bears and 68 cubes lay on their side or head at the end. Repeat it with `node bench/gpu.mjs certify`.

The search takes about 0.2 ms of an 11.7 ms frame. It goes cell by cell: if a bound shows that no point of a cell can come within the margin, the points are skipped.

### Where the state lies in memory

The first version with stances ran at 920 M, 14% slower than the foot-only version. We blamed the search, and that was wrong. The foot-only version had stored the creep of the cells in the order of its one schedule. With several schedules we had stored it by cell number, so neighbouring threads read distant memory.

Now the creep, the grips and the table of contact points are stored in the order of the stance that jelly on the table uses most. That gave back almost all of the loss.

### Precision

In single precision a position of about 1 unit is rounded by up to 6e-8 units. If velocity is the difference of two positions over a substep of 1/720 s, that is 4e-5 units/s of noise in every substep, fed back into the motion.

So each node has two numbers. `place` is the way from its rest position at the start of the substep. `shift` is the way made since, and is the velocity times the substep. Corrections of cells and contacts are added to `shift` alone. It is thousands of times smaller than the place, and its rounding shrinks with the motion. When a substep starts, `place += shift` rounds the place but leaves the velocity as it was.

All lengths are in units of four cells. Then the deformation gradient is a plain sum of corners, without a factor. The offset of the jelly on the table is a separate number, which only contacts read. Bending and viscosity are computed from the modes of `place` and of `shift`, not from differences of sums.

**It settles.** With sleep turned off, the top speed 20 seconds after a drop is 2.2e-5 to 4.4e-5 units/s in all seven moulds. Between 10 and 20 seconds the pudding, ring, heart, star and dome move less than 2e-7 units, the bear 7.4e-6 and the cube 5.7e-4. With sleep on, `rest` and `land` freeze in the same frame as the reference.

### Arithmetic per cell

The reference takes 758 operations for the elasticity of one cell. The shader takes about 470 additions, multiplications or fused pairs, counted by hand in the source. What saves most:

- The eight corners go through a Walsh-Hadamard transform. Its modes are the gradient and the bending at once, and the way back is the same transform.
- The cofactors of F are det F times its inverse transpose. So the sum over the entries of `F E` times the cofactors is `det F * trace E`, and the bulk and shear steps merge into one.
- `S - T` for the viscosity uses the same dot products as the strain.
- The creep strain is stored as twice itself plus one and is compared with `S` directly.
- All constants of the implicit step that depend on the cell and the material are in a table.

A pudding adds 0.87 contact points of about 145 operations and 1.5 node starts of 6 per cell, together about 608 per cell-substep.

## What limits it

Except where noted, this part was measured with the foot-only version at 1064 M. It had the same arithmetic and one schedule of 24 ticks. The current version is 1% slower, so the shares of the ceiling still hold. We did not repeat the split of the time.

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

| Substeps per pass over all jellies | Rate, foot only | Ticks per frame, derived | Rate, current version |
| --- | --- | --- | --- |
| 12 | 1040 | 329 | 1016 |
| 6 | 936 | 370 | 904 |
| 3 | 778 | 452 | 732 |
| 1 | 438 | 780 | 397 |

Streaming every substep costs the foot-only version a factor of 2.37, and the current one 2.56, as it also searches in every pass. The schedule of the first then has no overlap and needs 2.37 times as many ticks. So the loss is explained by the lost overlap, and not by the bandwidth. At 438 M about 183 B per cell-substep pass through main memory (derived), which is 80 GB/s, half of the bandwidth.

## The field

`field.html` shows as many jellies as the machine carries on one endless table. Every jelly is stepped by the solver above. Nothing is read back.

**Physics.** Each jelly has its own small table, in its own coordinates, and is drawn at its place on the large one. So **the jellies do not touch each other**, and the page says so. They stand 3.1 units apart. The reference pushes jelly back beyond 6.2 units from the middle. Here this edge is at 1.3 units, by the same law. In the recorded hits the skin of a jelly came no further than 1.8 units from its home, and that was a bear on its back. Two bears that fall towards each other could overlap for a moment.

A click sends a ring through the field at 34 units/s, and moving the pointer sends weaker ones. When the ring reaches a jelly, that jelly gets one `physics.impulse` near its foot, on the side that the wave came from. The strength falls with the square root of the distance. Nothing else moves the jellies.

**Error in the page.** While a real mouse stroked and hit the field, the page recorded 30 jellies for 300 frames, six of each mould, with all their drops and kicks. The reference then replayed them. It was loaded with the smaller edge, and its files stay untouched.

| Mould | Jellies | Kicks each | Max | Above 0.004 | Nudge: max |
| --- | --- | --- | --- | --- | --- |
| pudding | 6 | 0 to 11 | 8.5e-4 | 0 | 2.9e-3 |
| ring | 6 | 0 to 11 | 6.0e-3 | 1 | 9.8e-3 |
| heart | 6 | 0 to 11 | 2.7e-3 | 0 | 2.2e-3 |
| star | 6 | 0 to 11 | 6.1e-4 | 0 | 4.6e-3 |
| bear | 6 | 0 to 11 | 1.7e-2 | 3 | 4.2e-2 |

So 26 of 30 stay within the tolerance. The nudged reference stays within it in 24. Two earlier recordings gave 27 of 30.

**Drawing.** All passes read the buffers of the solver.

1. A compute pass puts the nodes of the visible jellies into the world, and sorts the jellies into five levels of detail, from about 28,000 to 150 triangles. The levels are index lists over the same vertices, made at the start by collapsing edges.
2. Back faces at half resolution, with normal and depth.
3. Light on the table at half resolution. The lit skin is projected along the lamp for the shadow, and once more along the refracted ray for the coloured light. The brightness is the ratio of the two areas. A soft filter follows.
4. The picture with four samples per pixel. A ray is refracted at the front and followed to the back face. Then it picks up colour, scattered light, and the table or the room behind.

A ray does not see other jellies through a jelly, nor in a reflection. The look is that of the main app, but the shaders are new and much simpler.

**Speed.** 1440x900 points with two pixels each way, so 2880x1800. All jellies awake, sleep turned off. Milliseconds per frame on the wall clock:

| Jellies | Motion alone | Drawing alone | Both, after a drop | Both, five hits per second |
| --- | --- | --- | --- | --- |
| 1 | 0.4 | 0.7 | 0.7 | 0.8 |
| 200 | 2.8 | 3.9 | 4.9 | 7.9 |
| 400 | 4.1 | 4.3 | 6.7 | 9.2 |
| 600 | 5.9 | 4.6 | 8.6 | 10.9 |
| 800 | 7.2 | 4.9 | 10.0 | 12.5 |
| 1000 | 8.8 | 5.1 | 11.9 | 14.5 |
| 1200 | 10.1 | 5.3 | 13.5 | 16.0 |
| 1400 | 11.3 | 5.5 | 15.0 | 17.3 |
| 1600 | 13.0 | 5.6 | 16.6 | 19.1 |

Motion and drawing overlap on the GPU, so both together take less than their sum. In 16.7 ms fit **1600 jellies after a drop, the most we tried, and 1300 with five hits per second** (interpolated). Before the change of the memory layout, two runs of this measurement differed by 10% in the second number. The rate of the solver is lower here than for puddings alone, because five moulds run one after another, and because jelly that lands needs larger stances.

At the start the page measures how many jellies fit in 14.2 ms and takes that number. If the rate stays below 56 per second, it takes fewer. In three runs it chose 1015 to 1050. That is cautious, and leaves room for hits. With 1015 jellies and one hit per second it drew 60.0 frames per second for ten seconds, and one of 600 frames was late. A slider overrides the choice. When the field has come to rest the solver has nothing to do, and a frame costs only the drawing.

Checked in Chrome on this Mac only. The page loads in about 3 seconds. Without WebGPU it says what is missing.

## Dead ends

Speeds are for puddings and compare variants of the same day.

| Idea | Result |
| --- | --- |
| Places and shifts both in workgroup memory, contacts and cells taking turns on 32 threads | 380 M. Too few jellies fit on a core. |
| Single jobs instead of rows of cells, places in a buffer | 607 to 670 M |
| A second team for contacts, in parallel | About 1000 M. The largest single gain. |
| Two jellies per workgroup with a shared contact team | Correct, 938 to 1067 M, level with one jelly. It halves the idle contact threads, and gains nothing. |
| Leaving out points above the foot for good | 1064 M, but wrong for jelly that tips over |
| A smaller margin for points that have not gripped | By a cost model 4 to 8% faster. Not built, because the tested points would no longer include those of the reference. |
| Loading the tables of all contact points before solving any | 12% slower. It keeps too many registers. |
| Keeping the shifts of a cell in registers from load to store | 3% slower, for the same reason, although it saves 24 loads |
| Creep and grips stored by the number of the cell and the point | 12% slower than in the order of the schedule |
| Nodes ordered in memory so that threads read neighbours | In a test kernel a subgroup reads neighbours 2.3 times faster than scattered nodes. Simulated annealing cut the 64-byte lines per read from 27 to 7. The solver became 1 to 3% slower. We do not know why it does not gain, while creep and grips do. |
| Shifts as `vec4f`, `vec2f` and `f32`, or three arrays | 0 to 6% slower, and 0 to 24% with `vec4f`, which needs more memory |
| Fewer ticks with contacts, longer period | By a cost model no better for pudding, heart, star and dome, 1% for the ring and 13% for the cube. Not built. |
| One contact point per job | Period of 56 instead of 24 |
| Half precision for part of the work | Mixed kernels gain at most 15% in arithmetic, which is an eighth of the time. Not tried in the solver. |
| Contact points in another order | Misses the tolerance, see above |
| Turning off the bounds checks of Chrome | Almost no difference |

## Not done and not verified

- Contact between bodies, grabs, tools, cuts, tears, welds and events. Each jelly lies alone on its own table.
- Moulds with more than about 2700 nodes.
- Other GPUs. The team width of 32 fits Apple GPUs. Elsewhere the result stays the same, but the speed is unknown.
- Whether the pool of 96 KB is how the hardware works. It fits our measurements.

## What to try next

| Step | Expected | Confidence |
| --- | --- | --- |
| Coloured contacts, exact cells | 1.1 to 1.2 times. Misses Tracking, so only for crowds in the background | medium |
| One pipeline for all moulds instead of one after another | About 2 ms per frame in the field, from the tails of five dispatches. Drawing already fills part of them. | medium |
| The same kernel in Metal | At most 1.5 times | low |
| Contact between bodies through a grid on the GPU | Costs speed. Needs a new order that several bodies can share | low |

For one to three jellies, as in the app, the GPU solver has no advantage in time per frame over exact SIMD. It would only free the main thread, at the price of a delay of 0.6 to 2 ms.

## How to repeat

```
node bench/gpu.mjs check
node bench/gpu.mjs certify
node bench/gpu.mjs speed
node bench/gpu.mjs limits
node bench/gpu-field.mjs check
node bench/gpu-field.mjs speed
node bench/gpu-field.mjs shots <folder>
npx vitest run tests/gpu.test.ts tests/gpu-field.test.ts
```

The tables on where the time goes, on placement and on dead ends come from edits to the generated shader that are not in the repository.
