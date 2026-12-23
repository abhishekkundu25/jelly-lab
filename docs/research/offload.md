# Work off the main thread

Goal: the page does almost no jelly work on its main thread, no action causes a late frame, and the jelly stays the same to the last bit.

All page times are milliseconds on the main thread, from `node bench/frame.mjs`: Apple M6, Chrome 159, 1440x900 at 2 pixels, quality High, pudding, a fresh browser per run, simulated pointers. "Before" is commit `0f2609c`. "After" is `0f2609c+`, the same commit with only the folders of this work replaced, so that changes to the renderer do not count. Before and after ran in turn. Other programs used 0.4 to 5.4 cores meanwhile.

## 1. Where the usual frame goes

Mean of 240 frames, before (2 runs, the one in the middle):

| Scene | Total | Physics | Skin | Render | All else | Not covered by a clock |
| --- | --- | --- | --- | --- | --- | --- |
| Moving jelly | 1.04 | 0.52 | 0.13 | 0.30 | 0.07 | 0.02 |
| Held by the hand | 0.93 | 0.49 | 0.12 | 0.24 | 0.06 | 0.02 |
| 30 pieces | 3.95 | 2.44 | 0.51 | 0.69 | 0.29 | 0.02 |
| At rest | 0.07 | 0.01 | 0 | 0.01 | 0.04 | 0.01 |

So hardly anything is unexplained, and there was little waste to remove. The 3 to 4 ms that others measured are the same work at a lower clock. The processor slows down when a page needs only a few milliseconds per frame and nothing else runs. The benchmark times a fixed chain of multiplications after every frame to see this. The same build in the same scene (three jellies dropped):

| Other programs | Frame | The fixed chain takes | Frame at full clock |
| --- | --- | --- | --- |
| 0.5 to 0.6 cores | 4.23 | 2.41 times as long | 1.80 |
| 4.2 to 4.9 cores | 2.13 | 1.19 times as long | 1.81 |

**A time in milliseconds from this page means little without the clock.** Compare builds in turn, and look at the column "at full clock". We did not repeat this table on a machine that was quiet on purpose.

## 2. The design

One worker, and every result of it is a cache of a pure function. The page uses a result only if it was made from the same bits, else it does the work itself, as before. So the jelly cannot depend on whether the worker is fast, slow or missing, and nothing waits for it.

- **Steps.** While nothing touches the jelly its future is known. The worker gets the state of the solver (`src/physics/moment.ts`) and works out up to 3 steps ahead, with skins and impacts. The page takes a step over if nothing has happened since. Any touch raises `revision`, and that ends the course.
- **Cuts.** Tools say after each step which cuts may come in the next frame (`expect`). The positions are final by then, so there are about 12 ms to make the cut and all that `derive` works out.
- **Tears** are cut at the start of the next frame, before anything else happens. That gives the same bits as right after the step, and both halves are still together in the picture before.
- **Smashes.** The hammer orders one cut and also the step after it. The page then only adds the pieces. The random planes are drawn right after a step instead of before the next.
- **Moulds** and **sounds** are made ahead of time. Each sound is heard once, so repeats differ as before. The set takes 0.9 MB, and at most 1.5 MB with impacts that are on their way.
- **Even steps** (`src/app/beat.ts`). Frame times differ by some microseconds, which gave 11, 12 or 13 substeps per frame. Now each frame gets the same number until time is off by more than one substep (1.4 ms). Without this a step could not be known in advance.

Loose liquid has another worker, see [loose liquid](liquid-offload.md).

Files: `src/worker/partner.ts` (page), `helper.ts` (worker), `messages.ts`. It needs no SharedArrayBuffer and so no special headers. Without `Worker` the page works as before.

### Why not the other designs

- **Physics in the worker, picture on the page.** An answer of a worker is only read after the current frame's callback has ended. So jelly in the hand would lag by one frame, always. Without SharedArrayBuffer the page cannot wait for the answer. This follows from how pages work and was not measured.
- **Everything in a worker with OffscreenCanvas.** Cuts would make the same late frames there, and the renderer would have to move. Not built, not measured.
- **Only smaller fixes, no worker.** Measured by taking `Worker` away (`--alone`), 2 runs. Longest frame of a slice 10.2, tear 9.9, smash 10.9, and 11 to 12 late frames per smash. Not enough.

## 3. Results

"Late" counts frames over 8 ms. Actions: 3 runs each. Usual frames: 2 runs each.

