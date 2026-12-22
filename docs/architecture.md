# Architecture

Jelly Lab is a browser toy: one table, wobbling translucent jelly, and tools to poke, grab, slice, tear, smash and rewind it. The goal is a believable material. A viewer should think of real gelatin, and playing with it should feel satisfying.

`src/core/types.ts` is the contract between the parts. Read it first.

## Model

- A body has a fine **surface mesh** (what you see) embedded in a coarse **lattice** of cubic cells (what physics moves). Each surface vertex stores its cell and trilinear coordinates, so moving 8 nodes moves the vertices inside.
- A **cut** clips the surface mesh along a plane evaluated in world space, against the current deformed shape. It closes both sides with cap triangles. It does not split lattice cells. Cells that the plane crosses are duplicated, one copy per side, with `fill` reduced to the volume on that side (virtual node method). The cut looks exact and the physics stays well conditioned.
- **Welds** join the two copies of each duplicated node at zero distance. A knife cuts the body when the blade first touches it, then releases welds as the edge moves down. A half-finished cut stays joined below the edge.
- A **tear** is the same cut with a rough plane, placed where physics reports overstretch.

## Colours and fruit

A flavour with several colours has a `Pattern` (`src/render/flavours.ts`), a formula in the rest space of the mould. No mesh or texture holds it, so a cut shows the colours that were inside all along.

A ray through jelly needs the mean colour along its way. The colours lie in eight bands that repeat, and the shader has the running sums of those bands, so the mean over any stretch is one subtraction (`src/render/shaders/medium.glsl`). That is exact, needs no samples along the ray, and costs the same for one band or a hundred. A fruit has its bands as rings around the vertical. Seeds are ellipsoids in a grid of cells that the ray walks through.

## Liquid

A filled jelly has a pocket of liquid, up to three ellipsoids melted together (`src/geometry/core.ts`). Until something opens it, the pocket is only a formula:

- The surface mesh is that of the solid jelly. The shader finds the wall of the pocket and the level of the liquid for each pixel (`src/render/shaders/core.glsl`).
- Physics uses the same lattice. Cells keep their weight, but lose most of their stiffness where they hold liquid (`Lattice.liquid`).
- The liquid sloshes as one damped pendulum for each jelly (`src/render/cores.ts`).

`Lab.open` runs before the first cut or tear. It replaces the body by a hollow one on the same nodes, so nothing jumps, and spills the liquid as drops. Drops that land melt into a puddle, which is drawn into the map of wet spots on the table. The timeline keeps the filled body like any other, so a rewind fills it again.

## Time

`src/app/timeline.ts` keeps node positions 30 times per second, up to 45 seconds or 96 MB, whichever comes first. Frames in which nothing moved are left out. Rewinding interpolates between frames and does not step the physics.

A cut makes new bodies and never changes the old one, so the timeline keeps the old bodies. When it goes back past a cut, `physics.restore` puts the same body back at rest and the pieces go.

## Gadgets

The black hole, the grinder and zero gravity implement `Gadget` (`src/app/gadget.ts`). Unlike a tool, a gadget stays in the scene while the user works with something else. While time runs backwards a gadget gets `dt` 0 and must leave the jelly alone.

## Parts

| Directory | Owns |
| --- | --- |
| `src/geometry` | Moulds, voxelising, embedding, surface deformation, cutting |
| `src/physics` | Solver, contacts, grabs, welds, tear detection |
| `src/render` | Scene, lighting, jelly shading, tool models, juice and droplets |
| `src/ui` | Controls and layout |
| `src/audio` | Synthesised sound |
| `src/app` | Tools, input, frame loop, wiring |

Physics does not import render. Render does not import physics. The app connects them.

## Frame budget

60 fps with one full-size body, and 60 fps with 12 pieces that came from it, on an Apple M-series laptop. Physics gets 6 ms, surface deformation 2 ms, a frame with a cut 16 ms.

`src/app/governor.ts` watches the frame rate in the Auto setting. When frames stay slower than 48 fps for 1.5 seconds it lowers the quality one step (high, medium, low) and does not raise it again.
