# The same picture for less

How little can a frame cost if nobody can see the change?

**Result.** On an Apple M6, a window of 1440x900 at double density and quality High, the GPU time of a moving jelly falls from 12.5 to 6.4 ms at the pace of an app, and from 6.1 to 4.1 ms at the full clock of the GPU. Many pieces fall from 15.2 to 8.7 ms, and from 7.9 to 6.3 ms. A scene at rest is not drawn at all: 0 ms instead of 12.5. On High, at most 0.12% of the pixels of any scene differ by more than 2/255.

**The aim is missed for a moving jelly.** High was to cost no more than Low did, which is 4.0 ms (2.2 ms at full clock). It now costs less than Medium did (7.3 ms) at the pace of an app, but more at full clock (4.1 against 3.7 ms). Two fifths of what remains is the shading of the jelly itself, and more in scenes with several jellies. Every shortcut we tried there changes far more than 2/255.

None of the techniques is new. What we add is the measurement of each on this renderer, with the dead ends.

## Method

`node bench/render.mjs <shots|time|passes>` draws fixed scenes with the renderer in `src` and with that of commit `5bd2da3`, the last one before this work.

- **Scenes.** The frozen solver and the frozen deformation in `bench/reference` make a tape of 40 frames that is played forwards and backwards. Camera, tools, time steps and random numbers are fixed. `pudding` rests but is redrawn in every frame, `still` rests, `orbit` rests while the camera turns, `wobble` moves, `halt` stops in the middle of a wobble, `pieces` has about 30 bodies and crumbs, `hole`, `grinder` and `knife` show the gadgets and a tool, and `flavours` shows the milky, the dark and a pale jelly from close by.
- **Machine.** Apple M6 with 12 GPU cores, macOS, Chrome 159 headless with ANGLE on Metal. High draws 2592x1620 pixels, Medium 1918x1199, Low 1386x866. Other partners used the CPU at the same time. All timing holds the lock in `bench/lock.ts`.
- **Pictures.** Frame 33 of each scene is compared pixel by pixel. "Over 2" is the share of pixels where any channel differs by more than 2/255, "isolated" the share of those with at most two such pixels among their eight neighbours, and "low SSIM" the structural similarity that only 1 in 1000 windows of 8x8 pixels stay below.

### Three traps in timing a tile-based GPU

1. **Two times for one frame.** After a pause of a millisecond or more the GPU lowers its clock. The same frame takes 12.5 ms when frames come with pauses and 6.1 ms when they follow each other. We report both: *paced* is what an app with time to spare sees, *flow* is the work at full clock. Gains look larger when paced, so *flow* is the number to compare ideas by.
2. **Timer queries overlap.** `EXT_disjoint_timer_query_webgl2` measures command buffers, and passes overlap, so a query around each pass gives nearly cumulative times. We force a synchronisation between passes. The sum then agrees with the time of whole frames within about 2% on the old renderer. On the new one the pass after a scissored pass reports the scissored one again (`focus` in the listing), so we leave that entry out.
3. **Small targets are slow.** A heavy loop per pixel on a 64x64 target took 1.14 ms, because a few tiles occupy only a few cores. In two steps, 256 and then 64, it takes 0.10 ms.

### Noise floor

The old renderer against itself, in two runs: largest difference 9 to 29, mean 0.0001 to 0.002, over 2 in 0.001% to 0.012% of the pixels, all inside the jelly.

## Before and after

GPU milliseconds per frame, paced (flow). Two rounds, before and now in turn.

| Scene | High before | High now | Medium before | Medium now | Low before | Low now |
| --- | --- | --- | --- | --- | --- | --- |
| pudding | 12.5 (6.15) | 6.3 (4.10) | 7.2 (3.71) | 3.7 (2.58) | 4.0 (2.11) | 2.8 (1.61) |
| still, halt | 12.5 (6.1) | **0** | 7.2 (3.7) | **0** | 3.9 (2.1) | **0** |
| orbit | 12.5 (6.10) | 4.3 (3.19) | 7.2 (3.66) | 2.4 (1.98) | 3.9 (2.12) | 2.0 (1.18) |
| wobble | 12.5 (6.14) | 6.4 (4.10) | 7.3 (3.69) | 3.8 (2.57) | 4.0 (2.17) | 2.8 (1.59) |
| pieces | 15.2 (7.91) | 8.7 (6.31) | 8.9 (5.01) | 5.5 (4.13) | 4.7 (2.95) | 4.0 (2.67) |
| hole | 13.9 (6.95) | 7.3 (5.41) | 8.3 (4.19) | 4.3 (3.28) | 4.3 (2.42) | 3.3 (1.97) |
| grinder | 9.2 (4.73) | 5.4 (3.46) | 5.3 (2.96) | 3.0 (2.21) | 3.0 (1.73) | 2.2 (1.40) |
| knife | 17.9 (9.39) | 9.3 (7.23) | 10.1 (5.60) | 5.5 (4.41) | 5.5 (3.32) | 4.3 (2.69) |
| flavours | 16.6 (8.45) | 9.1 (6.76) | 9.4 (4.99) | 5.4 (4.06) | 4.7 (2.81) | 3.9 (2.39) |

