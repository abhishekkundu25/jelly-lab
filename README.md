# Jelly Lab

A wobbling, translucent jelly on a stone table, in the browser. Grab it, poke it, slice it, tear it, smash it.

**[Play it in your browser](https://abhishekkundu25.github.io/jelly-lab/)**

- [Jelly field](https://abhishekkundu25.github.io/jelly-lab/field.html): a thousand jellies on the graphics chip. Needs a browser with WebGPU.
- [Blind test](https://abhishekkundu25.github.io/jelly-lab/blind/dev/): which of two jellies is the original, and which is a coarser copy?

## Run it

```sh
npm install
npm run dev
```

Open the address that Vite prints. You need a browser with WebGL2.

## Play

| Tool | Key | What to do |
| --- | --- | --- |
| Grab | 1 | Drag the jelly. Pull slowly to lift it, or pull hard to tear a piece off. |
| Poke | 2 | Tap for a quick poke, or press and hold, then drag. |
| Slice | 3 | Swipe across the jelly in any direction. One swipe makes one straight cut. |
| Smash | 4 | Click the jelly. |
| Lift | 5 | Press a piece and drag up. Flick to toss it. |
| Rewind | 6 | Hold to turn back time. Drag left to go faster, or right to slow down and run forwards again. |

These stay on while you use any tool:

| Switch | Key | What it does |
| --- | --- | --- |
| Black hole | B or 7 | Rips jelly into strands and eats it. Drag the hole to move it. |
| Grinder | G | Turns the jelly you put in the hopper into small cubes. |
| Zero gravity | Z | Lets everything float. |

Rewind also brings back what the hole ate and what the grinder ground. It remembers up to 45 seconds of movement.

Drag the table to turn the camera. While you slice, use the right mouse button or two fingers instead. Scroll or pinch to zoom.

`R` starts over, `D` drops another jelly on top, `S` turns on slow motion, and `M` mutes the sound.

The jelly button opens the shapes, the flavours and the fillings:

- Some flavours have several colours: Rainbow, Sunset, Pinwheel, and Berries and cream.
- Watermelon, Orange slice, Kiwi and Dragon fruit have a rind, flesh and seeds inside. They look best on Fruit slice and Round slice, but every shape can wear them.
- A filling puts honey, cherry syrup or blue raspberry inside the jelly. It sloshes when the jelly moves. Cut off the top and it stays in the cup. Cut lower and it runs out in thick threads, down to the edge of the cut. Rewind puts it back.

A flavour applies to the newest jelly, so drop another one and then pick a flavour to mix colours. The sliders set how firm the jelly is and how long it wobbles.

The settings have a Graphics choice. Auto starts at High and steps down when the frame rate drops. Pick Low on a slow machine.

## Work on it

| Command | Purpose |
| --- | --- |
| `npm test` | Runs the geometry, physics and audio tests |
| `npm run build` | Checks types and builds to `dist/` |
| `node bench/moments.mjs pixels <old> <new>` | Compares two builds on 35 frozen moments, pixel by pixel. Its first lines tell how to make them |
| `npm run build:site` | Builds what GitHub Pages serves. A push to `main` publishes it. |
| `npm run play -- all` | Plays every tool in headless Chrome and writes contact sheets and frame times (needs `npm run dev`) |
| `node scripts/loading.mjs` | Draws the pictures of the loading screen again, after a change to the first jelly, the table or the light |
| `node scripts/press.mjs` | Tests that the bear can be grabbed while the loading screen fades (needs `npm run dev`) |

`npm run play` expects the dev server on port 5170: `npm run dev -- --port 5170`.

[docs/architecture.md](docs/architecture.md) explains how the parts fit together.

[docs/PERFORMANCE_RESEARCH.md](docs/PERFORMANCE_RESEARCH.md) is the log of the work on speed: what was measured, what worked and what did not.