| Action | Longest, before | Longest, after | Late, before | Late, after | Mean, before | Mean, after | All threads, before | All threads, after |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Four slices | 11.8 10.9 11.0 | 8.1 9.6 9.4 | 6 6 4 | 1 1 1 | 2.08 | 1.64 | 3.77 | 4.39 |
| Two tears | 22.4 19.2 19.5 | 6.5 6.0 5.9 | 2 2 2 | 0 0 0 | 1.63 | 0.89 | 2.99 | 3.11 |
| Smash | 12.2 11.9 12.5 | 6.1 6.4 6.6 | 15 14 14 | 0 0 0 | 3.96 | 1.86 | 6.29 | 7.51 |
| Three drops | 6.1 7.4 7.4 | 3.0 2.9 2.9 | 0 0 0 | 0 0 0 | 2.13 | 0.59 | 3.28 | 4.22 |
| Seven moulds | 5.4 6.2 4.3 | 2.5 2.0 1.7 | 0 0 0 | 0 0 0 | 0.98 | 0.44 | 3.35 | 2.42 |
| Black hole | 21.6 21.9 18.6 | 7.4 8.0 7.0 | 10 11 7 | 0 1 0 | 1.61 | 1.30 | 2.94 | 2.63 |
| Grinder | 20.5 16.6 15.9 | 11.3 9.7 8.9 | 11 5 6 | 3 2 1 | 2.37 | 2.14 | 3.75 | 3.71 |

| Usual frame | Main, before | Main, after | Jelly work on main, before | after | All threads, before | after |
| --- | --- | --- | --- | --- | --- | --- |
| Moving | 1.04 | 0.47 | 0.65 | 0.08 | 2.10 | 2.49 |
| Stack of three | 0.95 | 0.54 | 0.64 | 0.14 | 1.81 | 3.09 |
| 30 pieces | 3.95 | 1.47 | 2.95 | 0.34 | 5.40 | 6.77 |
| Hand | 0.93 | 0.92 | 0.61 | 0.62 | 1.90 | 1.87 |
| Finger | 0.93 | 0.87 | 0.57 | 0.55 | 1.91 | 1.79 |
| Spatula | 0.87 | 0.94 | 0.52 | 0.56 | 1.80 | 1.98 |
| Zero gravity | 0.76 | 0.78 | 0.44 | 0.47 | 1.60 | 1.66 |

The worker hides work, it does not save any: the processor time of the whole page rises by up to 71% (stack). **Jelly that is touched gains nothing**, because its next step is not known before the frame begins. Zero gravity and the black hole push the jelly in every frame, so they count as a touch.

What is left: the first cut of a fast swipe can come in the very frame in which its direction is first known. Then the page has to cut (3.5 of 9.4 ms). The rest of a cut frame is adding pieces: their faces are matched (1.2 to 2.7), the solver's memory is laid out again (about 1), and the geometry is uploaded.

## 4. The same jelly

- `bench/run.ts` and `--holdout`: exact in all 12 scenes. `bench/cut.ts`: identical pieces, motion and gaps in slices, tears and smashes of all 7 moulds.
- `tests/physics.ahead.test.ts`: steps worked out in another world, in all scenes but the fine pudding and in random play. Same bits of the solver's state and the same events in every frame.
- `tests/worker.test.ts`: random play with a fast, a late and a dead worker. Same positions, velocities, skins, pieces and events.
- `tests/worker.tears.test.ts`: tears cut in the next frame give the same surfaces from that frame on.
- `tests/physics.neck.test.ts`: tears are where the reference has them, for 6 moulds. `tests/audio.larder.test.ts`: same samples for the same seed.
- In the app a run is not repeatable to the bit, before or after, since it depends on frame times and chance. The even steps change which substeps share a frame, and the planes of a smash are drawn from the state one moment earlier.

`node bench/frame-lag.mjs` counts frames from a pointer event to the first picture with an answer. Same numbers before and after: hand 0, finger 2, spatula 0, first cut of the knife 2, hammer 6. A torn jelly becomes two bodies one frame later (14 against 13), at a moment when the halves have not parted yet.

## 5. Tried and dropped

- **Match the two new faces of a cut first**, so that few spots are left for the older faces. Same pieces, no gain (135 to 152 µs per pair of faces against 140 to 151). Most of the work is for spots that were cut before and have lost their partner.
- **A box around the spots of each cell**, to skip cells: 148 to 156 µs against 146 to 159. No gain.
- **Stopping early in the search for a neck, in TypeScript**: the search still took 5.4 ms in the frame of a tear, since the engine has hardly compiled a function that runs so rarely. The search is now in Rust, and the frame of that tear went from 8 to 9 ms to below 6.

What stayed: four spots are now tested at once for the whole score (183 to about 150 µs per pair), and the noise in sounds is made without an iterator (about 30% less time, same samples).

## 6. Not checked

Firefox (the installed build does not start), real Safari, phones, and a display with 120 Hz. WebKit 2370 from Playwright smashed and used the worker without errors, but the scripted slice cut nothing there, in the old build either. The worker's file adds 122 kB of compressed download, most of it a second copy of the compiled solver.
