# A drawing layer of our own

What does the game gain when it draws without three.js, and when its modules and shaders are packed better? The same had just been done in another game with the same jelly, where the download was halved.

**Result.** The game is 757 → 528 kB packed, a third less. It can be played 0.3 seconds earlier on a fast line and 1.0 seconds earlier on a slow one. The script that draws a picture takes half the time. The graphics chip needs as long as before: it was never the library that kept it busy. Of 35 frozen moments of the game, at least 29 are the same picture to the last bit in every quality and size, and in no moment do more than 0.0023% of the pixels differ by more than 2/255.

| | Before | After | |
| --- | --- | --- | --- |
| All files of the game, gzip | 757 kB | **528 kB** | −30% |
| of these without three.js alone | | 600 kB | −21% |
| Can be played, shaders never seen, 1440x900 | 3.03 s | 2.74 s | −9% |
| The same, 390x844 | 3.18 s | 2.90 s | −9% |
| The same at 1.6 Mbit/s, 150 ms delay, processor 6 times slower | 5.91 s | 4.94 s | −16% |
| Can be played, WebKit, 1440x900 | 3.56 s | 3.24 s | −9% |
| Script for a picture, all moments together, 1440x900 at 2 | 14.5 ms | 7.6 ms | −47% |
| The same, 390x844 at 3 | 10.3 ms | 5.5 ms | −46% |
| Until the picture is there, 1440x900 at 2 | 454 ms | 451 ms | −1%, noise |
| The same, 390x844 at 3 | 203 ms | 198 ms | −2%, noise |

"Before" is commit `8fcc814`. The sums are those of 35 moments, so a single picture has 0.41 ms of script and now 0.22.

## Method

Apple M6, macOS, headless Chromium and WebKit 27.2 of Playwright. Other programs used the machine at the same time, with a load of 4 to 8. They only make a turn longer, so the quickest fifth of 21 turns is compared, in turns of the old and the new version within one page.

| Command | What it does |
| --- | --- |
| `node bench/moments.mjs build <name> [commit]` | Builds a version, of the working tree without a commit |
| `node bench/moments.mjs pixels <old> <new>` | Compares 35 frozen moments pixel by pixel |
| `node bench/moments.mjs cost <old> <new>` | Times a picture of each moment |
| `node bench/moments.mjs start <old> <new> [slow=1]` | Times the start, with shaders that no cache has seen |
| `node bench/moments.mjs size <old> <new>` | Weighs the files |

- **Moments.** `bench/moments/page.ts` plays the app itself, with all tools and gadgets, three kinds of liquid, plain, striped and fruity jelly, and views from close by, far away, below and above. There is no clock, chance, sound or worker in it, so a version against itself differs by nothing.
- **Looks.** The same moments were compared at three qualities and two sizes, with the simple jelly (`look=plain`), with the shaders and programs for Direct3D (`look=direct3d`, on a Mac), in WebKit, and after the graphics chip was lost and came back (`lost=1`).
- **Three traps.** A picture has to be waited for before the next one, or the chip works on two at once and counts both. A moment must not inherit the last picture of another, because jelly mirrors its neighbours as they were. And three.js took numbers from `Math.random` for its ids, so each frame gets a seed of its own.

## What was built

| Part | Instead of | Size |
| --- | --- | --- |
| `src/core/vector.ts`, `camera.ts` | Vectors, matrices, boxes, rays and the camera | 460 lines |
| `src/render/gl.ts` | The renderer: textures, targets, lists, blocks, programs | 530 lines |
| `src/render/forms.ts` | Solids: turned, bent, cut out of a sheet, stretched along a line | 350 lines |
| `src/render/things.ts` and `things.frag.glsl` | The scene and the material of the tools and the machine | 305 lines |
| `rough.frag.glsl` | The blurred room that rough metal mirrors | 60 lines |

- **Everything on the chip is made when it is first used.** After a loss `Gpu` forgets what it had made, and the next picture makes it again. The order of the start, the kinds for Direct3D, the strips and the way back after a loss are untouched.
- **Fewer calls.** Blocks of uniforms are sent when they change and not with every draw. Numbers that a program has already are not sent again.
- **Letters for bytes.** A compiled module stands in the code as text with one letter for each byte (`native/embed.mjs`), not as base64. Repetitions stay repetitions, so the solver packs to 83 instead of 100 kB. The bytes are the same as before.
- **Squeezed shaders.** `scripts/squeeze.ts` takes notes and spaces out of the shaders of a build. While one works on them they stay as they are written.

## What differs in the picture

| Where | How much | Why |
| --- | --- | --- |
| The plate of the spatula, and jelly right on it | 0.2 to 0.8% of the pixels, almost all by 1 or 2/255. At most 57 pixels by more than that, the farthest by 26, with the simple jelly by 37 | Its flat side is slightly dished. It is cut into other triangles, because `earcut` is a newer version here than the one in three.js, and the dish is blended across them |
| The machine and the mallet | At most 0.016% of the pixels, mostly by 1/255. At most 54 by more than 2, by up to 12. On a phone at medium quality a few at the turning machine by up to 98 | Rounding, and edges where two parts have the same depth |
| Liquid that floats without weight | 0.012% of the pixels, 7 of them by 3 to 5/255 | The ray of the pointer differs in its sixteenth digit, and the liquid makes more of that |

These are the largest numbers of all looks, qualities and sizes. The Direct3D look draws with four programs that no other has, and gives the same numbers as the usual one. After a loss of the chip nothing is added but the smash, with 10 pixels by up to 6/255.

## What did not win, and what it taught

- **Small copies only where they are read.** The scene behind the jelly has ten of them, but a milky jelly reads the smallest. Only those of the soft room could go, which are made once.
- **Smooth edges once for each picture.** That halved the work in the other game. Here nothing is multisampled: edges are smoothed at the end, by a pass that was there before.
- **Not keeping depths.** Not tried again. [An earlier round](rendering.md) found it slower.
- **Letters for the lowest bytes as they are**, instead of 256 further on. The solver packs to 79 instead of 82 kB, but control characters in a source file trouble editors and tools.
- **Fields without a number.** `constructor(public x = 0)` declares a field before it has a value. Crumbs then took 1.0 instead of 0.3 ms, because the engine kept each number in an object of its own.
- **One method for all kinds of lists.** `toArray(list, at)` wrote plain lists while the tools were built and lists of floats for crumbs. That made the crumbs of a picture 20 times slower in the browser, and not in Node.

## Left as it was

These were found on the way. They change the picture or the behaviour, so they are ideas and not part of this.

- **Parts of the tools throw no shadow.** What lies wholly farther than 1 from the middle of the table along an axis is left out of the light maps (`Things.cast`), because three.js took the light maps for a camera that sees only that far.
- **Reflections of tools are only soft in part.** The area that is blurred holds the tools where they stand, not where they are mirrored (`drawMirror`).
- **The room is blurred for the tools with programs that nobody has waited for** (`Room.prefilter`). They hold up the page for 2 ms each on a Mac, and probably longer on Windows. They could go to the compiler with the others.

## Limits

- **Windows was not tried.** The shaders and programs for Direct3D were compared on a Mac only.
- Phones were not tried either, only the size of their screens.