For `still` and `halt` the 0 is the median frame. While the film on the table dries, for seven seconds after the last movement, one frame in six is still drawn. After that none is.

The main thread spends 0.1 to 0.3 ms per frame on uploads and draw calls, and about 0.8 ms with 30 pieces, before and after alike: differences stay within the noise of about 0.1 ms. At rest it spends 0.01 to 0.05 ms.

### Differences

| Scene | High: largest | over 2 | isolated | low SSIM | Low: over 2 | low SSIM |
| --- | --- | --- | --- | --- | --- | --- |
| pudding | 27 | 0.027% | 95% | 0.996 | 0.081% | 0.996 |
| still | 27 | 0.028% | 95% | 0.996 | 0.078% | 0.996 |
| orbit | 33 | 0.027% | 96% | 0.997 | 0.132% | 0.996 |
| wobble | 32 | 0.028% | 95% | 0.996 | 0.080% | 0.995 |
| halt | 54 | 0.029% | 93% | 0.996 | 0.078% | 0.996 |
| pieces | 56 | 0.069% | 83% | 0.993 | 0.133% | 0.993 |
| hole | 23 | 0.069% | 45% | 0.994 | 0.112% | 0.991 |
| grinder | 64 | 0.065% | 85% | 0.995 | 0.107% | 0.996 |
| knife | 61 | 0.116% | 83% | 0.990 | 0.212% | 0.989 |
| flavours | 40 | 0.076% | 99% | 0.992 | 0.094% | 0.992 |

Medium lies between the two. The mean difference is 0.06 to 0.11 of 255 everywhere.

**These pictures are not identical, and not every pixel over 2 is isolated.** On High the densest spot of 72x72 pixels has 26 such pixels, with a largest difference of 9. On Low there are faint patches of 3 to 4 at the far edge of the table, and short lines along the ring of the black hole and along edges of jelly. These are the five densest spots, enlarged five times: before, now, and the difference times 16.

![The five densest spots](../../bench/render/worst.png)

## Where the time goes

Milliseconds on High, passes measured one by one.

| Work | wobble before | wobble now | pieces now |
| --- | --- | --- | --- |
| Shading the front layer of jelly | 2.20 | 1.42 | 2.27 |
| Shading the two layers behind | 0.26 | 0.26 | 1.08 |
| Peeling the surfaces, and packing their depths | 0.44 | 0.57 | 0.86 |
| Light through jelly (photons) | 0.58 | 0.48 | 0.31 |
| Direct light with soft shadows | 0.70 | 0.32 | 0.35 |
| Other light maps and the film | about 0.2 | 0.23 | 0.38 |
| Table, backdrop and what jelly refracts | 0.64 | 0.24 | 0.23 |
| Reflection in the table | 0.14 | 0.08 | 0.15 |
| Focus, bloom, grading, edges | about 1.0 | about 0.8 | about 0.9 |

Cutting the jelly shader off at successive points splits its 1.41 ms in `wobble`: 0.07 for reading the surface, 0.05 for the normal, 0.08 for the reflection, 0.30 for the first ray through the jelly, 0.19 for scattered light, 0.65 for what lies beyond, and 0.06 for bubbles. Of the 0.65, the second bounce inside takes about 0.45. In `knife` the second bounce takes 1.5 of 3.7 ms, and in `pieces` 1.0 of 2.3.

## What helped

Gains are for `wobble` on High unless stated. Differences were checked after every step. The table above shows their sum.

