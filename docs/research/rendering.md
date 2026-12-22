# The same picture for less

How little can a frame cost if nobody can see the change?

**Result.** On an Apple M6, a window of 1440x900 at double density and quality High, the GPU time of a moving jelly falls from 12.5 to 6.4 ms at the pace of an app, and from 6.1 to 4.1 ms at the full clock of the GPU. Many pieces fall from 15.2 to 8.7 ms, and from 7.9 to 6.3 ms. A scene at rest is not drawn at all: 0 ms instead of 12.5. On High, at most 0.12% of the pixels of any scene differ by more than 2/255.

**A second round** halved the time once more only for the main thread with many pieces. The GPU time of a single jelly falls by another 9% to 14%, that of other scenes by at most 2%, and the freeze when the quality drops is gone. See [the second round](#the-second-round). The tables before it are those of the first.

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

### The first upload takes the blame

A CPU profile without a frame limit shows milliseconds of `bufferSubData` per frame. They are not the price of the upload. The page is ahead of the GPU, and the first large call of a frame waits for it.

Chrome on the M6, milliseconds of `bufferSubData` per frame, on High except for the last row, with other work on the machine:

| Frames | Plain jelly, 260 KB | Honey pouring from 4 pieces, 1.1 MB |
| --- | --- | --- |
| No limit | 3 to 12 | 4 to 10 |
| 60 per second | 0.01 | 0.05 |
| 120 per second, GPU too late | 3 to 13 | 7 to 14 |
| 120 per second, tiny canvas | 0.01 | 0.04 |

Eight times the bytes cost 0.035 instead of 0.015 ms at 60 per second. Without any upload, and without a limit, about two thirds of the wait move to the calls that set uniforms and textures. So several buffers in turn, new storage for each frame or fewer bytes cannot win more than 0.1 ms.

**Take CPU profiles at 60 frames per second**, and check that this rate was held. Where frames come later than asked for, time inside WebGL calls is mostly waiting, so list it apart from the script.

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
| **Tools ignored by rays that pass them by on screen**. Undone in the second round | About 0.2 ms in `knife` | Share over 2 rises from 0.08% to 0.12% in `knife` |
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

## The second round

**Aim:** half the GPU time once more, and no freeze when the quality changes. **Rule, fixed before the first measurement:** on High at most 0.12% of the pixels over 2/255 against commit `5bd2da3`, in every scene and in each of 30 moving frames in a row.

`node bench/render.mjs motion` compares frames 33 to 62. `change` runs a page by itself while the quality changes and a knife comes and goes. `reuse` asks how much of a frame could have been taken from the last one or from its neighbours. The new scene `edge` moves a wobbling jelly over the corner of the screen.

### Before and after

GPU milliseconds on High, paced (flow), and milliseconds of script per frame. The best of three rounds, before and now in turn. "Before" is the end of the first round.

| Scene | GPU before | GPU now | Script before | Script now | Worst frame, over 2 |
| --- | --- | --- | --- | --- | --- |
| pudding | 6.38 (4.20) | 5.70 (3.82) | 0.24 | 0.25 | 0.033% |
| orbit | 4.33 (3.29) | 3.74 (3.22) | 0.17 | 0.19 | 0.035% |
| wobble | 6.38 (4.19) | 5.79 (3.86) | 0.25 | 0.27 | 0.038% |
| edge | 6.02 (2.36) | 5.22 (1.94) | 0.26 | 0.28 | 0.051% |
| pieces | 8.88 (6.52) | 8.82 (6.40) | 1.01 | 0.64 | 0.102% |
| hole | 7.36 (5.52) | 7.38 (5.44) | 0.27 | 0.31 | 0.075% |
| grinder | 5.40 (3.53) | 5.38 (3.59) | 0.40 | 0.44 | 0.047% |
| knife | 9.55 (7.41) | 9.55 (7.49) | 0.45 | 0.45 | 0.102% |
| flavours | 9.21 (6.81) | 9.09 (6.77) | 0.31 | 0.30 | 0.089% |

At the start of the round `pieces` and `knife` were at 0.121% in their worst frames, just over the rule. On Medium `wobble` falls from 3.73 to 3.53 ms. On Low it rises from 2.79 to 2.91 ms, since the canvas is now always large.

### What helped

- **A canvas that never changes its size.** The freeze was one line: setting `canvas.width` waits until the GPU has done everything it was asked for. That took 55 to 104 ms when the GPU was late, and only then does the quality drop. Lower qualities now draw into a corner of the canvas, which the browser enlarges. With every frame drawn three times the change to Medium took 67 ms, and now takes 17 (33 once in `knife`, whose other frames take as long). With every frame drawn five times it took 100 to 117 ms, and now takes as long as its neighbours: 17 in `wobble`, 17 to 50 in `pieces`. **So frames over 25 ms remain where the GPU cannot keep up**, but the change adds nothing to them.
- **A governor that tries again.** After 30 s of smooth frames it tries the better quality, and waits twice as long after every failure. It goes back to High where Low is not faster.
- **Targets as large as the jelly.** A target costs time for every pixel it has, even where nothing is drawn: 0.103 ms for clearing and storing one with 2592x1620 pixels, 0.025 ms at the size of the jelly. The sides are powers of two, because then the step from the screen to the target rounds nothing. Only used where it saves half of the pixels and no tool is there. Elsewhere we measured little or no gain.
- **All jellies in one mesh**, and no more flights of crumbs that lie still: 1.05 to 0.54 ms of script in `pieces`, measured alone. Of the rest, 0.16 ms go to the light maps, 0.11 to the bounds and 0.10 to the seams.
- **Two repairs.** Jelly cut off by the edge of the screen had a bright rim there, a mistake of the first round. It was 0.04% of the pixels in `pieces`. And rays near a tool read the depth of the scene everywhere again.

### Half of the rule is luck

The reference reads the texture of the stone inside branches, where the derivatives that choose its level are undefined at the border of a branch. What it shows there depends on the registers the compiler happens to use. **An `if` that never holds, added to the shader of the reference, changes 0.062% of the pixels in `pieces` and 0.072% in `knife` by more than 2/255.** With a fixed level in both renderers the same two scenes differ by 0.062% and 0.066%, and two versions that differ by up to 0.09% otherwise are equal to the last bit. For `pieces` and `knife` the rule therefore measures the compiler as much as the picture, and another driver can give other numbers. Reading the stone outside the branch would define it, but is further from the reference (0.14% to 0.42%).

### Dead ends

- **Taking the jelly from the last frame.** With exact motion, a frame later 7% to 20% of its pixels in `wobble` and 18% to 41% in `pieces` are over 2/255 off. Even the second bounce alone is off in 1% to 3% and 9% to 21%. Refracted light does not move with the surface.
- **Shading every other pixel**, like the black squares of a chessboard, and the rest only where the neighbours disagree. 73% of the other half could be spared in `wobble` and 53% in `pieces`. But `wobble` rises from 3.71 to 4.67 ms (flow) and from 6.6 to 9.3 ms paced: three passes, a depth test and explicit derivatives cost more than the pixels.
- **All photons in one target.** Practically the same picture and the same time in flow, but 1.1 ms slower when paced, in three runs.
- **Half precision.** ANGLE turns `mediump` into plain `float` on Metal.
- **Telling the GPU what it need not keep** (`invalidateFramebuffer`). Nothing in flow. For depth, `wobble` rises from 6.3 to 9.2 ms paced.
- **Trimming the shader of the jelly.** Early exits and merged reads, all together: 0.09 ms in flow.

What a frame costs when paced depends on where the work is. Memory traffic and work early in the frame weigh about three times what they do in flow, arithmetic late in the frame about the same. We found no way to keep the clock up.

## Limits

- One machine and one browser. On GPUs that do not work in tiles the passes at full size may weigh more.
- With the black hole or the time stone in view the whole screen is developed at full size and drawn in every frame.
- `Governor` chooses the quality from the frame rate. We tested it on simulated machines only.
