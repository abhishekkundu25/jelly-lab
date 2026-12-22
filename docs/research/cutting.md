# The frame in which a jelly is cut

How fast can a knife, a tear or a mallet make new pieces if every bit of the pieces must stay the same?

**Result.** On one core of an Apple M6, cutting a body takes about 4 times less time, making the bodies of its pieces about 3 times less, and finding which seams face each other 2.7 to 3.4 times less. The first slice after loading falls from 35.9 to 7.1 ms in Node. Pieces, trajectories and seam gaps equal the old code bit for bit in V8, JavaScriptCore and SpiderMonkey.

**The aim is missed.** No frame was to be longer than 8 ms because of a cut, and the first cut was to be as fast as later ones. In the finished app in Chrome, on the main thread:

- As committed, the first slice of a pudding takes 14.5 ms instead of 43.2, and later slices 10.5 to 12.6 ms instead of 15.9 to 22.0. The renderer still finds seams with its old code.
- With one import changed in the renderer (see [Changes for the app](#changes-for-the-app)), later slices take 7.2 to 7.9 ms. The first still takes 10.2.
- A smash stays above: 17.0 ms with that import, 10.1 ms if its cuts are also spread over more frames. Then more frames are long: 18 instead of 9 are over 8 ms.

None of the techniques is new. What we add is the measurement of each, with the failures.

## Method

`bench/reference-geometry` holds a frozen copy of geometry and physics as of commit `92dec14`, and of the renderer's seams as of `a077200`. All of "before" is this copy. Its physics is already the [exact solver](exact-cpu.md), so the gains here come on top of that work.

- **Machine.** Apple M6, macOS, Node 26.10.0, Chrome 159 headless with ANGLE on Metal, Firefox 158, and the `jsc` shell of macOS. Other partners used the machine at the same time. All timing holds the lock in `bench/lock.ts`.
- **`node bench/cut.ts`** plays three scenes with each of the seven moulds. `slice` makes four slices through everything, `tear` pulls and tears three times, `smash` halves every piece four times over with three cuts per frame. It reports frames with a cut only. `--first` times the first slices after loading in fresh processes.
- **`node bench/cut-app.mjs`** plays four slices and a smash in the finished app at 1440x900 and double density, in a fresh browser each time. It times the main thread, not the GPU.
- **`node bench/cut-engines.mjs`** plays the scenes in the engines of Safari and Firefox.

The stages are: **cut** (`cutBody`), **split** (`splitBody`, which derives the constants of the new bodies), **show** (first deformation of the skin), **seams** (which cut faces lie against each other, and how far apart) and **step** (one frame of physics).

**Which run is shown for Chrome.** Now and then a whole browser ran at half speed. We therefore show the run at the lower quartile, not the median. We chose this after seeing such runs, and it makes all variants look better than a median would. The app also spends time budgets, so its variants do not make exactly the same cuts. Compare the Chrome figures as sizes, and the Node figures as ratios.

### What "the same" means

- `CutResult` is compared field by field and bit by bit, also `null` where nothing is cut. So are position and velocity of all nodes at the end of a scene, and all seam gaps.
- All three scenes with all seven moulds are identical in Node, JavaScriptCore and Firefox.
- Random cuts with random planes, roughness and deformation were compared in several runs of 2800 attempts, about 1000 of them real cuts each, with no difference. The constants of 480 bodies were compared as well. These long runs came from a script that is not in the repository. `tests/geometry.cut.test.ts` and `tests/physics.cut.test.ts` hold a shorter version.
- The seven scenes of `bench/run.ts` still equal the reference solver.

Since the arrays are identical, no pictures or volumes had to be compared.

## Before and after

### Node

Milliseconds. Stages are per cut, except the step, which is per frame. Five runs.

| Scene | cut | split | show | seams | step | Frame, mean | Frame, worst | Gain |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| slice before | 4.47 | 1.32 | 0.14 | 2.88 | 1.69 | 27.8 | 43.2 | |
| slice now | 1.05 | 0.41 | 0.14 | 1.08 | 1.53 | 9.5 | 16.2 | **x 2.94** |
| tear before | 9.61 | 2.99 | 0.26 | 1.09 | 0.55 | 14.5 | 21.3 | |
| tear now | 2.23 | 0.94 | 0.26 | 0.32 | 0.50 | 4.3 | 5.6 | **x 3.41** |
| smash before | 5.37 | 1.36 | 0.16 | 5.19 | 3.39 | 36.9 | 61.0 | |
| smash now | 1.43 | 0.47 | 0.16 | 1.53 | 2.68 | 12.7 | 17.0 | **x 2.92** |

"Now" includes the new seams, which the app does not use yet. With the old seams the mean frame would be about 14.8 ms for `slice`, 5.0 for `tear` and 22.8 for `smash`, derived from the table.

### The first slices after loading

Milliseconds per frame in Node, median of seven processes, after the warm-up that the app does while loading.

| Slice | Cuts in the frame | cut | split | seams | step | Frame before | Frame now |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 1 | 22.0 to 2.9 | 7.0 to 1.1 | 3.8 to 0.9 | 2.5 to 1.8 | 35.9 | **7.1** |
| 2 | 2 | 22.8 to 3.4 | 5.7 to 1.5 | 7.4 to 2.8 | 2.4 to 2.0 | 38.8 | **10.1** |
| 3 | 4 | 19.6 to 4.4 | 6.8 to 1.8 | 14.6 to 5.6 | 2.0 to 1.8 | 44.0 | **14.3** |
| 4 | 6 | 16.4 to 4.0 | 6.2 to 1.6 | 20.0 to 8.2 | 2.9 to 2.3 | 46.0 | **16.7** |

The scene cuts all pieces in one frame. The knife of the app reaches them one after the other.

### The app in Chrome

The longest frame with a cut, in milliseconds on the main thread. *Next* takes the seams from `src/geometry/seams.ts`. *Spread* also makes one knife cut per frame and gives the mallet 1 ms of cutting per frame instead of 7. Pudding is from nine browsers each, Bear from five. In brackets: frames over 8 ms.

| | Before | Committed | Next | Spread |
| --- | --- | --- | --- | --- |
| Pudding, slice 1 | 43.2 (1) | 14.5 (1) | 10.2 (1) | 10.0 (1) |
| slice 2 | 22.0 (2) | 11.0 (2) | 7.9 (0) | 7.9 (0) |
| slice 3 | 15.9 (3) | 10.5 (2) | 7.2 (0) | 7.3 (0) |
| slice 4 | 21.7 (1) | 12.6 (2) | 7.9 (0) | 9.4 (1) |
| smash | 21.8 (13) | 19.6 (13) | 17.0 (9) | 10.1 (18) |
| Bear, slice 1 | 35.4 (1) | 11.3 (1) | 7.5 (0) | 7.6 (0) |
| slice 2 | 21.2 (3) | 6.0 (0) | 4.9 (0) | 3.8 (0) |
| slice 3 | 16.4 (1) | 5.3 (0) | 4.0 (0) | 4.1 (0) |
| slice 4 | 15.2 (1) | 8.2 (1) | 5.2 (0) | 5.0 (0) |
| smash | 15.2 (5) | 12.5 (4) | 12.6 (6) | 4.6 (1) |

The bear's smashes made between 3 and 17 cuts depending on the variant, so they do not compare. In an earlier session with five browsers the bear's first slice took 16 ms in *next*, because those browsers ran in the slow state.

Where the time of the pudding's first slice goes:

| | cut | split | step | deform | seams | Rest: three.js, uploads, app |
| --- | --- | --- | --- | --- | --- | --- |
| Before | 27.3 | 5.0 | 1.8 | 0.5 | 5.4 | 3.2 |
| Committed | 3.2 | 1.3 | 1.1 | 0.5 | 5.2 | 3.3 |
| Next | 3.5 | 1.2 | 1.0 | 0.4 | 0.9 | 3.1 |

With *next*, 5.6 of the 10.2 ms are the cut, the bodies and the seams. The rest would be there with a cutter that takes no time.

### Other engines

Mean frame with a cut, new seams included, in milliseconds. All pieces are identical.

| Scene | JavaScriptCore | Firefox |
| --- | --- | --- |
| slice | 21.2 to 11.1 (x 1.92) | 35.7 to 13.3 (x 2.68) |
| tear | 11.3 to 5.0 (x 2.26) | 17.3 to 6.7 (x 2.58) |
| smash | 28.4 to 15.0 (x 1.90) | 48.2 to 17.3 (x 2.79) |

## What helped

| Idea | Gain |
| --- | --- |
| **Only the touched region.** Each cell is first classified as on one side, on the other, or crossed. Only crossed cells get new surface. Written in Rust and compiled to WebAssembly, with buffers that are cleared and never freed | cut x 3.7 to 4. Both ideas went in together, so we cannot split the gain |
| **Compiled code needs no practice.** JavaScript ran the first cut in the interpreter. WebAssembly is compiled while the page loads | First cut in Node 22 to 2.9 ms |
| **Constants of bodies in WebAssembly**, and kept per shape | About x 3 (0.51 to 0.13 ms for a whole mould) |
| **`Math.hypot` compiled along.** It is a copy of V8's algorithm. If 500 samples do not match the engine's own function, that one is called instead. `sin` and `acos` always are | Part of the two above, not measured alone |
| **Search for contacts between bodies in WebAssembly**, with distances to neighbours on the surface remembered | Step of `smash` 4.45 to 3.63 ms when it went in |
| **Small steps.** Volumes of halved cubes scaled once per corner, roughness computed two points at a time, a tighter margin for cells that a rough cut can reach, lists read without bounds checks, opposite directions measured together | cut x 1.06 to 1.10, x 1.07 to 1.10 and x 1.02 to 1.03 in three rounds, bodies x 1.10 |
| **Lists not zeroed** when they are written in full. Checked by filling fresh memory with garbage | Not measured alone |
| **Seams in WebAssembly.** The port alone gave x 2. Then a bound from the point's own cell, candidates tested four at a time in single precision with a margin and judged in double precision, and a bitmap of cells with anything nearby | x 2.7 for `slice`, x 3.4 for `smash` and `tear`. Not in the app yet |

Loading got faster too: the warm-up of the app takes 105 instead of 165 ms in Node.

**The price** is a larger module: 188 KB, and 98 KB instead of 17 KB as compressed text in the bundle. Every engine must also have WebAssembly SIMD, which the solver already needed.

## Dead ends

- **More warm-up cuts while loading.** 1, 3, 8 and 20 extra cuts cost 3, 9, 23 and 54 ms and made the first slice no faster. In Node it is already as fast as the second (3.4 and 3.9 ms).
- **Preparing a shape before the knife arrives.** What does not depend on the plane is only 2% to 5% of a cut.
- **Sharing the volumes of cubes between a body and its pieces.** Each piece has its own grid origin, so the sums round differently. Not exact.
- **Matching seams later, in the update of the frame.** Which partner a point gets depends on the order in which pieces came. Not exact.
- **Keeping the solver's constant lists per body.** Steps became 3% to 4% slower. Removed.
- **SIMD over the chosen contact points of a body.** The constants took 18% longer. Removed.
- **Other ways to group vertices**, without checks or with other loops. No gain.
- **Skipping the final test for folded triangles.** Estimated as too small. Not built.

## Changes for the app

We did not make these, because the files belong to others. *Next* and *spread* are builds in which they were applied.

1. **`src/render/stage.ts`, line 13:** import `Seams` from `"../geometry/seams"` instead of `"./seams"`. The interface and all gaps are the same. This takes 3 to 5 ms off a frame with a slice of the pudding. `src/render/seams.ts` can go afterwards.
2. **`src/app/mallet.ts`:** lowering `CUT_BUDGET` from 7 to 1 shortens the pudding's longest frame from 17.0 to 10.1 ms but doubles the frames over 8 ms, and the jelly bursts later. We would try values between before deciding.
3. **`src/app/knife.ts`:** one cut per frame gained nothing measurable for the pudding, since the knife seldom meets two pieces in one frame. A stroke could also end before all pieces are cut. We do not recommend it.

What remains in a smash is mostly not cutting. With *spread*, the longest frame has 1.0 ms of cutting and splitting, 1.0 of seams, 4.1 of physics and 3.6 of the rest.

## Limits

- One machine. No phone, no slower computer and no display at 120 Hz was tried.
- Chrome ran headless with simulated input. Safari itself was not tried, only its engine.
- Tears were timed in Node only, not in the app.
- GPU time of frames with a cut was not measured.
- The copy of `Math.hypot` is chosen by 500 samples, not by a proof. An engine that agrees on them and differs elsewhere would give other last bits than its own function, but still the same pieces as V8.
