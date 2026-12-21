# Jelly Lab

A wobbling, translucent jelly on a stone table, in the browser. Grab it, poke it, slice it, tear it, smash it.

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
| Poke | 2 | Press and hold, then drag. |
| Slice | 3 | Swipe across the jelly in any direction. Stop halfway to leave a half-cut. |
| Smash | 4 | Click the jelly. |
| Lift | 5 | Press a piece and drag up. Flick to toss it. |

Drag the table to turn the camera. With the knife, use the right mouse button instead. Scroll or pinch to zoom.

`R` starts over, `D` drops another jelly on top, `S` turns on slow motion, and `M` mutes the sound.

A flavour applies to the newest jelly, so drop another one and then pick a flavour to mix colours. The sliders set how firm the jelly is and how long it wobbles.

## Work on it

| Command | Purpose |
| --- | --- |
| `npm test` | Runs the geometry, physics and audio tests |
| `npm run build` | Checks types and builds to `dist/` |
| `npm run play -- all` | Plays every tool in headless Chrome and writes contact sheets and frame times (needs `npm run dev`) |

`npm run play` expects the dev server on port 5170: `npm run dev -- --port 5170`.

[docs/architecture.md](docs/architecture.md) explains how the parts fit together.
