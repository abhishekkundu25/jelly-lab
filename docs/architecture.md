# Architecture

Jelly Lab is a browser toy: one table, wobbling translucent jelly, and tools to poke, grab, slice, tear and smash it. The goal is a believable material. A viewer should think of real gelatin, and playing with it should feel satisfying.

`src/core/types.ts` is the contract between the parts. Read it first.

## Model

- A body has a fine **surface mesh** (what you see) embedded in a coarse **lattice** of cubic cells (what physics moves). Each surface vertex stores its cell and trilinear coordinates, so moving 8 nodes moves the vertices inside.
- A **cut** clips the surface mesh along a plane evaluated in world space, against the current deformed shape. It closes both sides with cap triangles. It does not split lattice cells. Cells that the plane crosses are duplicated, one copy per side, with `fill` reduced to the volume on that side (virtual node method). The cut looks exact and the physics stays well conditioned.
- **Welds** join the two copies of each duplicated node at zero distance. A knife cuts the body when the blade first touches it, then releases welds as the edge moves down. A half-finished cut stays joined below the edge.
- A **tear** is the same cut with a rough plane, placed where physics reports overstretch.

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

60 fps with one full-size body, and 60 fps with 12 pieces that came from it, on an Apple M-series laptop. Physics gets 6 ms, surface deformation 2 ms, a cut 25 ms.