| Idea | Gain | Effect on the picture |
| --- | --- | --- |
| **Draw only what changed.** The picture is drawn when jelly, crumbs, a tool, the camera or the focus have moved, plus three more times, since jelly mirrors its neighbours from the last picture. The drying film is looked at ten times per second. | All of it at rest | Resting picture against a forced fresh one in the app: at most 0.006% of values over 2 |
| **Keep the light maps** while jelly and tools rest | 0.9 ms (flow) with a moving camera | None measured |
| **Depths of both faces in one RG16F texture**, and rays followed in clip coordinates, which change linearly | 0.66 ms, for 0.12 ms of packing. `knife` 1.2 ms | Rounding. Single pixels where a ray grazes an edge |
| **Merged exponentials** of scattered light, small lights skipped when dark | About 0.15 ms | Rounding |
| **Soft shadows only where there are borders.** A map of 64x64 blocks tells where a shadow can be soft. Only there the 48 reads are made | 0.50 ms, for 0.11 ms of maps | None expected. Rounding |
| **Scattered light on a smaller map** (256x256), and a tent of nine reads made from four | 0.10 ms | Below 2 |
| **A window at full size.** Away from jelly and tools the picture was always an enlarged copy of a scene at half size. It is now drawn, graded and enlarged at half size, and only a rectangle around jelly and tools is developed at full size | About 1.2 ms (flow) | The faint patches at the edge of the table |
| **Mirror blur only below things**, no lens work on blur that the grading ignores | 0.06 ms | None |
| **Tools ignored by rays that pass them by on screen** | About 0.2 ms in `knife` | Share over 2 rises from 0.08% to 0.12% in `knife` |
| **Seam gaps uploaded only when they change** | 180 KB less per frame in `pieces` when no seam moves. Time not measurable | None |

## Dead ends

- **Skinning on the GPU.** Not built. Deforming one pudding took 0.66 ms in JavaScript (Node), but the [WebAssembly kernel](exact-cpu.md) needs 0.16 ms, and 0.43 ms for 28 pieces. Seams, the hole, the spatula, the mallet, the knife and dropping a jelly read the surface on the CPU, and up to 17 passes per frame would each skin it again or need it written out first. At most 0.2 to 0.6 ms of CPU time remains to be won.
- **Shading jelly at half size where it is smooth.** Estimated from the finished pictures: with a threshold of 5/255, 37% to 54% of the jelly must be shaded at full size anyway, and among all its pixels 2% to 4% end up more than 2/255 off, by as much as 32. Not built.
- **All four depths of two layers in one texture.** 6.6 to 6.1 ms in `pieces`, nothing in `wobble`. The depths behind are at half size, and filtering them twice moves every edge: 0.67% over 2, low SSIM 0.75.
- **The two depths behind in their own packed texture.** Exact, and 0.16 ms faster in `pieces` and 0.05 in `wobble`. It needs a 17th texture, and WebGL grants 16.
- **Guessing the exit of a ray** instead of bisecting. At most 0.06 ms. Rays that leave the jelly more than once end elsewhere: 0.68% over 2 in `pieces`.
- **A coarser second bounce.** Fewer steps save nothing. No blending at jumps in depth saves 0.4 ms in `pieces`, with 1.2% over 2. Skipping the bounce where it adds less than a tenth saves 0.3 ms, with 1.5% over 2.
- **Fewer photons.** 512 instead of 640 across saves 0.12 ms and changes 4% to 8% of the pixels by more than 2.
- **Photons only above jelly.** 0.02 ms. Those that miss were cheap already.
- **Smaller sprites for photons, simpler bubbles and noise.** No gain.
- **Tools at half size with multisampling.** Darker handles and other highlights, because three.js widens highlights by screen-space derivatives.

## What we did not do

- **Lens blur with 20 reads instead of 28** saves 0.06 ms and brings 0.09% instead of 0.03% over 2 in `wobble`. Measured, left out.
- **Light maps in every second frame** while jelly moves would save about half a millisecond on average, estimated from the passes. The shadow would lag by one frame, and the most expensive frame would cost the same.
- **Packing depths while peeling** needs a third target with its own clear value. It would save at most the 0.13 ms of the packing passes.

## Limits

- One machine and one browser. On GPUs that do not work in tiles the passes at full size may weigh more.
- Pictures are compared at one frame per scene. We looked at the scenarios of `scripts/play.mjs` in the app for everything between, but did not measure flicker.
- With the black hole or the time stone in view the whole screen is developed at full size and drawn in every frame.
- Quality is still chosen by `Governor` from the frame rate. It does not know that High became cheaper.
